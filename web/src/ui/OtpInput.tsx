'use client';

import { Fragment, useId, useRef, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Field.module.css';
import { cx } from './cx';
import { FieldShell } from './TextField';

export interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called once all digits are filled. */
  onComplete?: (value: string) => void;
  length?: number;
  label?: ReactNode;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  id?: string;
}

const onlyDigits = (s: string) => s.replace(/\D+/g, '');

/** Six slate boxes for a one-time code. Supports paste, auto-advance, Backspace and arrow keys. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  label = 'Code',
  hideLabel,
  hint,
  error,
  disabled,
  autoFocus,
  className,
  id: idProp,
}: OtpInputProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');

  const focusAt = (i: number) => {
    const el = refs.current[Math.max(0, Math.min(length - 1, i))];
    el?.focus();
    el?.select();
  };

  const commit = (next: string) => {
    const clean = onlyDigits(next).slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  };

  const setAt = (i: number, d: string) => {
    const arr = digits.slice();
    arr[i] = d;
    // Keep the value contiguous: drop anything after the first gap.
    const firstGap = arr.findIndex((c) => c === '');
    const joined = (firstGap === -1 ? arr : arr.slice(0, firstGap)).join('');
    commit(joined);
  };

  const handleInput = (i: number, raw: string) => {
    const d = onlyDigits(raw);
    if (!d) return;
    if (d.length > 1) {
      // Autofill or fast typing: spread from this box.
      const merged = (value.slice(0, i) + d).slice(0, length);
      commit(merged);
      focusAt(Math.min(merged.length, length - 1));
      return;
    }
    if (i > value.length) {
      // Typing into a box past the first empty one fills the first empty one instead.
      setAt(value.length, d);
      focusAt(value.length + 1);
      return;
    }
    setAt(i, d);
    if (i < length - 1) focusAt(i + 1);
  };

  const handleKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'Backspace': {
        e.preventDefault();
        if (digits[i]) {
          commit(value.slice(0, i) + value.slice(i + 1));
          focusAt(i);
        } else if (i > 0) {
          commit(value.slice(0, i - 1) + value.slice(i));
          focusAt(i - 1);
        }
        break;
      }
      case 'Delete': {
        e.preventDefault();
        commit(value.slice(0, i) + value.slice(i + 1));
        break;
      }
      case 'ArrowLeft':
        e.preventDefault();
        focusAt(i - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        focusAt(Math.min(i + 1, value.length));
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(Math.min(value.length, length - 1));
        break;
      default:
        break;
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = onlyDigits(e.clipboardData.getData('text'));
    if (!text) return;
    e.preventDefault();
    commit(text);
    focusAt(Math.min(text.length, length - 1));
  };

  const half = Math.floor(length / 2);

  return (
    <FieldShell
      id={`${id}-0`}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      hintId={`${id}-hint`}
      errorId={`${id}-error`}
      className={className}
      labelAs="span"
    >
      <div
        className={styles.otp}
        role="group"
        aria-labelledby={label ? `${id}-0-label` : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        style={length !== 6 ? { gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` } : undefined}
      >
        {digits.map((d, i) => (
          <Fragment key={i}>
            {length === 6 && i === half ? <span className={styles.otpGap} aria-hidden="true" /> : null}
            <input
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`${id}-${i}`}
              className={cx(styles.otpCell, d && styles.otpFilled, error && styles.otpInvalid)}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={i === 0 ? 'one-time-code' : 'off'}
              maxLength={i === 0 ? length : 1}
              value={d}
              placeholder="·"
              disabled={disabled}
              autoFocus={autoFocus && i === 0}
              aria-label={`Digit ${i + 1} of ${length}`}
              aria-invalid={error ? true : undefined}
              onChange={(e) => handleInput(i, e.target.value.replace(d, '') || e.target.value)}
              onKeyDown={(e) => handleKey(i, e)}
              onPaste={handlePaste}
              onFocus={(e) => e.currentTarget.select()}
              onMouseDown={(e) => {
                // Clicking past the first empty box jumps to it.
                if (i > value.length) {
                  e.preventDefault();
                  focusAt(value.length);
                }
              }}
            />
          </Fragment>
        ))}
      </div>
    </FieldShell>
  );
}
