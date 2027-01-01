"use client";

import { useSettings } from "@/lib/settings";
import { gameName } from "@/lib/games";
import { HOW_TO_PLAY, placeTip, shotTip, wrongBall } from "../core/tips";
import { useGame } from "../core/store";
import styles from "./hud.module.css";

/** The rules in short, until somebody takes the first shot. */
export function RulesCard() {
  const show = useSettings((s) => s.showTips);
  const rules = useGame((s) => s.rules);
  const control = useGame((s) => s.control);
  const before = useGame((s) => s.game?.phase === "break" && s.game.shot_number === 0);
  if (!show || !before || control !== "walk") return null;
  return (
    <section className={styles.rules} aria-label={`How to play ${gameName(rules)}`}>
      <h2 className={styles.rulesTitle}>How to play {gameName(rules)}</h2>
      <ul>
        {HOW_TO_PLAY[rules].map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

/** On your turn: what to hit, or that you're lined up on the wrong ball. */
export function ShotTip() {
  const show = useSettings((s) => s.showTips);
  const game = useGame((s) => s.game);
  const control = useGame((s) => s.control);
  const aimedBall = useGame((s) => s.aimedBall);
  const mine = useGame((s) => s.mode === "practice" || s.game?.turn === s.mySeat);
  if (!show || !game || !mine || game.phase === "over") return null;
  if (control !== "walk" && control !== "aim" && control !== "placing") return null;
  const warning = control === "aim" ? wrongBall(game, aimedBall) : null;
  return (
    <p className={styles.tip} data-wrong={warning ? "" : undefined}>
      {warning ?? (control === "placing" ? placeTip(game) : shotTip(game))}
    </p>
  );
}
