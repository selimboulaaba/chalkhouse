"use client";

import { useEffect, useState } from "react";
import { useKeyLabel } from "@/lib/keys";
import { useSettings, type KeyAction } from "@/lib/settings";
import { Kbd } from "@/ui";
import { SIPS } from "../core/emotes";
import { useGame } from "../core/store";
import { useTouch } from "../core/touch";
import { useRoom } from "../scene/room/store";
import styles from "./interact.module.css";

const TOAST_MS = 2200;

/** Remounted per message (keyed), so each one gets a fresh timer. */
function Toast({ text }: { text: string }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGone(true), TOAST_MS);
    return () => clearTimeout(t);
  }, []);
  return gone ? null : <div className={styles.toast}>{text}</div>;
}

/** Prompts for the room: pick up, throw, drop, jukebox, and the bin score. */
export function InteractHud() {
  const target = useRoom((s) => s.target);
  const holding = useRoom((s) => s.holding);
  const chalk = useRoom((s) => s.heldId?.startsWith("chalk") ?? false);
  const eightball = useRoom((s) => s.heldId?.startsWith("eightball") ?? false);
  const drinks = useRoom((s) => (s.heldId?.startsWith("bottle") ? SIPS - (s.sips[s.heldId] ?? 0) : -1));
  const chalking = useRoom((s) => s.chalking);
  const smoking = useRoom((s) => s.smoking);
  const charge = useRoom((s) => s.charge);
  const binShots = useRoom((s) => s.binShots);
  const toast = useRoom((s) => s.toast);
  const paused = useGame((s) => s.paused);
  const aiming = useGame((s) => s.control === "aim" || s.control === "placing");
  const keys = useSettings((s) => s.keys);
  const label = useKeyLabel();
  const touch = useTouch((s) => s.on);
  const k = (a: KeyAction) => label(keys[a][0] ?? keys[a][1]);

  if (paused) return null;
  return (
    <div className={styles.stack}>
      <div role="status" aria-live="polite">
        {toast && <Toast key={toast.id} text={toast.text} />}
      </div>
      {/* With touch controls the buttons say what they do. */}
      {aiming || chalking || (touch && charge === 0) ? null : holding ? (
        <div className={styles.prompt}>
          {charge > 0 ? (
            <>
              <span>Release to throw</span>
              <span className={styles.meter} role="meter" aria-label="Throw power" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(charge * 100)}>
                <span style={{ transform: `scaleX(${charge})` }} />
              </span>
            </>
          ) : (
            <>
              {chalk && (
                <>
                  <Kbd>{k("chalk")}</Kbd>
                  <span>Chalk your cue</span>
                  <span className={styles.divider} />
                </>
              )}
              {eightball && (
                <>
                  <Kbd>{k("chalk")}</Kbd>
                  <span>Ask the 8-ball</span>
                  <span className={styles.divider} />
                </>
              )}
              {drinks > 0 && (
                <>
                  <Kbd>{k("chalk")}</Kbd>
                  <span>{drinks === SIPS ? "Drink" : `Drink, ${drinks} left`}</span>
                  <span className={styles.divider} />
                </>
              )}
              {drinks === 0 && (
                <>
                  <span>Empty</span>
                  <span className={styles.divider} />
                </>
              )}
              <Kbd>Click</Kbd>
              <span>or</span>
              <Kbd>{k("interact")}</Kbd>
              <span>Throw, hold for more power</span>
              <span className={styles.divider} />
              <Kbd>{k("drop")}</Kbd>
              <span>Drop</span>
            </>
          )}
          {binShots > 0 && (
            <>
              <span className={styles.divider} />
              <span className={styles.score}>Bin shots: {binShots}</span>
            </>
          )}
        </div>
      ) : (
        (target || smoking) && (
          <div className={styles.prompt}>
            {target && (
              <>
                <Kbd>{k("interact")}</Kbd>
                <span>{target.label}</span>
              </>
            )}
            {target && smoking && <span className={styles.divider} />}
            {smoking && (
              <>
                <Kbd>{k("smoke")}</Kbd>
                <span>Take a drag</span>
              </>
            )}
          </div>
        )
      )}
    </div>
  );
}
