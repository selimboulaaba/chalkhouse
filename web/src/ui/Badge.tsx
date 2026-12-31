import type { ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';

export type BadgeTone = 'neutral' | 'brass' | 'chalk' | 'danger' | 'online';

export interface BadgeProps {
  children?: ReactNode;
  tone?: BadgeTone;
  /** Leading status dot. */
  dot?: boolean;
  className?: string;
  'aria-label'?: string;
}

/** Small count or status chip. */
export function Badge({ children, tone = 'neutral', dot, className, ...rest }: BadgeProps) {
  return (
    <span
      className={cx(
        styles.badge,
        tone === 'brass' && styles.badgeBrass,
        tone === 'chalk' && styles.badgeChalk,
        tone === 'danger' && styles.badgeDanger,
        tone === 'online' && styles.badgeOnline,
        className,
      )}
      {...rest}
    >
      {dot ? <span className={styles.badgeDot} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
