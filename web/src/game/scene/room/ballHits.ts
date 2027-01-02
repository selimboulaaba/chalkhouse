// A thrown prop against a pool ball. The balls live in the Rust engine, so the hit is worked
// out here and handed to the director as a change in the ball's velocity.

import * as THREE from "three";
import { BALL_MASS, BALL_Y, TABLE_Z } from "../../core/tables";
import { director } from "../../core/director";
import { rt } from "../../core/runtime";
import type { PropKind } from "./layout";
import type { PropEntry } from "./store";

/** Kilograms, so a bottle turns a ball much more than a paper ball does. */
export const PROP_MASS: Record<PropKind, number> = {
  bottle: 0.4,
  paper: 0.02,
  rubber: 0.12,
  chalk: 0.02,
  cushion: 0.5,
  tv: 9,
  dart: 0.025,
  coaster: 0.015,
  magazine: 0.15,
  tape: 0.2,
  cue: 0.5,
  die: 0.03,
  eightball: 0.25,
  can: 0.05,
};
/** How springy each one is against a ball. */
const BOUNCE: Partial<Record<PropKind, number>> = { rubber: 0.8, bottle: 0.5, cushion: 0.05, magazine: 0.1, paper: 0.1, eightball: 0.6 };
const FRICTION = 0.25;
/** The same prop counts again on a ball only after this long (seconds). */
const GAP = 0.12;

const n = new THREE.Vector3();
const rel = new THREE.Vector3();
const best = new THREE.Vector3();

/** `normal` is the contact normal, either way round. */
export function hitBall(p: PropEntry, ball: number, normal: { x: number; y: number; z: number }, now: number): void {
  if (!rt.ballMoving[ball] || now - p.lastKnock < GAP) return;
  const at = p.body.translation();
  n.set(normal.x, normal.y, normal.z);
  rel.set(rt.ballPos[ball * 2] - at.x, BALL_Y - at.y, TABLE_Z + rt.ballPos[ball * 2 + 1] - at.z);
  if (n.lengthSq() < 0.5) n.copy(rel);
  n.normalize();
  if (n.dot(rel) < 0) n.negate(); // from the prop to the ball

  // The bounce has already changed the prop's velocity: use the one it came in with.
  let speed = 0;
  for (const v of p.recent) {
    rel.set(v.x - rt.ballVel[ball * 2], v.y, v.z - rt.ballVel[ball * 2 + 1]);
    if (rel.dot(n) <= speed) continue;
    speed = rel.dot(n);
    best.copy(rel);
  }
  if (speed <= 0) return;
  const m = PROP_MASS[p.kind];
  const share = m / (m + BALL_MASS);
  const push = speed * (1 + (BOUNCE[p.kind] ?? 0.3)) * share;
  // Rubbing past drags the ball along, so something landing on top still moves it.
  const slide = best.addScaledVector(n, -speed).length();
  const rub = slide > 1e-4 ? Math.min(FRICTION * push, slide * share) / slide : 0;
  if (director.knockBall(ball, n.x * push + best.x * rub, n.z * push + best.z * rub, p.kind)) p.lastKnock = now;
}
