import type { CSSProperties } from 'react';
import styles from './Avatar.module.css';
import { cx } from './cx';
import { hatColor } from '@/lib/dyes';
import { shade } from './color';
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

const INK = '#141416';
const IVORY = '#F5F5F6';

export const DEFAULT_AVATAR: AvatarData = { color: '#FF5A43', hat: 'none', cue: 'walnut' };

/** A player as a pool ball: their color, an ivory number disc with their initial, and an optional hat. */
export function Avatar({ avatar, name, size = 40, online, decorative, className, style }: AvatarProps) {
  const a = avatar ?? DEFAULT_AVATAR;
  const hasHat = a.hat && a.hat !== 'none';
  const cx_ = 32;
  const cy = hasHat ? 38.5 : 32;
  const r = hasHat ? 25 : 31;
  const initial = (name?.trim()?.[0] ?? '?').toUpperCase();
  const label = name ? `${name}${online === undefined ? '' : online ? ', online' : ', offline'}` : 'Player';

  return (
    <span
      className={cx(styles.avatar, className)}
      style={{ width: size, height: size, ...style }}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
        <circle cx={cx_} cy={cy} r={r} fill={a.color} />
        <circle cx={cx_} cy={cy} r={r * 0.54} fill={IVORY} />
        <text
          x={cx_}
          y={cy}
          dy="0.36em"
          textAnchor="middle"
          fill={INK}
          fontFamily="var(--font-display), sans-serif"
          fontSize={r * 0.62}
        >
          {initial}
        </text>
        {hasHat ? (
          <g transform="translate(0 -2.5)">
            <HatGlyph hat={a.hat} color={a.hat_color} />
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

/** Hats sit on the ball's top edge (ball top at y=11 in the 64 grid). Exported for pickers. `color`: what it is dyed, if it is. */
export function HatGlyph({ hat, color }: { hat: Hat; color?: string }) {
  const main = hatColor(hat, color);
  const dark = shade(main, 0.8);
  switch (hat) {
    case 'cap':
      return (
        <g {...stroke}>
          <path d="M40 21.5h17.5a3 3 0 010 6H40z" fill={dark} />
          <path d="M13 25C13 11 21 5.5 32 5.5S51 11 51 25z" fill={main} />
          <path d="M32 5.5V25" fill="none" opacity="0.5" />
          <circle cx="32" cy="5.5" r="2" fill="#F3EEE2" />
        </g>
      );
    case 'fedora':
      return (
        <g {...stroke}>
          <path d="M4.5 22.5C14 28 50 28 59.5 22.5c1-1.6-.4-3-2.2-2.6C46 23 18 23 6.7 19.9c-1.8-.4-3.2 1-2.2 2.6z" fill={dark} />
          <path d="M16 21.5c0-11 5-15 10-15 2.6 0 4 1.6 6 1.6s3.4-1.6 6-1.6c5 0 10 4 10 15-10 2.2-22 2.2-32 0z" fill={main} />
          <path d="M16.3 17.5c10 2.2 21.4 2.2 31.4 0l.3 4c-10 2.2-22 2.2-32 0z" fill="#2A190E" />
        </g>
      );
    case 'beanie':
      return (
        <g {...stroke}>
          <path d="M12 23C12 10 21 4.5 32 4.5S52 10 52 23z" fill={main} />
          <path d="M22 7.5c-1.5 4-2 9.5-2 15.5M32 4.5V23M42 7.5c1.5 4 2 9.5 2 15.5" fill="none" opacity="0.45" />
          <rect x="9.5" y="20" width="45" height="8" rx="3" fill={dark} />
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
    case 'party':
      return (
        <g {...stroke}>
          <path d="M17 25L32 0l15 25c-9 2.6-21 2.6-30 0z" fill="#E83FA0" />
          <path d="M27.5 7.5l12 6M22.5 16l20.5 3" fill="none" stroke="#E2B33C" strokeWidth="3" />
          <path d="M17 25L32 0l15 25c-9 2.6-21 2.6-30 0z" fill="none" />
          <circle cx="32" cy="0.5" r="3.6" fill="#9CC3EE" />
        </g>
      );
    case 'cowboy':
      return (
        <g {...stroke}>
          <path d="M2 14.5c3 9 14 13 30 13s27-4 30-13c-6 5-13 6.5-17 6.5H19C15 21 8 19.5 2 14.5z" fill={dark} />
          <path d="M17.5 22c0-10 2-18.5 7-18.5 3 0 5 2.5 7.5 2.5s4.5-2.5 7.5-2.5c5 0 7 8.5 7 18.5-9 2.5-20 2.5-29 0z" fill={main} />
          <path d="M17.6 18c9 2.5 20 2.5 28.8 0l.1 4c-9 2.5-20 2.5-29 0z" fill="#4A2E1C" />
          <circle cx="32" cy="21.7" r="1.5" fill="#E2B33C" strokeWidth="1" />
        </g>
      );
    case 'propeller':
      return (
        <g {...stroke}>
          <path d="M13 25C13 13 21 8.5 32 8.5S51 13 51 25z" fill="#E2B33C" />
          <path d="M23.5 10.5C21 14 20 19 20 25h12V8.5c-3.2 0-6 .6-8.5 2z" fill="#B8322B" />
          <path d="M40.5 10.5C43 14 44 19 44 25h7c0-7.5-4-12.5-10.5-14.5z" fill="#2F7D4F" />
          <path d="M40 21.5h17.5a3 3 0 010 6H40z" fill="#1D4E8F" />
          <path d="M32 8.5V2" fill="none" strokeWidth="2.2" />
          <path d="M32 2C27-2 18-2 16 1.5c3 3 11 3 16 .5zM32 2c5 4 14 4 16 .5-3-3-11-3-16-.5z" fill="#9CC3EE" />
        </g>
      );
    case 'tophat':
      return (
        <g {...stroke}>
          <path d="M18 23L15.5-1c10-2.4 23-2.4 33 0L46 23z" fill={main} />
          <path d="M17.4 15.5c9 2 20 2 29.2 0L46 23H18z" fill="#B8322B" />
          <path d="M6.5 22.5c0-2 2-2.5 4.5-2.2 13 2.5 29 2.5 42 0 2.5-.3 4.5.2 4.5 2.2 0 3-12 5.5-25.5 5.5S6.5 25.5 6.5 22.5z" fill={dark} />
          <path d="M20.5 3.5l1 9" fill="none" stroke="#7C859A" strokeWidth="2" />
        </g>
      );
    case 'viking':
      return (
        <g {...stroke}>
          <path d="M14 21C5 20 1.5 11 4.5 1.5 7 8 11 11.5 17 12.5zM50 21c9-1 12.5-10 9.5-19.5C57 8 53 11.5 47 12.5z" fill="#F3EEE2" />
          <path d="M12.5 25C12.5 11 20 5 32 5s19.5 6 19.5 20z" fill="#8D99AB" />
          <path d="M29.5 5.2h5V25h-5z" fill="#C9A04E" />
          <path d="M11 21.5h42V27H11z" fill="#C9A04E" />
          <path d="M17 24.3h.01M24 24.3h.01M40 24.3h.01M47 24.3h.01" fill="none" strokeWidth="2.4" />
        </g>
      );
    case 'halo':
      return (
        <g fill="none">
          <ellipse cx="32" cy="6" rx="19" ry="5.5" stroke={INK} strokeWidth="6.5" />
          <ellipse cx="32" cy="6" rx="19" ry="5.5" stroke="#F0CF6A" strokeWidth="3.6" />
          <path d="M18 3.2c4-1.7 9-2.4 14-2.4" stroke="#FFF7DC" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    default:
      return null;
  }
}
