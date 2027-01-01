// The games you can play. Ids mirror pool-core's `Rules`.

export type Rules = 'eight_ball' | 'nine_ball' | 'snooker' | 'snooker_ten' | 'snooker_six';

export const GAMES: readonly { id: Rules; name: string; blurb: string }[] = [
  { id: 'eight_ball', name: '8-ball', blurb: 'Solids or stripes, then the 8.' },
  { id: 'nine_ball', name: '9-ball', blurb: 'Hit the lowest ball first. Whoever pots the 9 wins.' },
  { id: 'snooker', name: 'Snooker', blurb: 'A full frame with 15 reds, on a full-size table. Most points wins.' },
  { id: 'snooker_ten', name: '10-red snooker', blurb: 'The full-size table with 10 reds, for a shorter frame.' },
  { id: 'snooker_six', name: '6-red snooker', blurb: 'The full-size table with 6 reds, the quickest frame.' },
];

/** Reds in each kind of snooker. */
export const SNOOKER_REDS: Partial<Record<Rules, number>> = { snooker: 15, snooker_ten: 10, snooker_six: 6 };

/** Any kind of snooker: the big table, points, plain balls. */
export const isSnooker = (rules: Rules): boolean => rules in SNOOKER_REDS;

/** Missing or unknown (old links, older servers) means 8-ball. */
export const parseRules = (id: unknown): Rules => GAMES.find((g) => g.id === id)?.id ?? 'eight_ball';

/** For the middle of a sentence: "8-ball", "snooker". */
export const gameName = (id: unknown): string => GAMES.find((g) => g.id === parseRules(id))!.name.toLowerCase();
