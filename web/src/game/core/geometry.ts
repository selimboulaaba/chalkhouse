import type { Vector3 } from "three";
import { HX, HZ, RAIL_W, WALK } from "./constants";

/** Half extents of the table footprint the avatar can't walk through. */
export const BLOCK_X = HX + RAIL_W + 0.06 + WALK.bodyRadius;
export const BLOCK_Z = HZ + RAIL_W + 0.06 + WALK.bodyRadius;

/** Where a player stands to shoot: behind the cue ball, just outside the table. */
export function standPoint(cx: number, cz: number, angle: number): { x: number; z: number; yaw: number } {
  const dx = -Math.cos(angle);
  const dz = -Math.sin(angle);
  let t = 0.5;
  while (t < 4 && Math.abs(cx + dx * t) < BLOCK_X - 0.02 && Math.abs(cz + dz * t) < BLOCK_Z - 0.02) t += 0.02;
  return { x: cx + dx * t, z: cz + dz * t, yaw: yawFacing(Math.cos(angle), Math.sin(angle)) };
}

/** Avatar convention: yaw 0 faces +z, forward = (sin yaw, cos yaw). */
export function yawFacing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Pushes a point out of the table footprint along the shallowest axis. */
export function resolveTableCollision(p: { x: number; z: number }): void {
  const ox = BLOCK_X - Math.abs(p.x);
  const oz = BLOCK_Z - Math.abs(p.z);
  if (ox <= 0 || oz <= 0) return;
  if (ox < oz) p.x = Math.sign(p.x || 1) * BLOCK_X;
  else p.z = Math.sign(p.z || 1) * BLOCK_Z;
}

/** Distance from a point to the table's outer rail edge (0 when touching). */
export function distanceToTable(x: number, z: number): number {
  const ex = Math.max(Math.abs(x) - (HX + RAIL_W), 0);
  const ez = Math.max(Math.abs(z) - (HZ + RAIL_W), 0);
  return Math.hypot(ex, ez);
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Right hand of someone standing at `pos`, facing `yaw`. */
export function handPoint(body: { pos: Vector3; yaw: number }, out: Vector3): Vector3 {
  const s = Math.sin(body.yaw);
  const c = Math.cos(body.yaw);
  return out.set(body.pos.x + s * 0.42 - c * 0.36, 1.24, body.pos.z + c * 0.42 + s * 0.36);
}
