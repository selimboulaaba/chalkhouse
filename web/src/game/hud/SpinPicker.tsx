"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./hud.module.css";

type Props = { x: number; y: number; onChange: (x: number, y: number) => void; disabled?: boolean };

function describe(x: number, y: number): string {
  if (Math.hypot(x, y) < 0.08) return "Center ball";
  const v = y > 0.15 ? "follow" : y < -0.15 ? "draw" : "";
  const h = x > 0.15 ? "right" : x < -0.15 ? "left" : "";
  return [v && v[0].toUpperCase() + v.slice(1), h && `${h} english`].filter(Boolean).join(", ") || "Center ball";
}

/** Where the tip hits the cue ball. Drag on the ball or use the arrow keys. */
export function SpinPicker({ x, y, onChange, disabled }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  const setFrom = (e: PointerEvent) => {
    const el = ref.current;
    if (!el || disabled) return;
    const r = el.getBoundingClientRect();
    // The usable area is the inner 70% of the face (miscue limit).
    const nx = ((e.clientX - r.left) / r.width - 0.5) / 0.35;
    const ny = -((e.clientY - r.top) / r.height - 0.5) / 0.35;
    const m = Math.hypot(nx, ny);
    onChange(m > 1 ? nx / m : nx, m > 1 ? ny / m : ny);
  };

  const onKey = (e: KeyboardEvent) => {
    if (disabled) return;
    const step = 0.12;
    const map: Record<string, [number, number]> = {
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    };
    if (map[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      onChange(x + map[e.key][0], y + map[e.key][1]);
    } else if (e.key === "Home" || e.key === "c") {
      onChange(0, 0);
    }
  };

  return (
    <div className={styles.shotCol}>
      <div
        ref={ref}
        className={styles.spin}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label="Cue ball spin"
        aria-valuetext={describe(x, y)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setFrom(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) setFrom(e);
        }}
        onDoubleClick={() => !disabled && onChange(0, 0)}
        onKeyDown={onKey}
      >
        <span className={styles.spinLimit} />
        <span className={styles.spinDot} style={{ left: `${50 + x * 35}%`, top: `${50 - y * 35}%` }} />
      </div>
      <span className={styles.spinReadout}>{disabled ? "No spin: buttered" : describe(x, y)}</span>
    </div>
  );
}
