// Offline synthesis of pool impacts: pure math in, Float32Array out (no Web Audio here).
//
// A ball click is "acceleration noise": the balls are far too stiff to ring audibly, so what
// you hear is the air pushed by two spheres that change speed in a fraction of a millisecond
// (Koss & Alfredson 1973). Contact time comes from Hertz theory, so hard hits are shorter
// and brighter, not only louder.

import { BALL_R } from "../core/constants";

const AIR_C = 343;
const OVERSAMPLE = 4;
/** Hertz contact time of two phenolic balls meeting at 1 m/s (s). Scales with speed^(-1/5). */
const CONTACT_1MS = 0.00039;

export type Rng = () => number;
type Mode = readonly [freq: number, decay: number, amp: number];

/** Force pulse of an elastic contact, from 0 to 1 and back over `dur` seconds. */
function contactPulse(t: number, dur: number): number {
  return t <= 0 || t >= dur ? 0 : Math.sin((Math.PI * t) / dur) ** 1.5;
}

/** Far-field pressure of a ball-sized sphere that gets the contact pulse, at rate `sr`. */
function spherePulse(sr: number, dur: number, len: number): Float32Array {
  const hi = sr * OVERSAMPLE;
  const pulse = Array.from({ length: Math.ceil(dur * hi) }, (_, i) => contactPulse(i / hi, dur));
  // The sphere's response dies out in about a dozen radii of sound travel.
  const ir = Array.from({ length: Math.ceil(((12 * BALL_R) / AIR_C) * hi) }, (_, i) => {
    const x = ((i / hi) * AIR_C) / BALL_R;
    return Math.exp(-x) * (Math.cos(x) - Math.sin(x));
  });
  const out = new Float32Array(len);
  for (let i = 0; i < pulse.length; i++) {
    for (let j = 0; j < ir.length; j++) {
      const k = Math.floor((i + j) / OVERSAMPLE);
      if (k < len) out[k] += pulse[i] * ir[j];
    }
  }
  return out;
}

function addDelayed(out: Float32Array, src: Float32Array, delay: number, gain: number): void {
  const whole = Math.floor(delay);
  const frac = delay - whole;
  for (let i = 0; i < src.length && i + whole + 1 < out.length; i++) {
    out[i + whole] += src[i] * gain * (1 - frac);
    out[i + whole + 1] += src[i] * gain * frac;
  }
}

/** Damped resonances of the table or cue, starting at `t0` seconds. */
function addModes(out: Float32Array, sr: number, t0: number, gain: number, modes: readonly Mode[], rng: Rng): void {
  const from = Math.floor(t0 * sr);
  for (const [freq, decay, amp] of modes) {
    const w = 2 * Math.PI * freq * (1 + (rng() - 0.5) * 0.08);
    const a = amp * gain * (0.85 + rng() * 0.3);
    // Two-pole resonator: the same as a * sin(w t) * exp(-t / decay), without the trig.
    const r = Math.exp(-1 / (decay * sr));
    const k = 2 * r * Math.cos(w / sr);
    let y1 = 0;
    let y2 = (-a * Math.sin(w / sr)) / r;
    const end = Math.min(out.length, from + Math.floor(decay * 8 * sr));
    for (let i = from; i < end; i++) {
      out[i] += y1;
      const y = k * y1 - r * r * y2;
      y2 = y1;
      y1 = y;
    }
  }
}

/** Low-passed noise with an exponential decay: cloth, leather and rubber contact. */
function addScuff(out: Float32Array, sr: number, t0: number, gain: number, cutoff: number, decay: number, rng: Rng): void {
  const from = Math.floor(t0 * sr);
  const k = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
  let a = 0;
  let b = 0;
  for (let i = from; i < out.length; i++) {
    const t = (i - from) / sr;
    if (t > decay * 8) break;
    a += k * (rng() * 2 - 1 - a);
    b += k * (a - b);
    out[i] += (b * gain * Math.min(1, t / 0.0008) * Math.exp(-t / decay)) / Math.sqrt(k);
  }
}

/** Scale to a peak of 1 and fade the last few milliseconds to silence. */
function finish(out: Float32Array, sr: number): Float32Array {
  let peak = 1e-9;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const fade = Math.min(out.length, Math.floor(sr * 0.004));
  for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, (out.length - 1 - i) / fade) / peak;
  return out;
}

/** Two balls meeting at `speed` m/s. */
export function renderClick(sr: number, speed: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.08));
  const dur = CONTACT_1MS * Math.max(speed, 0.05) ** -0.2 * (0.95 + rng() * 0.1);
  const p = spherePulse(sr, dur, Math.floor(sr * 0.004));
  // The balls accelerate in opposite directions, one slightly farther from the ear.
  const gap = ((2 * BALL_R) / AIR_C) * sr;
  const far = gap * (0.55 + rng() * 0.4);
  addDelayed(out, p, 0, 1);
  addDelayed(out, p, far, -0.8);
  // Bounce off the slate, softened by the cloth.
  addDelayed(out, p, gap * 1.1, 0.35);
  addDelayed(out, p, gap * 1.1 + far, -0.28);
  finish(out, sr);
  // A little table under the click gives it weight.
  addModes(out, sr, 0, 0.055, [[1240, 0.004, 1], [690, 0.007, 0.8], [265, 0.013, 0.7]], rng);
  return finish(out, sr);
}

/** Leather tip on the cue ball, with the short woody knock of the shaft. `power` is 0..1. */
export function renderStrike(sr: number, power: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.14));
  // Tip contact lasts 1 to 2 ms: several times longer, so much duller, than ball on ball.
  addDelayed(out, spherePulse(sr, 0.0019 - 0.0009 * power, Math.floor(sr * 0.006)), 0, 1);
  finish(out, sr);
  addModes(out, sr, 0, 0.5, [[430, 0.011, 1], [960, 0.007, 0.75], [1720, 0.004, 0.4 + power * 0.4], [2650, 0.0025, power * 0.4]], rng);
  addScuff(out, sr, 0, 0.12 + power * 0.1, 2600, 0.004, rng);
  return finish(out, sr);
}

/** Rubber nose and the wooden rail behind it. `hard` is 0..1. */
export function renderCushion(sr: number, hard: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.3));
  addModes(out, sr, 0, 1, [[92, 0.035, 0.9], [168, 0.026, 1], [305, 0.014, 0.35 + hard * 0.3], [540, 0.007, 0.1 + hard * 0.25]], rng);
  addScuff(out, sr, 0, 0.35, 350 + hard * 700, 0.012, rng);
  return finish(out, sr);
}

/** Ball drops into the pocket: leather thump, a couple of knocks, then it rolls away. */
export function renderPocket(sr: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.9));
  const thump: readonly Mode[] = [[105, 0.04, 1], [190, 0.028, 0.8], [410, 0.012, 0.4], [860, 0.005, 0.2]];
  const knock: readonly Mode[] = [[235, 0.018, 0.8], [520, 0.01, 0.7], [1150, 0.005, 0.35]];
  addModes(out, sr, 0, 1, thump, rng);
  addScuff(out, sr, 0, 0.5, 900, 0.014, rng);
  let t = 0.085 + rng() * 0.03;
  for (const level of [0.5, 0.26, 0.14]) {
    addModes(out, sr, t, level, knock, rng);
    addScuff(out, sr, t, level * 0.3, 1600, 0.006, rng);
    t += 0.05 + rng() * 0.05;
  }
  addScuff(out, sr, 0.16, 0.1, 380, 0.16, rng);
  return finish(out, sr);
}

/** The table itself taking a hard break: slate and frame, felt more than heard. */
export function renderRackThump(sr: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.45));
  addModes(out, sr, 0, 1, [[68, 0.06, 0.9], [124, 0.045, 1], [212, 0.025, 0.6], [390, 0.012, 0.35]], rng);
  addScuff(out, sr, 0, 0.4, 700, 0.02, rng);
  return finish(out, sr);
}

/** One channel of a pool-hall impulse response (about 0.6 s, highs die first), unit energy. */
export function renderRoom(sr: number, rng: Rng): Float32Array {
  const out = new Float32Array(Math.floor(sr * 0.6));
  for (let i = 0; i < 9; i++) {
    const t = 0.004 + 0.034 * ((i + rng()) / 9);
    out[Math.floor(t * sr)] += (rng() < 0.5 ? -1 : 1) * 0.5 * Math.exp(-t / 0.03);
  }
  let low = 0;
  for (let i = Math.floor(0.008 * sr); i < out.length; i++) {
    const t = i / sr;
    const cutoff = 900 + 6500 * Math.exp(-t / 0.09);
    low += (1 - Math.exp((-2 * Math.PI * cutoff) / sr)) * (rng() * 2 - 1 - low);
    out[i] += low * 0.11 * Math.min(1, (t - 0.008) / 0.02) * Math.exp(-t / 0.087);
  }
  let energy = 0;
  for (const v of out) energy += v * v;
  const k = 1 / Math.sqrt(energy);
  for (let i = 0; i < out.length; i++) out[i] *= k * Math.min(1, ((out.length - i) / sr) / 0.02);
  return out;
}
