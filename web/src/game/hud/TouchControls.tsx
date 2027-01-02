"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { getSettings, useSettings, type KeyAction } from "@/lib/settings";
import { Button, cx, IconButton, IconMic, IconMicOff } from "@/ui";
import { GESTURE_ICONS } from "@/ui/gestureIcons";
import { director } from "../core/director";
import { SIPS } from "../core/emotes";
import { AIM } from "../core/constants";
import { wrapAngle } from "../core/geometry";
import { isCursed } from "../core/pool";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { press, useTouch } from "../core/touch";
import { useRoom } from "../scene/room/store";
import { buzz } from "../systems/phone";
import { useVoice } from "../systems/voiceStore";
import { SpinPicker } from "./SpinPicker";
import styles from "./touch.module.css";

/** How far the knob goes from the middle (px). */
const STICK_REACH = 44;
/** Letting go of the power bar above this does nothing. */
const MIN_PULL = 0.04;

/** Thumb stick: walk, and jog when pushed all the way. */
function Stick() {
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);
  const knob = useRef<HTMLSpanElement>(null);

  const move = (x: number, y: number) => {
    const far = Math.hypot(x, y);
    const reach = STICK_REACH * getSettings().touchScale;
    const k = far > reach ? reach / far : 1;
    rt.stick.x = (x * k) / reach;
    rt.stick.y = (-y * k) / reach;
    if (knob.current) knob.current.style.transform = `translate(${x * k}px, ${y * k}px)`;
  };
  const from = (e: PointerEvent) => {
    const o = origin.current;
    if (o?.id === e.pointerId) move(e.clientX - o.x, e.clientY - o.y);
  };
  const end = (e: PointerEvent) => {
    if (origin.current?.id !== e.pointerId) return;
    origin.current = null;
    move(0, 0);
  };
  // Taken away mid-step: stand still.
  useEffect(
    () => () => {
      rt.stick.x = rt.stick.y = 0;
    },
    [],
  );

  return (
    <div
      className={styles.stick}
      role="application"
      aria-label="Walk"
      onPointerDown={(e) => {
        if (origin.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        origin.current = { id: e.pointerId, x: r.left + r.width / 2, y: r.top + r.height / 2 };
        from(e);
      }}
      onPointerMove={from}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span ref={knob} />
    </div>
  );
}

/** Down and up again with a tap: the thumb goes back to the stick. */
function Crouch() {
  const on = useTouch((s) => s.crouch);
  useEffect(() => () => useTouch.setState({ crouch: false }), []);
  return (
    <button type="button" className={cx(styles.key, styles.round)} aria-label="Crouch" aria-pressed={on} onClick={() => useTouch.setState({ crouch: !on })}>
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
        <circle cx="12.5" cy="5" r="2.5" />
        <path d="M10.5 10L7 16l8.5-1.5-1.5 6h3M10.5 10l3 2.5h4.5" />
      </svg>
    </button>
  );
}

/** A button that works like a key: it goes down and comes up. */
function Key({ action, primary, label, children }: { action: KeyAction; primary?: boolean; label?: string; children: ReactNode }) {
  const down = useRef(false);
  const up = () => {
    if (!down.current) return;
    down.current = false;
    press(action, false);
  };
  useEffect(
    () => () => {
      if (down.current) press(action, false);
    },
    [action],
  );
  return (
    <button
      type="button"
      className={cx(styles.key, primary && styles.primary)}
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        down.current = true;
        press(action, true);
      }}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {children}
    </button>
  );
}

/** Drag down to draw the cue back, let go to shoot. Back to the top: no shot. */
function PowerBar() {
  const start = useRef<{ id: number; y: number; length: number } | null>(null);
  const [pull, setPull] = useState(0);

  const draw = (p: number) => {
    // The end of the bar, felt without looking.
    if (p === 1 && rt.cue.pull < 1) buzz(10);
    setPull(p);
    rt.cue.pull = p;
  };
  const end = (e: PointerEvent, shoot: boolean) => {
    if (start.current?.id !== e.pointerId) return;
    start.current = null;
    // Not `pull`: the last move may not have rendered yet.
    const p = rt.cue.pull;
    setPull(0);
    if (shoot && p > MIN_PULL) {
      useTouch.setState({ shot: true });
      director.shoot(p);
    } else rt.cue.pull = 0;
  };

  return (
    <div
      className={styles.power}
      role="slider"
      aria-label="Power. Drag down and let go to shoot"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pull * 100)}
      data-pulling={pull > MIN_PULL || undefined}
      onPointerDown={(e) => {
        if (start.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { id: e.pointerId, y: e.clientY, length: e.currentTarget.clientHeight * 0.72 };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (s?.id === e.pointerId) draw(Math.min(1, Math.max(0, (e.clientY - s.y) / s.length)));
      }}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
    >
      <span className={styles.fill} style={{ transform: `scaleY(${pull})` }} />
      <span className={styles.powerText}>{pull > MIN_PULL ? `${Math.round(pull * 100)}%` : "Pull"}</span>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
        <path d="M6 5l6 6 6-6M6 13l6 6 6-6" />
      </svg>
    </div>
  );
}

/** A wheel for the last hair's breadth: the whole width turns the cue a few degrees. Upright it sits by the left thumb, sideways in the middle. */
export function FineAim({ upright }: { upright?: boolean }) {
  const from = useRef<{ id: number; x: number } | null>(null);
  const [turned, setTurned] = useState(0);
  const end = (e: PointerEvent) => {
    if (from.current?.id === e.pointerId) from.current = null;
  };
  return (
    <div
      className={styles.fine}
      data-upright={upright || undefined}
      role="application"
      aria-label="Fine aim. Drag sideways"
      onPointerDown={(e) => {
        if (from.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { id: e.pointerId, x: e.clientX };
      }}
      onPointerMove={(e) => {
        const f = from.current;
        if (f?.id !== e.pointerId) return;
        const dx = e.clientX - f.x;
        f.x = e.clientX;
        const cfg = getSettings();
        rt.cue.angle = wrapAngle(rt.cue.angle + dx * AIM.sensitivity * cfg.aimSensitivity * cfg.fineAimFactor);
        setTurned((t) => t + dx);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className={styles.ticks} style={{ backgroundPositionX: `calc(50% + ${turned}px)` }} />
      <span className={styles.fineLabel}>Fine aim</span>
    </div>
  );
}

/** The cue ball with the hit point on it. Opens the big one. */
function Spin() {
  const [open, setOpen] = useState(false);
  const x = useGame((s) => s.spinX);
  const y = useGame((s) => s.spinY);
  const buttered = useGame((s) => isCursed(s.game, s.mySeat, "butter"));
  const at = buttered ? { x: 0, y: 0 } : { x, y };
  return (
    <div className={styles.spin}>
      {open && (
        <div className={styles.spinPanel}>
          <SpinPicker x={at.x} y={at.y} disabled={buttered} onChange={(nx, ny) => director.setSpin(nx, ny)} />
          <div className={styles.spinActions}>
            <Button variant="ghost" disabled={buttered} onClick={() => director.setSpin(0, 0)}>
              Center
            </Button>
            <Button onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
      <button type="button" className={styles.spinButton} aria-label="Spin" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span style={{ left: `${50 + at.x * 35}%`, top: `${50 - at.y * 35}%` }} />
      </button>
      <span className={styles.spinLabel}>Spin</span>
    </div>
  );
}

/** Left thumb: the stick, or getting up from the shot. */
export function TouchLeft() {
  const control = useGame((s) => s.control);
  const inHand = useGame((s) => s.game?.ball_in_hand ?? false);
  if (control === "loading") return <span />;
  if (control !== "aim")
    return (
      <div className={styles.side}>
        <Crouch />
        <Stick />
      </div>
    );
  return (
    <div className={styles.side}>
      {inHand && (
        <button type="button" className={styles.key} onClick={() => director.moveCueBall()}>
          Move ball
        </button>
      )}
      <button type="button" className={styles.key} onClick={() => director.standUp()}>
        Stand up
      </button>
      <FineAim upright />
    </div>
  );
}

/** Right thumb: shooting at the table, your hands on foot. */
export function TouchRight() {
  const control = useGame((s) => s.control);
  const selected = useGame((s) => s.selectedItem);
  const target = useRoom((s) => s.target);
  const heldId = useRoom((s) => s.heldId);
  const drinks = useRoom((s) => (s.heldId?.startsWith("bottle") ? SIPS - (s.sips[s.heldId] ?? 0) : 0));
  const busy = useRoom((s) => s.chalking);
  const smoking = useRoom((s) => s.smoking);

  if (control === "aim")
    return (
      <div className={cx(styles.side, styles.right, styles.shot)}>
        <Spin />
        <PowerBar />
      </div>
    );
  if (control === "loading" || control === "placing" || selected) return <span />;
  return (
    <div className={cx(styles.side, styles.right)}>
      {smoking && <Key action="smoke">Take a drag</Key>}
      {heldId && !busy && (
        <>
          <Key action="drop">Drop</Key>
          {heldId.startsWith("chalk") && <Key action="chalk">Chalk cue</Key>}
          {heldId.startsWith("eightball") && <Key action="chalk">Ask the 8-ball</Key>}
          {drinks > 0 && <Key action="chalk">Drink</Key>}
        </>
      )}
      {!heldId && (
        <button type="button" className={cx(styles.key, styles.round)} aria-label="Gestures" onClick={() => press("emote", true)}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
            <path d={GESTURE_ICONS.thumbs_up} />
          </svg>
        </button>
      )}
      {/* One button for both, so a finger still on it after picking something up doesn't throw it. */}
      {((heldId && !busy) || target) && (
        <Key action="interact" primary>
          {heldId ? "Throw" : target?.label}
        </Key>
      )}
    </div>
  );
}

/** Microphone: tap to mute, or hold to talk. */
export function TouchMic() {
  const available = useVoice((s) => s.available);
  const on = useSettings((s) => s.voice === "on");
  const ptt = useSettings((s) => s.voiceMode === "ptt");
  const muted = useVoice((s) => s.muted || (s.mic !== "live" && s.mic !== "opening"));
  const speaking = useVoice((s) => s.speaking);
  if (!available || !on) return null;
  return (
    <IconButton
      label={ptt ? "Hold to talk" : muted ? "Turn the microphone on" : "Mute the microphone"}
      icon={muted ? <IconMicOff /> : <IconMic />}
      variant="solid"
      data-speaking={speaking || undefined}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press("talk", true);
      }}
      onPointerUp={() => press("talk", false)}
      onPointerCancel={() => press("talk", false)}
    />
  );
}
