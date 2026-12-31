import styles from './Spinner.module.css';
import { cx } from './cx';

export interface SpinnerProps {
  size?: number;
  /** Accessible label. Pass `null` when a parent already announces the busy state. */
  label?: string | null;
  className?: string;
}

/** A cue ball rolling around the rail: a ring with one bright arc. */
export function Spinner({ size = 20, label = 'Loading', className }: SpinnerProps) {
  return (
    <span
      className={cx(styles.spinner, className)}
      style={{ width: size, height: size }}
      role={label ? 'status' : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : true}
    >
      <svg className={styles.svg} viewBox="0 0 24 24" fill="none">
        <circle className={styles.track} cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" />
        <path d="M12 3a9 9 0 019 9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="21" cy="12" r="2.2" fill="currentColor" />
      </svg>
    </span>
  );
}
