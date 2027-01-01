// What to tell the player in each game: the rules before the break, then what to hit on every turn.

import type { Rules } from "@/lib/games";
import { ballName } from "./ballset";
import type { GameState } from "./pool";

const SNOOKER = [
  "Pot a red (1 point), then any color (2 to 7), then a red again.",
  "Colors come back until the reds are gone. Then pot them in order, yellow to black.",
  "Hitting the wrong ball first gives the other player at least 4 points.",
  "When the black goes down, the most points wins.",
];

/** Shown until the first shot of a rack. */
export const HOW_TO_PLAY: Record<Rules, readonly string[]> = {
  eight_ball: [
    "After the break, the first ball potted decides who has solids (1 to 7) and who has stripes (9 to 15).",
    "Hit one of your own balls first. Then a ball has to drop or touch a cushion.",
    "Clear your balls, then pot the 8 to win. Potting the 8 early loses.",
    "After a foul, the other player puts the cue ball anywhere.",
  ],
  nine_ball: [
    "Always hit the lowest ball on the table first, on the break too.",
    "Do that and any ball that drops counts. You shoot again.",
    "Whoever pots the 9 wins, even early off another ball.",
    "After a foul, the other player puts the cue ball anywhere.",
  ],
  snooker: SNOOKER,
  snooker_ten: SNOOKER,
  snooker_six: SNOOKER,
};

const EIGHT = 8;
const isSolid = (id: number) => id >= 1 && id < EIGHT;
const isRed = (id: number) => id >= 1 && id <= 15;

/** Balls the shooter may hit first. Same as `Game::legal_targets` in pool-core, plus the free-for-all 8-ball break. */
export function legalTargets(game: GameState): number[] {
  const up = game.balls.flatMap((b, id) => (id > 0 && b.on_table ? [id] : []));
  if (game.rules === "nine_ball") return up.slice(0, 1);
  if (game.snooker) {
    const { on, free_ball } = game.snooker;
    if (free_ball) return up;
    return up.filter((id) => (on === "red" ? isRed(id) : on === "colour" ? !isRed(id) : id === on.only));
  }
  if (game.phase === "break") return up;
  const group = game.groups?.[game.turn];
  if (!group) return up.filter((id) => id !== EIGHT);
  const mine = up.filter((id) => id !== EIGHT && isSolid(id) === (group === "solids"));
  return mine.length ? mine : [EIGHT];
}

/** What has to be hit first, to go after "Hit". */
function target(game: GameState): string {
  if (game.snooker) {
    const { on, free_ball } = game.snooker;
    if (free_ball) return "any ball";
    return on === "red" ? "a red" : on === "colour" ? "a color" : `the ${ballName(on.only, "snooker")}`;
  }
  const [first, ...more] = legalTargets(game);
  if (!more.length) return `the ${first}`;
  const group = game.groups?.[game.turn];
  return group ? (group === "solids" ? "a solid" : "a stripe") : "any ball except the 8";
}

/** What to do with this shot. */
export function shotTip(game: GameState): string {
  const breaking = game.phase === "break";
  if (game.snooker) {
    const { on, free_ball } = game.snooker;
    if (free_ball) return `Free ball: hit any ball first. It counts as ${typeof on === "object" ? `the ${ballName(on.only, "snooker")}` : "a red"}.`;
    if (breaking) return "Your break. Hit a red first.";
    if (on === "red") return "Hit a red first. Potting it is 1 point.";
    if (on === "colour") return "Now hit any color: yellow 2, green 3, brown 4, blue 5, pink 6, black 7.";
    return `Hit the ${ballName(on.only, "snooker")} first. Potting it is ${on.only - 14} points.`;
  }
  const only = legalTargets(game);
  if (game.rules === "nine_ball") {
    if (breaking) return `Your break. Hit the ${only[0]} first.`;
    return only[0] === 9 ? "Only the 9 is left. Pot it to win." : `Hit the ${only[0]} first. Then any ball that drops counts.`;
  }
  if (breaking) return "Your break. Hit the rack hard.";
  const group = game.groups?.[game.turn];
  if (!group) return "Hit any ball except the 8. The first one potted decides solids or stripes.";
  if (only[0] === EIGHT) return "Your balls are gone. Pot the 8 to win.";
  return group === "solids" ? "Hit a solid first, 1 to 7." : "Hit a stripe first, 9 to 15.";
}

/** Where the cue ball may go. */
export function placeTip(game: GameState): string {
  if (!game.kitchen_only) return "Put the cue ball anywhere on the cloth.";
  return game.snooker ? "Put the cue ball inside the D." : "Put the cue ball behind the line.";
}

/** A warning when the cue points at a ball that would be a foul. */
export function wrongBall(game: GameState, aimedAt: number | null): string | null {
  if (aimedAt === null || legalTargets(game).includes(aimedAt)) return null;
  const grouped = game.rules === "eight_ball" && game.groups && aimedAt !== EIGHT;
  const name = game.snooker && isRed(aimedAt) ? "a red" : grouped ? (isSolid(aimedAt) ? "a solid" : "a stripe") : `the ${ballName(aimedAt, game.rules)}`;
  return `That's ${name}. Hit ${target(game)} first.`;
}
