// The two tables. Sizes mirror crates/pool-core/src/table.rs (meters), which has the sources;
// the room needs them before the engine is loaded.

import { isSnooker, type Rules } from "@/lib/games";
import { WALK } from "./constants";
import { TABLE_SPOTS, type RoomKind } from "./rooms";

export type TableSpec = {
  kind: "pool" | "snooker";
  /** Half the playing surface, between cushion noses. */
  hx: number;
  hz: number;
  ballR: number;
  /** Kilograms. */
  ballMass: number;
  /** Floor to cloth. */
  height: number;
  /** Cloth to the top of the wooden rail, and to the cushion nose. */
  railTop: number;
  noseHeight: number;
  /** Nose to wood, and the wood itself. */
  cushionWidth: number;
  railWidth: number;
  /** Head string, or the baulk line in snooker. */
  baulkX: number;
  /** 0 in pool. */
  dRadius: number;
  /** Small marks on the cloth. */
  spots: readonly (readonly [x: number, z: number])[];
  /** The lamp's outer bulbs are this far from the middle. */
  lampX: number;
};

const INCH = 0.0254;

const pool: TableSpec = {
  kind: "pool",
  hx: 50 * INCH,
  hz: 25 * INCH,
  ballR: 1.125 * INCH,
  ballMass: 0.17,
  height: 30 * INCH,
  railTop: 0.043,
  noseHeight: 0.0363,
  cushionWidth: 2 * INCH,
  railWidth: 0.135,
  baulkX: -25 * INCH,
  dRadius: 0,
  spots: [[25 * INCH, 0]],
  lampX: 0.75,
};

const S = { hx: 3.569 / 2, baulkX: -3.569 / 2 + 0.737, d: 0.292 };
const snooker: TableSpec = {
  kind: "snooker",
  hx: S.hx,
  hz: 1.778 / 2,
  ballR: 0.0525 / 2,
  ballMass: 0.142,
  height: 0.816,
  railTop: 0.048,
  noseHeight: 0.0368,
  cushionWidth: 0.04763,
  railWidth: 0.14,
  baulkX: S.baulkX,
  dRadius: S.d,
  spots: [[S.baulkX, S.d], [S.baulkX, -S.d], [S.baulkX, 0], [0, 0], [S.hx / 2, 0], [S.hx - 0.324, 0]],
  lampX: 1.1,
};

export const tableFor = (rules: Rules): TableSpec => (isSnooker(rules) ? snooker : pool);

// The table you are at, for everything that runs in the frame loop. These change when you walk to
// another one, so never copy them into a constant. React components use `useTable`.
/** Where its middle is in the room, along z. Balls, hazards and aims are measured from there. */
export let TABLE_Z = 0;
export let BALL_R: number;
export let BALL_MASS: number;
export let HX: number;
export let HZ: number;
export let HEAD_SPOT_X: number;
/** Height of the cloth, and of the middle of a ball on it. */
export let TABLE_H: number;
export let BALL_Y: number;
/** Height of the top of the wooden rail. */
export let RAIL_Y: number;
export let CUSHION_DEPTH: number;
/** Half the whole table, wood included. */
export let TABLE_OUT_X: number;
export let TABLE_OUT_Z: number;
/** The same plus a body next to it: where nobody can walk. */
export let BLOCK_X: number;
export let BLOCK_Z: number;
export let LAMP_X: number;
export let LAMP_Y: number;

/** Lamps hang 40 inches above the cloth, the least the WPA allows. */
export const lampHeight = (t: TableSpec): number => t.height + 40 * INCH;

/** Makes the table of this game, in the middle of the room or at `z`, the one you are at. */
export function setTable(rules: Rules, z = 0): void {
  const t = tableFor(rules);
  TABLE_Z = z;
  BALL_R = t.ballR;
  BALL_MASS = t.ballMass;
  HX = t.hx;
  HZ = t.hz;
  HEAD_SPOT_X = t.baulkX - t.dRadius / 2;
  TABLE_H = t.height;
  BALL_Y = t.height + t.ballR;
  RAIL_Y = t.height + t.railTop;
  CUSHION_DEPTH = t.cushionWidth;
  TABLE_OUT_X = t.hx + t.cushionWidth + t.railWidth;
  TABLE_OUT_Z = t.hz + t.cushionWidth + t.railWidth;
  BLOCK_X = TABLE_OUT_X + 0.015 + WALK.bodyRadius;
  BLOCK_Z = TABLE_OUT_Z + 0.015 + WALK.bodyRadius;
  LAMP_X = t.lampX;
  LAMP_Y = lampHeight(t);
}
setTable("eight_ball");

export type PlacedTable = { spec: TableSpec; z: number };
/** Every table in the room, for what can bump into them. */
export let ROOM_TABLES: readonly PlacedTable[] = [];

export const specOf = (table: number): TableSpec => (table === 0 ? snooker : pool);

/** Before `setRoom`. The small room has the table of `rules`, the hall always the same three. */
export function placeTables(kind: RoomKind, rules: Rules): void {
  ROOM_TABLES = kind === "small" ? [{ spec: tableFor(rules), z: 0 }] : TABLE_SPOTS.map((z, i) => ({ spec: specOf(i), z }));
}
placeTables("small", "eight_ball");

/** Half of a table with its wood. */
export const outerHalf = (t: TableSpec): { x: number; z: number } => ({ x: t.hx + t.cushionWidth + t.railWidth, z: t.hz + t.cushionWidth + t.railWidth });
