import type { SVGProps } from 'react';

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

const RACK = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];

/** The full rack, apex up. */
export function RackArt(props: SVGProps<SVGSVGElement>) {
  let k = 0;
  return (
    <svg viewBox="-290 -60 580 515" aria-hidden="true" focusable="false" {...props}>
      {Array.from({ length: 5 }, (_, row) =>
        Array.from({ length: row + 1 }, (_, i) => {
          const n = RACK[k++];
          return (
            <g key={n} transform={`translate(${(i - row / 2) * 116} ${row * 100})`}>
              <BallFace n={n} />
            </g>
          );
        }),
      )}
    </svg>
  );
}
