// Low-frequency game state that the HUD renders. Per-frame values live in runtime.ts.

import { create } from "zustand";
import { keep } from "./keep";
import type { Rules } from "@/lib/games";
import type { RewardGrant, SabotageId } from "@/lib/economy";
import type { BotLevel, GameState } from "./pool";

export type Mode = "bot" | "practice" | "online";
export type Control = "loading" | "walk" | "placing" | "aim" | "shooting" | "over";
export type AvatarLook = { color: string; hat: string; cue: string; cloth?: string; character?: string; top?: string; bottom?: string; shoes?: string; glasses?: string; top_color?: string; bottom_color?: string; shoes_color?: string; hat_color?: string };
export type SeatInfo = { userId?: string; name: string; avatar: AvatarLook; isBot?: boolean; connected?: boolean };
export type SeatStats = { shots: number; potted: number; fouls: number };
export type Banner = { id: number; text: string; tone: "info" | "good" | "foul" | "win" | "lose" };

type GameStore = {
  /** Something was started: there is a room to show. */
  ready: boolean;
  mode: Mode;
  /** Number of the table you are at. 0 in the small room. */
  table: number;
  /** Which game it plays. */
  rules: Rules;
  botLevel: BotLevel;
  /** Ball the cue points at while aiming. Null with the aim guide off: then you judge it yourself. */
  aimedBall: number | null;
  /** Your side at this table, or -1 when you only watch. */
  mySeat: number;
  /** Who plays on each side; in doubles whoever shoots next there. `teams` has all of them. */
  seats: [SeatInfo | null, SeatInfo | null];
  teams: [SeatInfo[], SeatInfo[]];
  /** You are the one of your side who shoots next. */
  up: boolean;
  control: Control;
  game: GameState | null;
  banner: Banner | null;
  power: number;
  spinX: number;
  spinY: number;
  canStepUp: boolean;
  pointerLocked: boolean;
  paused: boolean;
  opponentThinking: boolean;
  error: string | null;
  /** Per-seat stats for the current rack. */
  stats: [SeatStats, SeatStats];
  /** Item picked from the hotbar, ready to throw or trigger. */
  selectedItem: SabotageId | null;
  /** An item is in the air ("flight") or knocking the balls around ("shock"). */
  itemPhase: "flight" | "shock" | null;
  /** An item was used while the balls rolled and goes off when they stop. */
  itemQueued: boolean;
  /** What the finished rack paid, once known. */
  reward: RewardGrant | null;
  /** "none": the rack paid nothing (daily cap, offline). */
  rewardStatus: "idle" | "pending" | "none";
};

const emptyStats = (): [SeatStats, SeatStats] => [
  { shots: 0, potted: 0, fouls: 0 },
  { shots: 0, potted: 0, fouls: 0 },
];

const initial: GameStore = {
  ready: false,
  mode: "bot",
  table: 0,
  rules: "eight_ball",
  botLevel: "medium",
  aimedBall: null,
  mySeat: 0,
  seats: [null, null],
  teams: [[], []],
  up: true,
  control: "loading",
  game: null,
  banner: null,
  power: 0,
  spinX: 0,
  spinY: 0,
  canStepUp: false,
  pointerLocked: false,
  paused: false,
  opponentThinking: false,
  error: null,
  stats: emptyStats(),
  selectedItem: null,
  itemPhase: null,
  itemQueued: false,
  reward: null,
  rewardStatus: "idle",
};

export const useGame = keep("game-store", () => create<GameStore>(() => ({ ...initial })));

let bannerId = 0;
export function showBanner(text: string, tone: Banner["tone"] = "info"): void {
  if (!text) return;
  useGame.setState({ banner: { id: ++bannerId, text, tone } });
}

export function resetGameStore(): void {
  useGame.setState({ ...initial, stats: emptyStats() });
}

export function resetStats(): void {
  useGame.setState({ stats: emptyStats() });
}

/** It's your shot. Also a selector: `useGame(myTurn)`. */
export const myTurn = (s: Pick<GameStore, "game" | "mode" | "mySeat" | "up">): boolean => !!s.game && (s.mode === "practice" || (s.game.turn === s.mySeat && s.up));
export const isMyTurn = (): boolean => myTurn(useGame.getState());

/** "Ann & Ben". */
export const teamName = (team: readonly SeatInfo[]): string => team.map((p) => p.name).join(" & ");
