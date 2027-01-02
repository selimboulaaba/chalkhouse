// Crouching: how far down someone is. The pose itself is in scene/characters/pose.ts.

import { smoothDamp } from "../systems/camera";
import type { AvatarRuntime } from "./runtime";

export const CROUCH = {
  /** Meters per second. */
  speed: 1.05,
  /** How quickly you go down and come up (seconds, smoothed). */
  time: 0.13,
  /** How far the head comes down and forward, for what hangs around other players' heads. Yours is measured. */
  head: { down: 0.55, forward: 0.1 },
};

/** Every frame: eases `crouch` towards what they want. */
export function updateCrouch(body: AvatarRuntime, delta: number): void {
  const to = body.crouching ? 1 : 0;
  body.crouch = smoothDamp(body.crouch, to, body.crouchVel, CROUCH.time, delta);
  if (Math.abs(body.crouch - to) < 1e-4) {
    body.crouch = to;
    body.crouchVel.v = 0;
  }
}
