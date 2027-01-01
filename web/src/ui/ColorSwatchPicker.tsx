'use client';

import { useRef, type KeyboardEvent } from 'react';
import styles from './Choice.module.css';
import { cx } from './cx';
import { IconCheck } from './icons';
import { useControllable } from './internal';
import { readableOn } from './color';

export interface Swatch {
  value: string;
  /** Spoken name, e.g. "Brass". */
  label: string;
  /** What to paint it with, when the value is not a color itself. Shown apart from the others. */
  fill?: string;
}

export interface ColorSwatchPickerProps {
  swatches: ReadonlyArray<Swatch>;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  size?: 'sm' | 'md';
  className?: string;
}

/** Pick one color (role="radiogroup"). Arrow keys move and select. */
export function ColorSwatchPicker({
  swatches,
  value: valueProp,
  defaultValue,
  onChange,
  size = 'md',
  className,
  ...aria
}: ColorSwatchPickerProps) {
  const [value, setValue] = useControllable<string>(valueProp, defaultValue ?? swatches[0]?.value ?? '', onChange);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const index = swatches.findIndex((s) => s.value.toLowerCase() === value.toLowerCase());

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = swatches.length;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    setValue(swatches[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" className={cx(styles.swatches, className)} {...aria}>
      {swatches.map((s, i) => {
        const checked = i === index;
        return (
          <button
            key={s.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={s.label}
            title={s.label}
            tabIndex={checked || (index === -1 && i === 0) ? 0 : -1}
            className={cx(styles.swatch, size === 'sm' && styles.swatchSm, s.fill !== undefined && styles.swatchOwn)}
            style={{ background: s.fill ?? s.value, color: readableOn(s.fill ?? s.value) }}
            onClick={() => setValue(s.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            <IconCheck size={size === 'sm' ? 14 : 18} strokeWidth={2.5} />
          </button>
        );
      })}
    </div>
  );
}
