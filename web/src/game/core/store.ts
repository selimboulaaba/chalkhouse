// Low-frequency game state that the HUD renders. Per-frame values live in runtime.ts.

import { create } from "zustand";
import { keep } from "./keep";
import type { Rules } from "@/lib/games";
import type { RewardGrant, SabotageId } from "@/lib/economy";
import type { BotLevel, GameState } from "./pool";

export type Mode = "bot" | "practice" | "online";
export type Control = "loading" | "lobby" | "walk" | "placing" | "aim" | "shooting" | "over";
export type AvatarLook = { color: string; hat: string; cue: string; cloth?: string; character?: string; top?: string; bottom?: string; shoes?: string; glasses?: string; top_color?: string; bottom_color?: string; shoes_color?: string; hat_color?: string };
export type SeatInfo = { userId?: string; name: string; avatar: AvatarLook; isBot?: boolean; connected?: boolean };
export type SeatStats = { shots: number; potted: number; fouls: number };
export type Banner = { id: number; text: string; tone: "info" | "good" | "foul" | "win" | "lose" };

type GameStore = {
  mode: Mode;
  /** Which game this table plays. */
  rules: Rules;
  botLevel: BotLevel;
  /** Ball the cue points at while aiming. Null with the aim guide off: then you judge it yourself. */
  aimedBall: number | null;
  mySeat: number;
  seats: [SeatInfo | null, SeatInfo | null];
  control: Control;
  game: GameState | null;
  banner: Banner | null;
  power: number;
  spinX: number;
  spinY: number;
  canStepUp: boolean;
  pointerLocked: boolean;
  paused: boolean;
  matchCode: string | null;
  opponentThinking: boolean;
  error: string | null;
  rematchRequested: boolean;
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
  mode: "bot",
  rules: "eight_ball",
  botLevel: "medium",
  aimedBall: null,
  mySeat: 0,
  seats: [null, null],
  control: "loading",
  game: null,
  banner: null,
  power: 0,
  spinX: 0,
  spinY: 0,
  canStepUp: false,
  pointerLocked: false,
  paused: false,
  matchCode: null,
  opponentThinking: false,
  error: null,
  rematchRequested: false,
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

export function isMyTurn(): boolean {
  const s = useGame.getState();
  if (!s.game) return false;
  if (s.mode === "practice") return true;
  return s.game.turn === s.mySeat;
}
