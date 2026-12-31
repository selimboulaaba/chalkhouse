import type { CSSProperties } from 'react';
import styles from './Avatar.module.css';
import { cx } from './cx';
import type { Avatar as AvatarData, Hat } from '@/lib/types';

export interface AvatarProps {
  avatar: AvatarData | null | undefined;
  /** Used for the initial and the accessible name. */
  name?: string | null;
  size?: number;
  /** Shows a presence dot. `undefined` hides it. */
  online?: boolean;
  /** Decorative: hide from assistive tech (when the name is printed next to it). */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
}

const INK = '#071A33';
const IVORY = '#F3EEE2';

export const DEFAULT_AVATAR: AvatarData = { color: '#1D4E8F', hat: 'none', cue: 'walnut' };

/** A player as a pool ball: their color, an ivory number disc with their initial, and an optional hat. */
export function Avatar({ avatar, name, size = 40, online, decorative, className, style }: AvatarProps) {
  const a = avatar ?? DEFAULT_AVATAR;
  const hasHat = a.hat && a.hat !== 'none';
  const cx_ = 32;
  const cy = hasHat ? 38.5 : 32;
  const r = hasHat ? 25 : 31;
  const initial = (name?.trim()?.[0] ?? '?').toUpperCase();
  const label = name ? `${name}${online === undefined ? '' : online ? ', online' : ', offline'}` : 'Player';
  const clipId = `ball-${a.color.replace('#', '')}-${hasHat ? 'h' : 'n'}`;

  return (
    <span
      className={cx(styles.avatar, className)}
      style={{ width: size, height: size, ...style }}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clipId}>
            <circle cx={cx_} cy={cy} r={r} />
          </clipPath>
        </defs>
        <circle cx={cx_} cy={cy} r={r} fill={a.color} />
        <g clipPath={`url(#${clipId})`}>
          {/* Shading: a soft shadow on the lower right, like the lamp is overhead */}
          <circle cx={cx_ + r * 0.35} cy={cy + r * 0.45} r={r} fill={INK} opacity="0.22" />
          <circle cx={cx_} cy={cy} r={r * 0.92} fill={a.color} opacity="0.9" />
        </g>
        <circle cx={cx_} cy={cy} r={r * 0.54} fill={IVORY} />
        <text
          x={cx_}
          y={cy}
          dy="0.36em"
          textAnchor="middle"
          fill={INK}
          fontFamily="var(--font-display), 'Arial Narrow', sans-serif"
          fontWeight={800}
          fontSize={r * 0.72}
        >
          {initial}
        </text>
        <ellipse cx={cx_ - r * 0.42} cy={cy - r * 0.5} rx={r * 0.2} ry={r * 0.12} fill="#fff" opacity="0.28" transform={`rotate(-35 ${cx_ - r * 0.42} ${cy - r * 0.5})`} />
        {hasHat ? (
          <g transform="translate(0 -2.5)">
            <HatGlyph hat={a.hat} />
          </g>
        ) : null}
      </svg>
      {online !== undefined ? (
        <span className={cx(styles.dot, online ? styles.on : styles.off)} aria-hidden="true" />
      ) : null}
    </span>
  );
}

const stroke = { stroke: INK, strokeWidth: 1.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

/** Hats sit on the ball's top edge (ball top at y=11 in the 64 grid). Exported for pickers. */
export function HatGlyph({ hat }: { hat: Hat }) {
  switch (hat) {
    case 'cap':
      return (
        <g {...stroke}>
          <path d="M40 21.5h17.5a3 3 0 010 6H40z" fill="#7FA9D9" />
          <path d="M13 25C13 11 21 5.5 32 5.5S51 11 51 25z" fill="#9CC3EE" />
          <path d="M32 5.5V25" fill="none" opacity="0.5" />
          <circle cx="32" cy="5.5" r="2" fill="#F3EEE2" />
        </g>
      );
    case 'fedora':
      return (
        <g {...stroke}>
          <path d="M4.5 22.5C14 28 50 28 59.5 22.5c1-1.6-.4-3-2.2-2.6C46 23 18 23 6.7 19.9c-1.8-.4-3.2 1-2.2 2.6z" fill="#8A6A4A" />
          <path d="M16 21.5c0-11 5-15 10-15 2.6 0 4 1.6 6 1.6s3.4-1.6 6-1.6c5 0 10 4 10 15-10 2.2-22 2.2-32 0z" fill="#9C7A55" />
          <path d="M16.3 17.5c10 2.2 21.4 2.2 31.4 0l.3 4c-10 2.2-22 2.2-32 0z" fill="#2A190E" />
        </g>
      );
    case 'beanie':
      return (
        <g {...stroke}>
          <path d="M12 23C12 10 21 4.5 32 4.5S52 10 52 23z" fill="#B8322B" />
          <path d="M22 7.5c-1.5 4-2 9.5-2 15.5M32 4.5V23M42 7.5c1.5 4 2 9.5 2 15.5" fill="none" opacity="0.45" />
          <rect x="9.5" y="20" width="45" height="8" rx="3" fill="#8E241F" />
          <circle cx="32" cy="4" r="4" fill="#F3EEE2" />
        </g>
      );
    case 'crown':
      return (
        <g {...stroke}>
          <path d="M15 25L12.5 8.5l9.5 7L32 4l10 11.5 9.5-7L49 25z" fill="#E2B33C" />
          <path d="M15 25h34v-3.5H15.4z" fill="#C9A04E" />
          <circle cx="32" cy="16.5" r="2.2" fill="#B8322B" />
          <circle cx="12.5" cy="8.5" r="1.6" fill="#F3EEE2" />
          <circle cx="32" cy="4" r="1.6" fill="#F3EEE2" />
          <circle cx="51.5" cy="8.5" r="1.6" fill="#F3EEE2" />
        </g>
      );
    default:
      return null;
  }
}
