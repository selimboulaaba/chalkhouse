// The gesture wheel: hold the key, move the mouse towards one, let go.

import { create } from "zustand";
import { keep } from "./keep";
import { WHEEL } from "./emotes";

/** `pick`: index in WHEEL, or -1 while the mouse is still in the middle. */
export const useWheel = keep("emote-wheel", () => create<{ open: boolean; pick: number }>(() => ({ open: false, pick: -1 })));

/** Mouse travel (px) to leave the middle, and as far as it counts: coming back is never a long way. */
const DEAD = 18;
const FAR = 70;
let x = 0;
let y = 0;

export function openWheel(): void {
  x = y = 0;
  useWheel.setState({ open: true, pick: -1 });
}

export const closeWheel = (): void => useWheel.setState({ open: false, pick: -1 });

/** Takes the mouse movement while the wheel is open. */
export function steerWheel(dx: number, dy: number): boolean {
  const { open, pick } = useWheel.getState();
  if (!open) return false;
  x += dx;
  y += dy;
  const far = Math.hypot(x, y);
  if (far > FAR) {
    x *= FAR / far;
    y *= FAR / far;
  }
  const turn = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
  const next = far < DEAD ? -1 : Math.round(turn * WHEEL.length) % WHEEL.length;
  if (next !== pick) useWheel.setState({ pick: next });
  return true;
}
