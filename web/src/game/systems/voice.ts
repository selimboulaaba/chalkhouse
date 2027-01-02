// Proximity voice chat for online matches. The audio goes straight from browser to browser (WebRTC);
// the game's socket only carries the messages that set the connection up (PLAN.md §10).
//
// Seat 0 always makes the offer, so the two sides never talk over each other while connecting. Each
// side names its voice session with a random id: an unknown id means a fresh connection.

import { api } from "@/lib/api";
import { getSettings, isBound, useSettings } from "@/lib/settings";
import type { ServerMessageOf, VoiceSignal } from "@/lib/types";
import { realtime } from "@/lib/realtime";
import { ROOM } from "../core/constants";
import { CROUCH } from "../core/crouch";
import { bus } from "../core/events";
import { keep } from "../core/keep";
import { rt } from "../core/runtime";
import { getAudioOut } from "./audio";
import { bearing } from "./ear";
import { loudness, mic } from "./mic";
import { MIC_PROBLEM, useVoice, VOICE_IDLE, voiceNotice } from "./voiceStore";

const TICK_MS = 50;
/** Full volume up to here (m), then quieter and duller until FAR. */
const NEAR = 2;
/** From one end of the hall to the other. */
const FAR = ROOM.halfX * 2;
/** Volume at FAR and beyond. Never zero: you can always talk over a shot. */
const FAR_LEVEL = 0.1;
const NEAR_CUTOFF = 14000;
const FAR_CUTOFF = 3500;
const HEAD_HEIGHT = 1.6;
/** Louder than this counts as speaking, and for this long after. */
const SPEAKING = 0.015;
const SPEAKING_HOLD_MS = 350;

/** A connection that isn't up by then, or has dropped for a while, is set up again. */
const CONNECT_MS = 15_000;
const DROPPED_MS = 4_000;
const MAX_TRIES = 4;

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Volume of a voice `dist` meters away. */
export function voiceLevel(dist: number): number {
  const t = Math.min(1, Math.max(0, (dist - NEAR) / (FAR - NEAR)));
  return FAR_LEVEL ** t;
}

/** The other player's voice, placed where they stand. */
class Speaker {
  private element = new Audio();
  private source: MediaStreamAudioSourceNode;
  private meter: AnalyserNode;
  private air: BiquadFilterNode;
  private gain: GainNode;
  private pan: StereoPannerNode;
  private buf = new Float32Array(1024);

  constructor(private ctx: AudioContext, out: AudioNode, track: MediaStreamTrack) {
    const stream = new MediaStream([track]);
    // Chrome only feeds a remote stream to Web Audio while an element plays it too.
    this.element.muted = true;
    this.element.srcObject = stream;
    void this.element.play().catch(() => {});
    this.source = ctx.createMediaStreamSource(stream);
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = this.buf.length;
    this.air = ctx.createBiquadFilter();
    this.air.type = "lowpass";
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.source.connect(this.meter);
    this.source.connect(this.air).connect(this.gain).connect(this.pan).connect(out);
  }

  level(): number {
    return loudness(this.meter, this.buf);
  }

  place(silenced: boolean): void {
    const { other } = rt;
    const at = bearing(other.pos.x, HEAD_HEIGHT - other.crouch * CROUCH.head.down, other.pos.z);
    const level = voiceLevel(at.dist);
    const t = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(silenced ? 0 : level, t, 0.08);
    this.pan.pan.setTargetAtTime(at.pan, t, 0.08);
    const far = Math.log(level) / Math.log(FAR_LEVEL);
    this.air.frequency.setTargetAtTime(NEAR_CUTOFF * (FAR_CUTOFF / NEAR_CUTOFF) ** far, t, 0.08);
  }

  close(): void {
    this.element.srcObject = null;
    this.source.disconnect();
    this.pan.disconnect();
  }
}

/** The connection to one voice session of the other player. */
class Link {
  private pc: RTCPeerConnection | null = null;
  private speaker: Speaker | null = null;
  private jobs: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private closed = false;

  constructor(
    readonly peer: string,
    private me: string,
    private offers: boolean,
    private matchId: string,
    private present: () => boolean,
  ) {
    useVoice.setState({ status: "connecting" });
    this.run(async () => {
      await this.create();
      if (this.offers) await this.offer(false);
    });
    this.watch(CONNECT_MS);
  }

  /** One thing at a time: a signal waits until the connection it is for exists. */
  private run(job: () => Promise<void>): void {
    this.jobs = this.jobs.then(async () => {
      if (this.closed) return;
      try {
        await job();
      } catch (e) {
        if (!this.closed) console.warn("[voice]", e);
      }
    });
  }

  private send(data: VoiceSignal): void {
    if (!this.closed) realtime.send({ t: "voice_signal", from: this.me, to: this.peer, data });
  }

  private async config(): Promise<RTCConfiguration> {
    const hidden = getSettings().hideIp;
    const { iceServers, relay } = await api.voice.ice(this.matchId);
    if (hidden && !relay) voiceNotice("Voice can't connect while your IP address is hidden: the relay isn't available");
    return { iceServers, iceTransportPolicy: hidden ? "relay" : "all" };
  }

  private async create(): Promise<void> {
    const config = await this.config();
    if (this.closed) return;
    const pc = new RTCPeerConnection(config);
    this.pc = pc;
    pc.onicecandidate = (e) => e.candidate && this.send({ ice: e.candidate.toJSON() });
    pc.ontrack = (e) => {
      const audio = getAudioOut();
      this.speaker?.close();
      this.speaker = audio ? new Speaker(audio.ctx, audio.voice, e.track) : null;
    };
    pc.onconnectionstatechange = () => this.changed();
    if (this.offers) await this.attach(pc.addTransceiver("audio", { direction: "sendrecv" }));
  }

  private async attach(t: RTCRtpTransceiver): Promise<void> {
    t.direction = "sendrecv";
    await t.sender.replaceTrack(mic.track);
  }

  private async offer(iceRestart: boolean): Promise<void> {
    const { pc } = this;
    if (!pc) return;
    await pc.setLocalDescription(await pc.createOffer({ iceRestart }));
    this.send({ sdp: { type: "offer", sdp: pc.localDescription!.sdp } });
  }

  receive(data: VoiceSignal): void {
    this.run(async () => {
      const { pc } = this;
      if (!pc) return;
      if ("restart" in data) {
        if (this.offers) await this.renew();
      } else if ("ice" in data) {
        await pc.addIceCandidate(data.ice);
      } else if (data.sdp.type === "answer") {
        if (pc.signalingState === "have-local-offer") await pc.setRemoteDescription(data.sdp);
      } else {
        // A second offer is a new attempt, which needs credentials that still work.
        if (pc.remoteDescription) pc.setConfiguration(await this.config());
        await pc.setRemoteDescription(data.sdp);
        await this.attach(pc.getTransceivers()[0]);
        await pc.setLocalDescription(await pc.createAnswer());
        this.send({ sdp: { type: "answer", sdp: pc.localDescription!.sdp } });
      }
    });
  }

  private async renew(): Promise<void> {
    if (!this.pc) await this.create();
    else this.pc.setConfiguration(await this.config());
    await this.offer(true);
  }

  private changed(): void {
    const state = this.pc?.connectionState;
    if (this.closed) return;
    if (state === "connected") {
      this.stopWatch();
      this.tries = 0;
      useVoice.setState({ status: "connected" });
    } else if (state === "disconnected") this.watch(DROPPED_MS);
    else if (state === "failed") this.watch(0);
  }

  private watch(ms: number): void {
    this.stopWatch();
    this.timer = setTimeout(() => this.retry(), ms);
  }

  private stopWatch(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private retry(): void {
    if (this.closed || this.pc?.connectionState === "connected") return;
    // They have left. revive() carries on when they're back.
    if (!this.present()) return useVoice.setState({ status: "waiting", peerSpeaking: false });
    if (this.tries >= MAX_TRIES) {
      if (useVoice.getState().status !== "failed") voiceNotice("Voice chat couldn't connect. The game goes on without it");
      return useVoice.setState({ status: "failed", peerSpeaking: false });
    }
    this.tries++;
    useVoice.setState({ status: "connecting" });
    if (this.offers) this.run(() => this.renew());
    else {
      if (!this.pc) this.run(() => this.create());
      this.send({ restart: true });
    }
    this.watch(CONNECT_MS);
  }

  /** The other player is (back) in the room, or you are. */
  revive(): void {
    const { status } = useVoice.getState();
    if (status !== "waiting" && status !== "failed") return;
    this.tries = 0;
    this.retry();
  }

  level(): number {
    return this.speaker?.level() ?? 0;
  }

  place(silenced: boolean): void {
    this.speaker?.place(silenced);
  }

  close(): void {
    this.closed = true;
    this.stopWatch();
    this.speaker?.close();
    this.pc?.close();
  }
}

class VoiceChat {
  private matchId: string | null = null;
  private seat: number | null = null;
  private peerHere = false;
  /** This tab's voice session, while voice chat is on. */
  private id: string | null = null;
  private link: Link | null = null;
  private offs: (() => void)[] = [];
  private tick: ReturnType<typeof setInterval> | null = null;
  private held = false;
  /** Voice chat went on in another tab: don't take it back until asked to. */
  private replaced = false;
  private spokeAt = -Infinity;
  private peerSpokeAt = -Infinity;
  private sentMuted = false;

  enter(matchId: string): void {
    this.leave();
    this.matchId = matchId;
    this.replaced = false;
    useVoice.setState(VOICE_IDLE);
    this.offs = [
      realtime.on("room_state", (m) => this.onRoom(m)),
      realtime.on("voice_state", (m) => this.onState(m)),
      realtime.on("voice_signal", (m) => {
        if (m.to === this.id && m.from === this.link?.peer) this.link.receive(m.data);
      }),
      useSettings.subscribe((s, prev) => {
        if (s.voice !== prev.voice) {
          if (s.voice === "on") this.start(true);
          else this.stop();
        } else if (s.hideIp !== prev.hideIp && this.id) {
          // Only a new connection keeps to it.
          this.stop();
          this.start(true);
        } else if (s.voiceMode !== prev.voiceMode) {
          useVoice.setState({ muted: false });
          this.announceMute();
        }
      }),
      useVoice.subscribe((s, prev) => {
        if (s.mic === prev.mic) return;
        if (this.id && MIC_PROBLEM[s.mic]) voiceNotice("You can listen, but your microphone doesn't work. See Settings, Voice");
        this.announceMute();
      }),
    ];
    const down = (e: KeyboardEvent) => this.onKey(e, true);
    const up = (e: KeyboardEvent) => this.onKey(e, false);
    const blur = () => (this.held = false);
    // Closing the tab: tell the other side now instead of leaving them to find out.
    const bye = () => this.stop();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("pagehide", bye);
    this.offs.push(bus.on("press", (p) => p.action === "talk" && this.talk(p.down)));
    this.offs.push(() => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pagehide", bye);
    });
  }

  /** Call before leaving the room, while the server still passes the goodbye on. */
  leave(): void {
    this.stop();
    this.offs.forEach((off) => off());
    this.offs = [];
    this.matchId = null;
    this.seat = null;
    this.peerHere = false;
    useVoice.setState(VOICE_IDLE);
  }

  private start(claim: boolean): void {
    if (this.id || !this.matchId || this.seat === null || !useVoice.getState().available) return;
    this.replaced = false;
    this.id = newId();
    useVoice.setState({ status: "waiting", muted: false });
    void mic.use("call");
    this.announce(claim);
    this.tick = setInterval(() => this.update(), TICK_MS);
  }

  private stop(): void {
    if (!this.id) return;
    realtime.send({ t: "voice_state", on: false, id: this.id });
    this.end();
  }

  private end(): void {
    this.id = null;
    this.held = false;
    this.unlink();
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    mic.transmit(false);
    mic.done("call");
    useVoice.setState({ status: "off", speaking: false });
  }

  private unlink(): void {
    this.link?.close();
    this.link = null;
    useVoice.setState({ peerSpeaking: false, peerMuted: false, ...(this.id ? { status: "waiting" as const } : null) });
  }

  private get silentMic(): boolean {
    const s = useVoice.getState();
    return s.muted || (s.mic !== "live" && s.mic !== "opening");
  }

  private announce(claim = false): void {
    if (!this.id) return;
    this.sentMuted = this.silentMic;
    realtime.send({ t: "voice_state", on: true, id: this.id, muted: this.sentMuted, claim });
  }

  private announceMute(): void {
    if (this.id && this.silentMic !== this.sentMuted) this.announce();
  }

  private onRoom(m: ServerMessageOf<"room_state">): void {
    this.seat = m.your_seat;
    this.peerHere = m.players.some((p) => p.seat !== m.your_seat && p.connected);
    const available = !!m.voice && m.your_seat !== null;
    useVoice.setState({ available });
    if (!available) return;
    if (this.id) {
      // Someone came or went, or the socket is back: make sure both sides know of each other.
      this.announce();
      if (this.peerHere) this.link?.revive();
    } else if (getSettings().voice === "on" && !this.replaced) this.start(true);
  }

  private onState(m: ServerMessageOf<"voice_state">): void {
    if (m.seat === this.seat) {
      if (!this.id || !m.on || m.id === this.id) return;
      this.end();
      this.replaced = true;
      voiceNotice("Voice chat is on in your other tab");
      return;
    }
    if (!this.id || !this.matchId) return;
    if (!m.on) {
      if (this.link?.peer === m.id) this.unlink();
      return;
    }
    if (this.link?.peer !== m.id) {
      this.unlink();
      // They may not know of us yet, and must before the first signal.
      this.announce();
      this.link = new Link(m.id, this.id, this.seat === 0, this.matchId, () => this.peerHere);
    }
    useVoice.setState({ peerMuted: m.muted });
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const s = getSettings();
    if (!isBound(s.keys, "talk", e.code)) return;
    if (down && (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]"))) return;
    this.talk(down);
  }

  private talk(down: boolean): void {
    const s = getSettings();
    if (!down) {
      this.held = false;
      return;
    }
    if (!useVoice.getState().available || s.voice === "off") return;
    if (s.voice === "ask") return useSettings.getState().update({ voice: "on" });
    if (!this.id) return this.start(true);
    if (useVoice.getState().mic !== "live") return void mic.use("call");
    if (s.voiceMode === "ptt") this.held = true;
    else {
      useVoice.setState((v) => ({ muted: !v.muted }));
      this.announceMute();
    }
  }

  private update(): void {
    const now = performance.now();
    const s = useVoice.getState();
    const open = getSettings().voiceMode === "ptt" ? this.held : !s.muted;
    mic.transmit(open);
    if (open && s.mic === "live" && mic.level() > SPEAKING) this.spokeAt = now;
    if (this.link) {
      this.link.place(s.silenced);
      if (this.link.level() > SPEAKING) this.peerSpokeAt = now;
    }
    const speaking = open && now - this.spokeAt < SPEAKING_HOLD_MS;
    const peerSpeaking = s.status === "connected" && now - this.peerSpokeAt < SPEAKING_HOLD_MS;
    if (speaking !== s.speaking || peerSpeaking !== s.peerSpeaking) useVoice.setState({ speaking, peerSpeaking });
  }
}

export const voice = keep("voice", () => new VoiceChat());
