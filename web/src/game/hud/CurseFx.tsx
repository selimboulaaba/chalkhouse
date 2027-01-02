"use client";

import { useEffect, useState } from "react";
import type { SabotageId } from "@/lib/economy";
import { ItemIcon } from "@/ui";
import { bus } from "../core/events";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import styles from "./curse.module.css";

const NOTES: Partial<Record<SabotageId, string>> = {
  airhorn: "Shaky hands",
  flash: "No aim line",
  butter: "Buttered cue: no spin, and it slips",
  smoke: "Smoke on the table",
  blackout: "Table lamp is out",
};

/** What is wrong with your next shot. */
export function CurseNotes() {
  const game = useGame((s) => s.game);
  const mySeat = useGame((s) => s.mySeat);
  const control = useGame((s) => s.control);
  if (!game || mySeat < 0 || game.turn !== mySeat || control === "shooting" || control === "over") return null;
  const mine = game.curses.filter((c) => c.seat === mySeat && NOTES[c.kind]);
  if (mine.length === 0) return null;
  return (
    <ul className={styles.notes} aria-label="Effects on your next shot">
      {mine.map((c) => (
        <li key={c.kind}>
          <ItemIcon id={c.kind} size={22} />
          {NOTES[c.kind]}
        </li>
      ))}
    </ul>
  );
}

/** Camera flash aimed at you: one white-out that fades, never a strobe. */
export function CurseFx() {
  const [flash, setFlash] = useState(0);
  useEffect(
    () =>
      bus.on("item:impact", ({ use, outcome, at }) => {
        if (use.item === "flash" && at === rt.me && !outcome.blocked) setFlash((n) => n + 1);
      }),
    [],
  );
  if (flash === 0) return null;
  return <div key={flash} className={styles.flash} aria-hidden onAnimationEnd={() => setFlash(0)} />;
}
