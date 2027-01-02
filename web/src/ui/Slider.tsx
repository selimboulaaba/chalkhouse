'use client';

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import styles from './Slider.module.css';
import { cx } from './cx';
import { useControllable } from './internal';

export interface SliderProps {
  value?: number;
  defaultValue?: number;
  /** Fires continuously while dragging or on each key press. */
  onChange?: (value: number) => void;
  /** Fires once when a drag ends or after a key press. */
  onChangeEnd?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Bigger jump for PageUp/PageDown. Defaults to 10% of the range. */
  pageStep?: number;
  orientation?: 'horizontal' | 'vertical';
  /** `power` is the in-game shot power meter look. */
  variant?: 'default' | 'power';
  label?: ReactNode;
  hint?: ReactNode;
  /** Show the formatted value next to the label. */
  showValue?: boolean;
  formatValue?: (value: number) => string;
  /** Length of a vertical slider (CSS length). Horizontal sliders fill their container. */
  length?: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  id?: string;
  'aria-label'?: string;
}

const decimals = (n: number) => {
  const s = String(n);
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
};

/** Custom slider (role="slider"). Drag, click the groove, or use Arrows/PageUp/PageDown/Home/End. */
export function Slider({
  value: valueProp,
  defaultValue,
  onChange,
  onChangeEnd,
  min = 0,
  max = 100,
  step = 1,
  pageStep,
  orientation = 'horizontal',
  variant = 'default',
  label,
  hint,
  showValue = false,
  formatValue = (v) => String(v),
  length = '180px',
  disabled,
  className,
  style,
  id: idProp,
  'aria-label': ariaLabel,
}: SliderProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const [value, setValue] = useControllable<number>(valueProp, defaultValue ?? min, onChange);
  const areaRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(value);
  const before = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  }, [value]);

  const vertical = orientation === 'vertical';
  const range = max - min || 1;
  const pct = Math.min(1, Math.max(0, (value - min) / range));
  const dp = decimals(step);

  const snap = (v: number) => {
    const s = Math.round((v - min) / step) * step + min;
    return Number(Math.min(max, Math.max(min, s)).toFixed(dp));
  };

  const fromPointer = (e: PointerEvent) => {
    const el = areaRef.current;
    if (!el) return value;
    const r = el.getBoundingClientRect();
    const t = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return snap(min + Math.min(1, Math.max(0, t)) * range);
  };

  const update = (v: number) => {
    if (v !== latest.current) {
      latest.current = v;
      setValue(v);
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    setDragging(true);
    before.current = latest.current;
    update(fromPointer(e));
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    update(fromPointer(e));
  };

  const endDrag = () => {
    if (!dragging) return;
    setDragging(false);
    onChangeEnd?.(latest.current);
  };

  /** The touch turned out to be a scroll: put the value back. */
  const cancelDrag = () => {
    if (!dragging) return;
    update(before.current);
    endDrag();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const big = pageStep ?? Math.max(step, range / 10);
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = value + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = value - step;
        break;
      case 'PageUp':
        next = value + big;
        break;
      case 'PageDown':
        next = value - big;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    const v = snap(next);
    update(v);
    onChangeEnd?.(v);
  };

  const pctStr = `calc(${pct} * (100% - var(--thumb)) + var(--thumb) / 2)`;
  const fillStyle: CSSProperties = vertical ? { height: pctStr } : { width: pctStr };
  if (variant === 'power' && pct > 0) {
    // Keep the gradient fixed to the full groove so color encodes power, not fill length.
    (fillStyle as Record<string, string>)['--fill-size'] = vertical ? `100% ${100 / pct}%` : `${100 / pct}% 100%`;
    fillStyle.backgroundPosition = vertical ? 'bottom' : 'left';
  }
  const thumbStyle: CSSProperties = vertical ? { bottom: pctStr } : { left: pctStr };

  return (
    <div
      className={cx(
        styles.root,
        vertical ? styles.vertical : styles.horizontal,
        variant === 'power' && styles.power,
        dragging && styles.dragging,
        disabled && styles.disabled,
        className,
      )}
      style={vertical ? { height: length, ...style } : style}
    >
      {label || showValue ? (
        <div className={styles.head}>
          {label ? (
            <span className={styles.label} id={`${id}-label`}>
              {label}
            </span>
          ) : (
            <span />
          )}
          {showValue ? (
            <span className={styles.value} aria-hidden="true">
              {formatValue(value)}
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        ref={areaRef}
        id={id}
        className={styles.area}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-orientation={orientation}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatValue(value)}
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-label={!label ? ariaLabel : undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
      >
        <div className={styles.groove}>
          <div className={styles.fill} style={fillStyle} />
        </div>
        <div className={styles.thumb} style={thumbStyle} />
      </div>
      {hint ? (
        <span className={styles.hint} id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
