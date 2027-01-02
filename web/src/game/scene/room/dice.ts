// Which side of a die is up. Opposite sides add up to 7, as drawn in PropModel.tsx.

import * as THREE from "three";

const up = new THREE.Vector3();
const turn = new THREE.Quaternion();
/** Less upright than this (cosine) it leans on something. */
const FLAT = 0.95;

/** 1 to 6, or 0 if it doesn't lie flat. */
export function dieUp(q: { x: number; y: number; z: number; w: number }): number {
  // The world's up, as the die sees it.
  up.set(0, 1, 0).applyQuaternion(turn.set(q.x, q.y, q.z, q.w).invert());
  if (up.y > FLAT) return 1;
  if (up.y < -FLAT) return 6;
  if (up.x > FLAT) return 2;
  if (up.x < -FLAT) return 5;
  if (up.z > FLAT) return 3;
  if (up.z < -FLAT) return 4;
  return 0;
}
