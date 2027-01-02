"use client";

import { isSnooker } from "@/lib/games";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ballColor, ballName, isStripe } from "../core/ballset";
import { bus } from "../core/events";
import { useGame } from "../core/store";
import styles from "./potted.module.css";

const HOLD_MS = 4200;

type Tray = { balls: number[]; isBreak: boolean; id: number };

export type Potted = { headline: string; balls: number[]; id: number };

/**
 * Balls pocketed by the current shot, filling in live as they drop, or null.
 * The turn capsule at the top shows them. The break gets its own headline ("Break: 3 down").
 */
export function usePotted(): Potted | null {
  const [tray, setTray] = useState<Tray | null>(null);
  const shotId = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = null;
    };
    const scheduleHide = () => {
      clearTimer();
      hideTimer.current = setTimeout(() => setTray(null), HOLD_MS);
    };
    const offs = [
      bus.on("shot:strike", () => {
        clearTimer();
        const g = useGame.getState().game;
        shotId.current += 1;
        setTray({ balls: [], isBreak: g?.phase === "break", id: shotId.current });
      }),
      bus.on("ball:pocket", ({ ball, table }) => {
        if (table === useGame.getState().table) setTray((t) => (t && !t.balls.includes(ball) ? { ...t, balls: [...t.balls, ball] } : t));
      }),
      // Balls a thrown item knocks in don't count: they go back on the table.
      bus.on("item:impact", () => setTray(null)),
      bus.on("turn:changed", scheduleHide),
      bus.on("game:over", scheduleHide),
    ];
    return () => {
      clearTimer();
      offs.forEach((off) => off());
    };
  }, []);

  if (!tray || tray.balls.length === 0) return null;
  const n = tray.balls.filter((b) => b !== 0).length;
  const headline = n === 0 ? "Scratch" : tray.isBreak ? `Break: ${n} down` : `${n} potted`;
  return { headline, balls: tray.balls, id: tray.id };
}

export function PottedBalls({ balls }: { balls: number[] }) {
  const rules = useGame((s) => s.rules);
  return (
    <ul className={styles.balls} aria-label={`Pocketed: ${balls.map((b) => ballName(b, rules)).join(", ")}`}>
      {balls.map((b) => (
        <li
          key={b}
          className={styles.ball}
          data-stripe={isStripe(b, rules) || undefined}
          data-cue={b === 0 || undefined}
          style={{ "--c": ballColor(b, rules) } as CSSProperties}
        >
          {b === 0 || isSnooker(rules) ? null : <span className={styles.num}>{b}</span>}
        </li>
      ))}
    </ul>
  );
}
