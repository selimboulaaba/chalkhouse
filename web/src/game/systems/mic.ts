// Your microphone. Opened only while voice chat or the settings test needs it, and let go after.
//
//   microphone -> volume -> meter
//                        -> gate -> outgoing track (voice chat)

import { getSettings, useSettings, type SettingsValues } from "@/lib/settings";
import { keep } from "../core/keep";
import { getAudioOut, mixOf, setAudioSettings } from "./audio";
import { useVoice, type MicState } from "./voiceStore";

type User = "call" | "test";
type Nodes = { ctx: AudioContext; volume: GainNode; meter: AnalyserNode; gate: GainNode; out: MediaStreamAudioDestinationNode };

const TEST_SECONDS = 4;
/** Settings that need the microphone opened again. */
const REOPEN = ["micId", "echoCancellation", "noiseSuppression", "autoGain"] as const satisfies readonly (keyof SettingsValues)[];

/** Loudness of what an analyser hears now, 0..1. */
export function loudness(meter: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  meter.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  return Math.sqrt(sum / buf.length);
}

function problem(e: unknown): MicState {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "busy";
}

class Mic {
  private nodes: Nodes | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private users = new Set<User>();
  /** Counts openings, so one that was overtaken lets its microphone go. */
  private turn = 0;
  private buf = new Float32Array(1024);

  constructor() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
    useSettings.subscribe((s, prev) => {
      if (this.nodes && s.micVolume !== prev.micVolume) this.nodes.volume.gain.setTargetAtTime(s.micVolume, this.nodes.ctx.currentTime, 0.02);
      if (this.users.size && REOPEN.some((k) => s[k] !== prev[k])) void this.open();
    });
    // Plugged in: use it if there was none. Unplugged: its track ends, which opens another.
    navigator.mediaDevices.addEventListener?.("devicechange", () => {
      const { mic } = useVoice.getState();
      if (this.users.size && (mic === "missing" || mic === "busy")) void this.open();
    });
  }

  private ensure(): Nodes | null {
    const ctx = getAudioOut()?.ctx;
    if (!ctx) return null;
    if (!this.nodes) {
      const volume = ctx.createGain();
      volume.gain.value = getSettings().micVolume;
      const meter = ctx.createAnalyser();
      meter.fftSize = this.buf.length;
      const gate = ctx.createGain();
      gate.gain.value = 0;
      const out = ctx.createMediaStreamDestination();
      out.channelCount = 1;
      volume.connect(meter);
      volume.connect(gate).connect(out);
      this.nodes = { ctx, volume, meter, gate, out };
    }
    return this.nodes;
  }

  /** The track to send. Exists, silent, even without a microphone. */
  get track(): MediaStreamTrack | null {
    return this.ensure()?.out.stream.getAudioTracks()[0] ?? null;
  }

  /** Starts the microphone for `user`; the browser asks for permission if it has to. */
  async use(user: User): Promise<boolean> {
    this.users.add(user);
    return this.stream ? true : this.open();
  }

  done(user: User): void {
    this.users.delete(user);
    if (this.users.size) return;
    this.turn++;
    this.release();
    useVoice.setState({ mic: "off" });
  }

  /** Lets your voice through to the other player, or not. */
  transmit(on: boolean): void {
    const n = this.nodes;
    if (n) n.gate.gain.setTargetAtTime(on ? 1 : 0, n.ctx.currentTime, 0.01);
  }

  level(): number {
    return this.nodes && this.stream ? loudness(this.nodes.meter, this.buf) : 0;
  }

  /** Records a few seconds and plays them back. */
  async test(onPhase: (phase: "recording" | "playing" | "idle") => void): Promise<void> {
    setAudioSettings(mixOf(getSettings()));
    try {
      if (!(await this.use("test"))) return;
      const n = this.nodes;
      const audio = getAudioOut();
      if (!n || !audio || typeof MediaRecorder === "undefined") return;
      const tap = n.ctx.createMediaStreamDestination();
      n.volume.connect(tap);
      onPhase("recording");
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(tap.stream);
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((done) => (rec.onstop = done));
      rec.start();
      await new Promise((done) => setTimeout(done, TEST_SECONDS * 1000));
      rec.stop();
      await stopped;
      n.volume.disconnect(tap);
      const src = n.ctx.createBufferSource();
      src.buffer = await n.ctx.decodeAudioData(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer());
      src.connect(audio.voice);
      onPhase("playing");
      const played = new Promise((done) => (src.onended = done));
      src.start();
      await played;
    } finally {
      this.done("test");
      onPhase("idle");
    }
  }

  private release(): void {
    this.source?.disconnect();
    this.source = null;
    for (const t of this.stream?.getTracks() ?? []) {
      t.onended = null;
      t.stop();
    }
    this.stream = null;
  }

  private async open(): Promise<boolean> {
    const turn = ++this.turn;
    if (!navigator.mediaDevices?.getUserMedia) {
      useVoice.setState({ mic: "unsupported" });
      return false;
    }
    useVoice.setState({ mic: "opening" });
    const s = getSettings();
    const ask = (deviceId: string) =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : null),
          echoCancellation: s.echoCancellation,
          noiseSuppression: s.noiseSuppression,
          autoGainControl: s.autoGain,
        },
      });
    let stream: MediaStream;
    try {
      // The chosen microphone may be unplugged: any other will do until it's back.
      stream = await ask(s.micId).catch((e: unknown) => (s.micId && problem(e) === "missing" ? ask("") : Promise.reject(e)));
    } catch (e) {
      if (turn === this.turn) {
        this.release();
        useVoice.setState({ mic: problem(e) });
      }
      return false;
    }
    const n = turn === this.turn ? this.ensure() : null;
    if (!n) {
      stream.getTracks().forEach((t) => t.stop());
      return this.stream !== null;
    }
    this.release();
    this.stream = stream;
    this.source = n.ctx.createMediaStreamSource(stream);
    this.source.connect(n.volume);
    stream.getAudioTracks()[0].onended = () => void this.open();
    useVoice.setState({ mic: "live" });
    return true;
  }
}

export const mic = keep("mic", () => new Mic());
