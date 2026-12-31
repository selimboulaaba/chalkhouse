import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** walnut (default) = wood surface; cloth = table felt; ink = quiet recessed surface. */
  tone?: 'walnut' | 'cloth' | 'ink';
  /** The inset brass hairline. On by default for walnut. */
  rail?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children?: ReactNode;
}

/** Surface with a 14px radius and an inset brass rail. */
export function Panel({ as: Tag = 'section', tone = 'walnut', rail, padding = 'md', className, children, ...rest }: PanelProps) {
  const showRail = rail ?? tone === 'walnut';
  return (
    <Tag
      className={cx(
        styles.panel,
        tone === 'cloth' && styles.panelCloth,
        tone === 'ink' && styles.panelInk,
        showRail && styles.panelRail,
        padding === 'none' && styles.pad0,
        padding === 'sm' && styles.padSm,
        padding === 'md' && styles.padMd,
        padding === 'lg' && styles.padLg,
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export interface PanelHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Heading level for the title (default h2). */
  level?: 2 | 3;
  id?: string;
  className?: string;
}

export function PanelHeader({ title, subtitle, actions, level = 2, id, className }: PanelHeaderProps) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div className={cx(styles.panelHeader, className)}>
      <div style={{ minWidth: 0 }}>
        <H className={styles.panelTitle} id={id}>
          {title}
        </H>
        {subtitle ? <p className={styles.panelSub}>{subtitle}</p> : null}
      </div>
      {actions ? <div className={styles.panelActions}>{actions}</div> : null}
    </div>
  );
}
