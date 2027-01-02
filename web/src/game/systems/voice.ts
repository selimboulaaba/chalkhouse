// Proximity voice chat between the players at one table of a private room: up to four, each connected
// to each. The audio goes straight from browser to browser (WebRTC); the game's socket only carries
// the messages that set the connections up (PLAN.md §10).
//
// Of two people the one with the lower slot makes the offer, so they never talk over each other while
// connecting. Everybody names their voice session with a random id: an unknown id means a fresh
// connection.

import { api } from "@/lib/api";
import { getSettings, isBound, useSettings } from "@/lib/settings";
import type { RoomPerson, ServerMessageOf, VoiceSignal } from "@/lib/types";
import { realtime } from "@/lib/realtime";
import { ROOM } from "../core/constants";
import { CROUCH } from "../core/crouch";
import { bus } from "../core/events";
import { keep } from "../core/keep";
import { nameById, players, seatOf, useHall } from "../core/hallStore";
import { bodyOfUser } from "../core/sides";
import { getAudioOut } from "./audio";
import { bearing } from "./ear";
import { loudness, mic } from "./mic";
import { MIC_PROBLEM, setPeer, useVoice, VOICE_IDLE, voiceNotice } from "./voiceStore";

const TICK_MS = 50;
/** Full volume up to here (m), then quieter and duller until far(). */
const NEAR = 2;
/** From one end of the room to the other. */
const far = () => Math.max(ROOM.halfX, ROOM.halfZ) * 2;
/** Volume at far() and beyond. Never zero: you can always talk over a shot. */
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
  const t = Math.min(1, Math.max(0, (dist - NEAR) / (far() - NEAR)));
  return FAR_LEVEL ** t;
}

/** Somebody's voice, placed where they stand. */
class Speaker {
  private element = new Audio();
  private source: MediaStreamAudioSourceNode;
  private meter: AnalyserNode;
  private air: BiquadFilterNode;
  private gain: GainNode;
  private pan: StereoPannerNode;
  private buf = new Float32Array(1024);

  constructor(private ctx: AudioContext, out: AudioNode, track: MediaStreamTrack, private userId: string) {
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
    const other = bodyOfUser(this.userId);
    if (!other) return;
    const at = bearing(other.pos.x, HEAD_HEIGHT - other.crouch * CROUCH.head.down, other.pos.z);
    const level = voiceLevel(at.dist);
    const t = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(silenced ? 0 : level, t, 0.08);
    this.pan.pan.setTargetAtTime(at.pan, t, 0.08);
    const away = Math.log(level) / Math.log(FAR_LEVEL);
    this.air.frequency.setTargetAtTime(NEAR_CUTOFF * (FAR_CUTOFF / NEAR_CUTOFF) ** away, t, 0.08);
  }

  close(): void {
    this.element.srcObject = null;
    this.source.disconnect();
    this.pan.disconnect();
  }
}

/** The connection to one voice session of somebody else. */
class Link {
  private pc: RTCPeerConnection | null = null;
  private speaker: Speaker | null = null;
  private jobs: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private closed = false;
  private given = false;
  /** When they were last heard (ms). */
  spokeAt = -Infinity;

  constructor(
    readonly peer: string,
    readonly userId: string,
    private me: string,
    private offers: boolean,
    private roomId: string,
    private present: () => boolean,
  ) {
    setPeer(userId, { status: "connecting", speaking: false });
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
    const { iceServers, relay } = await api.voice.ice(this.roomId);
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
      this.speaker = audio ? new Speaker(audio.ctx, audio.voice, e.track, this.userId) : null;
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
      this.given = false;
      setPeer(this.userId, { status: "connected" });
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
    if (!this.present()) return this.rest("waiting");
    if (this.tries >= MAX_TRIES) {
      if (!this.given) voiceNotice(`Voice chat with ${nameById(this.userId)} couldn't connect. The game goes on without it`);
      return this.rest("failed");
    }
    this.tries++;
    setPeer(this.userId, { status: "connecting" });
    if (this.offers) this.run(() => this.renew());
    else {
      if (!this.pc) this.run(() => this.create());
      this.send({ restart: true });
    }
    this.watch(CONNECT_MS);
  }

  /** Stops trying, until revive(). */
  private rest(status: "waiting" | "failed"): void {
    this.given = true;
    setPeer(this.userId, { status, speaking: false });
  }

  /** They are (back) in the room, or you are. */
  revive(): void {
    if (!this.given) return;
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
    setPeer(this.userId, null);
    this.stopWatch();
    this.speaker?.close();
    this.pc?.close();
  }
}

class VoiceChat {
  private roomId: string | null = null;
  /** Everybody else in the room who has voice chat on, by slot. */
  private others = new Map<number, { id: string; userId: string; muted: boolean }>();
  /** This tab's voice session, while voice chat is on. */
  private id: string | null = null;
  /** Connections to the people at your table, by slot. */
  private links = new Map<number, Link>();
  private offs: (() => void)[] = [];
  private tick: ReturnType<typeof setInterval> | null = null;
  private held = false;
  /** Voice chat went on in another tab: don't take it back until asked to. */
  private replaced = false;
  private spokeAt = -Infinity;
  private sentMuted = false;

  enter(roomId: string): void {
    this.leave();
    this.roomId = roomId;
    this.replaced = false;
    useVoice.setState(VOICE_IDLE);
    this.offs = [
      useHall.subscribe((s, prev) => {
        if (s.people !== prev.people || s.tables !== prev.tables || s.voice !== prev.voice) this.onRoom(s.people !== prev.people ? s.people : null);
      }),
      realtime.on("voice_state", (m) => this.onState(m)),
      realtime.on("voice_signal", (m) => {
        if (m.to === this.id) for (const link of this.links.values()) if (link.peer === m.from) link.receive(m.data);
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
    this.roomId = null;
    this.others.clear();
    useVoice.setState(VOICE_IDLE);
  }

  private start(claim: boolean): void {
    if (this.id || !this.roomId || !useVoice.getState().available) return;
    this.replaced = false;
    this.id = newId();
    useVoice.setState({ on: true, muted: false });
    void mic.use("call");
    this.announce(claim);
    this.tick = setInterval(() => this.update(), TICK_MS);
    this.connect();
  }

  private stop(): void {
    if (!this.id) return;
    realtime.send({ t: "voice_state", on: false, id: this.id });
    this.end();
  }

  private end(): void {
    this.id = null;
    this.held = false;
    for (const slot of [...this.links.keys()]) this.unlink(slot);
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    mic.transmit(false);
    mic.done("call");
    useVoice.setState({ on: false, speaking: false });
  }

  private unlink(slot: number): void {
    this.links.get(slot)?.close();
    this.links.delete(slot);
  }

  /** Who plays at your table besides you. */
  private tableMates(): string[] {
    const { tables, myId } = useHall.getState();
    const seat = seatOf(tables, myId);
    return seat ? players(tables[seat.table]).filter((id) => id !== myId) : [];
  }

  /** A connection to everybody at your table who has voice chat on, and to nobody else. */
  private connect(): void {
    const { id, roomId } = this;
    if (!id || !roomId) return;
    const mates = this.tableMates();
    for (const [slot, link] of this.links) {
      const o = this.others.get(slot);
      if (o?.id !== link.peer || !mates.includes(o.userId)) this.unlink(slot);
    }
    const fresh = [...this.others].filter(([slot, o]) => !this.links.has(slot) && mates.includes(o.userId));
    // They may not know of us yet, and must before the first signal.
    if (fresh.length > 0) this.announce();
    for (const [slot, o] of fresh) {
      const here = () => useHall.getState().people.some((p) => p.slot === slot && p.connected);
      this.links.set(slot, new Link(o.id, o.userId, id, useHall.getState().you < slot, roomId, here));
      setPeer(o.userId, { muted: o.muted });
    }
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

  /** `people`: who is in the room, if that is news. */
  private onRoom(people: RoomPerson[] | null): void {
    const s = useHall.getState();
    const seat = seatOf(s.tables, s.myId);
    // Bots don't talk.
    const company = seat !== null && players(s.tables[seat.table]).some((id) => id !== s.myId && !s.people.find((p) => p.user.id === id)?.bot);
    const available = s.voice && company;
    if (available !== useVoice.getState().available) useVoice.setState({ available });
    for (const [slot, o] of this.others) if (!s.people.some((p) => p.slot === slot && p.user.id === o.userId)) this.others.delete(slot);
    if (!available) {
      if (!this.id) return;
      // Nothing to tell where there is no voice chat.
      return s.voice ? this.stop() : this.end();
    }
    if (this.id) {
      this.connect();
      if (!people) return;
      // Someone came or went, or the socket is back: make sure everybody knows of each other.
      this.announce();
      for (const link of this.links.values()) link.revive();
    } else if (getSettings().voice === "on" && !this.replaced) this.start(true);
  }

  private onState(m: ServerMessageOf<"voice_state">): void {
    const s = useHall.getState();
    if (m.slot === s.you) {
      if (!this.id || !m.on || m.id === this.id) return;
      this.end();
      this.replaced = true;
      voiceNotice("Voice chat is on in your other tab");
      return;
    }
    const userId = s.people.find((p) => p.slot === m.slot)?.user.id;
    const known = this.others.get(m.slot);
    if (!m.on || !userId) {
      if (known?.id === m.id) this.others.delete(m.slot);
    } else {
      this.others.set(m.slot, { id: m.id, userId, muted: m.muted });
      // So that whoever switches it on later hears of you too.
      if (known?.id !== m.id) this.announce();
    }
    this.connect();
    if (userId && this.links.has(m.slot)) setPeer(userId, { muted: m.muted });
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
    const { silenced } = useHall.getState();
    for (const link of this.links.values()) {
      link.place(silenced.includes(link.userId));
      if (link.level() > SPEAKING) link.spokeAt = now;
      const peer = s.peers[link.userId];
      const speaking = peer?.status === "connected" && now - link.spokeAt < SPEAKING_HOLD_MS;
      if (peer && speaking !== peer.speaking) setPeer(link.userId, { speaking });
    }
    const speaking = open && now - this.spokeAt < SPEAKING_HOLD_MS;
    if (speaking !== s.speaking) useVoice.setState({ speaking });
  }
}

export const voice = keep("voice", () => new VoiceChat());
