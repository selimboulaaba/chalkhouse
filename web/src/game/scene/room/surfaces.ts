// What part of the room a prop just touched, for the sound it makes. Colliders carry a name.

import { ROOM } from "../../core/constants";
import { ROOM_TABLES } from "../../core/tables";
import { surfaceOfProp, type SurfaceName } from "../../systems/impacts";
import { ballOf, isBody } from "./Hitboxes";
import { BAR, BIN, DARTBOARD, LOUNGE, tableRug, type PropKind } from "./layout";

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
const rugs = () => [...ROOM_TABLES.map((t) => ({ x: 0, z: t.z, ...tableRug(t.spec) })), LOUNGE.rug];
/** Height of the cloth nearest to `p`. */
const clothAt = (p: P): number => ROOM_TABLES.reduce((a, b) => (Math.abs(b.z - p.z) < Math.abs(a.z - p.z) ? b : a)).spec.height;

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
  if (name.startsWith(TABLE)) return p.y < clothAt(p) ? "wood" : (name.slice(TABLE.length) as SurfaceName); // below the cloth: the frame
  if (name === STOOL) return p.y > BAR.stoolH - 0.04 ? "soft" : "metal";
  if (name === WALL) return atDartboard(p) ? "dartboard" : p.y < WAINSCOT ? "wood" : "wall";
  if (inBin(p)) return "bin";
  return rugs().some((r) => Math.abs(p.x - r.x) < r.w / 2 && Math.abs(p.z - r.z) < r.d / 2) ? "carpet" : "boards";
}
