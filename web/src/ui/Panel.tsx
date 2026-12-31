import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';

export type SurfaceTone = 'card' | 'feature' | 'red' | 'page';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** The field color. It also sets the text, button and field colors of everything inside. */
  tone?: SurfaceTone;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children?: ReactNode;
}

/** A flat field of color with large round corners. */
export function Panel({ as: Tag = 'section', tone = 'card', padding = 'md', className, children, ...rest }: PanelProps) {
  return (
    <Tag
      className={cx(
        styles.panel,
        `on-${tone}`,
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
