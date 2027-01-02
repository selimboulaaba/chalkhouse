// What happens at each table: the one you are at runs in the director, the others in
// sideTable.ts. Whatever draws a table or a player's shot asks here.

import type { TableState } from "@/lib/types";
import type { Rules } from "@/lib/games";
import { keep } from "./keep";
import type { GameState } from "./pool";
import { rt, type AvatarRuntime, type CueRuntime } from "./runtime";
import { useGame } from "./store";
import { specOf, tableFor, TABLE_Z, type TableSpec } from "./tables";

/** Where the balls of a table are drawn, and the shot they are rolling from. */
export type BallRun = Pick<typeof rt, "playback" | "ballDrop" | "ballPos" | "ballVel" | "ballUp" | "ballMoving">;

/** What a table you aren't at shows right now. */
export type SideView = { table: number; z: number; game: GameState | null; cue: CueRuntime; balls: BallRun };
/** By table number. The one of the table you are at is there too, but asleep. */
export const sideViews = keep("side-views", () => [] as SideView[]);

const isFocus = (table: number): boolean => useGame.getState().table === table || !sideViews[table];

export const gameAt = (table: number): GameState | null => (isFocus(table) ? useGame.getState().game : sideViews[table].game);
export const ballsAt = (table: number): BallRun => (isFocus(table) ? rt : sideViews[table].balls);

export type Stand = { game: GameState; spec: TableSpec; z: number; cue: CueRuntime };

/** The table this player has a place at, if its game is known. */
export function standOf(body: AvatarRuntime): Stand | null {
  if (body.table < 0) return null;
  const { game, rules, table } = useGame.getState();
  if (body.table === table) return game && { game, spec: tableFor(rules), z: TABLE_Z, cue: rt.cue };
  const side = sideViews[body.table];
  return side?.game ? { game: side.game, spec: tableFor(side.game.rules), z: side.z, cue: side.cue } : null;
}

/** The cue this player has on a ball, wherever it is. */
export function shotOf(body: AvatarRuntime): Omit<Stand, "game"> & { game: GameState | null } | null {
  if (rt.cue.owner === body) {
    const { game, rules } = useGame.getState();
    return { game, spec: tableFor(rules), z: TABLE_Z, cue: rt.cue };
  }
  const side = sideViews.find((v) => v.cue.owner === body);
  return side ? { game: side.game, spec: specOf(side.table), z: side.z, cue: side.cue } : null;
}

/** Everybody you see: you and the others. */
export const bodies = (): AvatarRuntime[] => [rt.me, ...rt.people];
export const bodyOfUser = (userId: string | null | undefined): AvatarRuntime | null => (userId ? (bodies().find((b) => b.userId === userId) ?? null) : null);
export const bodyOfSlot = (slot: number): AvatarRuntime | null => bodies().find((b) => b.slot === slot) ?? null;

/** Who plays at a table, and who of each side shoots next. */
export function seatBodies(table: number, { places, up }: Pick<TableState, "places" | "up">): void {
  for (const b of bodies()) {
    const side = places.findIndex((s) => s.some((p) => p?.user_id === b.userId));
    if (side >= 0 && b.userId) Object.assign(b, { table, side, up: up[side] === b.userId });
    else if (b.table === table) Object.assign(b, { table: -1, up: false });
  }
}

/** The one a side's next shot belongs to. */
export const shooterBody = (table: number, side: number): AvatarRuntime | null => bodies().find((b) => b.table === table && b.side === side && b.up) ?? null;

/** Balls in their rack, for a table nobody plays at. Filled when the hall opens. */
export const racks = keep("racks", () => new Map<Rules, GameState>());
