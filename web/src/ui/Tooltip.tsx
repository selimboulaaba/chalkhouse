'use client';

import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';
import { Portal, useAnchoredPosition, useResetOnHide, type Placement } from './internal';

export interface TooltipProps {
  content: ReactNode;
  /** One focusable element (button, link...). */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  placement?: Placement;
  /** Hover delay in ms. Focus shows immediately. */
  delay?: number;
  disabled?: boolean;
}

/** Short hint on hover or keyboard focus. Esc hides it. Not for essential information. */
export function Tooltip({ content, children, placement = 'top', delay = 450, disabled }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pos = useAnchoredPosition(open, anchorRef, tipRef, placement, 8);

  useResetOnHide(() => setOpen(false));

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (immediate = false) => {
    if (disabled) return;
    clear();
    if (immediate) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clear();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => clear, []);

  const child = isValidElement(children)
    ? cloneElement(children, {
        'aria-describedby': cx(children.props['aria-describedby'], open && id) || undefined,
      })
    : children;

  return (
    <>
      <span
        ref={anchorRef}
        className={styles.anchor}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={hide}
        onPointerDown={hide}
        onFocus={(e) => {
          if ((e.target as HTMLElement).matches(':focus-visible')) show(true);
        }}
        onBlur={hide}
      >
        {child}
      </span>
      {open ? (
        <Portal>
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            className={cx(styles.tooltip, !pos.ready && styles.pending)}
            data-side={pos.side}
            style={{ top: pos.top, left: pos.left }}
          >
            {content}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
