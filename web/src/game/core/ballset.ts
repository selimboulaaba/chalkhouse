// Which balls are on the table in each game: colors, names, and what has to be hit next.

import { isSnooker, type Rules } from "@/lib/games";
import { BALL_COLORS } from "./constants";
import type { GameState } from "./pool";

/** Snooker colors by ball id, yellow (2 points) to black (7). */
export const SNOOKER_COLORS = [
  { id: 16, name: "yellow", color: "#E8B820" },
  { id: 17, name: "green", color: "#1B7040" },
  { id: 18, name: "brown", color: "#6B3D1E" },
  { id: 19, name: "blue", color: "#1D4FA0" },
  { id: 20, name: "pink", color: "#E58A9E" },
  { id: 21, name: "black", color: "#121212" },
] as const;
const RED = "#A81E1A";

export function ballColor(id: number, rules: Rules): string {
  if (!isSnooker(rules) || id === 0) return BALL_COLORS[id] ?? BALL_COLORS[0];
  return SNOOKER_COLORS.find((c) => c.id === id)?.color ?? RED;
}

/** Snooker balls are plain: no number, no stripe. */
export const isStripe = (id: number, rules: Rules): boolean => !isSnooker(rules) && id >= 9;

export function ballName(id: number, rules: Rules): string {
  if (id === 0) return "cue ball";
  if (!isSnooker(rules)) return String(id);
  return SNOOKER_COLORS.find((c) => c.id === id)?.name ?? "red";
}

/** What the shooter has to hit first, when the game decides that ("On the 3"). Null in 8-ball. */
export function ballOn(game: GameState): string | null {
  if (game.rules === "nine_ball") {
    const next = game.balls.findIndex((b, i) => i > 0 && b.on_table);
    return next > 0 ? `On the ${next}` : null;
  }
  if (!game.snooker) return null;
  const { on, free_ball } = game.snooker;
  if (free_ball) return "Free ball";
  if (on === "red") return "On a red";
  if (on === "colour") return "On any color";
  return `On the ${ballName(on.only, "snooker")}`;
}
