// Chalkhouse logo. The mark is the "door ball": a ball standing like a house, with the cue ball
// in its doorway. In the wordmark it is the "o". Path data comes from brand/src/build.py.
import type { CSSProperties } from 'react';
import { MARK_BALL, MARK_SHELL, WORD, WORD_O, WORD_VIEWBOX } from './logoPaths';

const TONES = {
  /** Colors from the surface it sits on (globals.css). */
  surface: { word: 'var(--text)', shell: 'var(--logo-shell)', ball: 'var(--logo-ball)' },
  mono: { word: 'currentColor', shell: 'currentColor', ball: 'currentColor' },
} as const;

export type LogoProps = {
  variant?: 'lockup' | 'mark';
  tone?: keyof typeof TONES;
  height?: number;
  className?: string;
  title?: string;
  style?: CSSProperties;
};

// The mark cropped to its own edges.
const MARK_VIEWBOX = '16 20 224 196';

export function Logo({ variant = 'lockup', tone = 'surface', height = 32, className, title = 'Chalkhouse', style }: LogoProps) {
  const c = TONES[tone];
  const mark = variant === 'mark';
  const viewBox = mark ? MARK_VIEWBOX : WORD_VIEWBOX;
  const [, , w, h] = viewBox.split(' ').map(Number);
  const door = (
    <>
      <path fill={c.shell} d={MARK_SHELL} />
      <path fill={c.ball} d={MARK_BALL} />
    </>
  );
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width={(height * w) / h}
      height={height}
      role="img"
      aria-label={title}
      className={className}
      style={style}
    >
      {mark ? (
        door
      ) : (
        <>
          <path fill={c.word} d={WORD} />
          <g transform={WORD_O}>{door}</g>
        </>
      )}
    </svg>
  );
}
