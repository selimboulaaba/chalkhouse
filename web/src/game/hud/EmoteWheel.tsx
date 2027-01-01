"use client";

import { useEffect } from "react";
import { getSettings, isBound } from "@/lib/settings";
import { GESTURE_ICONS } from "@/ui/gestureIcons";
import { director } from "../core/director";
import { onFoot, WHEEL, type EmoteId } from "../core/emotes";
import { bus } from "../core/events";
import { closeWheel, openWheel, useWheel } from "../core/emoteWheel";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { useTouch } from "../core/touch";
import { useRoom } from "../scene/room/store";
import styles from "./emote.module.css";

/** Held longer than this (ms) it's the wheel, shorter it's the last gesture again. */
const TAP = 170;

const LABELS: Record<EmoteId, string> = {
  finger: "Middle finger",
  clap: "Slow clap",
  beckon: "Come on then",
  thumbs_up: "Thumbs up",
  facepalm: "Facepalm",
  throat: "Throat slash",
  cigarette: "Cigarette",
};

const R = { in: 58, out: 196, text: 131 };
/** The icon, the gap under it and a line of its label. */
const ICON = 42;
const GAP = 4;
const LINE = 18;
const at = (turn: number, r: number) => [Math.sin(turn * Math.PI * 2) * r, -Math.cos(turn * Math.PI * 2) * r];

/** One slice of the ring, a little gap on both sides. */
function slice(i: number): string {
  const half = 0.5 / WHEEL.length;
  const mid = i / WHEEL.length;
  const corner = (side: number, r: number) => at(mid + side * (half - 2.5 / (Math.PI * 2 * r)), r).map((n) => n.toFixed(2)).join(" ");
  return `M${corner(-1, R.in)}L${corner(-1, R.out)}A${R.out} ${R.out} 0 0 1 ${corner(1, R.out)}L${corner(1, R.in)}A${R.in} ${R.in} 0 0 0 ${corner(-1, R.in)}Z`;
}
const SLICES = WHEEL.map((_, i) => slice(i));

/** Hold the key, move the mouse towards a gesture, let go. With a finger: tap the button, then a gesture. */
export function EmoteWheel() {
  const open = useWheel((s) => s.open);
  const pick = useWheel((s) => s.pick);
  const touch = useTouch((s) => s.on);

  useEffect(() => {
    let timer = 0;
    let key: string | null = null;
    let last: EmoteId = "finger";
    const stop = () => {
      window.clearTimeout(timer);
      key = null;
      closeWheel();
    };
    const down = (e: KeyboardEvent) => {
      if (key && e.code === "Escape") return stop();
      if (e.repeat || key || !isBound(getSettings().keys, "emote", e.code) ) return;
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
      if (!useGame.getState().paused) director.standUp(); // it takes a free hand
      if (!onFoot()) return;
      e.preventDefault();
      key = e.code;
      timer = window.setTimeout(() => (onFoot() ? openWheel() : stop()), TAP);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== key) return;
      const wheel = useWheel.getState();
      const chosen = wheel.open ? WHEEL[wheel.pick] : last;
      stop();
      if (!chosen || !onFoot()) return;
      last = chosen;
      director.emote(chosen);
    };
    const offPress = bus.on("press", (p) => {
      if (p.action !== "emote" || !p.down) return;
      if (useWheel.getState().open) stop();
      else if (onFoot()) openWheel();
    });
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    return () => {
      offPress();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
      stop();
    };
  }, []);

  if (!open) return null;
  const putOut = (id: EmoteId) => id === "cigarette" && rt.me.cigarette !== null;
  const name = (id: EmoteId) => (putOut(id) ? "Put it out" : LABELS[id]);
  return (
    <div
      className={styles.wheel}
      role={touch ? "group" : "status"}
      aria-label={pick >= 0 ? name(WHEEL[pick]) : "Pick a gesture"}
      data-touch={touch || undefined}
      onClick={closeWheel}
    >
      <svg viewBox="-200 -200 400 400" aria-hidden={!touch}>
        {WHEEL.map((id, i) => {
          const [x, y] = at(i / WHEEL.length, R.text);
          const words = name(id).split(" ");
          const lines = words.length > 2 ? [words.slice(0, 2).join(" "), words.slice(2).join(" ")] : words;
          const top = y - (ICON + GAP + lines.length * LINE) / 2;
          return (
            <g
              key={id}
              className={i === pick ? styles.on : undefined}
              role={touch ? "button" : undefined}
              aria-label={touch ? name(id) : undefined}
              onClick={() => onFoot() && director.emote(id)}
            >
              <path d={SLICES[i]} />
              <svg x={x - ICON / 2} y={top} width={ICON} height={ICON} viewBox="0 0 24 24">
                <path d={GESTURE_ICONS[putOut(id) ? "cigarette_out" : id]} />
              </svg>
              <text>
                {lines.map((line, n) => (
                  <tspan key={line} x={x} y={top + ICON + GAP + (n + 0.75) * LINE}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Soft edges while you're tipsy. The swaying is in Rig.tsx. */
export function TipsyFx() {
  const tipsy = useRoom((s) => s.tipsy);
  return <div className={styles.tipsy} data-on={tipsy || undefined} aria-hidden />;
}
