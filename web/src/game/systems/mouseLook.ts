// Mouse movement you can trust. Browsers sometimes report one huge movement that never happened
// (Chrome on Windows, mostly while the pointer is grabbed), which would spin the view around.

/** Grabs the pointer, with raw input where the browser has it: that avoids most false movements. */
export function grabPointer(el: HTMLElement): void {
  const plain = () => void el.requestPointerLock?.()?.catch?.(() => {});
  try {
    el.requestPointerLock?.({ unadjustedMovement: true })?.catch?.((e: unknown) => {
      if (e instanceof DOMException && e.name === "NotSupportedError") plain();
    });
  } catch {
    plain();
  }
}

/** Smaller movements than this (px) always count. */
const SMALL = 80;
/** A jump is this many times faster than the movement before it... */
const SUDDEN = 6;
/** ...and real if the next movement goes the same way at this share of its speed or more. */
const GOES_ON = 0.25;
/** Milliseconds between two events, as far as speed is concerned. */
const MIN_GAP = 4;
const MAX_GAP = 100;

type Move = { x: number; y: number; speed: number };
export type MouseFilter = {
  /** The pointer was just grabbed: the next movement may be the cursor being moved, not the mouse. */
  grabbed: () => void;
  /** Movement to apply for this event (px). `time` in milliseconds. */
  feed: (x: number, y: number, time: number) => { x: number; y: number };
};

/** Holds a sudden jump back for one event. A quick flick carries on, a false movement doesn't. */
export function createMouseFilter(): MouseFilter {
  let skip = false;
  let speed = 0;
  let time = 0;
  let held: Move | null = null;
  return {
    grabbed() {
      skip = true;
      held = null;
      speed = 0;
    },
    feed(x, y, now) {
      const gap = Math.min(MAX_GAP, Math.max(MIN_GAP, now - time));
      time = now;
      if (skip) {
        skip = false;
        return { x: 0, y: 0 };
      }
      const size = Math.hypot(x, y);
      const v = size / gap;
      const before = held;
      held = null;
      if (before && before.x * x + before.y * y > 0 && v > before.speed * GOES_ON) {
        speed = v;
        return { x: x + before.x, y: y + before.y };
      }
      if (size > SMALL && v > speed * SUDDEN) {
        held = { x, y, speed: v };
        return { x: 0, y: 0 };
      }
      speed = v;
      return { x, y };
    },
  };
}
