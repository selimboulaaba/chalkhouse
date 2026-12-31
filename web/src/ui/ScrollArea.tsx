'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import styles from './Overlay.module.css';
import { cx } from './cx';

export interface ScrollAreaProps {
  children: ReactNode;
  /** Max height of the scrolling region (CSS length). */
  maxHeight?: string;
  className?: string;
  /** Background color used for the edge fades (CSS color). */
  fadeColor?: string;
  'aria-label'?: string;
  style?: CSSProperties;
}

/** Vertical scroll region with a custom brass thumb and edge fades. Native wheel, touch and keys still work. */
export function ScrollArea({ children, maxHeight = '320px', className, fadeColor, style, 'aria-label': ariaLabel }: ScrollAreaProps) {
  const viewRef = useRef<HTMLDivElement>(null);
  const [m, setM] = useState({ size: 0, offset: 0, scrollable: false, top: true, bottom: true });
  const [dragging, setDragging] = useState(false);
  const drag = useRef({ startY: 0, startScroll: 0 });

  const measure = useCallback(() => {
    const v = viewRef.current;
    if (!v) return;
    const { scrollHeight, clientHeight, scrollTop } = v;
    const scrollable = scrollHeight > clientHeight + 1;
    const track = clientHeight - 8;
    const size = scrollable ? Math.max(28, (clientHeight / scrollHeight) * track) : 0;
    const offset = scrollable ? (scrollTop / (scrollHeight - clientHeight)) * (track - size) : 0;
    setM({
      size,
      offset,
      scrollable,
      top: scrollTop <= 1,
      bottom: scrollTop + clientHeight >= scrollHeight - 1,
    });
  }, []);

  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(v);
    if (v.firstElementChild) ro.observe(v.firstElementChild);
    const mo = new MutationObserver(measure);
    mo.observe(v, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [measure]);

  const onThumbDown = (e: PointerEvent<HTMLDivElement>) => {
    const v = viewRef.current;
    if (!v) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startScroll: v.scrollTop };
    setDragging(true);
  };

  const onThumbMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const v = viewRef.current;
    if (!v) return;
    const track = v.clientHeight - 8 - m.size;
    const ratio = (v.scrollHeight - v.clientHeight) / Math.max(1, track);
    v.scrollTop = drag.current.startScroll + (e.clientY - drag.current.startY) * ratio;
  };

  const onTrackDown = (e: PointerEvent<HTMLDivElement>) => {
    const v = viewRef.current;
    if (!v || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dir = e.clientY - r.top < m.offset ? -1 : 1;
    v.scrollBy({ top: dir * v.clientHeight * 0.9 });
  };

  return (
    <div
      className={cx(styles.scrollRoot, className)}
      data-top={m.top}
      data-bottom={m.bottom}
      style={{ maxHeight, ...(fadeColor ? ({ '--scroll-fade': fadeColor } as CSSProperties) : null), ...style }}
    >
      <div
        ref={viewRef}
        className={styles.scrollViewport}
        style={{ maxHeight }}
        onScroll={measure}
        tabIndex={m.scrollable ? 0 : undefined}
        role={ariaLabel ? 'region' : undefined}
        aria-label={ariaLabel}
      >
        <div>{children}</div>
      </div>
      {m.scrollable ? (
        <div className={styles.scrollTrack} data-dragging={dragging} onPointerDown={onTrackDown} aria-hidden="true">
          <div
            className={styles.scrollThumb}
            style={{ height: m.size, transform: `translateY(${m.offset}px)` }}
            onPointerDown={onThumbDown}
            onPointerMove={onThumbMove}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onLostPointerCapture={() => setDragging(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
