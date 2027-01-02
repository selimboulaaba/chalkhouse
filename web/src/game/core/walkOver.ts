// Touch screens: one tap walks you to the table and gets you down on the shot. The stick, a drag on the
// view, a menu or losing the turn calls it off.

import * as THREE from "three";
import { findRoute, type Spot } from "./botWalk";
import { TOUCH } from "./constants";
import { standPoint, wrapAngle } from "./geometry";
import { rt } from "./runtime";
import { isMyTurn, useGame } from "./store";
import { BLOCK_X, BLOCK_Z, HEAD_SPOT_X, TABLE_H, TABLE_Z } from "./tables";

/** There when this close (m). */
const ARRIVED = 0.12;

const walk = { route: [] as Spot[], left: 0 };

/** The nearest place beside the table, or behind the head spot for the break. */
function destination(): Spot {
  const game = useGame.getState().game;
  if (game?.phase === "break") return standPoint(HEAD_SPOT_X, 0, 0);
  const { x, z } = rt.me.pos;
  return { x: THREE.MathUtils.clamp(x, -BLOCK_X, BLOCK_X), z: TABLE_Z + THREE.MathUtils.clamp(z - TABLE_Z, -BLOCK_Z, BLOCK_Z) };
}

export function walkToTable(): void {
  const to = destination();
  const bot = useGame.getState().mode === "bot" ? rt.other.pos : null;
  // The map only has the table of the small room. In the hall your own is the nearest one, with nothing in between.
  const route = useGame.getState().mode === "online" ? null : ((bot && findRoute(rt.me.pos, to, bot)) ?? findRoute(rt.me.pos, to, null));
  walk.route = route ?? [to];
  walk.left = TOUCH.walkOver;
}

export const stopWalking = (): void => {
  walk.left = 0;
};

export const isWalkingOver = (): boolean => walk.left > 0;

/** At the end of the way, or out of time. */
export const walkedOver = (): boolean => walk.left > 0 && walk.route.length === 0;

/** Every frame while it lasts: turns your head to the table. Returns where to step, seen from your eyes like the stick. */
export function steerWalk(delta: number): { x: number; y: number } | null {
  if (walk.left <= 0) return null;
  const s = useGame.getState();
  if (s.paused || s.control !== "walk" || !isMyTurn() || rt.stick.x || rt.stick.y) {
    stopWalking();
    return null;
  }
  walk.left -= delta;
  const { pos } = rt.me;
  while (walk.route.length && Math.hypot(walk.route[0].x - pos.x, walk.route[0].z - pos.z) < ARRIVED) walk.route.shift();

  const k = 1 - Math.exp(-5 * delta);
  const away = Math.max(0.8, Math.hypot(pos.x, pos.z - TABLE_Z));
  rt.cam.yaw = wrapAngle(rt.cam.yaw + wrapAngle(Math.atan2(pos.x, pos.z - TABLE_Z) - rt.cam.yaw) * k);
  rt.cam.pitch += (Math.atan2(rt.eye.height - TABLE_H, away) - rt.cam.pitch) * k;

  const next = walk.route[0];
  if (!next) return null;
  const dx = next.x - pos.x;
  const dz = next.z - pos.z;
  const d = Math.hypot(dx, dz);
  // Slower for the last steps, so it doesn't run past.
  const pace = walk.route.length > 1 ? 1 : Math.min(1, 0.25 + d);
  const sin = Math.sin(rt.cam.yaw);
  const cos = Math.cos(rt.cam.yaw);
  return { x: ((cos * dx - sin * dz) / d) * pace, y: ((-sin * dx - cos * dz) / d) * pace };
}
