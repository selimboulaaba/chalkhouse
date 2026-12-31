// Top-down table with the one orchestrated entrance: the cue ball breaks the rack.
// Pure SVG + CSS. Each ball's resting place is its base position; the animation starts it in the rack.
// With reduced motion the balls simply sit where they came to rest.
import type { CSSProperties } from 'react';
import styles from './landing.module.css';

const W = 1000;
const H = 540;
const RAIL = 44;
const CLOTH = { x: RAIL, y: RAIL, w: W - RAIL * 2, h: H - RAIL * 2 };
const R = 15; // ball radius in table units
const POCKET_R = 24;

const COLORS: Record<number, string> = {
  1: '#E2B33C',
  2: '#3346A8',
  3: '#B8322B',
  4: '#5B3A8C',
  5: '#D9682B',
  6: '#2F7D4F',
  7: '#7A2630',
  8: '#141418',
};

const RACK_ORDER = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];

// Deterministic PRNG so server and client agree.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ball {
  n: number;
  rack: { x: number; y: number };
  rest: { x: number; y: number };
  delay: number;
  spin: number;
}

const FOOT = { x: CLOTH.x + CLOTH.w * 0.74, y: CLOTH.y + CLOTH.h / 2 };
const HEAD = { x: CLOTH.x + CLOTH.w * 0.25, y: CLOTH.y + CLOTH.h / 2 };

function bounce(v: number, lo: number, hi: number) {
  // Reflect off the cushions until inside.
  for (let i = 0; i < 4 && (v < lo || v > hi); i++) {
    if (v < lo) v = lo + (lo - v);
    if (v > hi) v = hi - (v - hi);
  }
  return Math.min(hi, Math.max(lo, v));
}

function buildBalls(): { balls: Ball[]; cueRest: { x: number; y: number } } {
  const rnd = mulberry32(8);
  const dx = 2 * R * 0.866 + 0.6;
  const balls: Ball[] = [];
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let j = 0; j <= row; j++) {
      const n = RACK_ORDER[k++];
      const rack = { x: FOOT.x + row * dx, y: FOOT.y + (j - row / 2) * (2 * R + 0.6) };
      // Break spread: most balls head up-table or off the side rails; a few stay near the foot.
      const ang = Math.atan2(rack.y - FOOT.y, rack.x - FOOT.x + 1) + Math.PI * (0.35 + rnd() * 1.3) * (rnd() < 0.5 ? 1 : -1);
      const dist = 140 + rnd() * 560;
      const minX = CLOTH.x + R + 2;
      const maxX = CLOTH.x + CLOTH.w - R - 2;
      const minY = CLOTH.y + R + 2;
      const maxY = CLOTH.y + CLOTH.h - R - 2;
      const rest = {
        x: bounce(rack.x + Math.cos(ang) * dist, minX, maxX),
        y: bounce(rack.y + Math.sin(ang) * dist, minY, maxY),
      };
      balls.push({ n, rack, rest, delay: row * 18 + rnd() * 30, spin: (rnd() - 0.5) * 540 });
    }
  }
  return { balls, cueRest: { x: FOOT.x - 150, y: FOOT.y + 38 } };
}

const { balls: BALLS, cueRest: CUE_REST } = buildBalls();

const POCKETS = [
  [CLOTH.x, CLOTH.y],
  [CLOTH.x + CLOTH.w / 2, CLOTH.y - 4],
  [CLOTH.x + CLOTH.w, CLOTH.y],
  [CLOTH.x, CLOTH.y + CLOTH.h],
  [CLOTH.x + CLOTH.w / 2, CLOTH.y + CLOTH.h + 4],
  [CLOTH.x + CLOTH.w, CLOTH.y + CLOTH.h],
];

// Rail diamonds: 3 between pockets on long rails, 3 on short rails.
const DIAMONDS: Array<[number, number]> = [];
for (let i = 1; i <= 7; i++) {
  if (i === 4) continue;
  const x = CLOTH.x + (CLOTH.w * i) / 8;
  DIAMONDS.push([x, RAIL / 2], [x, H - RAIL / 2]);
}
for (let i = 1; i <= 3; i++) {
  const y = CLOTH.y + (CLOTH.h * i) / 4;
  DIAMONDS.push([RAIL / 2, y], [W - RAIL / 2, y]);
}

function BallShape({ n }: { n: number }) {
  const stripe = n > 8;
  const color = COLORS[stripe ? n - 8 : n];
  const clip = `bc-${n}`;
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <circle r={R} />
        </clipPath>
      </defs>
      {stripe ? (
        <g clipPath={`url(#${clip})`}>
          <circle r={R} fill="#F3EEE2" />
          <rect x={-R} y={-R * 0.55} width={R * 2} height={R * 1.1} fill={color} />
        </g>
      ) : (
        <circle r={R} fill={color} />
      )}
      <circle r={R * 0.42} fill="#F3EEE2" />
      <circle r={R} fill="url(#ballShade)" />
    </>
  );
}

export function RackBreak({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`${styles.table} ${className ?? ''}`}
      role="img"
      aria-label="A pool table seen from above, the moment after the break"
    >
      <defs>
        <radialGradient id="ballShade" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.38" />
        </radialGradient>
        <radialGradient id="lamp" cx="50%" cy="50%" r="60%">
          <stop offset="0" stopColor="#2A5FA3" />
          <stop offset="1" stopColor="#1D4E8F" />
        </radialGradient>
      </defs>

      {/* Walnut rail */}
      <rect x="0" y="0" width={W} height={H} rx="34" fill="#4A2E1C" />
      <rect x="6" y="6" width={W - 12} height={H - 12} rx="29" fill="none" stroke="#C9A04E" strokeOpacity="0.55" strokeWidth="1.5" />
      {/* Cloth, lit by the lamp overhead */}
      <rect x={CLOTH.x} y={CLOTH.y} width={CLOTH.w} height={CLOTH.h} rx="6" fill="url(#lamp)" />
      {/* Cushion edge */}
      <rect x={CLOTH.x} y={CLOTH.y} width={CLOTH.w} height={CLOTH.h} rx="6" fill="none" stroke="#0F2D57" strokeOpacity="0.6" strokeWidth="6" />

      {DIAMONDS.map(([x, y], i) => (
        <path key={i} d={`M${x} ${y - 5}l4 5-4 5-4-5z`} fill="#C9A04E" />
      ))}
      {POCKETS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={POCKET_R} fill="#071A33" />
      ))}

      {/* Head string and foot spot */}
      <line x1={HEAD.x} y1={CLOTH.y + 8} x2={HEAD.x} y2={CLOTH.y + CLOTH.h - 8} stroke="#9CC3EE" strokeOpacity="0.18" strokeWidth="1.5" />
      <circle cx={FOOT.x} cy={FOOT.y} r="3" fill="#9CC3EE" fillOpacity="0.35" />

      {/* Shadows travel with the balls */}
      {BALLS.map((b) => (
        <g
          key={b.n}
          className={styles.ball}
          style={
            {
              '--rx': `${b.rack.x - b.rest.x}px`,
              '--ry': `${b.rack.y - b.rest.y}px`,
              '--spin': `${b.spin}deg`,
              '--delay': `${b.delay}ms`,
              '--x': `${b.rest.x}px`,
              '--y': `${b.rest.y}px`,
            } as CSSProperties
          }
        >
          <g className={styles.ballInner}>
            <ellipse cx="3" cy="5" rx={R} ry={R * 0.8} fill="#000" opacity="0.28" />
            <BallShape n={b.n} />
          </g>
        </g>
      ))}

      <g
        className={styles.cue}
        style={
          {
            '--hx': `${HEAD.x - CUE_REST.x}px`,
            '--hy': `${HEAD.y - CUE_REST.y}px`,
            '--kx': `${FOOT.x - 2 * R - 2 - CUE_REST.x}px`,
            '--ky': `${FOOT.y - CUE_REST.y}px`,
            '--x': `${CUE_REST.x}px`,
            '--y': `${CUE_REST.y}px`,
          } as CSSProperties
        }
      >
        <ellipse cx="3" cy="5" rx={R} ry={R * 0.8} fill="#000" opacity="0.28" />
        <circle r={R} fill="#F3EEE2" />
        <circle r={R} fill="url(#ballShade)" />
      </g>
    </svg>
  );
}
