import type { Rules } from '@/lib/games';

/** Flat colors for the drawn set (the 3D balls keep their own). */
export const BALL_FLAT: Record<number, string> = {
  1: '#FFC62E',
  2: '#2E6BD9',
  3: '#E5432B',
  4: '#7A4BC2',
  5: '#FF8A2A',
  6: '#1C8F5A',
  7: '#8C2F3B',
  8: '#141416',
};

export const SNOOKER_RED = '#C4302B';

const STRIPE = 'M-49.2 -27.5A56.4 56.4 0 0 0 -49.2 27.5L49.2 27.5A56.4 56.4 0 0 0 49.2 -27.5Z';

/** One flat pool ball on a circle of radius 56.4, centered on 0,0. n = 0 is the cue ball. */
export function BallFace({ n }: { n: number }) {
  const stripe = n > 8;
  const color = BALL_FLAT[stripe ? n - 8 : n];
  return (
    <>
      <circle r="56.4" fill={n === 0 || stripe ? '#F5F5F6' : color} />
      {stripe ? <path d={STRIPE} fill={color} /> : null}
      {/* A thin edge in the text color: the 8 shows on black, and the stripes on white. */}
      <circle r="55.4" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
      {n > 0 ? (
        <>
          <circle r="25" fill="#F5F5F6" />
          <text
            textAnchor="middle"
            dy="0.36em"
            fontSize={n > 9 ? 25 : 30}
            letterSpacing={n > 9 ? -2 : 0}
            fill="#141416"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {n}
          </text>
        </>
      ) : null}
    </>
  );
}

/** Rows of snooker reds, which have no numbers. */
function reds(rows: number): null[][] {
  return Array.from({ length: rows }, (_, i) => Array.from({ length: i + 1 }, () => null));
}

/** The full rack of each game, apex first. null is a red. */
export const RACKS: Record<Rules, (number | null)[][]> = {
  eight_ball: [[1], [9, 2], [10, 8, 3], [11, 7, 14, 4], [5, 13, 15, 6, 12]],
  nine_ball: [[1], [4, 2], [6, 9, 7], [3, 5], [8]],
  snooker: reds(5),
  snooker_ten: reds(4),
  snooker_six: reds(3),
};
