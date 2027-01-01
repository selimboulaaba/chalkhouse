// Pool sounds with Web Audio: recordings (sampler.ts), and synthesized stand-ins until those
// have loaded.
// Driven by bus events, so gameplay code never touches audio directly.

import type { SettingsValues } from "@/lib/settings";
import { SHOT } from "../core/constants";
import { bus, type SoundSpot } from "../core/events";
import { loadSounds, playTake } from "./sampler";
import { renderClick, renderCushion, renderPocket, renderRackThump, renderRoom, renderStrike } from "./impactDsp";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
/** Channel for ball-on-ball clicks. */
let balls: GainNode | null = null;
/** Channel for the cue strike, cushions and pockets. */
let table: GainNode | null = null;
/** Other players' voices. Past the master bus: they stay on while the tab is in the background. */
let voices: GainNode | null = null;
let sounds: Sounds | null = null;
let roll: { gain: GainNode; filter: BiquadFilterNode } | null = null;

export type AudioSettings = { volume: number; ballVolume: number; tableVolume: number; muted: boolean; muteInBackground: boolean; voiceVolume: number; outputId: string };

/** The part of the settings that is about sound. */
export const mixOf = (s: SettingsValues): AudioSettings => ({
  volume: s.volume,
  ballVolume: s.ballVolume,
  tableVolume: s.tableVolume,
  muted: s.muted,
  muteInBackground: s.muteInBackground,
  voiceVolume: s.voiceVolume,
  outputId: s.outputId,
});

let mix: AudioSettings = { volume: 0.7, ballVolume: 1, tableVolume: 1, muted: false, muteInBackground: true, voiceVolume: 1, outputId: "" };

/** Another tab is in front, or another window has the focus. */
function inBackground(): boolean {
  return document.visibilityState === "hidden" || !document.hasFocus();
}

function masterLevel(): number {
  return mix.muted || (mix.muteInBackground && inBackground()) ? 0 : mix.volume;
}

const voiceLevel = (): number => (mix.muted ? 0 : mix.volume * mix.voiceVolume);

type WithSink = AudioContext & { setSinkId?: (id: string) => Promise<void> };

/** Chrome and Edge can send the game's sound to a chosen device. */
export const canPickOutput = (): boolean => typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;

let sink = "";
/** Falls back to the system default when the device is gone. */
function applyOutput(): void {
  const c = ctx as WithSink | null;
  if (!c?.setSinkId || sink === mix.outputId) return;
  sink = mix.outputId;
  void c.setSinkId(sink).catch(() => c.setSinkId?.("").catch(() => {}));
}

function applyMix(): void {
  if (!ctx || !master || !balls || !table || !voices) return;
  const t = ctx.currentTime;
  // Short ramps avoid clicks when sliders move.
  master.gain.setTargetAtTime(masterLevel(), t, 0.02);
  balls.gain.setTargetAtTime(mix.ballVolume, t, 0.02);
  table.gain.setTargetAtTime(mix.tableVolume, t, 0.02);
  voices.gain.setTargetAtTime(voiceLevel(), t, 0.02);
}

/**
 * Shared output for other sound sources (e.g. the jukebox): the context, the master bus
 * (honours mute/volume/background), and the table-sound bus for prop impacts.
 * Returns null until the first user gesture has created the context.
 */
export function getAudioOut(): { ctx: AudioContext; master: GainNode; sfx: GainNode; voice: GainNode } | null {
  const c = ensure();
  if (!c || !master || !table || !voices) return null;
  return { ctx: c, master, sfx: table, voice: voices };
}

export function setAudioSettings(next: AudioSettings): void {
  mix = next;
  applyMix();
  applyOutput();
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", applyMix);
  window.addEventListener("focus", applyMix);
  window.addEventListener("blur", applyMix);
}

function ensure(): AudioContext | null {
  // Without sound the game still has to work.
  if (typeof AudioContext === "undefined") return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = masterLevel();
    master.connect(ctx.destination);
    balls = ctx.createGain();
    balls.gain.value = mix.ballVolume;
    table = ctx.createGain();
    table.gain.value = mix.tableVolume;
    voices = ctx.createGain();
    voices.gain.value = voiceLevel();
    voices.connect(ctx.destination);
    applyOutput();
    buildOutput(ctx, master, balls, table);
    sounds = renderSounds(ctx);
    roll = startRoll(ctx, table);
  }
  // Safari also has "interrupted", after a phone call or a locked screen.
  if (ctx.state !== "running") void ctx.resume().catch(() => {});
  return ctx;
}

/** Call from a user gesture so the browser allows playback. */
export function unlockAudio(): void {
  ensure();
}

function vary(v: number, amount = 0.08): number {
  return v * (1 + (Math.random() * 2 - 1) * amount);
}

// ---- Output chain ----------------------------------------------------------

/** Room reflections, relative to the direct sound. */
const ROOM_LEVEL = 0.4;
/** Loudest sum the limiter can take before it clips flat. */
const LIMIT_IN = 6;

/** Both channels go dry and through the room, then a soft limiter so a break never crackles. */
function buildOutput(c: AudioContext, out: AudioNode, ...channels: AudioNode[]): void {
  const pre = c.createGain();
  pre.gain.value = 1 / LIMIT_IN;
  const limiter = c.createWaveShaper();
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = ((i / (curve.length - 1)) * 2 - 1) * LIMIT_IN;
    const m = Math.abs(x);
    // Clean up to 0.6, then rounded off towards 1.
    curve[i] = Math.sign(x) * (m < 0.6 ? m : 0.6 + 0.4 * Math.tanh((m - 0.6) / 0.4));
  }
  limiter.curve = curve;
  pre.connect(limiter).connect(out);

  const room = c.createConvolver();
  room.normalize = false;
  const ir = c.createBuffer(2, Math.floor(c.sampleRate * 0.6), c.sampleRate);
  for (let ch = 0; ch < 2; ch++) ir.getChannelData(ch).set(renderRoom(c.sampleRate, Math.random));
  room.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = ROOM_LEVEL;
  room.connect(wet).connect(pre);
  for (const ch of channels) {
    ch.connect(pre);
    ch.connect(room);
  }
}

// ---- Rendered impacts ------------------------------------------------------

/** Ball speeds (m/s) the clicks are rendered at; playback picks the nearest. */
const CLICK_SPEEDS = [0.1, 0.4, 1, 2.2, 4, 7, 11];
const STRIKE_POWERS = [0.1, 0.4, 0.7, 1];
const CUSHION_HARDNESS = [0, 0.5, 1];
const TAKES = 4;

type Sounds = { click: AudioBuffer[][]; strike: AudioBuffer[][]; cushion: AudioBuffer[][]; pocket: AudioBuffer[]; thump: AudioBuffer[] };

function renderSounds(c: AudioContext): Sounds {
  const sr = c.sampleRate;
  const takes = (make: () => Float32Array): AudioBuffer[] =>
    Array.from({ length: TAKES }, () => {
      const data = make();
      const buf = c.createBuffer(1, data.length, sr);
      buf.getChannelData(0).set(data);
      return buf;
    });
  return {
    click: CLICK_SPEEDS.map((v) => takes(() => renderClick(sr, v, Math.random))),
    strike: STRIKE_POWERS.map((p) => takes(() => renderStrike(sr, p, Math.random))),
    cushion: CUSHION_HARDNESS.map((h) => takes(() => renderCushion(sr, h, Math.random))),
    pocket: takes(() => renderPocket(sr, Math.random)),
    thump: takes(() => renderRackThump(sr, Math.random)),
  };
}

function nearest(steps: number[], v: number): number {
  let best = 0;
  for (let i = 1; i < steps.length; i++) if (Math.abs(steps[i] - v) < Math.abs(steps[best] - v)) best = i;
  return best;
}

function play(c: AudioContext, dest: AudioNode, takes: AudioBuffer[], when: number, level: number, pan = 0): void {
  const src = c.createBufferSource();
  src.buffer = takes[Math.floor(Math.random() * takes.length)];
  src.playbackRate.value = vary(1, 0.03);
  const g = c.createGain();
  g.gain.value = level;
  const p = c.createStereoPanner();
  p.pan.value = pan;
  src.connect(g).connect(p).connect(dest);
  src.start(when);
}

// ---- Balls -----------------------------------------------------------------

/** Contacts softer than this (m/s) are balls settling against each other: silent. */
const MIN_HIT = 0.02;
/** Hits closer together than this belong to one cluster, such as the rack on a break. */
const CLUSTER_GAP = 0.003;
let cluster = { start: 0, last: -1, hits: 0, peak: 0, spread: 0, thumped: false };

/** Loudness of a click: a hard hit is far louder than a kiss, but a kiss stays audible. */
function clickLevel(speed: number): number {
  return Math.min(1, (speed / 7) ** 0.7);
}

function ballHit(e: SoundSpot & { speed: number }): void {
  const c = ensure();
  if (!c || !balls || !table || !sounds || e.speed < MIN_HIT) return;
  const when = c.currentTime + e.delay;
  if (Math.abs(when - cluster.last) > CLUSTER_GAP) cluster = { start: when, last: when, hits: 0, peak: 0, spread: 0, thumped: false };
  cluster.last = when;
  cluster.hits++;
  cluster.peak = Math.max(cluster.peak, e.speed);
  // The simulated rack is perfectly tight, so a break resolves in a fraction of a
  // millisecond. Real racks have hairline gaps that smear it into a ripping crack.
  if (cluster.hits > 1) cluster.spread += 0.0002 + Math.random() * 0.0009;
  const at = when + cluster.spread;
  const level = clickLevel(e.speed) * e.gain;
  const pan = spreadPan(e.pan, cluster.hits);
  // The recordings are firm hits. Softer contacts last longer, so they lose their highs.
  const cutoff = 5200 * e.speed ** 0.45 + 900;
  if (!playTake(c, balls, "ball", { when: at, gain: level, pan, cutoff })) play(c, balls, sounds.click[nearest(CLICK_SPEEDS, e.speed)], at, level, pan);

  if (!cluster.thumped && cluster.hits >= 8 && cluster.peak > 2) {
    cluster.thumped = true;
    breakBody(c, table, sounds, cluster.start, Math.min(1, cluster.peak / 7) * e.gain, e.pan);
  }
}

function spreadPan(pan: number, hits: number): number {
  const wide = hits > 1 ? (Math.random() - 0.5) * 0.35 : 0;
  return Math.max(-1, Math.min(1, pan + wide));
}

/** A hard break shakes the table, and balls that hopped off the slate land again. */
function breakBody(c: AudioContext, dest: AudioNode, s: Sounds, when: number, k: number, pan: number): void {
  play(c, dest, s.thump, when, 0.3 * k, pan);
  let t = when + 0.05;
  for (let i = 0; i < Math.round(5 * k); i++) {
    t += 0.018 + Math.random() * 0.045;
    play(c, dest, s.cushion[2], t, (0.13 * k * (0.6 + Math.random() * 0.4)) / (1 + i * 0.35), spreadPan(pan, 2));
  }
}

// ---- Table -----------------------------------------------------------------

function cushion(e: SoundSpot & { speed: number }): void {
  const c = ensure();
  if (!c || !table || !sounds || e.speed < MIN_HIT) return;
  const level = 0.6 * Math.min(1, (e.speed / 5) ** 0.85);
  const when = c.currentTime + e.delay;
  play(c, table, sounds.cushion[nearest(CUSHION_HARDNESS, e.speed / 4)], when, level * e.gain, e.pan);
  // The rubber itself, over the thump of the rail behind it.
  playTake(c, table, "rail", { when, gain: 0.5 * level * e.gain, pan: e.pan, cutoff: 700 + 900 * e.speed });
}

function pocket(e: SoundSpot): void {
  const c = ensure();
  if (!c || !table || !sounds) return;
  // The ball falls a few centimetres before it meets the leather.
  const when = c.currentTime + e.delay + 0.06;
  if (!playTake(c, table, "pocket", { when, gain: 0.6 * e.gain, pan: e.pan })) play(c, table, sounds.pocket, when, 0.5 * e.gain, e.pan);
}

/** The event marks the start of the stroke; the tip arrives `strikeTime` later. */
function cueStrike(power: number): void {
  const c = ensure();
  if (!c || !table || !sounds) return;
  const when = c.currentTime + SHOT.strikeTime;
  const gain = 0.1 + 0.6 * power ** 0.8;
  if (!playTake(c, table, "strike", { when, gain, cutoff: 1800 + 9000 * power })) play(c, table, sounds.strike[nearest(STRIKE_POWERS, power)], when, gain);
}

/** Endless soft noise, silent until balls roll over the cloth. */
function startRoll(c: AudioContext, dest: AudioNode): { gain: GainNode; filter: BiquadFilterNode } {
  const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const rumble = c.createBiquadFilter();
  rumble.type = "highpass";
  rumble.frequency.value = 90;
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 250;
  const gain = c.createGain();
  gain.gain.value = 0;
  src.connect(rumble).connect(filter).connect(gain).connect(dest);
  src.start();
  return { gain, filter };
}

/** `speed` is the summed speed of all rolling balls (m/s). */
function rolling(speed: number): void {
  if (!ctx || !roll) return;
  const t = ctx.currentTime;
  roll.gain.gain.cancelScheduledValues(t);
  roll.gain.gain.setTargetAtTime(0.05 * Math.min(1, speed / 6) ** 0.7, t, 0.04);
  // Fades by itself if updates stop, e.g. when the tab is hidden mid-shot.
  roll.gain.gain.setTargetAtTime(0, t + 0.25, 0.1);
  roll.filter.frequency.setTargetAtTime(220 + 90 * Math.min(speed, 6), t, 0.05);
}

let wired = false;
export function wireAudio(): () => void {
  if (wired) return () => {};
  wired = true;
  void loadSounds();
  const offs = [
    bus.on("ball:hit", ballHit),
    bus.on("ball:cushion", cushion),
    bus.on("ball:pocket", pocket),
    bus.on("balls:roll", (e) => rolling(e.speed)),
    bus.on("shot:strike", (e) => cueStrike(e.power)),
  ];
  return () => {
    offs.forEach((o) => o());
    wired = false;
  };
}
