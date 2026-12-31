// Low-frequency game state that the HUD renders. Per-frame values live in runtime.ts.

import { create } from "zustand";
import type { BotLevel, GameState } from "./pool";

export type Mode = "bot" | "practice" | "online";
export type Control = "loading" | "lobby" | "walk" | "placing" | "aim" | "shooting" | "over";
export type AvatarLook = { color: string; hat: string; cue: string };
export type SeatInfo = { userId?: string; name: string; avatar: AvatarLook; isBot?: boolean; connected?: boolean };
export type Banner = { id: number; text: string; tone: "info" | "good" | "foul" | "win" | "lose" };

type GameStore = {
  mode: Mode;
  botLevel: BotLevel;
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
  overview: boolean;
  paused: boolean;
  matchCode: string | null;
  opponentThinking: boolean;
  error: string | null;
  rematchRequested: boolean;
};

const initial: GameStore = {
  mode: "bot",
  botLevel: "medium",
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
  overview: false,
  paused: false,
  matchCode: null,
  opponentThinking: false,
  error: null,
  rematchRequested: false,
};

export const useGame = create<GameStore>(() => ({ ...initial }));

let bannerId = 0;
export function showBanner(text: string, tone: Banner["tone"] = "info"): void {
  if (!text) return;
  useGame.setState({ banner: { id: ++bannerId, text, tone } });
}

export function resetGameStore(): void {
  useGame.setState({ ...initial });
}

export function isMyTurn(): boolean {
  const s = useGame.getState();
  if (!s.game) return false;
  if (s.mode === "practice") return true;
  return s.game.turn === s.mySeat;
}
