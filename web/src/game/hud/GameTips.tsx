"use client";

import { useState } from "react";
import { useSettings } from "@/lib/settings";
import { gameName } from "@/lib/games";
import { Button } from "@/ui";
import { HOW_TO_PLAY, placeTip, shotTip, wrongBall } from "../core/tips";
import { myTurn, useGame } from "../core/store";
import { useTouch } from "../core/touch";
import styles from "./hud.module.css";

/** The rules in short, until somebody takes the first shot. On a phone they'd cover the table, so they can be put away. */
export function RulesCard() {
  const show = useSettings((s) => s.showTips);
  const rules = useGame((s) => s.rules);
  const control = useGame((s) => s.control);
  const before = useGame((s) => s.mySeat >= 0 && s.game?.phase === "break" && s.game.shot_number === 0);
  const touch = useTouch((s) => s.on);
  const [read, setRead] = useState(false);
  if (!show || !before || control !== "walk" || (touch && read)) return null;
  return (
    <section className={styles.rules} data-touch={touch || undefined} aria-label={`How to play ${gameName(rules)}`}>
      <h2 className={styles.rulesTitle}>How to play {gameName(rules)}</h2>
      <ul>
        {HOW_TO_PLAY[rules].map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {touch && (
        <Button onClick={() => setRead(true)}>
          Got it
        </Button>
      )}
    </section>
  );
}

/** On your turn: what to hit, or that you're lined up on the wrong ball. */
export function ShotTip() {
  const show = useSettings((s) => s.showTips);
  const game = useGame((s) => s.game);
  const control = useGame((s) => s.control);
  const aimedBall = useGame((s) => s.aimedBall);
  const canStepUp = useGame((s) => s.canStepUp);
  const touch = useTouch((s) => s.on);
  const mine = useGame(myTurn);
  if (!show || !game || !mine || game.phase === "over") return null;
  if (control !== "walk" && control !== "aim" && control !== "placing") return null;
  // A phone has no room for both the button and this.
  if (touch && control === "walk" && !canStepUp) return null;
  const warning = control === "aim" ? wrongBall(game, aimedBall) : null;
  return (
    <p className={styles.tip} data-wrong={warning ? "" : undefined}>
      {warning ?? (control === "placing" ? placeTip(game) : shotTip(game))}
    </p>
  );
}
