'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Choice.module.css';
import { cx } from './cx';
import { nextEnabled, useControllable } from './internal';

export interface SegmentOption<V extends string = string> {
  value: V;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Accessible name when `label` is not plain text. */
  ariaLabel?: string;
}

export interface SegmentedControlProps<V extends string = string> {
  options: ReadonlyArray<SegmentOption<V>>;
  value?: V;
  defaultValue?: V;
  onChange?: (value: V) => void;
  /** Accessible name for the group. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

/** Single choice from a few options (role="radiogroup"). Arrow keys move and select. */
export function SegmentedControl<V extends string = string>({
  options,
  value: valueProp,
  defaultValue,
  onChange,
  size = 'md',
  fullWidth,
  className,
  ...aria
}: SegmentedControlProps<V>) {
  const items = options as SegmentOption<V>[];
  const [value, setValue] = useControllable<V>(valueProp, defaultValue ?? items[0]?.value, onChange);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const index = items.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const measure = () => {
      const el = btnRefs.current[index];
      if (!el) return setThumb(null);
      setThumb({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (rootRef.current) ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [index, items.length]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = nextEnabled(items, i, 1, (o) => !!o.disabled);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = nextEnabled(items, i, -1, (o) => !!o.disabled);
    else if (e.key === 'Home') next = nextEnabled(items, -1, 1, (o) => !!o.disabled);
    else if (e.key === 'End') next = nextEnabled(items, items.length, -1, (o) => !!o.disabled);
    if (next < 0) return;
    e.preventDefault();
    setValue(items[next].value);
    btnRefs.current[next]?.focus();
  };

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      className={cx(styles.segmented, fullWidth && styles.segFull, size === 'sm' && styles.segSm, className)}
      {...aria}
    >
      {thumb ? (
        <span
          className={styles.thumb}
          aria-hidden="true"
          style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
        />
      ) : null}
      {items.map((o, i) => {
        const checked = o.value === value;
        const focusable = checked || (index === -1 && i === 0);
        return (
          <button
            key={o.value}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={o.ariaLabel}
            tabIndex={focusable ? 0 : -1}
            disabled={o.disabled}
            className={styles.segment}
            onClick={() => setValue(o.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
