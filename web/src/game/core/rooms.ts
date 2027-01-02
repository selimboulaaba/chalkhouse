// The two rooms. Online everybody walks around in the hall with its three tables; games against the
// bot and practice happen in the small room with one. Sizes in meters.

import type { Rules } from "@/lib/games";

/** Middle of each table of the hall, all at x = 0. Same as TABLE_Z in server/src/ws/room.rs. Number 0 is the snooker table. */
export const TABLE_SPOTS = [0, -4.2, 4.2] as const;
export const SNOOKER_TABLE = 0;

export const POOL_RULES: readonly Rules[] = ["eight_ball", "nine_ball"];
export const SNOOKER_RULES: readonly Rules[] = ["snooker", "snooker_ten", "snooker_six"];
export const rulesOf = (table: number): readonly Rules[] => (table === SNOOKER_TABLE ? SNOOKER_RULES : POOL_RULES);

/** As the signs over the tables and the HUD call them. */
export const tableName = (table: number): string => (table === SNOOKER_TABLE ? "Snooker table" : `Pool table ${table}`);

/** "At ...". */
export const atTable = (table: number): string => (table === SNOOKER_TABLE ? "the snooker table" : tableName(table).toLowerCase());

export type RoomKind = "small" | "hall";
export const ROOM_SIZE: Record<RoomKind, { halfX: number; halfZ: number }> = {
  small: { halfX: 6.2, halfZ: 4.6 },
  hall: { halfX: 6.2, halfZ: 8.2 },
};
