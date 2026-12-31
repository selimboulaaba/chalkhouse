'use client';

import { useId, useRef, type ReactNode, type RefObject } from 'react';
import styles from './Dialog.module.css';
import { cx } from './cx';
import { IconClose } from './icons';
import { Portal, useFocusTrap, useScrollLock } from './internal';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Action buttons, right-aligned at the bottom. Put the primary action last. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Round badge next to the title (an icon or a short glyph). */
  icon?: ReactNode;
  /** Colors the header: brass for wins and highlights, danger for losses. */
  tone?: 'default' | 'brass' | 'danger';
  /** Extra class for the scrolling body (e.g. to give it a fixed height). */
  bodyClassName?: string;
  /** Clicking the backdrop closes (default true). */
  dismissable?: boolean;
  /** Element to focus first (defaults to the first focusable element). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Use alertdialog for destructive confirmations. */
  role?: 'dialog' | 'alertdialog';
  className?: string;
}

/**
 * Modal dialog: portal, focus trap, Esc to close, backdrop click, scroll lock, focus restore.
 * The header and footer stay fixed; only the body scrolls.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissable = true,
  initialFocus,
  role = 'dialog',
  className,
  icon,
  tone = 'default',
  bodyClassName,
}: DialogProps) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, open, initialFocus);
  useScrollLock(open);

  if (!open) return null;

  return (
    <Portal>
      <div
        className={styles.backdrop}
        onPointerDown={(e) => {
          if (dismissable && e.target === e.currentTarget) onClose();
        }}
      >
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-labelledby={`${id}-title`}
          aria-describedby={description ? `${id}-desc` : undefined}
          tabIndex={-1}
          className={cx(styles.panel, 'on-card', styles[size], tone !== 'default' && styles[tone], className)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <div className={styles.header}>
            {icon ? (
              <span className={styles.icon} aria-hidden>
                {icon}
              </span>
            ) : null}
            <div className={styles.titles}>
              <h2 id={`${id}-title`} className={styles.title}>
                {title}
              </h2>
              {description ? (
                <p id={`${id}-desc`} className={styles.description}>
                  {description}
                </p>
              ) : null}
            </div>
            <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
              <IconClose size={18} />
            </button>
          </div>
          {children ? <div className={cx(styles.body, bodyClassName)}>{children}</div> : null}
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </div>
      </div>
    </Portal>
  );
}
