'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Choice.module.css';
import { cx } from './cx';
import { nextEnabled } from './internal';

export interface TileOption<V extends string = string> {
  value: V;
  label: string;
  /** What it means, drawn. Use `currentColor` so it shows on the chosen tile too. */
  art: ReactNode;
  note?: string;
}

export interface TileChoiceProps<V extends string = string> {
  options: ReadonlyArray<TileOption<V>>;
  value: V;
  onChange: (value: V) => void;
  /** Id of the label of the group. */
  'aria-labelledby': string;
  className?: string;
}

/** Single choice from a few drawn options (role="radiogroup"). Arrow keys move and select. */
export function TileChoice<V extends string = string>({ options, value, onChange, className, ...aria }: TileChoiceProps<V>) {
  const btns = useRef<Array<HTMLButtonElement | null>>([]);

  const onKey = (e: KeyboardEvent, i: number) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = nextEnabled([...options], i, 1, () => false);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = nextEnabled([...options], i, -1, () => false);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    btns.current[next]?.focus();
  };

  return (
    <div role="radiogroup" className={cx(styles.tiles, className)} {...aria}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            btns.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={styles.tile}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          <span className={styles.tileArt} aria-hidden="true">
            {o.art}
          </span>
          <span className={styles.tileText}>
            <span className={styles.tileLabel}>{o.label}</span>
            {o.note ? <span className={styles.tileNote}>{o.note}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
