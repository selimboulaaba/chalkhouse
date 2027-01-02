"use client";

// Walking-around interactions: target the nearest thing you look at, pick it up, carry it,
// throw or drop it, and switch the jukebox on and off.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { getSettings, isBound, type KeyAction } from "@/lib/settings";
import { ROOM } from "../core/constants";
import { director } from "../core/director";
import { drinksLeft, onFoot } from "../core/emotes";
import { pickAnswer, shakeBall } from "../core/eightball";
import { bus } from "../core/events";
import { GESTURES, startGesture, throwOf } from "../core/gestures";
import { mayTouch } from "../core/hallStore";
import { twoHanded } from "../core/hands";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { byTouch } from "../core/touch";
import { heldPose } from "../scene/items/HandItems";
import { BELL, JUKEBOX_FRONT, PROP_LABELS } from "../scene/room/layout";
import { propSync } from "../scene/room/propSync";
import { roomMaterials } from "../scene/room/materials";
import { roomProps, unmountProp, useRoom, type InteractTarget, type PropEntry } from "../scene/room/store";
import { unlockAudio } from "./audio";
import { heardAt } from "./ear";
import { sound } from "./impacts";
import { ringBell } from "./itemSfx";
import { jukebox } from "./music";

const REACH = 1.6;
const JUKEBOX_REACH = 1.9;
/** cos of the half-angle in front of the camera that counts as "looking at it". */
const FACING = 0.5;
const CHARGE_TIME = 0.8;
/** A tap skips this much of the wind-up, so it still feels instant. */
const QUICK = 0.55;
/** Speeds in m/s: a tap is already a real toss. The TV starts softer, so it can be put on the cloth, and dice are rolled. */
const THROW = { min: 5.5, max: 11, tvMin: 3, tvMax: 9, dieMin: 2, dieMax: 6, lift: 0.1 };
/** A click that only grabs the mouse pointer is not a throw. */
const LOCK_CLICK = 0.2;
/** Keys handled here, and the "key" of a finger on a touch button. */
const ACTIONS = ["interact", "chalk", "smoke", "drop"] as const satisfies readonly KeyAction[];
const FINGER = "touch";
const holdsTv = () => rt.held?.startsWith("tv") ?? false;
const holdsChalk = () => rt.held?.startsWith("chalk") ?? false;

const holdsEightball = () => rt.held?.startsWith("eightball") ?? false;
const BELL_TOP = { x: BELL.x, y: BELL.y + 0.07, z: BELL.z };

const fwd = new THREE.Vector3();
const to = new THREE.Vector3();
const from = new THREE.Vector3();
const turned = new THREE.Quaternion();
const dir = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);

function throwSpeed(charge: number): number {
  if (rt.held?.startsWith("die")) return THREE.MathUtils.lerp(THROW.dieMin, THROW.dieMax, charge);
  return holdsTv() ? THREE.MathUtils.lerp(THROW.tvMin, THROW.tvMax, charge) : THREE.MathUtils.lerp(THROW.min, THROW.max, charge);
}

const heldProp = (): PropEntry | null => (rt.held ? (roomProps.get(rt.held) ?? null) : null);

function pickUp(id: string): void {
  const p = roomProps.get(id);
  if (!p || p.respawnIn >= 0 || p.held || propSync.inOtherHand(id)) return;
  propSync.claim(p);
  unmountProp(p);
  p.held = true;
  p.rolled = -1;
  p.body.setEnabled(false);
  rt.held = id;
  propSync.note(p, "held");
  useRoom.setState({ heldId: id, holding: p.label, target: null, charge: 0 });
  useGame.setState({ selectedItem: null });
}

/** Lets go of the held prop with a velocity (zero = drop). */
function release(camera: THREE.Camera, speed: number): void {
  const p = heldProp();
  // From the hand, exactly as it was drawn there.
  heldPose(p?.kind ?? "", from, turned);
  rt.held = null;
  useRoom.setState({ heldId: null, holding: null, charge: 0 });
  if (!p) return;
  camera.getWorldDirection(fwd);
  from.x = THREE.MathUtils.clamp(from.x, -ROOM.halfX + 0.15, ROOM.halfX - 0.15);
  from.y = THREE.MathUtils.clamp(from.y, 0.2, ROOM.height - 0.2);
  from.z = THREE.MathUtils.clamp(from.z, -ROOM.halfZ + 0.15, ROOM.halfZ - 0.15);
  // Throw at what the crosshair points to, not parallel to it.
  dir.copy(camera.position).addScaledVector(fwd, 8).sub(from).normalize();
  dir.y += THROW.lift;
  dir.normalize();
  p.held = false;
  p.tableTime = 0;
  p.strandedTime = 0;
  p.flying = speed > 0;
  p.rolled = p.kind === "die" && speed > 0 ? 0 : -1;
  p.on = null;
  p.touching = 0;
  for (const v of p.recent) v.set(0, 0, 0);
  p.body.setEnabled(true);
  p.body.setTranslation(from, true);
  p.body.setRotation(turned, true);
  if (speed > 0) sound("whoosh", 0.12 + 0.02 * speed, undefined, { rate: p.kind === "tv" ? 0.6 : 0.8 + speed * 0.03 });
  p.body.setLinvel({ x: dir.x * speed, y: dir.y * speed, z: dir.z * speed }, true);
  if (p.kind === "dart" && speed > 0) {
    // Point first, no tumbling.
    p.body.setRotation(turned.setFromUnitVectors(FORWARD, dir), true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    propSync.note(p, "move");
    return;
  }
  const spin = speed * (p.kind === "cue" ? 0.15 : 1.2);
  p.body.setAngvel({ x: -dir.z * spin, y: (Math.random() - 0.5) * spin, z: dir.x * spin }, true);
  propSync.note(p, "move");
}

export function Interact() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const press = useRef<{ at: number; locked: boolean; key: string | null }>({ at: -1, locked: false, key: null });
  const winding = useRef(false);

  useEffect(() => {
    const el = gl.domElement;
    const now = () => performance.now() / 1000;
    const pressState = press.current;

    /** `key`: what has to come up again to let a throw go. Returns whether there was anything to do. */
    const act = (action: KeyAction, key: string): boolean => {
      if (!onFoot() || rt.me.gesture) return false;
      if (action === "interact") {
        if (rt.held) {
          // Same key again: hold to wind up, let go to throw.
          if (pressState.at < 0) Object.assign(pressState, { at: now(), locked: true, key });
          return true;
        }
        const { target } = useRoom.getState();
        if (!target) return false;
        // Reach out first: it happens when the hand gets there.
        const { id } = target;
        if (target.kind === "prop") {
          const p = roomProps.get(id);
          if (!p) return true;
          propSync.arm("grab", id, { at: p.body.translation() });
          startGesture(rt.me, twoHanded(p.kind) ? "lift" : "grab", { at: { ...p.body.translation() }, onRelease: () => onFoot() && !rt.held && pickUp(id) });
        } else if (target.kind === "bell") {
          unlockAudio();
          propSync.arm("grab", "bell", { at: BELL_TOP });
          startGesture(rt.me, "grab", { at: BELL_TOP, onRelease: () => ringBell(heardAt(BELL.x, BELL.y, BELL.z)) });
        } else {
          unlockAudio();
          propSync.arm("grab", "jukebox", { at: JUKEBOX_FRONT });
          startGesture(rt.me, "grab", { at: JUKEBOX_FRONT, onRelease: () => director.toggleJukebox() });
        }
      } else if (action === "chalk" && holdsChalk()) {
        if (pressState.at < 0) director.chalkCue();
      } else if (action === "chalk" && drinksLeft(rt.held) > 0) {
        if (pressState.at < 0) director.drink();
      } else if (action === "chalk" && rt.held && holdsEightball()) {
        if (pressState.at < 0) {
          const answer = pickAnswer();
          propSync.arm("grab", rt.held, { v: answer });
          shakeBall(rt.me, answer);
        }
      } else if (action === "smoke" && rt.me.cigarette) {
        if (pressState.at < 0) director.puff();
      } else if (action === "drop" && rt.held) {
        pressState.at = -1;
        release(camera, 0);
      } else return false;
      return true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
      const keys = getSettings().keys;
      const action = ACTIONS.find((a) => isBound(keys, a, e.code));
      if (action && act(action, e.code)) e.preventDefault();
    };
    const offPress = bus.on("press", ({ action, down }) => {
      if (down) act(action, FINGER);
      else if (action === "interact" && pressState.at >= 0 && pressState.key === FINGER) letFly();
    });
    const onDown = (e: PointerEvent) => {
      // A finger on the view looks around; throwing has its own button.
      if (byTouch(e) || e.button !== 0 || e.target !== el || !rt.held || !onFoot() || rt.me.gesture || pressState.at >= 0) return;
      Object.assign(pressState, { at: now(), locked: document.pointerLockElement === el, key: null });
    };
    const onUp = (e: PointerEvent) => {
      if (e.button === 0 && pressState.at >= 0 && pressState.key === null) letFly();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (pressState.at >= 0 && pressState.key === e.code) letFly();
    };
    const letFly = () => {
      const time = now() - pressState.at;
      const wasLocked = pressState.locked;
      pressState.at = -1;
      if (!rt.held || !onFoot() || (!wasLocked && time < LOCK_CLICK)) {
        useRoom.setState({ charge: 0 });
        return;
      }
      // The arm is already back as far as the charge took it; the prop goes when the hand whips past.
      const charge = Math.min(1, time / CHARGE_TIME);
      const kind = throwOf(rt.me.holding);
      const speed = throwSpeed(charge);
      useRoom.setState({ charge: 0 });
      const t = Math.max(charge, QUICK) * GESTURES[kind].cocked;
      propSync.arm("throw", rt.held, { v: t });
      startGesture(rt.me, kind, { t, onRelease: () => rt.held && release(camera, speed) });
    };
    const cancel = () => {
      pressState.at = -1;
      useRoom.setState({ charge: 0 });
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("blur", cancel);
    return () => {
      offPress();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [camera, gl]);

  // Leaving the room: empty hands, silence.
  useEffect(
    () => () => {
      rt.held = null;
      rt.me.charge = 0;
      jukebox.stop();
      useRoom.setState({ heldId: null, holding: null, target: null, charge: 0 });
    },
    [],
  );

  useFrame(() => {
    const s = useGame.getState();
    const room = useRoom.getState();
    const foot = onFoot();

    // Both hands are needed at the table, and one to throw a hotbar item.
    const chalking = rt.me.gesture?.kind === "chalk" || rt.me.gesture?.kind === "drink" || rt.me.gesture?.kind === "shake";
    if (chalking !== room.chalking) useRoom.setState({ chalking });
    if (rt.held && (chalking || !rt.me.gesture) && (s.control === "aim" || s.control === "placing" || s.selectedItem)) {
      if (chalking) rt.me.gesture = null;
      press.current.at = -1;
      release(camera, 0);
    }

    // You gave up your place in a public room: it wasn't yours to keep.
    if (rt.held && !rt.me.gesture && !mayTouch()) {
      press.current.at = -1;
      release(camera, 0);
    }

    // Charge meter. Steps of 1/40 keep React updates low.
    if (press.current.at >= 0) {
      if (!foot || !rt.held) {
        press.current.at = -1;
        useRoom.setState({ charge: 0 });
      } else {
        const c = Math.ceil(Math.min(1, (performance.now() / 1000 - press.current.at) / CHARGE_TIME) * 40) / 40;
        if (c !== room.charge) useRoom.setState({ charge: c });
      }
    }
    const wind = press.current.at >= 0 ? Math.min(1, (performance.now() / 1000 - press.current.at) / CHARGE_TIME) : 0;
    if (wind > 0 !== winding.current) {
      winding.current = wind > 0;
      // A throw says so itself.
      if (rt.held && !rt.me.gesture) propSync.arm(wind > 0 ? "wind" : "slack", rt.held);
    }
    // Eased, so letting a charge go slack brings the arm back down.
    rt.me.charge = rt.me.gesture ? 0 : wind > 0 ? wind : Math.max(0, rt.me.charge - 0.08);

    // Target: nearest thing in reach that the camera faces.
    let best: InteractTarget | null = null;
    if (foot && !rt.held && !s.selectedItem && !rt.me.gesture) {
      camera.getWorldDirection(fwd);
      let bestScore = Infinity;
      const consider = (x: number, y: number, z: number, reach: number): boolean => {
        const d = Math.hypot(x - rt.me.pos.x, z - rt.me.pos.z);
        if (d > reach) return false;
        const facing = to.set(x, y, z).sub(camera.position).normalize().dot(fwd);
        if (facing < FACING) return false;
        const score = d + (1 - facing) * 3;
        if (score >= bestScore) return false;
        bestScore = score;
        return true;
      };
      if (consider(JUKEBOX_FRONT.x, JUKEBOX_FRONT.y, JUKEBOX_FRONT.z, JUKEBOX_REACH))
        best = { id: "jukebox", kind: "jukebox", label: room.song ? "Stop the music" : "Play music" };
      if (consider(BELL_TOP.x, BELL_TOP.y, BELL_TOP.z, REACH)) best = { id: "bell", kind: "bell", label: "Ring the bell" };
      if (mayTouch()) for (const p of roomProps.values()) {
        if (p.respawnIn >= 0 || p.held || propSync.inOtherHand(p.id)) continue;
        const t = p.body.translation();
        if (consider(t.x, t.y, t.z, REACH)) best = { id: p.id, kind: "prop", label: `Pick up ${PROP_LABELS[p.kind]}` };
      }
    }
    if (best?.id !== room.target?.id || best?.label !== room.target?.label) useRoom.setState({ target: best });

    jukebox.update(room.song, Math.hypot(rt.me.pos.x - JUKEBOX_FRONT.x, rt.me.pos.z - JUKEBOX_FRONT.z), getSettings().musicVolume);
    const glow = roomMaterials().jukeGlow as THREE.MeshStandardMaterial;
    glow.emissiveIntensity = room.song ? 2.2 + Math.sin((performance.now() / 1000 - room.song.began) * Math.PI * 3) * 0.7 : 0.35;
  });

  return null;
}
