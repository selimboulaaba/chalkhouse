import type { Vector3 } from "three";
import { WALK } from "./constants";
import { BLOCK_X, BLOCK_Z, outerHalf, ROOM_TABLES, TABLE_OUT_X, TABLE_OUT_Z, TABLE_Z } from "./tables";

/** Where a player stands to shoot: behind the cue ball (measured from the table), just outside the table. */
export function standPoint(cx: number, cz: number, angle: number): { x: number; z: number; yaw: number } {
  const dx = -Math.cos(angle);
  const dz = -Math.sin(angle);
  let t = 0.5;
  while (t < 4 && Math.abs(cx + dx * t) < BLOCK_X - 0.02 && Math.abs(cz + dz * t) < BLOCK_Z - 0.02) t += 0.02;
  return { x: cx + dx * t, z: TABLE_Z + cz + dz * t, yaw: yawFacing(Math.cos(angle), Math.sin(angle)) };
}

/** Avatar convention: yaw 0 faces +z, forward = (sin yaw, cos yaw). */
export function yawFacing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Pushes a point out of every table in the room, along the shallowest axis. */
export function resolveTableCollision(p: { x: number; z: number }): void {
  for (const t of ROOM_TABLES) {
    const out = outerHalf(t.spec);
    const bx = out.x + 0.015 + WALK.bodyRadius;
    const bz = out.z + 0.015 + WALK.bodyRadius;
    const z = p.z - t.z;
    const ox = bx - Math.abs(p.x);
    const oz = bz - Math.abs(z);
    if (ox <= 0 || oz <= 0) continue;
    if (ox < oz) p.x = Math.sign(p.x || 1) * bx;
    else p.z = t.z + Math.sign(z || 1) * bz;
  }
}

/** Distance from a point to the outer edge of the table you are at (0 when touching). */
export function distanceToTable(x: number, z: number): number {
  return Math.hypot(Math.max(Math.abs(x) - TABLE_OUT_X, 0), Math.max(Math.abs(z - TABLE_Z) - TABLE_OUT_Z, 0));
}

/** The table nearest to this point and how far away it is. `current` stays until another one is clearly nearer. */
export function nearestTable(x: number, z: number, current: number): { table: number; distance: number } {
  let best = { table: current, distance: Infinity, score: Infinity };
  ROOM_TABLES.forEach((t, table) => {
    const out = outerHalf(t.spec);
    const distance = Math.hypot(Math.max(Math.abs(x) - out.x, 0), Math.max(Math.abs(z - t.z) - out.z, 0));
    const score = distance - (table === current ? 0.5 : 0);
    if (score < best.score) best = { table, distance, score };
  });
  return best;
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
