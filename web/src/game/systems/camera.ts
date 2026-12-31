// Camera math. Smooth-damp is the critically damped spring popularised by Unity's
// SmoothDamp (Game Programming Gems 4, §1.10) and used by open-source third-person
// controllers such as pmndrs/ecctrl and swift502/Sketchbook: it eases in and out, never
// overshoots, and is frame-rate independent.

import * as THREE from "three";

export function smoothDamp(current: number, target: number, velocity: { v: number }, smoothTime: number, dt: number): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity.v + omega * change) * dt;
  velocity.v = (velocity.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/** Vector form; `velocity` carries the spring state between frames. */
export function smoothDampVec3(current: THREE.Vector3, target: THREE.Vector3, velocity: THREE.Vector3, smoothTime: number, dt: number): void {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const cx = current.x - target.x;
  const cy = current.y - target.y;
  const cz = current.z - target.z;
  const tx = (velocity.x + omega * cx) * dt;
  const ty = (velocity.y + omega * cy) * dt;
  const tz = (velocity.z + omega * cz) * dt;
  velocity.set((velocity.x - omega * tx) * exp, (velocity.y - omega * ty) * exp, (velocity.z - omega * tz) * exp);
  current.set(target.x + (cx + tx) * exp, target.y + (cy + ty) * exp, target.z + (cz + tz) * exp);
}

/** Cheap smooth noise in [-1, 1] for camera shake (sum of incommensurate sines). */
export function shakeNoise(t: number, seed: number): number {
  return (Math.sin(t * 37.1 + seed) * 0.6 + Math.sin(t * 23.7 + seed * 2.3) * 0.4);
}
