// What part of the room a prop just touched, for the sound it makes. Colliders carry a name.

import { ROOM, TABLE_H } from "../../core/constants";
import { surfaceOfProp, type SurfaceName } from "../../systems/impacts";
import { ballOf, isBody } from "./Hitboxes";
import { BAR, BIN, DARTBOARD, LOUNGE, TABLE_RUG, type PropKind } from "./layout";

export const FLOOR = "floor";
export const WALL = "wall";
export const STOOL = "stool";
export const PLAYER = "player";
const PROP = "prop:";
const PART = "part:";
const TABLE = "pool-table:";

export const propName = (kind: PropKind): string => PROP + kind;
/** Furniture, and the pool table piece by piece. */
export const partName = (on: SurfaceName = "wood"): string => PART + on;
export const tableName = (on: SurfaceName = "wood"): string => TABLE + on;
/** Things that hit the table have reached it even when a ball was in the way. */
export const onTablePart = (name = ""): boolean => name.startsWith(TABLE) || ballOf(name) >= 0;

/** The lower part of the walls is paneled. */
const WAINSCOT = 1;
const RUGS = [
  { x: 0, z: 0, w: TABLE_RUG.w, d: TABLE_RUG.d },
  LOUNGE.rug,
];

type P = { x: number; y: number; z: number };

export const inBin = (p: P): boolean => p.y < BIN.h && Math.hypot(p.x - BIN.x, p.z - BIN.z) < BIN.r;

export const atDartboard = (p: P): boolean => p.z > ROOM.halfZ - 0.4 && Math.hypot(p.x - DARTBOARD.x, p.y - DARTBOARD.y) < DARTBOARD.r + 0.05;

/** `p` is where the prop is, `name` what it touched. */
export function surfaceAt(name: string | undefined, p: P): SurfaceName {
  if (!name) return "wood";
  if (name === PLAYER || isBody(name)) return "body";
  if (ballOf(name) >= 0) return "ball";
  if (name.startsWith(PROP)) return surfaceOfProp(name.slice(PROP.length) as PropKind);
  if (name.startsWith(PART)) return name.slice(PART.length) as SurfaceName;
  if (name.startsWith(TABLE)) return p.y < TABLE_H ? "wood" : (name.slice(TABLE.length) as SurfaceName); // below the cloth: the frame
  if (name === STOOL) return p.y > BAR.stoolH - 0.04 ? "soft" : "metal";
  if (name === WALL) return atDartboard(p) ? "dartboard" : p.y < WAINSCOT ? "wood" : "wall";
  if (inBin(p)) return "bin";
  return RUGS.some((r) => Math.abs(p.x - r.x) < r.w / 2 && Math.abs(p.z - r.z) < r.d / 2) ? "carpet" : "boards";
}
