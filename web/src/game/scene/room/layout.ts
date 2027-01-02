// Room layout: where every piece of furniture stands, its walk blocker (Rig.tsx keeps the
// player out of these) and its physics colliders. All numbers in meters; the tables are at x = 0 with
// their long axis on x, and core/rooms.ts says where along z. Walls: back = -z, front = +z, west = -x, east = +x.
//
// Rule: nothing stands within LANE of the rails of either table, so a shot can be played from every side.

import { ROOM } from "../../core/constants";
import { ROOM_SIZE, type RoomKind } from "../../core/rooms";
import type { TableSpec } from "../../core/tables";
import type { SurfaceName } from "../../systems/impacts";
import type { RoomMatKey } from "./materials";

export type Blocker = { x: number; z: number; hx: number; hz: number };
/** Static physics box: center + half extents, optional rotation around y. `on`: what it sounds like (wood if left out). */
export type ColliderBox = { x: number; y: number; z: number; hx: number; hy: number; hz: number; ry?: number; on?: SurfaceName };

/** The rug under the table. */
export const tableRug = (t: TableSpec) => ({ w: t.hx * 2 + 2.4, d: t.hz * 2 + 2.33 });

/** Both rooms are as wide as each other. */
const W = ROOM.halfX;
/** Half the length of the room. What stands along z is measured from its walls. */
let D = ROOM.halfZ;
/** The room that is laid out now. */
export let KIND: RoomKind = "small";

/** Minimum free floor between the table rails and any furniture. */
export const LANE = 1.3;

// ---------------------------------------------------------------- zones

/** Bar along the east wall: counter, back bar, four stools. */
export const BAR = {
  x: 4.55,
  z: 0.2,
  hx: 0.31,
  hz: 2.0,
  top: 1.1,
  backX: W - 0.23,
  stoolX: 3.82,
  stoolZ: [-1.25, -0.25, 0.75, 1.75],
  stoolH: 0.76,
  stoolR: 0.19,
};

/** Lounge in the back-west corner. */
const lounge = () => ({
  rug: { x: -4.55, z: -D + 1.35, w: 2.9, d: 2.3 },
  sofa: { x: -4.55, z: -D + 0.48, w: 2.1, d: 0.88, seat: 0.46 },
  armchair: { x: -5.6, z: -D + 1.9, w: 0.95, d: 0.85, seat: 0.46 },
  coffee: { x: -4.45, z: -D + 1.55, w: 1.1, d: 0.6, h: 0.42 },
  lamp: { x: -5.88, z: -D + 0.32 },
});
export let LOUNGE = lounge();

/** Jukebox in the front-west corner, facing the room diagonally. */
const jukebox = () => ({ x: -5.6, z: D - 0.62, ry: (3 * Math.PI) / 4, w: 0.8, d: 0.5, h: 1.55 });
export let JUKEBOX = jukebox();
/** Where you stand-target the jukebox from (its front face). */
const jukeboxFront = () => ({
  x: JUKEBOX.x + Math.sin(JUKEBOX.ry) * 0.36,
  y: 1.0,
  z: JUKEBOX.z + Math.cos(JUKEBOX.ry) * 0.36,
});
export let JUKEBOX_FRONT = jukeboxFront();

/** West wall: cue rack and the abacus scoreboard. */
/** Brass bell on the counter, between two stools so you can get to it. */
export const BELL = { x: BAR.x - 0.15, y: BAR.top, z: 0.24 };

export const CUE_RACK = { z: -0.6, w: 1.3, ledgeY: 0.3 };
export const SCOREBOARD = { z: 1.35, y: 1.75, w: 1.5 };

/** Back wall: drink rail under the neon sign, framed posters, sconces. */
export const DRINK_RAIL = { hx: 2.3, y: 1.12, depth: 0.24 };

/** Front wall: dartboard, door, trash bin near the bar end. */
const dartboard = () => ({ x: -2.4, y: 1.73, r: 0.225, faceZ: D - 0.0715 });
export let DARTBOARD = dartboard();
export const DOOR = { x: 2.8, w: 1.0, h: 2.15 };
const bin = () => ({ x: 4.7, z: D - 1.4, r: 0.2, h: 0.5 });
export let BIN = bin();

/** TV cart against the front wall, between the poster and the door. `ry` turns it to the room. */
const tvStand = () => ({ x: 1.25, z: D - 0.3, ry: Math.PI, w: 0.58, d: 0.42, top: 0.62 });
export let TV_STAND = tvStand();

/** Only in the hall: sofas along the side walls, for whoever watches. `ry`: which way they face. */
export type Bench = { x: number; z: number; ry: number; w: number; d: number; seat: number };
const benches = (): Bench[] =>
  KIND === "hall"
    ? [
        { x: -W + 0.5, z: 4.2, ry: Math.PI / 2, w: 2.1, d: 0.88, seat: 0.46 },
        { x: -W + 0.5, z: -3.6, ry: Math.PI / 2, w: 2.1, d: 0.88, seat: 0.46 },
        { x: W - 0.5, z: -4.6, ry: -Math.PI / 2, w: 2.1, d: 0.88, seat: 0.46 },
        { x: W - 0.5, z: 4.6, ry: -Math.PI / 2, w: 2.1, d: 0.88, seat: 0.46 },
      ]
    : [];
export let BENCHES = benches();

type Plant = { x: number; z: number; kind: "snake" | "palm" };
const plants = (): Plant[] => [
  { x: W - 0.45, z: -D + 0.45, kind: "palm" },
  { x: W - 0.45, z: D - 0.45, kind: "snake" },
  { x: -3.12, z: -D + 0.38, kind: "snake" },
  ...(KIND === "hall"
    ? ([
        { x: W - 0.45, z: 2.85, kind: "palm" },
        { x: -W + 0.45, z: 2.75, kind: "snake" },
        { x: -W + 0.45, z: 5.7, kind: "palm" },
      ] as Plant[])
    : []),
];
export let PLANTS = plants();

// ---------------------------------------------------------------- walk blockers

const blockers = (): Blocker[] => [
  // Bar counter through to the east wall (the bartender's side is off limits).
  { x: (BAR.x - BAR.hx + W) / 2, z: BAR.z, hx: (W - (BAR.x - BAR.hx)) / 2, hz: BAR.hz },
  ...BAR.stoolZ.map((z) => ({ x: BAR.stoolX, z, hx: 0.17, hz: 0.17 })),
  // Lounge
  { x: LOUNGE.sofa.x, z: LOUNGE.sofa.z, hx: LOUNGE.sofa.w / 2, hz: LOUNGE.sofa.d / 2 },
  { x: LOUNGE.armchair.x, z: LOUNGE.armchair.z, hx: LOUNGE.armchair.d / 2, hz: LOUNGE.armchair.w / 2 },
  { x: LOUNGE.coffee.x, z: LOUNGE.coffee.z, hx: LOUNGE.coffee.w / 2, hz: LOUNGE.coffee.d / 2 },
  { x: LOUNGE.lamp.x, z: LOUNGE.lamp.z, hx: 0.17, hz: 0.17 },
  // Jukebox (AABB of the rotated cabinet)
  { x: JUKEBOX.x, z: JUKEBOX.z, hx: 0.46, hz: 0.46 },
  // Wall pieces
  { x: -W + 0.08, z: CUE_RACK.z, hx: 0.08, hz: CUE_RACK.w / 2 },
  { x: 0, z: -D + DRINK_RAIL.depth / 2, hx: DRINK_RAIL.hx, hz: DRINK_RAIL.depth / 2 },
  { x: TV_STAND.x, z: TV_STAND.z, hx: TV_STAND.w / 2, hz: TV_STAND.d / 2 },
  ...BENCHES.map((b) => ({ x: b.x, z: b.z, hx: b.d / 2, hz: b.w / 2 })),
  // Bin and plants
  { x: BIN.x, z: BIN.z, hx: BIN.r + 0.02, hz: BIN.r + 0.02 },
  ...PLANTS.map((p) => ({ x: p.x, z: p.z, hx: 0.22, hz: 0.22 })),
];

/** Furniture footprints in the x/z plane. Read by Rig.tsx every frame. */
export let ROOM_BLOCKERS = blockers();

/** Pushes a point (the player's feet) out of every furniture footprint, padded by `radius`. */
export function resolveRoomCollision(p: { x: number; z: number }, radius: number): void {
  for (const b of ROOM_BLOCKERS) {
    const ox = b.hx + radius - Math.abs(p.x - b.x);
    const oz = b.hz + radius - Math.abs(p.z - b.z);
    if (ox <= 0 || oz <= 0) continue;
    if (ox < oz) p.x += Math.sign(p.x - b.x || 1) * ox;
    else p.z += Math.sign(p.z - b.z || 1) * oz;
  }
}

/** Where the player is allowed to stand. */
const bounds = () => ({ minX: -W + 0.45, maxX: W - 1.0, minZ: -D + 0.4, maxZ: D - 0.4 });
export let PLAYER_BOUNDS = bounds();

// ---------------------------------------------------------------- physics colliders

/** Bed up to the cloth, then the cushions and the higher wooden rails around it, so things
 *  land on the cloth among the balls. */
export function tableColliders({ hx, hz, height, noseHeight, railTop, cushionWidth, railWidth }: TableSpec): ColliderBox[] {
  const inX = hx + cushionWidth;
  const inZ = hz + cushionWidth;
  const outX = inX + railWidth;
  const outZ = inZ + railWidth;
  const cushion = { y: height + noseHeight / 2, hy: noseHeight / 2, on: "rail" as const };
  const rail = { y: height + railTop / 2, hy: railTop / 2 };
  return [
    { x: 0, y: height / 2, z: 0, hx: outX, hy: height / 2, hz: outZ, on: "cloth" },
    ...[-1, 1].flatMap((s): ColliderBox[] => [
      { ...cushion, x: s * (hx + cushionWidth / 2), z: 0, hx: cushionWidth / 2, hz },
      { ...cushion, x: 0, z: s * (hz + cushionWidth / 2), hx, hz: cushionWidth / 2 },
      { ...rail, x: (s * (inX + outX)) / 2, z: 0, hx: railWidth / 2, hz: outZ },
      { ...rail, x: 0, z: (s * (inZ + outZ)) / 2, hx: outX, hz: railWidth / 2 },
    ]),
  ];
}

/** Seat, back and arms of a sofa against a side wall. */
function benchColliders({ x, z, ry, w, d, seat }: Bench): ColliderBox[] {
  const s = Math.sign(ry); // the back is towards -s
  return [
    { x: x + s * 0.06, y: seat / 2, z, hx: d / 2 - 0.06, hy: seat / 2, hz: w / 2, on: "soft" },
    { x: x - s * (d / 2 - 0.12), y: 0.62, z, hx: 0.12, hy: 0.24, hz: w / 2, on: "soft" },
    ...[-1, 1].map((e): ColliderBox => ({ x, y: 0.31, z: z + e * (w / 2 - 0.09), hx: d / 2, hy: 0.31, hz: 0.09, on: "soft" })),
  ];
}

const furnitureColliders = (): ColliderBox[] => {
  const { sofa: S, armchair: A, coffee: C } = LOUNGE;
  return [
  // Bar counter, back bar cabinet and the bottle shelves
  { x: BAR.x, y: BAR.top / 2, z: BAR.z, hx: BAR.hx + 0.05, hy: BAR.top / 2, hz: BAR.hz + 0.05 },
  { x: BAR.backX, y: 0.45, z: BAR.z, hx: 0.23, hy: 0.45, hz: 1.9 },
  { x: W - 0.11, y: 1.65, z: BAR.z, hx: 0.11, hy: 0.75, hz: 1.8, on: "glass" },
  { x: BELL.x, y: BELL.y + 0.03, z: BELL.z, hx: 0.04, hy: 0.03, hz: 0.04, on: "metal" },
  // Sofa: seat, back, arms
  { x: S.x, y: S.seat / 2, z: S.z + 0.06, hx: S.w / 2, hy: S.seat / 2, hz: S.d / 2 - 0.06, on: "soft" },
  { x: S.x, y: 0.62, z: S.z - S.d / 2 + 0.12, hx: S.w / 2, hy: 0.24, hz: 0.12, on: "soft" },
  { x: S.x - S.w / 2 + 0.09, y: 0.31, z: S.z, hx: 0.09, hy: 0.31, hz: S.d / 2, on: "soft" },
  { x: S.x + S.w / 2 - 0.09, y: 0.31, z: S.z, hx: 0.09, hy: 0.31, hz: S.d / 2, on: "soft" },
  // Armchair (faces +x): seat, back, arms
  { x: A.x + 0.05, y: A.seat / 2, z: A.z, hx: A.d / 2 - 0.05, hy: A.seat / 2, hz: A.w / 2, on: "soft" },
  { x: A.x - A.d / 2 + 0.11, y: 0.6, z: A.z, hx: 0.11, hy: 0.24, hz: A.w / 2, on: "soft" },
  { x: A.x, y: 0.31, z: A.z - A.w / 2 + 0.08, hx: A.d / 2, hy: 0.31, hz: 0.08, on: "soft" },
  { x: A.x, y: 0.31, z: A.z + A.w / 2 - 0.08, hx: A.d / 2, hy: 0.31, hz: 0.08, on: "soft" },
  // Coffee table top (legs are open underneath for rolling balls)
  { x: C.x, y: C.h - 0.03, z: C.z, hx: C.w / 2, hy: 0.03, hz: C.d / 2 },
  { x: C.x, y: 0.12, z: C.z, hx: C.w / 2 - 0.06, hy: 0.02, hz: C.d / 2 - 0.06 },
  // Floor lamp pole
  { x: LOUNGE.lamp.x, y: 0.82, z: LOUNGE.lamp.z, hx: 0.06, hy: 0.82, hz: 0.06, on: "metal" },
  // Jukebox
  { x: JUKEBOX.x, y: JUKEBOX.h / 2, z: JUKEBOX.z, hx: JUKEBOX.w / 2, hy: JUKEBOX.h / 2, hz: JUKEBOX.d / 2, ry: JUKEBOX.ry },
  // Cue rack ledge and backboard
  { x: -W + 0.07, y: 0.85, z: CUE_RACK.z, hx: 0.07, hy: 0.65, hz: CUE_RACK.w / 2 },
  { x: -W + 0.1, y: CUE_RACK.ledgeY - 0.02, z: CUE_RACK.z, hx: 0.1, hy: 0.02, hz: CUE_RACK.w / 2 },
  // Drink rail
  { x: 0, y: DRINK_RAIL.y - 0.02, z: -D + DRINK_RAIL.depth / 2, hx: DRINK_RAIL.hx, hy: 0.02, hz: DRINK_RAIL.depth / 2 },
  // TV cart: top and lower shelf
  { x: TV_STAND.x, y: TV_STAND.top - 0.02, z: TV_STAND.z, hx: TV_STAND.w / 2, hy: 0.02, hz: TV_STAND.d / 2 },
  { x: TV_STAND.x, y: 0.19, z: TV_STAND.z, hx: TV_STAND.w / 2, hy: 0.1, hz: TV_STAND.d / 2 },
  // Plant pots
  ...PLANTS.map((p) => ({ x: p.x, y: 0.22, z: p.z, hx: 0.19, hy: 0.22, hz: 0.19, on: "pot" as const })),
  ...BENCHES.flatMap(benchColliders),
];
};
export let FURNITURE_COLLIDERS = furnitureColliders();

/** Bar stools as cylinders: [halfHeight, radius] at each stool. */
export const STOOL_COLLIDERS = BAR.stoolZ.map((z) => ({ x: BAR.stoolX, z, hh: BAR.stoolH / 2, r: BAR.stoolR }));

// ---------------------------------------------------------------- props

export type PropKind = "bottle" | "paper" | "rubber" | "chalk" | "cushion" | "tv" | "dart" | "coaster" | "magazine" | "tape" | "cue" | "die" | "eightball" | "can";

export type PropSpawn = {
  id: string;
  kind: PropKind;
  pos: [number, number, number];
  /** Euler rotation in radians. */
  rot?: [number, number, number];
  /** Its main material, for kinds that come in several looks. */
  skin?: RoomMatKey;
  /** Hangs, stands or lies in its place, out of the simulation, until someone takes it. */
  mounted?: boolean;
  /** Left out when room detail is off. */
  detail?: boolean;
};

const counterY = BAR.top;
const PI = Math.PI;
/** Half the length of a dart, and how deep its point goes into the board. */
export const DART = { half: 0.075, depth: 0.012 };
export const CUE_STICK = 1.42;
/** Edge of a die, a big one. */
export const DIE = 0.04;
export const EIGHTBALL_R = 0.05;
const RACK_WOODS: RoomMatKey[] = ["walnut", "ivory", "walnutDark", "walnut", "leatherDark", "ivory", "walnutDark", "walnut"];
/** Distance between cans that stand side by side, and their height. */
export const CAN = { r: 0.033, h: 0.12, gap: 0.068 };
const CAN_SKINS: RoomMatKey[] = ["leather", "rubber", "leather", "chalk", "rubber", "leather"];
const TAPE_SKINS: RoomMatKey[] = ["jukeGrille", "leather", "jukeGrille", "fabric", "jukeGrille"];

/** Where the bottles stand (their feet) and what they're made of. New ones go last: the number is their name online. */
const bottles = (): [RoomMatKey, number, number, number][] => {
  const { coffee: C } = LOUNGE;
  const bar = (glass: RoomMatKey, back: number, z: number): [RoomMatKey, number, number, number] => [glass, BAR.x - back, counterY, z];
  const rail = (glass: RoomMatKey, x: number): [RoomMatKey, number, number, number] => [glass, x, DRINK_RAIL.y, -D + 0.12];
  return [
    bar("glassAmber", 0.12, -1.0),
    bar("glassGreen", 0.08, -0.72),
    bar("glassAmber", 0.14, 1.25),
    rail("glassGreen", -0.9),
    bar("glassAmber", 0.16, -1.36),
    bar("glassClear", 0.05, -1.2),
    bar("glassBlue", 0.04, -0.58),
    bar("glassBlue", 0.05, 1.02),
    bar("glassClear", 0.05, 1.42),
    rail("glassClear", -1.75),
    rail("glassAmber", 0.1),
    rail("glassGreen", 1.25),
    rail("glassBlue", 1.85),
    ["glassAmber", C.x + 0.43, C.h, C.z - 0.16],
    // On the floor by the sofas of the hall, at the end nearest the middle of the room
    ...BENCHES.map((b, i): [RoomMatKey, number, number, number] => [i % 2 ? "glassGreen" : "glassAmber", b.x, 0, b.z - Math.sign(b.z) * (b.w / 2 + 0.14)]),
  ];
};

/** Three cans, two on top of them, and one on top of those. */
const cans = (): PropSpawn[] =>
  [[0, 0], [1, 0], [2, 0], [0.5, 1], [1.5, 1], [1, 2]].map(([side, row], i) => ({
    id: `can-${i + 1}`,
    kind: "can",
    skin: CAN_SKINS[i],
    pos: [BAR.x + 0.05, counterY + CAN.h * (row + 0.5), 1.9 + side * CAN.gap],
    detail: true,
  }));

const propSpawns = (): PropSpawn[] => {
  const { sofa: S, coffee: C } = LOUNGE;
  return [
  ...bottles().map(([skin, x, y, z], i): PropSpawn => ({ id: `bottle-${i + 1}`, kind: "bottle", skin, pos: [x, y + 0.135, z] })),
  ...cans(),
  { id: "die-1", kind: "die", pos: [C.x + 0.02, C.h + DIE / 2, C.z + 0.14], rot: [0, 0.4, 0] },
  { id: "die-2", kind: "die", pos: [C.x + 0.1, C.h + DIE / 2, C.z + 0.2], rot: [PI / 2, 0, 0.9] },
  { id: "eightball-1", kind: "eightball", pos: [C.x - 0.4, C.h + EIGHTBALL_R, C.z + 0.14] },
  { id: "paper-1", kind: "paper", pos: [C.x + 0.28, C.h + 0.046, C.z + 0.08] },
  { id: "paper-2", kind: "paper", pos: [C.x - 0.2, C.h + 0.046, C.z - 0.1] },
  { id: "paper-3", kind: "paper", pos: [BIN.x - 0.6, 0.046, BIN.z + 0.35] },
  { id: "rubber-1", kind: "rubber", pos: [-3.5, 0.061, -D + 2.25] },
  { id: "chalk-1", kind: "chalk", pos: [0.55, DRINK_RAIL.y + 0.0125, -D + 0.12] },
  { id: "chalk-2", kind: "chalk", pos: [-W + 0.11, CUE_RACK.ledgeY + 0.0125, CUE_RACK.z + 0.45] },
  { id: "cushion-1", kind: "cushion", pos: [S.x + 0.55, S.seat + 0.075, S.z + 0.02], rot: [-0.35, 0.3, 0] },
  { id: "tv-1", kind: "tv", pos: [TV_STAND.x, TV_STAND.top + 0.18, TV_STAND.z], rot: [0, TV_STAND.ry, 0] },
  ...([[-0.04, 0.06], [0.07, -0.02], [-0.02, -0.11]] as const).map(
    ([x, y], i): PropSpawn => ({
      id: `dart-${i + 1}`,
      kind: "dart",
      pos: [DARTBOARD.x + x, DARTBOARD.y + y, DARTBOARD.faceZ + DART.depth - DART.half],
      mounted: true,
    }),
  ),
  ...[-1.55, -0.4, 0.9, 1.7].map(
    (z, i): PropSpawn => ({ id: `coaster-${i + 1}`, kind: "coaster", pos: [BAR.x - 0.16, counterY + 0.002, z], mounted: true, detail: true }),
  ),
  // House cues in the rack
  ...RACK_WOODS.map(
    (skin, i): PropSpawn => ({
      id: `cue-${i + 1}`,
      kind: "cue",
      skin,
      pos: [-W + 0.06, CUE_RACK.ledgeY + CUE_STICK / 2, CUE_RACK.z + CUE_RACK.w / 2 - 0.14 - i * ((CUE_RACK.w - 0.28) / 7)],
      rot: [0, 0, -0.02],
      mounted: true,
      detail: true,
    }),
  ),
  // Tapes under the TV: a row and one lying flat
  ...TAPE_SKINS.map(
    (skin, i): PropSpawn => ({ id: `tape-${i + 1}`, kind: "tape", skin, pos: [TV_STAND.x + 0.2 - i * 0.031, 0.2275, TV_STAND.z - 0.05], rot: [0, PI, 0], mounted: true, detail: true }),
  ),
  { id: "tape-6", kind: "tape", skin: "jukeGrille", pos: [TV_STAND.x - 0.1, 0.189, TV_STAND.z - 0.05], rot: [PI / 2, PI / 2, 0], mounted: true, detail: true },
  // Magazines on the shelf of the coffee table
  { id: "magazine-1", kind: "magazine", skin: "fabric", pos: [C.x - 0.2, 0.136, C.z + 0.02], rot: [0, 0.2, 0], mounted: true, detail: true },
  { id: "magazine-2", kind: "magazine", skin: "ivory", pos: [C.x - 0.18, 0.148, C.z], rot: [0, -0.1, 0], mounted: true, detail: true },
];
};
export let PROP_SPAWNS = propSpawns();

/** Lays out the room. What is drawn or simulated from it has to be mounted again afterwards. */
export function setRoom(kind: RoomKind): void {
  KIND = kind;
  Object.assign(ROOM, ROOM_SIZE[kind]);
  D = ROOM.halfZ;
  LOUNGE = lounge();
  JUKEBOX = jukebox();
  JUKEBOX_FRONT = jukeboxFront();
  DARTBOARD = dartboard();
  BIN = bin();
  TV_STAND = tvStand();
  BENCHES = benches();
  PLANTS = plants();
  ROOM_BLOCKERS = blockers();
  PLAYER_BOUNDS = bounds();
  FURNITURE_COLLIDERS = furnitureColliders();
  PROP_SPAWNS = propSpawns();
}

export const PROP_LABELS: Record<PropKind, string> = {
  bottle: "bottle",
  paper: "paper ball",
  rubber: "rubber ball",
  chalk: "chalk",
  cushion: "cushion",
  tv: "TV",
  dart: "dart",
  coaster: "coaster",
  magazine: "magazine",
  tape: "tape",
  cue: "house cue",
  die: "die",
  eightball: "magic 8-ball",
  can: "can",
};

