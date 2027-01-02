// What the hands, head and torso do when someone uses an item. One timeline per move, shared by
// your own body (seen through your eyes) and everyone else's, so what leaves the hand leaves it
// at the same moment for both.
//
// Points are meters from the eyes: [right, up, forward]. `along` is where the fingers point and
// `side` where the index-finger side of the hand faces, in the same axes. A held item stands
// upright along `side`.

import type { SabotageId } from "@/lib/economy";
import type { PropKind } from "../scene/room/layout";
import { bus } from "./events";
import type { AvatarRuntime } from "./runtime";

export type GestureKind = "throw" | "toss" | "sling" | "squeeze" | "spit" | "heave" | "raise" | "click" | "whistle" | "grab" | "lift" | "draw" | "stow" | "dart" | "spear" | "flick" | "chalk" | "shake" | EmoteKind;
/** Just for show: gestures, a drink and a smoke (emotes.ts). */
export type EmoteKind = "drink" | "finger" | "light" | "discard" | "clap" | "throat" | "beckon" | "thumbsUp" | "facepalm";
/** Moments in a move that are heard or seen. */
export type Beat = "cap" | "gulp" | "lighter" | "clap" | "slap" | "rattle";
export type V3 = readonly [number, number, number];

/** Thumb, index, middle, ring, little: 0 relaxed, 1 bent into a fist, a bit below 0 straight. The thumb goes on from there: -1 sticks out, 2 lies across the fingers. */
export type Fingers = readonly [number, number, number, number, number];
export type HandKey = {
  t: number;
  p: V3;
  along: V3;
  side: V3;
  /** 0 open hand, 1 fist */
  curl: number;
  /** Each finger by itself, instead of `curl`. */
  fingers?: Fingers;
  /** `p` is measured from the mouth, wherever the head is. */
  mouth?: boolean;
  /** Replaces these when it's your own hand: where you can see it, or see past it. Measured from the eyes. */
  mine?: { p: V3; along?: V3; side?: V3 };
};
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
  beats?: { t: number; what: Beat }[];
};

/** Right hand holding something at the ready. */
export const HOLD: HandKey = { t: 0, p: [0.18, -0.175, 0.42], along: [-0.25, 0.12, 0.96], side: [0.05, 0.99, -0.12], curl: 0.75 };
/** Right hand under the edge of the TV; the left mirrors it. */
export const HOLD_BOTH: HandKey = { t: 0, p: [0.235, -0.43, 0.4], along: [-0.1, 0.12, 0.98], side: [0.1, 0.95, -0.1], curl: 0.35 };

/** At the back pocket. Items come from here and go back here. */
const POCKET = { p: [0.2, -0.72, -0.1], along: [-0.25, -0.9, -0.35], side: [0.1, -0.3, 0.95] } as const;

const at = (t: number, k: Omit<HandKey, "t">): HandKey => ({ ...k, t });
const key = (t: number, p: V3, along: V3, side: V3, curl: number): HandKey => ({ t, p, along, side, curl });
const STRAIGHT = -0.12;
/** For the thumb only: sticking out to the side, or folded over the fingers. */
const OUT = -1;
const ACROSS = 2;
/** Fingers all the way in, tips on the palm. */
const FIST = 1.35;
/** Your own hand in a facepalm: flat along the top of what you see. */
const BROW = { p: [0.02, 0.062, 0.2], along: [-0.95, 0.3, 0], side: [0.3, 0.95, 0.1] } as const;
/** The same with some fingers doing their own thing. */
const posed = (k: HandKey, fingers: Fingers, rest: Pick<HandKey, "mouth" | "mine"> = {}): HandKey => ({ ...k, fingers, ...rest });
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
      at(1, { ...POCKET, curl: 0.95 }),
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
      at(0.98, { ...POCKET, curl: 0.75 }),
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
      at(0, { ...POCKET, curl: 0.9 }),
      key(0.24, [0.14, -0.115, 0.46], [-0.3, 0.05, 0.95], [0, 0.99, -0.05], 0.8),
      key(0.3, [0.14, -0.105, 0.44], [-0.3, 0.1, 0.95], [0, 0.98, -0.12], 1),
      key(0.88, [0.14, -0.115, 0.45], [-0.3, 0.05, 0.95], [0, 0.99, -0.05], 1),
      at(1.2, { ...POCKET, curl: 0.8 }),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.24, 0.1, -0.03, 0, 0), body(0.32, 0.1, 0.03, 0.02, 0.02), body(0.88, 0.1, 0, 0, 0), body(1.2, 0, 0, 0, 0)],
  },
  // The remote pointed up at the lamp, a push of the thumb, and back in the pocket.
  click: {
    release: 0.36, end: 1, cocked: 0.24, from: 0, keeps: true,
    hand: [
      at(0, { ...POCKET, curl: 0.8 }),
      key(0.26, [0.16, -0.11, 0.43], [-0.15, 0.5, 0.85], [-0.8, 0.5, -0.4], 0.7),
      key(0.36, [0.155, -0.095, 0.46], [-0.15, 0.42, 0.9], [-0.8, 0.5, -0.35], 0.8),
      key(0.62, [0.16, -0.11, 0.44], [-0.15, 0.5, 0.85], [-0.8, 0.5, -0.4], 0.7),
      at(1, { ...POCKET, curl: 0.8 }),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.3, 0.06, -0.04, -0.14, 0), body(0.62, 0.06, -0.04, -0.14, 0), body(1, 0, 0, 0, 0)],
  },
  // Two fingers in the mouth, a sharp whistle, and a wave at whoever should come over.
  whistle: {
    release: 0.34, end: 1.5, cocked: 0.3, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [-0.4, 0.4, 0.8], [0.1, 0.8, -0.4], 0.4),
      key(0.28, [0.06, -0.125, 0.185], [-0.62, 0.55, -0.45], [-0.45, 0.35, 0.8], 0.55),
      key(0.74, [0.06, -0.125, 0.185], [-0.62, 0.55, -0.45], [-0.45, 0.35, 0.8], 0.55),
      key(0.94, [0.24, -0.02, 0.4], [0.1, 0.97, 0.15], [-0.9, 0.1, 0.1], 0.1),
      key(1.06, [0.22, -0.06, 0.34], [-0.1, 0.85, -0.45], [-0.9, 0.1, 0.1], 0.5),
      key(1.18, [0.24, -0.02, 0.4], [0.1, 0.97, 0.15], [-0.9, 0.1, 0.1], 0.1),
      key(1.5, [0.26, -0.62, 0.2], [0, -0.9, 0.4], [0, 0.4, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.26, 0, -0.06, -0.05, 0), body(0.36, 0, 0.06, 0.06, 0.02), body(0.7, 0, 0.04, 0.03, 0), body(1, 0.12, 0, 0, 0), body(1.5, 0, 0, 0, 0)],
  },
  // Elbow up and still, and the forearm does the work.
  dart: {
    release: 0.3, end: 0.8, cocked: 0.2, from: 0, keeps: false,
    hand: [
      at(0, HOLD),
      key(0.2, [0.15, -0.045, 0.17], [-0.1, 0.9, -0.3], [-0.95, 0, 0], 0.62),
      key(0.3, [0.13, -0.035, 0.42], [-0.05, 0.7, 0.7], [-0.97, 0, 0], 0.4),
      key(0.42, [0.11, -0.13, 0.52], [-0.05, -0.1, 0.99], [-0.97, 0.1, 0], 0.05),
      key(0.56, [0.12, -0.17, 0.5], [-0.05, -0.2, 0.97], [-0.95, 0.2, 0], 0.15),
      key(0.8, [0.24, -0.62, 0.22], [0, -0.95, 0.3], [-0.2, 0.3, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.2, -0.1, 0, 0, 0), body(0.32, 0, 0.05, 0, 0.03), body(0.8, 0, 0, 0, 0)],
  },
  // A javelin: level beside the ear, then straight ahead.
  spear: {
    release: 0.38, end: 0.95, cocked: 0.27, from: 0, keeps: false,
    hand: [
      at(0, HOLD),
      key(0.14, [0.3, -0.08, 0.2], [-0.5, 0.75, 0.2], [0, 0.45, 0.9], 0.95),
      key(0.27, [0.33, 0.06, -0.05], [-0.7, 0.7, 0], [0, 0.12, 0.99], 0.95),
      key(0.38, [0.22, 0.05, 0.44], [-0.6, 0.8, 0.1], [0, 0.05, 0.99], 0.45),
      key(0.5, [0.06, -0.18, 0.48], [-0.3, -0.3, 0.9], [-0.9, 0.2, 0.1], 0.1),
      key(0.95, [0.22, -0.62, 0.24], [0, -0.95, 0.3], [-0.2, 0.3, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.27, -0.45, -0.1, 0, -0.04), body(0.4, 0.26, 0.14, 0.04, 0.06), body(0.58, 0.28, 0.16, 0.03, 0.04), body(0.95, 0, 0, 0, 0)],
  },
  // Backhand, like a frisbee: wound up across the chest, let go as the wrist snaps open.
  flick: {
    release: 0.34, end: 0.85, cocked: 0.22, from: 0, keeps: false,
    hand: [
      at(0, HOLD),
      key(0.22, [-0.14, -0.27, 0.27], [-0.95, 0, 0.05], [0, 0.99, 0.1], 0.5),
      key(0.34, [0.13, -0.19, 0.48], [-0.1, 0.02, 0.99], [0.05, 0.99, 0], 0.3),
      key(0.44, [0.32, -0.16, 0.42], [0.65, 0.05, 0.75], [0, 0.99, 0], 0.05),
      key(0.85, [0.26, -0.62, 0.22], [0, -0.9, 0.4], [0, 0.4, 0.9], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.22, 0.38, 0.06, 0, 0), body(0.36, -0.12, 0.05, 0, 0.04), body(0.85, 0, 0, 0, 0)],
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
  // The same with both hands. They wait for the cue to be on the back (CUE_SLING).
  lift: {
    release: 0.66, end: 1.04, cocked: 0.66, from: 0.3, keeps: false,
    hand: [
      key(0.3, [0.27, -0.5, 0.28], [-0.05, 0.1, 0.99], [-0.2, 0.9, 0], 0.15),
      key(0.66, [0.235, -0.45, 0.48], [-0.1, 0, 0.99], [0.1, 0.95, 0], 0.1),
      key(0.74, [0.235, -0.45, 0.48], [-0.1, 0, 0.99], [0.1, 0.95, 0], 0.35),
      at(1.04, HOLD_BOTH),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.3, 0, 0.05, 0, 0), body(0.68, 0, 0.26, 0.05, 0.05), body(1.04, 0, 0, 0, 0)],
  },
  // Out of the back pocket, and up where you can see it.
  draw: {
    release: 0.2, end: 0.5, cocked: 0.2, from: 0, keeps: true,
    hand: [at(0, { ...POCKET, p: [0.28, -0.6, 0.1], curl: 0.4 }), at(0.2, { ...POCKET, curl: 0.8 }), key(0.32, [0.28, -0.5, 0.2], [-0.1, -0.1, 0.95], [0.1, 0.8, 0.4], 0.8), at(0.5, HOLD)],
    body: [body(0, 0, 0, 0, 0), body(0.2, -0.12, 0, 0, 0), body(0.5, 0, 0, 0, 0)],
  },
  stow: {
    release: 0.26, end: 0.5, cocked: 0.26, from: 0, keeps: true,
    hand: [at(0, HOLD), key(0.13, [0.28, -0.5, 0.2], [-0.1, -0.1, 0.95], [0.1, 0.8, 0.4], 0.8), at(0.26, { ...POCKET, curl: 0.8 }), at(0.5, { ...POCKET, p: [0.28, -0.62, 0.05], curl: 0.3 })],
    body: [body(0, 0, 0, 0, 0), body(0.24, -0.12, 0, 0, 0), body(0.5, 0, 0, 0, 0)],
  },
  // Chalk on the cue tip, palm down, turning it back and forth. While `CueRuntime.reach` is up the
  // hand goes where the tip is, so only the directions of the middle keys count.
  chalk: {
    release: 1.5, end: 1.9, cocked: 0.3, from: 0, keeps: true,
    hand: [
      at(0, HOLD),
      key(0.3, [0.14, -0.06, 0.42], [-0.72, -0.2, 0.66], [-0.66, 0, -0.72], 0.6),
      key(1.5, [0.14, -0.06, 0.42], [-0.72, -0.2, 0.66], [-0.66, 0, -0.72], 0.6),
      at(1.9, HOLD),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.35, 0.05, 0.03, 0.12, 0), body(1.5, 0.05, 0.03, 0.12, 0), body(1.9, 0, 0, 0, 0)],
  },
  // The 8-ball: four shakes, then hold it still to read the answer.
  shake: {
    release: 1.05, end: 1.9, cocked: 0.15, from: 0, keeps: true,
    hand: [
      at(0, HOLD),
      ...[0.15, 0.37, 0.59, 0.81].flatMap((t) => [
        key(t, [0.15, -0.1, 0.42], [-0.3, 0.3, 0.9], [0.85, 0.45, 0.2], 0.6),
        key(t + 0.11, [0.15, -0.21, 0.43], [-0.3, 0.05, 0.95], [0.85, 0.5, 0.1], 0.6),
      ]),
      key(1.05, [0.1, -0.13, 0.38], [-0.4, 0.3, 0.86], [0.92, 0.3, 0.25], 0.45),
      key(1.6, [0.1, -0.13, 0.38], [-0.4, 0.3, 0.86], [0.92, 0.3, 0.25], 0.45),
      at(1.9, HOLD),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.15, 0, 0.02, 0, 0), body(1.05, 0.04, 0.04, 0.1, 0), body(1.6, 0.04, 0.04, 0.1, 0), body(1.9, 0, 0, 0, 0)],
    beats: [0.26, 0.48, 0.7, 0.92].map((t) => ({ t, what: "rattle" as const })),
  },
  // Thumb the cap off, head back, two gulps, and the back of the hand across the mouth.
  drink: {
    release: 1.9, end: 3.1, cocked: 0.3, from: 0, keeps: true,
    hand: [
      at(0, HOLD),
      posed(key(0.28, [0.13, -0.15, 0.36], [-0.5, 0.25, 0.83], [0.05, 0.97, -0.24], 0.75), [0.9, 0.8, 0.8, 0.8, 0.8]),
      posed(key(0.38, [0.13, -0.14, 0.36], [-0.5, 0.25, 0.83], [0.05, 0.97, -0.24], 0.75), [-0.2, 0.8, 0.8, 0.8, 0.8]),
      { ...key(0.95, [0.055, 0.03, 0.155], [-0.45, 0.86, -0.2], [-0.1, -0.2, -0.97], 0.8), mouth: true },
      { ...key(1.35, [0.053, 0.075, 0.14], [-0.45, 0.75, -0.45], [-0.08, -0.48, -0.87], 0.8), mouth: true },
      { ...key(2, [0.052, 0.09, 0.13], [-0.45, 0.72, -0.5], [-0.08, -0.58, -0.81], 0.8), mouth: true },
      { ...key(2.3, [0.1, -0.06, 0.16], [-0.6, 0.35, 0.7], [0.2, 0.93, -0.3], 0.8), mouth: true },
      { ...key(2.45, [0.05, -0.01, 0.07], [-0.9, 0.35, 0.2], [0.3, 0.93, 0.1], 0.8), mouth: true },
      { ...key(2.68, [0.14, 0, 0.08], [-0.85, 0.35, 0.35], [0.3, 0.93, 0.1], 0.8), mouth: true },
      at(3.1, HOLD),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.35, 0, 0.02, 0.1, 0), body(0.95, 0, -0.06, -0.14, 0), body(1.4, 0, -0.12, -0.3, -0.02), body(2, 0, -0.12, -0.32, -0.02), body(2.4, 0, 0, 0.04, 0), body(3.1, 0, 0, 0, 0)],
    beats: [{ t: 0.38, what: "cap" }, { t: 1.3, what: "gulp" }, { t: 1.72, what: "gulp" }],
  },
  // A fist comes up, back of the hand towards them, and out it flips.
  finger: {
    release: 0.42, end: 1.75, cocked: 0.3, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [-0.1, 0.2, 0.97], [0.3, 0.9, 0], 0.5),
      posed(key(0.3, [0.17, -0.16, 0.4], [-0.05, 0.99, 0.1], [0.98, 0.05, -0.1], 1), [ACROSS, FIST, FIST, FIST, FIST]),
      posed(key(0.42, [0.17, -0.1, 0.42], [-0.05, 0.99, 0.05], [0.98, 0.05, -0.1], 1), [ACROSS, FIST, STRAIGHT, FIST, FIST]),
      posed(key(0.62, [0.17, -0.12, 0.43], [-0.04, 0.97, 0.18], [0.98, 0.05, -0.1], 1), [ACROSS, FIST, STRAIGHT, FIST, FIST]),
      posed(key(0.8, [0.17, -0.09, 0.43], [-0.06, 0.99, 0], [0.98, 0.05, -0.1], 1), [ACROSS, FIST, STRAIGHT, FIST, FIST]),
      posed(key(1.32, [0.17, -0.1, 0.43], [-0.05, 0.99, 0.06], [0.98, 0.05, -0.1], 1), [ACROSS, FIST, STRAIGHT, FIST, FIST]),
      key(1.75, [0.25, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.4),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.42, 0.12, 0.03, -0.03, 0.03), body(1.32, 0.12, 0.03, -0.03, 0.03), body(1.75, 0, 0, 0, 0)],
  },
  // A cigarette out of the pocket and between the lips, then the lighter.
  light: {
    release: 2.35, end: 3.15, cocked: 0.2, from: 0, keeps: true,
    hand: [
      at(0, { ...POCKET, p: [0.28, -0.6, 0.1], curl: 0.4 }),
      at(0.2, { ...POCKET, curl: 0.7 }),
      posed({ ...key(0.72, [0.05, -0.03, 0.115], [-0.55, 0.72, -0.4], [0.7, 0.65, 0.1], 0.5), mouth: true }, [0.3, 0.25, 0.25, 0.7, 0.8]),
      posed({ ...key(0.86, [0.055, -0.035, 0.12], [-0.55, 0.72, -0.4], [0.7, 0.65, 0.1], 0.5), mouth: true }, [0.1, 0.1, 0.1, 0.6, 0.7]),
      at(1.25, { ...POCKET, curl: 0.8 }),
      posed({ ...key(1.72, [0.045, -0.095, 0.1], [-0.75, 0.15, 0.62], [0.05, 0.99, 0], 0.85), mouth: true }, [0.5, 0.85, 0.85, 0.85, 0.85]),
      posed({ ...key(1.86, [0.045, -0.095, 0.1], [-0.75, 0.15, 0.62], [0.05, 0.99, 0], 0.85), mouth: true }, [0.05, 0.85, 0.85, 0.85, 0.85]),
      posed({ ...key(1.96, [0.045, -0.092, 0.1], [-0.75, 0.15, 0.62], [0.05, 0.99, 0], 0.85), mouth: true }, [0.5, 0.85, 0.85, 0.85, 0.85]),
      posed({ ...key(2.5, [0.045, -0.092, 0.1], [-0.75, 0.15, 0.62], [0.05, 0.99, 0], 0.85), mouth: true }, [0.5, 0.85, 0.85, 0.85, 0.85]),
      at(2.95, { ...POCKET, curl: 0.8 }),
      at(3.15, { ...POCKET, p: [0.28, -0.62, 0.05], curl: 0.3 }),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.72, 0, 0, 0.05, 0), body(1.25, -0.08, 0, 0, 0), body(1.8, 0.04, 0.05, 0.14, 0), body(2.4, 0.04, 0.05, 0.14, 0), body(2.8, 0, -0.02, -0.08, 0), body(3.15, 0, 0, 0, 0)],
    beats: [{ t: 1.93, what: "lighter" }],
  },
  // Out of the mouth, and flicked away.
  discard: {
    release: 0.82, end: 1.25, cocked: 0.4, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.48, 0.24], [-0.2, 0.3, 0.9], [0.2, 0.9, 0], 0.4),
      posed({ ...key(0.34, [0.055, -0.035, 0.12], [-0.55, 0.72, -0.4], [0.7, 0.65, 0.1], 0.5), mouth: true }, [0.3, 0.25, 0.25, 0.7, 0.8]),
      posed(key(0.68, [0.24, -0.16, 0.36], [0.1, 0.45, 0.88], [-0.5, 0.8, 0.2], 0.5), [0.7, 0.75, 0.7, 0.6, 0.6]),
      posed(key(0.82, [0.26, -0.14, 0.42], [0.25, 0.3, 0.92], [-0.5, 0.8, 0.2], 0.5), [0.2, STRAIGHT, 0.1, 0.5, 0.6]),
      key(1.25, [0.26, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.4),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.68, -0.1, 0, 0, 0), body(0.82, 0.06, 0, 0, 0.01), body(1.25, 0, 0, 0, 0)],
  },
  // Three slow ones. Both hands, so it waits for the cue to be on the back (CUE_SLING).
  clap: {
    release: 0.84, end: 3.5, cocked: 0.5, from: 0.35, keeps: false,
    hand: [
      key(0.35, [0.25, -0.46, 0.26], [-0.1, 0.5, 0.85], [0, 0.8, -0.5], 0.2),
      ...[0.84, 1.66, 2.48].flatMap((t) => [
        key(t - 0.24, [0.17, -0.2, 0.37], [-0.2, 0.72, 0.66], [-0.1, 0.66, -0.74], 0.05),
        key(t, [0.034, -0.17, 0.4], [-0.1, 0.72, 0.68], [0, 0.68, -0.72], 0),
        key(t + 0.07, [0.036, -0.17, 0.4], [-0.1, 0.72, 0.68], [0, 0.68, -0.72], 0),
      ]),
      key(2.95, [0.17, -0.24, 0.36], [-0.2, 0.6, 0.76], [-0.1, 0.76, -0.64], 0.1),
      key(3.5, [0.25, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), ...[0.84, 1.66, 2.48].flatMap((t) => [body(t - 0.24, 0, -0.02, -0.03, 0), body(t, 0, 0.04, 0.05, 0)]), body(3.5, 0, 0, 0, 0)],
    beats: [0.84, 1.66, 2.48].map((t) => ({ t, what: "clap" as const })),
  },
  // A thumb across the neck, slowly.
  throat: {
    release: 0.95, end: 1.7, cocked: 0.3, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.48, 0.24], [-0.2, 0.3, 0.9], [0.2, 0.9, 0], 0.5),
      posed({ ...key(0.4, [-0.1, -0.055, 0.08], [-0.97, 0.1, 0.1], [0.05, 0.05, -0.99], 1), mouth: true }, [OUT, 1.1, 1.1, 1.1, 1.1], { mine: { p: [-0.1, -0.075, 0.33] } }),
      posed({ ...key(0.52, [-0.1, -0.055, 0.08], [-0.97, 0.1, 0.1], [0.05, 0.05, -0.99], 1), mouth: true }, [OUT, 1.1, 1.1, 1.1, 1.1], { mine: { p: [-0.1, -0.075, 0.33] } }),
      posed({ ...key(1, [0.14, -0.05, 0.09], [-0.9, 0.15, 0.3], [-0.2, 0.05, -0.97], 1), mouth: true }, [OUT, 1.1, 1.1, 1.1, 1.1], { mine: { p: [0.22, -0.065, 0.33] } }),
      posed(key(1.2, [0.25, -0.18, 0.28], [-0.6, 0.1, 0.8], [-0.5, 0.3, -0.8], 1), [OUT, 1.1, 1.1, 1.1, 1.1]),
      key(1.7, [0.26, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.4),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.45, 0.06, 0, -0.08, 0), body(1, -0.08, 0, -0.1, 0), body(1.7, 0, 0, 0, 0)],
  },
  // Palm up, and the fingers say "come on then", twice.
  beckon: {
    release: 0.6, end: 1.85, cocked: 0.3, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [-0.1, 0.2, 0.97], [0.3, 0.9, 0], 0.4),
      posed(key(0.36, [0.16, -0.17, 0.44], [-0.05, 0.3, 0.95], [0.98, 0.1, 0], 0), [0, STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT]),
      ...[0.6, 1.02].flatMap((t) => [
        posed(key(t, [0.16, -0.15, 0.42], [-0.05, 0.45, 0.9], [0.98, 0.1, 0], 0), [0.1, 0.75, 0.8, 0.85, 0.9]),
        posed(key(t + 0.2, [0.16, -0.17, 0.44], [-0.05, 0.3, 0.95], [0.98, 0.1, 0], 0), [0, STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT]),
      ]),
      key(1.85, [0.25, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.36, 0.1, -0.05, -0.08, 0), body(1.25, 0.1, -0.05, -0.1, 0), body(1.85, 0, 0, 0, 0)],
  },
  thumbsUp: {
    release: 0.4, end: 1.6, cocked: 0.25, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [-0.1, 0.2, 0.97], [0.3, 0.9, 0], 0.5),
      posed(key(0.3, [0.17, -0.14, 0.4], [-0.72, 0, 0.7], [0, 1, 0], 1), [0.3, 1, 1, 1, 1]),
      posed(key(0.42, [0.17, -0.11, 0.44], [-0.72, 0, 0.7], [0, 1, 0], 1), [OUT, 1.1, 1.1, 1.1, 1.1]),
      posed(key(1.15, [0.17, -0.115, 0.44], [-0.72, 0, 0.7], [0, 1, 0], 1), [OUT, 1.1, 1.1, 1.1, 1.1]),
      key(1.6, [0.25, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.4),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.42, 0.08, 0.02, 0.05, 0.02), body(0.7, 0.08, 0.02, -0.02, 0.02), body(1.6, 0, 0, 0, 0)],
  },
  // Open hand over the eyes, and a slow shake of the head. Your own hand stays on your brow, so you still see the room.
  facepalm: {
    release: 0.42, end: 2.1, cocked: 0.25, from: 0, keeps: false,
    hand: [
      key(0, [0.24, -0.5, 0.26], [-0.1, 0.3, 0.9], [0.5, 0.7, 0], 0.2),
      { ...key(0.25, [0.1, 0.03, 0.2], [-0.35, 0.93, -0.1], [0.9, 0.35, 0.1], 0.1), mouth: true, mine: { ...BROW, p: [0.16, -0.02, 0.26] } },
      { ...key(0.42, [0.035, 0.07, 0.065], [-0.35, 0.92, -0.15], [0.92, 0.35, 0.05], 0.15), mouth: true, mine: BROW },
      { ...key(1.45, [0.035, 0.065, 0.065], [-0.35, 0.92, -0.15], [0.92, 0.35, 0.05], 0.2), mouth: true, mine: BROW },
      key(2.1, [0.25, -0.58, 0.22], [0, -0.7, 0.6], [0.2, 0.6, 0.8], 0.3),
    ],
    body: [body(0, 0, 0, 0, 0), body(0.42, 0, 0.08, 0.3, 0), body(0.75, 0.1, 0.08, 0.32, 0), body(1.05, -0.1, 0.08, 0.32, 0), body(1.4, 0.04, 0.08, 0.3, 0), body(2.1, 0, 0, 0, 0)],
    beats: [{ t: 0.42, what: "slap" }],
  },
};

const EMOTES = new Set<GestureKind>(["drink", "finger", "light", "discard", "clap", "throat", "beckon", "thumbsUp", "facepalm"]);
export const isEmote = (kind: GestureKind | undefined): boolean => kind !== undefined && EMOTES.has(kind);

/** A thing from the room, or a hotbar item. */
export type Holding = PropKind | SabotageId;

const THROWS: Partial<Record<Holding, GestureKind>> = {
  tv: "heave",
  cushion: "heave",
  dart: "dart",
  cue: "spear",
  coaster: "flick",
  die: "toss",
  magazine: "flick",
  tape: "flick",
};
/** The move that throws it. */
export const throwOf = (what: Holding | null): GestureKind => (what && THROWS[what]) || "throw";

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
  blackout: "click",
  butter: "toss",
  bouncer: "whistle",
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
  /** A beat that doesn't happen this time: the cap is off already. */
  skip: Beat | null;
};

function fire(g: Gesture): void {
  if (g.released) return;
  g.released = true;
  g.onRelease?.();
}

/** Starts a move. One that is cut short still lets go of what it held, so nothing waits forever. */
export function startGesture(who: AvatarRuntime, kind: GestureKind, opts: Partial<Pick<Gesture, "item" | "t" | "onRelease" | "at" | "skip">> = {}): void {
  const old = who.gesture;
  who.gesture = { kind, item: null, t: 0, released: false, onRelease: null, at: null, skip: null, ...opts };
  if (old) fire(old);
}

export function advanceGesture(who: AvatarRuntime, dt: number): void {
  const g = who.gesture;
  if (!g) return;
  const before = g.t;
  g.t += dt;
  const def = GESTURES[g.kind];
  for (const b of def.beats ?? []) if (b.t > before && b.t <= g.t && b.what !== g.skip) bus.emit("gesture:beat", { who, what: b.what });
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
  const def = GESTURES[g?.kind ?? throwOf(who.holding)];
  const [a, b, k] = between(def.body, g ? g.t : wind * def.cocked);
  out.twist = a.twist + (b.twist - a.twist) * k;
  out.bend = a.bend + (b.bend - a.bend) * k;
  out.nod = a.nod + (b.nod - a.nod) * k;
  out.lunge = a.lunge + (b.lunge - a.lunge) * k;
  return out;
}
