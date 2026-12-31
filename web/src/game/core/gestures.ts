// What the hands, head and torso do when someone uses an item. One timeline per move, shared by
// your own body (seen through your eyes) and everyone else's, so what leaves the hand leaves it
// at the same moment for both.
//
// Points are meters from the eyes: [right, up, forward]. `along` is where the fingers point and
// `side` where the index-finger side of the hand faces, in the same axes. A held item stands
// upright along `side`.

import type { SabotageId } from "@/lib/economy";
import type { AvatarRuntime } from "./runtime";

export type GestureKind = "throw" | "toss" | "sling" | "squeeze" | "spit" | "heave" | "raise" | "snap" | "grab";
export type V3 = readonly [number, number, number];

export type HandKey = { t: number; p: V3; along: V3; side: V3; /** 0 open hand, 1 fist */ curl: number };
/** Torso twist to the left, torso bend forward, head pitch down (radians), and lunge forward (meters). */
export type BodyKey = { t: number; twist: number; bend: number; nod: number; lunge: number };

export type GestureDef = {
  /** Seconds until the item leaves the hand (or mouth), or goes off. */
  release: number;
  /** Seconds until the arm is back down. */
  end: number;
  /** End of the wind-up: a charged throw waits here. */
  cocked: number;
  /** The arm takes over from the idle pose here (later than 0 for the spit's mouth wipe). */
  from: number;
  /** The item is still in the hand after `release` (horn, mug, bottle). */
  keeps: boolean;
  hand: HandKey[];
  body: BodyKey[];
};

/** Right hand holding something at the ready. */
export const HOLD: HandKey = { t: 0, p: [0.18, -0.175, 0.42], along: [-0.25, 0.12, 0.96], side: [0.05, 0.99, -0.12], curl: 0.75 };
/** Right hand under the edge of the TV; the left mirrors it. */
export const HOLD_BOTH: HandKey = { t: 0, p: [0.235, -0.43, 0.4], along: [-0.1, 0.12, 0.98], side: [0.1, 0.95, -0.1], curl: 0.35 };

const at = (t: number, k: Omit<HandKey, "t">): HandKey => ({ ...k, t });
const key = (t: number, p: V3, along: V3, side: V3, curl: number): HandKey => ({ t, p, along, side, curl });
const body = (t: number, twist: number, bend: number, nod: number, lunge: number): BodyKey => ({ t, twist, bend, nod, lunge });

export const GESTURES: Record<GestureKind, GestureDef> = {
  // Overarm: back behind the ear, whip past the head, follow through across the body.
  throw: {
    release: 0.37, end: 0.92, cocked: 0.26, from: 0, keeps: false,
    hand: [
      at(0, HOLD),
      key(0.14, [0.31, -0.03, 0.2], [0.1, 0.85, 0.3], [-0.6, 0.2, -0.5], 0.85),
      key(0.26, [0.35, 0.09, -0.1], [0.1, 0.6, -0.8], [-0.95, 0.1, 0], 0.9),
      key(0.32, [0.27, 0.13, 0.2], [0, 0.98, 0.1], [-1, 0, 0], 0.85),
      key(0.37, [0.17, 0.04, 0.45], [-0.05, 0.6, 0.8], [-1, 0, 0.1], 0.35),
      key(0.46, [0.04, -0.2, 0.48], [-0.2, -0.45, 0.87], [-0.95, 0.1, -0.1], 0.1),
      key(0.6, [-0.12, -0.42, 0.34], [-0.45, -0.85, 0.3], [-0.8, 0.45, 0.1], 0.2),
      key(0.92, [0.1, -0.62, 0.24], [-0.1, -0.95, 0.3], [-0.2, 0.3, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.26, -0.42, -0.1, -0.03, -0.03), body(0.39, 0.3, 0.16, 0.05, 0.05), body(0.55, 0.34, 0.2, 0.04, 0.04), body(0.92, 0, 0, 0, 0)],
  },
  // Underhand: swing back past the hip, let go on the way up, open palm.
  toss: {
    release: 0.35, end: 0.88, cocked: 0.2, from: 0, keeps: false,
    hand: [
      at(0, HOLD),
      key(0.2, [0.27, -0.52, 0.02], [0.05, -0.85, -0.45], [0.75, 0.1, -0.4], 0.8),
      key(0.35, [0.14, -0.22, 0.46], [-0.05, 0.2, 0.97], [0.95, 0.25, 0], 0.4),
      key(0.48, [0.1, -0.03, 0.48], [0, 0.72, 0.68], [0.95, 0.1, -0.1], 0.05),
      key(0.62, [0.12, -0.08, 0.45], [0, 0.6, 0.78], [0.9, 0.3, -0.1], 0.1),
      key(0.88, [0.18, -0.6, 0.22], [0, -0.95, 0.3], [0, 0.3, 0.95], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.2, -0.18, 0.12, 0.03, -0.02), body(0.37, 0.12, 0.06, -0.02, 0.03), body(0.88, 0, 0, 0, 0)],
  },
  // Backhand-to-front swing that empties a mug.
  sling: {
    release: 0.36, end: 1, cocked: 0.22, from: 0, keeps: true,
    hand: [
      at(0, HOLD),
      key(0.22, [0.38, -0.24, 0.17], [0.3, 0.1, 0.95], [0.3, 0.9, -0.3], 0.95),
      key(0.36, [0.14, -0.13, 0.47], [-0.93, 0.1, 0.2], [0.1, 0.35, 0.93], 0.95),
      key(0.48, [-0.02, -0.17, 0.46], [-0.85, -0.2, -0.3], [-0.35, -0.35, 0.87], 0.95),
      key(0.68, [0.12, -0.25, 0.4], [-0.5, 0.1, 0.8], [0.1, 0.95, 0.1], 0.95),
      key(1, [0.24, -0.62, 0.26], [0, -0.3, 0.95], [0, 0.95, 0.3], 0.95),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.22, -0.34, 0, 0, -0.02), body(0.38, 0.22, 0.12, 0.04, 0.05), body(0.6, 0.12, 0.05, 0, 0.02), body(1, 0, 0, 0, 0)],
  },
  // Tip the bottle at the table and squeeze twice.
  squeeze: {
    release: 0.3, end: 0.98, cocked: 0.2, from: 0, keeps: true,
    hand: [
      at(0, HOLD),
      key(0.2, [0.13, -0.12, 0.42], [-0.97, 0.1, 0.1], [0, 0.1, 0.99], 0.6),
      key(0.3, [0.12, -0.14, 0.47], [-0.97, 0.05, 0.1], [-0.05, -0.3, 0.95], 1),
      key(0.4, [0.12, -0.12, 0.44], [-0.97, 0.05, 0.1], [-0.05, -0.2, 0.98], 0.6),
      key(0.5, [0.12, -0.14, 0.47], [-0.97, 0.05, 0.1], [-0.05, -0.3, 0.95], 1),
      key(0.68, [0.17, -0.2, 0.42], [-0.4, 0.1, 0.9], [0, 0.95, 0.2], 0.75),
      key(0.98, [0.24, -0.62, 0.26], [0, -0.3, 0.95], [0, 0.95, 0.3], 0.75),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.3, 0.08, 0.1, 0.05, 0.03), body(0.5, 0.08, 0.1, 0.05, 0.03), body(0.98, 0, 0, 0, 0)],
  },
  // Head back for the breath, snap forward on the "ptoo", then the back of the hand across the mouth.
  spit: {
    release: 0.44, end: 1.42, cocked: 0.34, from: 0.6, keeps: false,
    hand: [
      key(0.6, [0.24, -0.5, 0.24], [-0.4, 0.4, 0.8], [0.1, 0.8, -0.4], 0.4),
      key(0.84, [-0.03, -0.125, 0.2], [-0.95, 0.25, 0.1], [0.2, 0.95, 0.15], 0.55),
      key(1.06, [0.17, -0.135, 0.21], [-0.9, 0.3, 0.3], [0.25, 0.93, 0.1], 0.55),
      key(1.42, [0.26, -0.62, 0.2], [0, -0.9, 0.4], [0, 0.4, 0.9], 0.3),
    ],
    body: [
      body(0, 0, 0, 0, 0), body(0.26, 0, -0.1, -0.2, -0.045), body(0.36, 0, -0.12, -0.23, -0.055), body(0.44, 0, 0.16, 0.1, 0.075),
      body(0.52, 0, 0.17, 0.12, 0.08), body(0.74, 0, 0.03, 0.02, 0.01), body(1.42, 0, 0, 0, 0),
    ],
  },
  // Two-handed chest pass. The left hand mirrors the right.
  heave: {
    release: 0.32, end: 0.78, cocked: 0.18, from: 0, keeps: false,
    hand: [
      at(0, HOLD_BOTH),
      key(0.18, [0.235, -0.4, 0.27], [-0.1, 0.4, 0.9], [0.1, 0.9, -0.4], 0.35),
      key(0.32, [0.215, -0.17, 0.5], [-0.1, 0.55, 0.83], [0.1, 0.83, -0.55], 0.2),
      key(0.42, [0.19, -0.13, 0.52], [-0.1, 0.35, 0.93], [0.3, 0.9, -0.35], 0.05),
      key(0.78, [0.22, -0.62, 0.24], [0, -0.9, 0.4], [0, 0.4, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.18, 0, -0.12, -0.05, -0.05), body(0.34, 0, 0.2, 0.05, 0.08), body(0.78, 0, 0, 0, 0)],
  },
  // Up at arm's length, thumb on the button, and hold it there.
  raise: {
    release: 0.28, end: 1.2, cocked: 0.24, from: 0, keeps: true,
    hand: [
      key(0, [0.24, -0.5, 0.26], [0, -0.1, 0.99], [0, 0.99, 0.1], 0.9),
      key(0.24, [0.14, -0.115, 0.46], [-0.3, 0.05, 0.95], [0, 0.99, -0.05], 0.8),
      key(0.3, [0.14, -0.105, 0.44], [-0.3, 0.1, 0.95], [0, 0.98, -0.12], 1),
      key(0.88, [0.14, -0.115, 0.45], [-0.3, 0.05, 0.95], [0, 0.99, -0.05], 1),
      key(1.2, [0.26, -0.62, 0.24], [0, -0.4, 0.9], [0, 0.9, 0.4], 0.8),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.24, 0.1, -0.03, 0, 0), body(0.32, 0.1, 0.03, 0.02, 0.02), body(0.88, 0.1, 0, 0, 0), body(1.2, 0, 0, 0, 0)],
  },
  // Fingers up, snap.
  snap: {
    release: 0.32, end: 0.85, cocked: 0.26, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [0, 0.2, 0.98], [-0.2, 0.95, 0], 0.4),
      key(0.26, [0.18, -0.13, 0.44], [-0.1, 0.92, 0.38], [-0.7, 0.2, -0.65], 0.45),
      key(0.32, [0.17, -0.16, 0.46], [-0.1, 0.8, 0.6], [-0.75, 0.2, -0.6], 1),
      key(0.52, [0.18, -0.15, 0.45], [-0.1, 0.85, 0.5], [-0.75, 0.2, -0.6], 0.9),
      key(0.85, [0.26, -0.62, 0.24], [0, -0.9, 0.4], [0, 0.4, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.85, 0, 0, 0, 0)],
  },
  // Reach out to `Gesture.at`; the middle key's position is replaced by it.
  grab: {
    release: 0.17, end: 0.46, cocked: 0.17, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.45, 0.26], [0, 0.1, 0.99], [-0.6, 0.8, 0], 0.15),
      key(0.17, [0.1, -0.2, 0.5], [-0.05, 0, 1], [-0.5, 0.85, 0], 0.1),
      key(0.23, [0.1, -0.2, 0.5], [-0.05, 0, 1], [-0.4, 0.9, 0], 0.75),
      at(0.46, HOLD),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.18, 0.12, 0.12, 0.02, 0.03), body(0.46, 0, 0, 0, 0)],
  },
};

export const ITEM_GESTURE: Record<SabotageId, GestureKind> = {
  tv: "heave",
  chicken: "throw",
  smoke: "throw",
  towel: "throw",
  gum: "toss",
  magnet: "toss",
  beer: "sling",
  soap: "squeeze",
  spit: "spit",
  airhorn: "raise",
  flash: "raise",
  blackout: "snap",
  butter: "snap",
  bouncer: "snap",
};

export type Gesture = {
  kind: GestureKind;
  /** What is in the hand, if it's one of the items. */
  item: SabotageId | null;
  t: number;
  released: boolean;
  onRelease: (() => void) | null;
  /** World position to reach for ("grab"). */
  at: { x: number; y: number; z: number } | null;
};

function fire(g: Gesture): void {
  if (g.released) return;
  g.released = true;
  g.onRelease?.();
}

/** Starts a move. One that is cut short still lets go of what it held, so nothing waits forever. */
export function startGesture(who: AvatarRuntime, kind: GestureKind, opts: Partial<Pick<Gesture, "item" | "t" | "onRelease" | "at">> = {}): void {
  const old = who.gesture;
  who.gesture = { kind, item: null, t: 0, released: false, onRelease: null, at: null, ...opts };
  if (old) fire(old);
}

export function advanceGesture(who: AvatarRuntime, dt: number): void {
  const g = who.gesture;
  if (!g) return;
  g.t += dt;
  const def = GESTURES[g.kind];
  if (g.t >= def.release) fire(g);
  if (g.t >= def.end && who.gesture === g) who.gesture = null;
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** The keys around `t` and how far between them, 0..1. */
export function between<K extends { t: number }>(keys: K[], t: number, ease = true): [K, K, number] {
  if (t <= keys[0].t) return [keys[0], keys[0], 0];
  let i = 1;
  while (i < keys.length - 1 && keys[i].t < t) i++;
  const [a, b] = [keys[i - 1], keys[i]];
  const k = Math.min(1, (t - a.t) / (b.t - a.t));
  return [a, b, ease ? smooth(k) : k];
}

const NONE: BodyKey = { t: 0, twist: 0, bend: 0, nod: 0, lunge: 0 };
const out: BodyKey = { ...NONE };

/** How the torso and head move right now. The result is reused by the next call. */
export function bodyMotion(who: AvatarRuntime): BodyKey {
  const g = who.gesture;
  const wind = who.charge;
  if (!g && wind <= 0) return Object.assign(out, NONE);
  const def = GESTURES[g?.kind ?? (who.both ? "heave" : "throw")];
  const [a, b, k] = between(def.body, g ? g.t : wind * def.cocked);
  out.twist = a.twist + (b.twist - a.twist) * k;
  out.bend = a.bend + (b.bend - a.bend) * k;
  out.nod = a.nod + (b.nod - a.nod) * k;
  out.lunge = a.lunge + (b.lunge - a.lunge) * k;
  return out;
}
