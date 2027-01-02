// What each player has in their hands: how it's held, how it's thrown, and taking hotbar items
// out of a back pocket and putting them away again.

import type { PropKind } from "../scene/room/layout";
import { HOLD, HOLD_BOTH, startGesture, type HandKey, type Holding, type V3 } from "./gestures";
import type { AvatarRuntime } from "./runtime";

const TWO_HANDED = new Set<Holding>(["tv", "cushion"]);
export const twoHanded = (what: Holding | null): boolean => what !== null && TWO_HANDED.has(what);

const hold = (p: V3, along: V3, side: V3, curl: number): HandKey => ({ t: 0, p, along, side, curl });

/** How it's held at the ready, where that differs from a fist around something upright. */
const HOLDS: Partial<Record<Holding, HandKey>> = {
  // By the neck, so the rest of it dangles
  chicken: hold([0.19, -0.13, 0.42], [-0.3, 0.1, 0.95], [0.1, 0.99, -0.05], 0.95),
  // Resting in an open palm
  gum: hold([0.17, -0.2, 0.42], [-0.3, 0.2, 0.93], [0.94, 0.12, 0.28], 0.3),
  smoke: hold([0.18, -0.2, 0.42], [-0.3, 0.2, 0.93], [0.85, 0.45, 0.2], 0.5),
  magnet: hold([0.18, -0.19, 0.42], [-0.25, 0.15, 0.95], [0.3, 0.95, -0.1], 0.85),
  paper: hold([0.18, -0.2, 0.42], [-0.3, 0.2, 0.93], [0.85, 0.45, 0.2], 0.5),
  rubber: hold([0.18, -0.21, 0.42], [-0.3, 0.2, 0.93], [0.9, 0.35, 0.2], 0.4),
  die: hold([0.18, -0.2, 0.42], [-0.3, 0.2, 0.93], [0.85, 0.45, 0.2], 0.5),
  eightball: hold([0.18, -0.21, 0.42], [-0.3, 0.2, 0.93], [0.9, 0.35, 0.2], 0.45),
  // Between the fingertips, point forward
  dart: hold([0.17, -0.12, 0.36], [-0.25, 0.75, 0.6], [-0.9, 0.1, -0.35], 0.62),
  // Flat things between thumb and fingers
  coaster: hold([0.17, -0.19, 0.42], [-0.55, 0.05, 0.83], [0.25, 0.95, 0.15], 0.45),
  magazine: hold([0.2, -0.22, 0.38], [-0.45, 0.1, 0.88], [0.2, 0.96, 0.1], 0.5),
  // A palm flat against each side
  cushion: { ...HOLD_BOTH, p: [0.225, -0.28, 0.4], along: [-0.12, 0.05, 0.99], side: [0.05, 0.99, -0.05], curl: 0.15 },
};

export function holdOf(body: AvatarRuntime): HandKey {
  const what = body.holding ?? body.gesture?.item ?? null;
  return (what && HOLDS[what]) ?? (twoHanded(what) ? HOLD_BOTH : HOLD);
}

/** Per frame: `prop` is what they hold from the room. Hotbar items go through the back pocket. */
export function updateHands(body: AvatarRuntime, prop: PropKind | null): void {
  const { wants } = body;
  if (prop) body.item = null;
  else if (wants !== body.item && !body.gesture) {
    // Nobody has a TV in their pocket.
    if (twoHanded(wants)) body.item = wants;
    else startGesture(body, wants ? "draw" : "stow", { onRelease: () => void (body.item = body.wants) });
  }
  body.holding = prop ?? body.item;
  body.both = twoHanded(body.holding);
  body.carrying = body.holding !== null;
}
