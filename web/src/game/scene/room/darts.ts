// Darts: they fly point first, stick in the board and score like real ones.

import type { RapierRigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { DART, DARTBOARD } from "./layout";

const STEP = 1 / 60;
/** Slower than this (m/s, into the board) it just falls off. */
const STICK_SPEED = 2;
const FORWARD = new THREE.Vector3(0, 0, 1);
const vel = new THREE.Vector3();
const pos = new THREE.Vector3();
const rot = new THREE.Quaternion();

/** Call after each physics step. Returns where the dart sticks if it reaches the board before the next. */
export function flyDart(body: RapierRigidBody): { pos: THREE.Vector3; rot: THREE.Quaternion } | null {
  const v = body.linvel();
  const speed = vel.set(v.x, v.y, v.z).length();
  if (speed < 0.5) return null;
  const t = body.translation();
  rot.setFromUnitVectors(FORWARD, pos.copy(vel).divideScalar(speed));
  body.setRotation(rot, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  if (vel.z < STICK_SPEED) return null;
  // Its point, from here until the next step.
  const reach = DART.half / speed;
  const left = (DARTBOARD.faceZ - (t.z + vel.z * reach)) / vel.z;
  if (left > STEP || left < -STEP) return null;
  const x = t.x + vel.x * (reach + left);
  const y = t.y + vel.y * (reach + left);
  if (Math.hypot(x - DARTBOARD.x, y - DARTBOARD.y) > DARTBOARD.r) return null;
  const back = DART.half - DART.depth;
  pos.set(x, y, DARTBOARD.faceZ).addScaledVector(vel, -back / speed);
  return { pos, rot };
}

const NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** What a dart whose shaft is at (x, y) scored. Rings match dartboardTexture in materials.ts. */
export function dartScore(x: number, y: number): string {
  // Seen from the room, +x is to the left.
  const dx = DARTBOARD.x - x;
  const dy = y - DARTBOARD.y;
  /** Millimeters on a real board. */
  const r = (Math.hypot(dx, dy) / DARTBOARD.r) * (256 / 250) * 225;
  if (r < 6.4) return "Bullseye! 50 points";
  if (r < 16) return "Outer bull! 25 points";
  if (r > 170) return "Just off the scoring ring";
  const n = NUMBERS[((Math.round((Math.atan2(dx, dy) / (Math.PI * 2)) * 20) % 20) + 20) % 20];
  if (r >= 99 && r <= 107) return `Triple ${n}! ${n * 3} points`;
  if (r >= 162) return `Double ${n}! ${n * 2} points`;
  return `${n} points`;
}
