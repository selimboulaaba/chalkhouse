// Sounds of the sabotage items, driven by the item bus events: recordings (sampler.ts), plus a
// little synthesis for hums and rubbing cloth. Everything goes through the table bus of
// audio.ts, so volume, mute and its limiter apply here too.

import { TABLE_H, TABLE_Z } from "../core/tables";
import { bus, type GameEvents, type SoundSpot } from "../core/events";
import { heardAt } from "./ear";
import { sound, soundOut } from "./impacts";

type Out = { ctx: AudioContext; dest: AudioNode; t: number };

let noise: AudioBuffer | null = null;

/** Null until the page has had a user gesture (no autoplay warnings). */
function open(delay = 0): Out | null {
  const o = soundOut();
  if (!o) return null;
  if (!noise || noise.sampleRate !== o.ctx.sampleRate) {
    noise = o.ctx.createBuffer(1, o.ctx.sampleRate * 2, o.ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return { ctx: o.ctx, dest: o.dest, t: o.ctx.currentTime + delay };
}

/** Attack, hold, then an exponential tail. */
function envelope(o: Out, at: number, level: number, attack: number, hold: number, release: number): GainNode {
  const g = o.ctx.createGain();
  const t = o.t + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + attack);
  g.gain.setValueAtTime(level, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  g.connect(o.dest);
  return g;
}

type ToneOpts = { type?: OscillatorType; attack?: number; hold?: number; into?: AudioNode };

/** An oscillator gliding through `freqs` over its whole length. */
function tone(o: Out, at: number, freqs: number[], level: number, dur: number, { type = "sine", attack = 0.004, hold = 0, into }: ToneOpts = {}): void {
  const osc = o.ctx.createOscillator();
  osc.type = type;
  const t = o.t + at;
  osc.frequency.setValueAtTime(freqs[0], t);
  for (let i = 1; i < freqs.length; i++) osc.frequency.exponentialRampToValueAtTime(freqs[i], t + (dur * i) / (freqs.length - 1));
  const g = envelope(o, at, level, attack, hold, Math.max(0.01, dur - attack - hold));
  if (into) {
    g.disconnect();
    g.connect(into);
  }
  osc.connect(g);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

type HissOpts = { type?: BiquadFilterType; q?: number; to?: number; attack?: number; hold?: number };

/** Filtered noise, optionally sweeping from `freq` to `to`. */
function hiss(o: Out, at: number, freq: number, level: number, dur: number, { type = "bandpass", q = 1, to, attack = 0.002, hold = 0 }: HissOpts = {}): void {
  const src = o.ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const f = o.ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  const t = o.t + at;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  src.connect(f).connect(envelope(o, at, level, attack, hold, Math.max(0.01, dur - attack - hold)));
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.03);
}

// ---------------------------------------------------------------- the sounds

/** The TV comes down on the slate: cabinet, tube, a shower of glass, and the last sparks. */
export function tvCrash(x: number, z: number): void {
  const at = heardAt(x, TABLE_H, z);
  const later = (s: number): SoundSpot => ({ ...at, delay: s });
  sound("crate", 1.3, at, { rate: 0.62 });
  sound("carpet", 1.2, at, { rate: 0.7 });
  sound("smash", 1, later(0.015));
  sound("plastic", 0.7, later(0.05), { rate: 0.7 });
  sound("smash", 0.35, later(0.28), { rate: 1.15 });
  sound("spark", 0.4, later(0.35));
  sound("spark", 0.2, later(0.8));
}

/** Rubber slaps the cloth, the air is squeezed out, then it sucks it back in. */
function chicken(at: SoundSpot): void {
  sound("rubber", 0.6, at, { rate: 0.6 });
  sound("body", 0.35, at, { rate: 1.3 });
  sound("squeeze", 0.3, { ...at, delay: 0.02 }, { rate: 1.05 });
  sound("release", 0.16, { ...at, delay: 0.62 });
}

function splat(at: SoundSpot, size: number): void {
  sound("splash", 0.25 + size * 0.5, at, { rate: 1.5 - size * 0.5, cutoff: 3000 + size * 9000 });
  sound("carpet", 0.3 * size, at, { rate: 1.5 });
}

/** Beer spreads over the cloth and fizzes. */
function pour(at: SoundSpot): void {
  splat(at, 1);
  sound("splash", 0.35, { ...at, delay: 0.16 }, { rate: 0.85 });
  sound("fizz", 0.16, { ...at, delay: 0.3 });
}

function airHorn(): void {
  sound("toot", 0.4);
  sound("toot", 0.4, { delay: 0.62, pan: 0, gain: 1 }, { rate: 1.01 });
  sound("horn", 0.45, { delay: 1.25, pan: 0, gain: 1 });
}

function shutter(at: SoundSpot): void {
  sound("shutter", 0.7, at);
  sound("breaker", 0.25, at, { rate: 1.6 });
  // The flash charging up again
  const o = open();
  if (o) tone(o, 0.4, [1900, 7200], 0.012, 1.2, { attack: 0.1, hold: 0.7 });
}

function powerDown(): void {
  sound("breaker", 1, undefined, { rate: 0.75 });
  sound("wood", 0.5, undefined, { rate: 0.6 });
  sound("spark", 0.12, { delay: 0.05, pan: 0, gain: 1 });
  // The lamp's hum dies
  const o = open();
  if (o) tone(o, 0.03, [100, 96, 48], 0.1, 0.8, { type: "triangle", hold: 0.1 });
}

/** The can lands and empties itself. */
function smokeBomb(at: SoundSpot): void {
  sound("metal", 0.5, at, { rate: 0.7 });
  sound("carpet", 0.5, at, { rate: 1.3 });
  for (let i = 0; i < 4; i++) sound("spray", 0.3 - i * 0.05, { ...at, delay: 0.08 + i * 0.36 }, { rate: 0.7 });
}

function butter(): void {
  sound("squirt", 0.25, undefined, { rate: 0.8 });
  sound("plop", 0.3, { delay: 0.35, pan: 0, gain: 1 }, { rate: 0.7 });
}

/** Cloth rubbed over cloth is noise, so here noise is the real thing. */
function wipe(at: SoundSpot): void {
  const o = open();
  if (!o) return;
  sound("pillow", 0.3, at, { rate: 1.3 });
  for (let i = 0; i < 4; i++) hiss(o, 0.05 + i * 0.2, i % 2 ? 1100 : 1700, 0.2 * at.gain, 0.19, { q: 0.6, to: i % 2 ? 1700 : 1100, attack: 0.07, hold: 0.03 });
}

/** Chalk squeaking round on leather: dry and high, with a grain of grit. */
function chalkRub({ x, y, z }: GameEvents["cue:chalk"]): void {
  const o = open();
  if (!o) return;
  const at = heardAt(x, y, z);
  const up = Math.random() < 0.5;
  hiss(o, 0, up ? 2600 : 3400, 0.11 * at.gain, 0.2, { q: 1.4, to: up ? 3400 : 2600, attack: 0.05, hold: 0.06 });
  sound("pebble", 0.07, at, { rate: 1.4 });
}

/** Two hollow hands. */
function clap(at: SoundSpot): void {
  sound("body", 0.5, at, { rate: 2.3 });
  const o = open();
  if (!o) return;
  hiss(o, 0, 1250, 0.5 * at.gain, 0.075, { q: 0.9, attack: 0.001 });
  hiss(o, 0.008, 2600, 0.2 * at.gain, 0.05, { q: 0.8, attack: 0.001 });
}

/** The glottis closes on a mouthful of beer: a low note that drops, then a little rise. */
function gulp(at: SoundSpot): void {
  const o = open();
  if (!o) return;
  tone(o, 0, [190, 105, 165], 0.2 * at.gain, 0.15, { attack: 0.015, hold: 0.04 });
  hiss(o, 0.02, 420, 0.1 * at.gain, 0.12, { q: 2.5, to: 760, attack: 0.02 });
}

/** Cap off, and the gas behind it. */
function popCap(at: SoundSpot): void {
  sound("plop", 0.35, at, { rate: 1.5 });
  sound("clink", 0.2, at, { rate: 1.5 });
  sound("fizz", 0.12, { ...at, delay: 0.04 }, { rate: 1.3 });
}

/** The bell on the bar: one clear note, with the overtones of a struck dome on top. */
export function ringBell(at: SoundSpot): void {
  sound("brass", 0.2, at, { rate: 1.5 });
  const o = open(at.delay);
  if (!o) return;
  for (const [freq, level, dur] of [[2093, 0.12, 1.8], [2101, 0.07, 1.6], [5650, 0.04, 0.7], [10400, 0.015, 0.25]]) tone(o, 0, [freq], level * at.gain, dur, { attack: 0.002 });
}

/** Wheel on flint, and the gas catches. */
function lighter(at: SoundSpot): void {
  sound("pebble", 0.5, at, { rate: 1.7 });
  const o = open();
  if (!o) return;
  hiss(o, 0, 5200, 0.16 * at.gain, 0.07, { q: 1.2 });
  hiss(o, 0.06, 700, 0.07 * at.gain, 0.5, { q: 0.7, attack: 0.05, hold: 0.25 });
}

/** A long breath out. */
export function breathe(at: SoundSpot): void {
  const o = open();
  if (o) hiss(o, 0, 1500, 0.045 * at.gain, 1, { q: 0.7, to: 800, attack: 0.18, hold: 0.25 });
}

function beat({ who, what }: GameEvents["gesture:beat"]): void {
  const p = what === "clap" || what === "slap" || what === "cap" || what === "rattle" ? who.hand.pos : who.mouth;
  const at = heardAt(p.x, p.y, p.z);
  if (what === "clap") clap(at);
  else if (what === "slap") sound("body", 0.35, at, { rate: 1.9 });
  else if (what === "gulp") gulp(at);
  else if (what === "cap") popCap(at);
  else if (what === "rattle") {
    sound("plastic", 0.25, at, { rate: 1.1 });
    sound("splash", 0.06, at, { rate: 1.8 });
  }
  else lighter(at);
}

/** Two fingers in the mouth: up, and a long fall. */
function whistle(gain: number): void {
  const o = open();
  if (!o) return;
  tone(o, 0, [1500, 2900, 3000], 0.1 * gain, 0.17, { attack: 0.02, hold: 0.1 });
  tone(o, 0.2, [1900, 3100, 3000, 1500], 0.12 * gain, 0.36, { attack: 0.02, hold: 0.22 });
  hiss(o, 0, 3000, 0.03 * gain, 0.55, { q: 2, attack: 0.03, hold: 0.4 });
}

/** Someone big just took position. */
function bouncerSteps(): void {
  for (const delay of [0.5, 0.92]) {
    sound("step", 0.8, { delay, pan: 0, gain: 1 }, { rate: 0.8 });
    sound("wood", 0.35, { delay, pan: 0, gain: 1 }, { rate: 0.6 });
  }
}

/** Caught by the bouncer. */
function blockedThud(at: SoundSpot): void {
  sound("body", 1, at, { rate: 0.8 });
  sound("pillow", 0.6, at, { rate: 0.8 });
}

// ---------------------------------------------------------------- wiring

const FLIES = new Set(["butter", "tv", "chicken", "gum", "beer", "soap", "magnet", "smoke", "towel"]);

function used({ use, outcome, by: who }: GameEvents["item:used"]): void {
  if (outcome.blocked && !FLIES.has(use.item) && use.item !== "spit") return;
  const by = who.pos;
  const at = heardAt(by.x, 1.4, by.z);
  if (use.item === "spit") sound("spit", 0.4, at);
  else if (use.item === "bouncer") whistle(at.gain);
  else if (FLIES.has(use.item)) sound("whoosh", 0.4, at, { rate: use.item === "tv" ? 0.6 : 0.95 });
}

function impact({ use, outcome, by: who }: GameEvents["item:impact"]): void {
  const at = heardAt(outcome.pos.x, TABLE_H, TABLE_Z + outcome.pos.z);
  if (outcome.blocked) return blockedThud(at);
  switch (use.item) {
    case "tv":
      return; // tvCrash() plays with the smash itself, see scene/items/fx.ts
    case "chicken":
      return chicken(at);
    case "spit":
      return splat(at, 0.1);
    case "gum":
      return sound("plop", 0.35, at, { rate: 0.8 });
    case "beer":
      return pour(at);
    case "soap":
      sound("squirt", 0.3, at);
      return splat(at, 0.4);
    case "magnet":
      sound("metal", 0.7, at, { rate: 0.6 });
      return sound("carpet", 0.8, at);
    case "smoke":
      return smokeBomb(at);
    case "airhorn":
      return airHorn();
    case "flash": {
      const by = who.pos;
      return shutter(heardAt(by.x, 1.5, by.z));
    }
    case "blackout":
      return powerDown();
    case "butter":
      return butter();
    case "towel":
      return wipe(at);
    case "bouncer":
      return bouncerSteps();
  }
}

let wired = false;
export function wireItemSfx(): () => void {
  if (wired) return () => {};
  wired = true;
  const offs = [bus.on("item:used", used), bus.on("item:impact", impact), bus.on("cue:chalk", chalkRub), bus.on("gesture:beat", beat)];
  return () => {
    offs.forEach((f) => f());
    wired = false;
  };
}
