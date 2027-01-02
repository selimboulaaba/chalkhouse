// What it sounds like when a thing hits another: the thing itself, and what it lands on.
// A bottle on the floor is glass plus floorboards; the same bottle on the sofa is hardly glass
// at all, because something soft doesn't let it ring.

import type { SoundSpot } from "../core/events";
import type { PropKind } from "../scene/room/layout";
import { getAudioOut } from "./audio";
import { playTake, type Voice } from "./sampler";

type Layer = { voice: Voice; gain: number; rate?: number };

type Surface = Layer & {
  /** 1 lets things ring, 0 swallows everything but a thud. */
  hard: number;
};

const SURFACES = {
  boards: { voice: "wood", gain: 1, rate: 0.8, hard: 1 },
  carpet: { voice: "carpet", gain: 1, hard: 0.3 },
  wall: { voice: "wall", gain: 1, rate: 0.9, hard: 0.85 },
  wood: { voice: "wood", gain: 0.9, rate: 1.15, hard: 0.95 },
  /** Cloth over slate: no give, but no ring either. */
  cloth: { voice: "carpet", gain: 1.1, rate: 1.4, hard: 0.5 },
  rail: { voice: "rubber", gain: 0.6, rate: 0.7, hard: 0.35 },
  soft: { voice: "pillow", gain: 0.9, hard: 0.08 },
  metal: { voice: "metal", gain: 0.5, hard: 1 },
  bin: { voice: "bin", gain: 0.8, hard: 0.9 },
  pot: { voice: "pot", gain: 0.7, rate: 0.8, hard: 0.9 },
  body: { voice: "body", gain: 1.1, hard: 0.2 },
  ball: { voice: "ball", gain: 0.7, hard: 1 },
  glass: { voice: "clink", gain: 0.7, hard: 1 },
  plastic: { voice: "plastic", gain: 0.5, hard: 0.8 },
  dartboard: { voice: "board", gain: 0.7, hard: 0.5 },
} satisfies Record<string, Surface>;

export type SurfaceName = keyof typeof SURFACES;
export const isSurface = (name: string): name is SurfaceName => Object.hasOwn(SURFACES, name);

type Thing = {
  layers: Layer[];
  /** How much of the surface you hear: a cue makes the floor speak, a paper ball doesn't. */
  weight: number;
  /** What it is to something that hits it. */
  as: SurfaceName;
};

const THINGS: Record<PropKind, Thing> = {
  bottle: { layers: [{ voice: "bottle", gain: 0.9 }, { voice: "clink", gain: 0.28, rate: 0.85 }], weight: 0.4, as: "glass" },
  paper: { layers: [{ voice: "paper", gain: 0.45 }], weight: 0.02, as: "soft" },
  rubber: { layers: [{ voice: "rubber", gain: 1, rate: 0.85 }], weight: 0.25, as: "rail" },
  chalk: { layers: [{ voice: "pebble", gain: 0.45 }], weight: 0.05, as: "wall" },
  cushion: { layers: [{ voice: "pillow", gain: 0.9 }], weight: 0.12, as: "soft" },
  tv: { layers: [{ voice: "crate", gain: 1, rate: 0.75 }, { voice: "plastic", gain: 0.5, rate: 0.7 }], weight: 1, as: "plastic" },
  dart: { layers: [{ voice: "brass", gain: 0.3, rate: 0.8 }], weight: 0.08, as: "metal" },
  coaster: { layers: [{ voice: "book", gain: 0.35, rate: 1.6 }], weight: 0.05, as: "wood" },
  magazine: { layers: [{ voice: "book", gain: 0.8, rate: 0.9 }, { voice: "paper", gain: 0.25 }], weight: 0.15, as: "soft" },
  tape: { layers: [{ voice: "plastic", gain: 0.8 }], weight: 0.2, as: "plastic" },
  cue: { layers: [{ voice: "stick", gain: 0.6, rate: 0.5 }], weight: 0.45, as: "wood" },
  die: { layers: [{ voice: "plastic", gain: 0.5, rate: 1.7 }, { voice: "pebble", gain: 0.4 }], weight: 0.1, as: "plastic" },
  eightball: { layers: [{ voice: "plastic", gain: 0.7, rate: 0.8 }, { voice: "ball", gain: 0.3, rate: 0.7 }], weight: 0.35, as: "plastic" },
  can: { layers: [{ voice: "metal", gain: 0.6, rate: 1.5 }, { voice: "brass", gain: 0.15, rate: 0.7 }], weight: 0.08, as: "metal" },
};

/** Speed (m/s) at which a hit is as loud as it gets. */
const FULL = 8;
const CENTER: SoundSpot = { delay: 0, pan: 0, gain: 1 };

/** The room's sound channel, or null while the browser doesn't allow sound yet (no click so far). */
export function soundOut(): { ctx: AudioContext; dest: AudioNode } | null {
  if (typeof navigator !== "undefined" && "userActivation" in navigator && !navigator.userActivation.hasBeenActive) return null;
  const o = getAudioOut();
  return o && { ctx: o.ctx, dest: o.sfx };
}

/** One recorded sound, heard from `at`. */
export function sound(voice: Voice, gain: number, at: SoundSpot = CENTER, { rate, cutoff }: { rate?: number; cutoff?: number } = {}): void {
  const o = soundOut();
  if (o) playTake(o.ctx, o.dest, voice, { when: o.ctx.currentTime + at.delay, gain: gain * at.gain, pan: at.pan, rate, cutoff });
}

/** What a prop is to something that hits it. */
export const surfaceOfProp = (kind: PropKind): SurfaceName => THINGS[kind].as;

/** `kind` hits `surface` at `speed` m/s. */
export function impactSound(kind: PropKind, surface: SurfaceName, speed: number, at: SoundSpot): void {
  const o = soundOut();
  if (o) renderImpact(o.ctx, o.dest, kind, surface, speed, { ...at, delay: o.ctx.currentTime + at.delay });
}

/** The same into any context; `at.delay` is context time. */
export function renderImpact(ctx: BaseAudioContext, dest: AudioNode, kind: PropKind, surface: SurfaceName, speed: number, at: SoundSpot): void {
  const k = Math.min(1, speed / FULL);
  const level = k ** 0.9 * at.gain;
  const thing = THINGS[kind];
  const s: Surface = SURFACES[surface];
  // Slow hits last longer, which leaves out the highs; soft surfaces do the same.
  const bright = 1200 + 17000 * Math.sqrt(k);
  const cutoff = 250 + bright * s.hard ** 1.5;
  for (const l of thing.layers)
    playTake(ctx, dest, l.voice, { when: at.delay, pan: at.pan, rate: l.rate, cutoff, gain: l.gain * level * (0.3 + 0.7 * s.hard) });
  // Heavy things work the surface harder and lower.
  const rate = (s.rate ?? 1) * (1.15 - 0.3 * thing.weight);
  playTake(ctx, dest, s.voice, { when: at.delay, pan: at.pan, rate, cutoff: bright, gain: s.gain * level * Math.sqrt(thing.weight) });
}
