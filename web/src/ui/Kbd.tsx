import type { ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';

/** A key cap, e.g. <Kbd>E</Kbd> or <Kbd>Esc</Kbd>. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cx(styles.kbd, className)}>{children}</kbd>;
}
