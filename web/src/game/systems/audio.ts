// Procedural pool-hall sounds with Web Audio: no audio files to load.
// Driven by bus events, so gameplay code never touches audio directly.

import { bus } from "../core/events";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let volume = 0.8;
let lastClick = 0;

function ensure(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function setVolume(v: number): void {
  volume = v;
  if (master) master.gain.value = v;
}

/** Call from a user gesture so the browser allows playback. */
export function unlockAudio(): void {
  ensure();
}

function vary(v: number, amount = 0.08): number {
  return v * (1 + (Math.random() * 2 - 1) * amount);
}

/** Hard resin click: a very short, high, damped resonance plus a noise transient. */
function ballClick(speed: number): void {
  const c = ensure();
  if (!c || !master || !noise) return;
  const now = c.currentTime;
  if (now - lastClick < 0.012) return;
  lastClick = now;
  const level = Math.min(1, 0.12 + speed / 3);
  const out = c.createGain();
  out.gain.setValueAtTime(level, now);
  out.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
  out.connect(master);

  const osc = c.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(vary(3100), now);
  osc.frequency.exponentialRampToValueAtTime(vary(2300), now + 0.05);
  osc.connect(out);
  osc.start(now);
  osc.stop(now + 0.1);

  const n = c.createBufferSource();
  n.buffer = noise;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = vary(5200);
  bp.Q.value = 1.4;
  const ng = c.createGain();
  ng.gain.setValueAtTime(level * 0.7, now);
  ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.025);
  n.connect(bp).connect(ng).connect(master);
  n.start(now, Math.random() * 0.4, 0.03);
}

/** Rubber cushion: low, soft thump. */
function cushion(speed: number): void {
  const c = ensure();
  if (!c || !master) return;
  const now = c.currentTime;
  const level = Math.min(0.9, 0.05 + speed / 4);
  const g = c.createGain();
  g.gain.setValueAtTime(level, now);
  g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
  g.connect(master);
  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(vary(150), now);
  osc.frequency.exponentialRampToValueAtTime(70, now + 0.14);
  osc.connect(g);
  osc.start(now);
  osc.stop(now + 0.18);
}

/** Pocket: a drop, a leather thud, then a short rattle down the return. */
function pocket(): void {
  const c = ensure();
  if (!c || !master || !noise) return;
  const now = c.currentTime;
  cushionAt(now, 0.5, 95);
  for (let i = 0; i < 4; i++) {
    const t = now + 0.12 + i * vary(0.07, 0.3);
    const n = c.createBufferSource();
    n.buffer = noise;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = vary(900, 0.3);
    f.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.16 / (i + 1), t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.06);
    n.connect(f).connect(g).connect(master);
    n.start(t, Math.random() * 0.4, 0.07);
  }
}

function cushionAt(t: number, level: number, freq: number): void {
  if (!ctx || !master) return;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
  g.connect(master);
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.18);
  osc.connect(g);
  osc.start(t);
  osc.stop(t + 0.22);
}

/** Leather tip on the cue ball: a duller, shorter click. */
function cueStrike(power: number): void {
  const c = ensure();
  if (!c || !master || !noise) return;
  const now = c.currentTime;
  const n = c.createBufferSource();
  n.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 2400;
  const g = c.createGain();
  g.gain.setValueAtTime(0.2 + power * 0.6, now);
  g.gain.exponentialRampToValueAtTime(0.0005, now + 0.04);
  n.connect(f).connect(g).connect(master);
  n.start(now, Math.random() * 0.4, 0.05);
  cushionAt(now, 0.15 + power * 0.25, 420);
}

let wired = false;
export function wireAudio(): () => void {
  if (wired) return () => {};
  wired = true;
  const offs = [
    bus.on("ball:hit", (e) => ballClick(e.speed)),
    bus.on("ball:cushion", (e) => cushion(e.speed)),
    bus.on("ball:pocket", () => pocket()),
    bus.on("shot:strike", (e) => cueStrike(e.power)),
  ];
  return () => {
    offs.forEach((o) => o());
    wired = false;
  };
}
