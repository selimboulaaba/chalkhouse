"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects (rt, scratch vectors) by design. */

import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo } from "react";
import * as THREE from "three";
import { useProfile } from "@/lib/profile";
import { getSettings, isBound, ITEM_ACTIONS, type KeyAction } from "@/lib/settings";
import { AIM, CAMERA, ITEM, ROOM, SHOT, TOUCH, WALK } from "../core/constants";
import { BALL_R, BALL_Y, HX, HZ, TABLE_H, TABLE_Z } from "../core/tables";
import { director } from "../core/director";
import { hall } from "../core/hall";
import { useHall } from "../core/hallStore";
import { CROUCH, updateCrouch } from "../core/crouch";
import { resolveBotCollision, walkBot } from "../core/botWalk";
import { tipsy } from "../core/emotes";
import { steerWheel } from "../core/emoteWheel";
import { bus } from "../core/events";
import { bodyMotion } from "../core/gestures";
import { distanceToTable, resolveTableCollision, wrapAngle } from "../core/geometry";
import { slotItem } from "../core/items";
import { isCursed } from "../core/pool";
import { makeWay } from "../core/makeWay";
import { rt, type AvatarRuntime } from "../core/runtime";
import { isMyTurn, useGame } from "../core/store";
import { byTouch, isTouch, useTouch } from "../core/touch";
import { steerWalk, stopWalking, walkedOver } from "../core/walkOver";
import { reducedMotion, STARTLE_TIME } from "../scene/items/mood";
import { resolveRoomCollision } from "../scene/room/layout";
import { unlockAudio } from "./audio";
import { createMouseFilter, grabPointer } from "./mouseLook";
import { shakeNoise, smoothDamp, smoothDampVec3 } from "./camera";

/** Your head: on your feet, or bent over a shot. */
type Stance = "stand" | "table";

/** How quickly the eyes settle (seconds). Looking around on foot must feel immediate. */
const FEEL: Record<Stance, { pos: number; look: number }> = {
  stand: { pos: 0.012, look: 0.0001 },
  table: { pos: 0.035, look: 0.025 },
};
/** Bending down and standing up: extra smoothing, fading out over BLEND_TIME. */
const BLEND_EXTRA = 0.2;
const BLEND_TIME = 0.75;
/** How far the eyes drop from standing to chin over the cue. */
const LEAN_DROP = 0.5;
/** Looking down bends the neck: the eyes move forward and down. */
const NECK = { forward: 0.13, down: 0.07 };
/** After your shot the head follows the balls this quickly, until you move the mouse. */
const FOLLOW_RATE = 2.4;
/** Two bottles down: how far the cue drifts, how much of it is left in fine aim, and the sway on foot and at the table (radians). */
const TIPSY = { drift: 0.024, fine: 0.5, sway: 0.055, swayAiming: 0.018 };
/** Your mouth, right, up and back of the camera. Further out than it is, or you'd never see a cigarette in it. */
const MOUTH = [0.05, -0.071, -0.13] as const;
/** Before the scene, in this order: Rig, Cue, Avatar, HandItems. */
const ORDER = -30;

const CENTER = new THREE.Vector2(0, 0);

/** People nearer than this (m) to the line from your eyes to the cue ball aren't drawn; `out` stops flicker. */
const BLOCKING = { in: 0.6, out: 0.7, onFeet: 0.3 };

const pressed = (action: KeyAction): boolean => getSettings().keys[action].some((c) => c !== null && rt.keys.has(c));

/** Bent over the cue: lining up, or following through until the cue comes up. */
function atTable(): boolean {
  const c = useGame.getState().control;
  return c === "aim" || (c === "shooting" && rt.cue.owner === rt.me && rt.cue.visible);
}

/** Free to walk and look around. */
function onFeet(): boolean {
  const c = useGame.getState().control;
  return c === "walk" || c === "over" || c === "placing" || (c === "shooting" && !atTable());
}

/** How high your eyes are on your feet: standing, crouching, or on the way. */
const eyeLevel = (): number => THREE.MathUtils.lerp(rt.eye.height, rt.eye.crouched, rt.me.crouch);

/**
 * Input → intents, your movement, and your eyes. First person is the only view. Update order
 * per frame: input → movement/collision → eyes; the cue, bodies and hands follow.
 */
export function Rig() {
  const { camera, gl } = useThree();
  const cam = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      posVel: new THREE.Vector3(),
      dir: new THREE.Vector3(1, 0, 0),
      dirVel: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      targetDir: new THREE.Vector3(),
      placed: false,
      stance: "stand" as Stance,
      stanceTime: BLEND_TIME,
      reach: CAMERA.aimDistance,
      lastPowerPush: 0,
      shake: 0,
      raycaster: new THREE.Raycaster(),
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0)),
      hit: new THREE.Vector3(),
      /** Free mouse pointer, for throwing and placing while it isn't grabbed yet. */
      mouse: new THREE.Vector2(),
      /** Air horn wobble currently included in rt.cue.angle. */
      tremor: 0,
      /** The same for being tipsy. */
      drift: 0,
      /** The right button is down, and how much that has steadied the hand so far. */
      fine: false,
      steady: 1,
      /** You moved the mouse since your last shot: stop following the balls for you. */
      looked: false,
      vel: new THREE.Vector2(),
      fovOffset: 0,
      fovVel: { v: 0 },
      bob: 0,
    }),
    [],
  );

  const castRay = useCallback(() => {
    camera.updateMatrixWorld();
    cam.raycaster.setFromCamera(document.pointerLockElement === gl.domElement ? CENTER : cam.mouse, camera);
    return cam.raycaster.ray;
  }, [cam, camera, gl]);

  /** Puts where you look, at this height, in `cam.hit`, measured from the table. Null when you look up. */
  const lookAt = useCallback(
    (height: number) => {
      cam.plane.constant = -height;
      const hit = castRay().intersectPlane(cam.plane, cam.hit);
      if (hit) hit.z -= TABLE_Z;
      return hit;
    },
    [cam, castRay],
  );

  /** Where the selected item would land: the cloth under the crosshair, or under a free mouse pointer. */
  const aimThrow = useCallback(() => {
    const s = useGame.getState();
    const aim = rt.throwAim;
    aim.active = !!s.selectedItem && !s.paused && s.control !== "aim" && s.control !== "placing";
    aim.valid = false;
    if (!aim.active || !lookAt(TABLE_H)) return;
    aim.valid = Math.abs(cam.hit.x) < HX + ITEM.railSlack && Math.abs(cam.hit.z) < HZ + ITEM.railSlack;
    aim.x = aim.valid ? THREE.MathUtils.clamp(cam.hit.x, -HX + BALL_R, HX - BALL_R) : cam.hit.x;
    aim.z = aim.valid ? THREE.MathUtils.clamp(cam.hit.z, -HZ + BALL_R, HZ - BALL_R) : cam.hit.z;
  }, [cam, castRay, lookAt]);

  /** Ball in hand: it goes where you look. */
  const aimPlacing = useCallback(() => {
    if (!lookAt(BALL_Y)) return;
    rt.placing.x = THREE.MathUtils.clamp(cam.hit.x, -HX + 0.03, HX - 0.03);
    rt.placing.z = THREE.MathUtils.clamp(cam.hit.z, -HZ + 0.03, HZ - 0.03);
    rt.placing.valid = rt.engine?.canPlaceCue({ x: rt.placing.x, z: rt.placing.z }) ?? false;
  }, [cam, castRay]);

  useEffect(() => {
    const el = gl.domElement;
    const filter = createMouseFilter();

    const trackMouse = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      cam.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
      const s = useGame.getState();
      const keys = getSettings().keys;
      rt.keys.add(e.code);
      if (e.code === "Escape") {
        if (s.selectedItem && !s.paused) return useGame.setState({ selectedItem: null });
        if (s.control === "aim" || s.control === "placing") director.standUp();
        else if (useHall.getState().panel !== null && !s.paused) useHall.setState({ panel: null });
        else if (s.control === "walk" || s.control === "over") useGame.setState({ paused: !s.paused });
        return;
      }
      if (s.paused || e.repeat) return;
      const slot = ITEM_ACTIONS.findIndex((a) => isBound(keys, a, e.code));
      if (slot >= 0 && s.game?.sabotage) {
        e.preventDefault();
        const item = slotItem(slot, useProfile.getState().profile?.loadout);
        if (item) director.pickItem(item);
        return;
      }
      if (s.control === "walk" && isBound(keys, "stepUp", e.code)) {
        e.preventDefault();
        if (s.mode === "online") hall.touchTable();
        else director.stepUp();
        return;
      }
      if (s.mode === "online" && s.control !== "loading" && isBound(keys, "chat", e.code)) {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock();
        useHall.setState({ typing: true });
        return;
      }
      if (s.control === "aim") {
        const step = AIM.spinStep;
        if (isBound(keys, "spinUp", e.code)) director.setSpin(s.spinX, s.spinY + step);
        else if (isBound(keys, "spinDown", e.code)) director.setSpin(s.spinX, s.spinY - step);
        else if (isBound(keys, "spinLeft", e.code)) director.setSpin(s.spinX - step, s.spinY);
        else if (isBound(keys, "spinRight", e.code)) director.setSpin(s.spinX + step, s.spinY);
        else if (isBound(keys, "spinReset", e.code)) director.setSpin(0, 0);
        // Enter on a focused button presses that button.
        else if (isBound(keys, "stepUp", e.code) && s.game?.ball_in_hand && !(e.code === "Enter" && (e.target as HTMLElement)?.closest?.("button"))) director.moveCueBall();
        else return;
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => rt.keys.delete(e.code);

    /** Turns your head by this many radians. */
    const look = (right: number, down: number) => {
      if (right || down) {
        cam.looked = true;
        stopWalking();
      }
      rt.cam.yaw = wrapAngle(rt.cam.yaw - right);
      rt.cam.pitch = THREE.MathUtils.clamp(rt.cam.pitch + down, CAMERA.minPitch, CAMERA.maxPitch);
    };
    /** Turns the cue, and stands taller (`down` > 0) or gets down on the shot. */
    const aim = (right: number, down: number) => {
      rt.cue.angle = wrapAngle(rt.cue.angle + right);
      rt.cam.aimPitch = THREE.MathUtils.clamp(rt.cam.aimPitch + down, CAMERA.aimMinPitch, CAMERA.aimMaxPitch);
    };

    // One finger on the view: drag to look or aim, tap to place the cue ball or throw an item.
    let finger: { id: number; x: number; y: number; time: number; far: number } | null = null;
    // A second finger over the shot: spread to lean in, pinch to lean back.
    let second: { id: number; x: number; y: number } | null = null;
    const tapsCount = () => {
      const s = useGame.getState();
      return s.control === "placing" || !!s.selectedItem;
    };
    const onFingerDown = (e: PointerEvent) => {
      // No made-up mouse events after this one.
      e.preventDefault();
      if (useGame.getState().paused) return;
      if (finger) {
        if (!second && atTable()) second = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, far: 0 };
    };
    const onFingerMove = (e: PointerEvent) => {
      if (finger && second) {
        const moved = e.pointerId === finger.id ? finger : e.pointerId === second.id ? second : null;
        if (!moved) return;
        const before = Math.hypot(finger.x - second.x, finger.y - second.y);
        Object.assign(moved, { x: e.clientX, y: e.clientY });
        finger.time = e.timeStamp;
        const spread = Math.hypot(finger.x - second.x, finger.y - second.y) - before;
        cam.reach = THREE.MathUtils.clamp(cam.reach - spread * TOUCH.pinch, CAMERA.aimMinDistance, CAMERA.aimMaxDistance);
        return;
      }
      if (finger?.id !== e.pointerId) return;
      const dx = e.clientX - finger.x;
      const dy = e.clientY - finger.y;
      if (tapsCount() && finger.far < TOUCH.tapMove) {
        // Could still be a tap: wait, without losing track of where it started.
        finger.far = Math.hypot(dx, dy);
        return;
      }
      const speed = Math.hypot(dx, dy) / Math.max(1, e.timeStamp - finger.time);
      finger.far += Math.hypot(dx, dy);
      Object.assign(finger, { x: e.clientX, y: e.clientY, time: e.timeStamp });
      cam.mouse.set(0, 0);
      const cfg = getSettings();
      const down = dy * (cfg.invertY ? -1 : 1) * cfg.cameraSensitivity;
      if (useGame.getState().control === "aim") {
        const turn = THREE.MathUtils.lerp(TOUCH.aimSlow, TOUCH.aimFast, Math.min(1, speed / TOUCH.fast));
        aim(dx * turn * cfg.aimSensitivity, down * TOUCH.aimPitch);
      } else if (onFeet()) look(dx * TOUCH.look * cfg.cameraSensitivity, down * TOUCH.look);
    };
    const onFingerUp = (e: PointerEvent) => {
      if (finger && second && (e.pointerId === finger.id || e.pointerId === second.id)) {
        // The one that stays goes on aiming from where it is.
        if (e.pointerId === finger.id) finger = { ...second, time: e.timeStamp, far: TOUCH.tapMove };
        second = null;
        return;
      }
      if (finger?.id !== e.pointerId) return;
      const tap = e.type === "pointerup" && finger.far < TOUCH.tapMove;
      finger = null;
      if (!tap || !tapsCount() || useGame.getState().paused) return;
      trackMouse(e);
      if (useGame.getState().control === "placing") {
        aimPlacing();
        director.placeCue(rt.placing.x, rt.placing.z);
      } else {
        aimThrow();
        director.throwSelected();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      unlockAudio();
      if (byTouch(e)) return onFingerDown(e);
      cam.fine = (e.buttons & 2) !== 0;
      const s = useGame.getState();
      if (s.paused) return;
      if (s.control === "placing") {
        if (e.button !== 0) return;
        if (document.pointerLockElement !== el) trackMouse(e);
        aimPlacing();
        if (rt.placing.valid) director.placeCue(rt.placing.x, rt.placing.z);
        grabPointer(el);
        return;
      }
      if (s.selectedItem && e.button === 0) {
        if (document.pointerLockElement !== el) trackMouse(e);
        aimThrow();
        director.throwSelected();
        return;
      }
      if (document.pointerLockElement !== el) grabPointer(el);
      if (e.button === 0) {
        rt.mouse.down = true;
        rt.mouse.pullPx = 0;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      // Phones only allow sound once a finger comes up again.
      unlockAudio();
      if (byTouch(e)) return onFingerUp(e);
      cam.fine = (e.buttons & 2) !== 0;
      if (e.button !== 0 || !rt.mouse.down) return;
      rt.mouse.down = false;
      const s = useGame.getState();
      if (s.control === "aim") {
        const p = rt.cue.pull;
        if (p > 0.02) director.shoot(p);
        else rt.cue.pull = 0;
        useGame.setState({ power: 0 });
      }
    };
    const onMouseMove = (e: MouseEvent) => {
      if (isTouch()) return;
      const s = useGame.getState();
      const locked = document.pointerLockElement === el;
      if (!locked) trackMouse(e);
      const move = filter.feed(e.movementX, e.movementY, e.timeStamp);
      const cfg = getSettings();
      if (steerWheel(move.x, move.y)) return;
      cam.fine = (e.buttons & 2) !== 0;
      // Tip key held: the mouse moves the hit point on the cue ball and the aim stays put.
      if (s.control === "aim" && !rt.mouse.down && pressed("moveTip")) {
        director.setSpin(s.spinX + move.x * AIM.tipSensitivity, s.spinY - move.y * AIM.tipSensitivity);
        return;
      }
      if (!locked && !(e.buttons & 1) && !(e.buttons & 2)) return;
      const dy = move.y * (cfg.invertY ? -1 : 1);
      if (s.control === "aim") {
        if (rt.mouse.down) {
          // Pull the cue back by drawing the mouse toward you; push forward to ease off.
          rt.mouse.pullPx = Math.max(0, rt.mouse.pullPx + move.y);
          rt.cue.pull = Math.min(1, rt.mouse.pullPx / cfg.strokeLength);
        } else {
          const fine = (e.buttons & 2) !== 0;
          aim(move.x * AIM.sensitivity * cfg.aimSensitivity * (fine ? cfg.fineAimFactor : 1), dy * 0.002 * cfg.cameraSensitivity);
        }
        return;
      }
      if (!onFeet()) return;
      look(move.x * CAMERA.lookSensitivity * cfg.cameraSensitivity, dy * CAMERA.lookSensitivity * cfg.cameraSensitivity);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Lean closer to the cue ball, or further back.
      if (atTable()) cam.reach = THREE.MathUtils.clamp(cam.reach + e.deltaY * 0.0007, CAMERA.aimMinDistance, CAMERA.aimMaxDistance);
    };
    const onLockChange = () => {
      const pointerLocked = document.pointerLockElement === el;
      if (pointerLocked) filter.grabbed();
      // Esc releases the pointer before the page sees the key, so it also puts the item away.
      useGame.setState({ pointerLocked, ...(pointerLocked ? null : { selectedItem: null }) });
    };
    const onContext = (e: Event) => e.preventDefault();
    const onBlur = () => {
      rt.keys.clear();
      rt.mouse.down = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onFingerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onFingerUp);
    window.addEventListener("mousemove", onMouseMove);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onContext);
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onFingerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onFingerUp);
      window.removeEventListener("mousemove", onMouseMove);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onContext);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement === el) document.exitPointerLock();
    };
  }, [gl, cam, aimThrow, aimPlacing]);

  // Release the pointer when a menu needs the cursor.
  useEffect(
    () =>
      useGame.subscribe((s, prev) => {
        const cursor = (g: typeof s) => g.paused || g.control === "over";
        const needCursor = cursor(s);
        const hadCursor = cursor(prev);
        if (needCursor && !hadCursor && document.pointerLockElement) document.exitPointerLock();
        // Fingers: something new to place or throw starts in the middle of the view, not at the last tap.
        if (isTouch() && (s.control !== prev.control || s.selectedItem !== prev.selectedItem)) cam.mouse.set(0, 0);
      }),
    [cam],
  );

  // So do the panels of the room.
  useEffect(
    () =>
      useHall.subscribe((s, prev) => {
        const cursor = (h: typeof s) => h.panel !== null || h.info || h.typing || h.gone !== null;
        if (cursor(s) && !cursor(prev) && document.pointerLockElement) document.exitPointerLock();
      }),
    [],
  );

  // Heavy things landing on the table shake the view.
  useEffect(
    () =>
      bus.on("item:impact", ({ use, outcome }) => {
        if (outcome.blocked || (use.item !== "tv" && use.item !== "chicken")) return;
        if (reducedMotion()) return;
        cam.shake = Math.max(cam.shake, use.item === "tv" ? 1.1 : 0.45);
      }),
    [cam],
  );

  // A little camera shake on hard strikes (game feel: trauma², decays quickly).
  useEffect(
    () =>
      bus.on("shot:strike", ({ power }) => {
        cam.looked = false;
        if (!reducedMotion()) cam.shake = Math.max(cam.shake, power > 0.6 ? (power - 0.6) * 1.2 : 0);
      }),
    [cam],
  );

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const s = useGame.getState();
    const me = rt.me;
    hall.update(delta);
    director.update(delta);
    makeWay();
    walkBot(delta);

    // Air horn: the hands shake, and the shot goes where the cue really points.
    if (s.control === "aim" && isCursed(s.game, s.mySeat, "airhorn")) {
      const t = state.clock.elapsedTime;
      const wobble = ITEM.tremor * (Math.sin(t * 8.3) * 0.5 + Math.sin(t * 13.1 + 1.7) * 0.3 + Math.sin(t * 3.1 + 0.6) * 0.2);
      rt.cue.angle += wobble - cam.tremor;
      cam.tremor = wobble;
    } else cam.tremor = 0;

    // Tipsy: the cue wanders slowly, so the shot is a matter of timing.
    cam.steady += ((cam.fine ? TIPSY.fine : 1) - cam.steady) * (1 - Math.exp(-5 * delta));
    if (s.control === "aim" && tipsy.level > 0) {
      const t = state.clock.elapsedTime;
      const drift = TIPSY.drift * tipsy.level * cam.steady * (Math.sin(t * 1.9) * 0.62 + Math.sin(t * 3.1 + 1.3) * 0.26 + Math.sin(t * 0.8 + 0.4) * 0.12);
      rt.cue.angle += drift - cam.drift;
      cam.drift = drift;
    } else cam.drift = 0;

    // ---- Movement ----
    const table = atTable();
    const cue = s.game?.balls[0];
    // A menu leaves you as you are.
    if (!onFeet()) me.crouching = false;
    else if (!s.paused) me.crouching = pressed("crouch") || useTouch.getState().crouch;
    const guided = steerWalk(delta);
    updateCrouch(me, delta);
    for (const b of rt.people) updateCrouch(b, delta);
    if (onFeet()) {
      let fx = 0;
      let fz = 0;
      if (!s.paused) {
        if (pressed("forward")) fz += 1;
        if (pressed("back")) fz -= 1;
        if (pressed("left")) fx -= 1;
        if (pressed("right")) fx += 1;
        fx += rt.stick.x + (guided?.x ?? 0);
        fz += rt.stick.y + (guided?.y ?? 0);
      }
      const len = Math.hypot(fx, fz);
      // Nobody jogs backwards.
      const jog = pressed("jog") || Math.hypot(rt.stick.x, rt.stick.y) > 0.95;
      // The stick can be pushed a little way, for a slow step.
      const pace = me.crouching ? CROUCH.speed : WALK.speed;
      const top = Math.min(1, len) * (fz < 0 ? pace * 0.8 : jog && !me.crouching ? WALK.jogSpeed : pace);
      const sin = Math.sin(rt.cam.yaw);
      const cos = Math.cos(rt.cam.yaw);
      const vx = len > 0 ? ((-sin * fz + cos * fx) / len) * top : 0;
      const vz = len > 0 ? ((-cos * fz - sin * fx) / len) * top : 0;
      const k = 1 - Math.exp(-WALK.accel * delta);
      cam.vel.x += (vx - cam.vel.x) * k;
      cam.vel.y += (vz - cam.vel.y) * k;
      const p = { x: me.pos.x + cam.vel.x * delta, z: me.pos.z + cam.vel.y * delta };
      if (s.mode === "online") stepAside(p, delta);
      resolveTableCollision(p);
      resolveRoomCollision(p, WALK.bodyRadius);
      p.x = THREE.MathUtils.clamp(p.x, -ROOM.halfX + 0.45, ROOM.halfX - 1.0);
      p.z = THREE.MathUtils.clamp(p.z, -ROOM.halfZ + 0.4, ROOM.halfZ - 0.4);
      resolveBotCollision(p, me.pos, delta);
      // Walking into a wall is standing still.
      if (delta > 0) cam.vel.set((p.x - me.pos.x) / delta, (p.z - me.pos.z) / delta).clampLength(0, WALK.jogSpeed);
      me.pos.x = p.x;
      me.pos.z = p.z;
      me.speed = cam.vel.length();
      me.anim = me.speed > 2.6 ? "jog" : me.speed > 0.2 ? "walk" : "idle";

      // The legs go where you're heading, the rest of you faces where you look.
      let heading = me.speed > 0.2 ? wrapAngle(Math.atan2(cam.vel.x, cam.vel.y) - me.yaw) : 0;
      me.backwards = Math.abs(heading) > 1.75;
      if (me.backwards) heading = wrapAngle(heading + Math.PI);
      me.stride += (heading - me.stride) * (1 - Math.exp(-10 * delta));

      const near = distanceToTable(me.pos.x, me.pos.z) < WALK.reach;
      const can = near && isMyTurn() && s.control === "walk" && s.itemPhase !== "shock" && s.game?.phase !== "over";
      if (can !== s.canStepUp) useGame.setState({ canStepUp: can });
      if (can && walkedOver()) {
        stopWalking();
        director.stepUp();
      }
    } else {
      // Feet behind the cue ball, as close as the table lets you.
      if (cue && table) {
        const a = rt.cue.angle;
        const p = { x: cue.pos.x - Math.cos(a), z: TABLE_Z + cue.pos.z - Math.sin(a) };
        resolveTableCollision(p);
        me.pos.x += (p.x - me.pos.x) * (1 - Math.exp(-8 * delta));
        me.pos.z += (p.z - me.pos.z) * (1 - Math.exp(-8 * delta));
        me.anim = "aim";
        // When you stand up again you'll be looking at the cue ball.
        rt.cam.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
        rt.cam.pitch = Math.atan2(rt.eye.height - BALL_Y, Math.max(0.6, Math.hypot(cue.pos.x - me.pos.x, TABLE_Z + cue.pos.z - me.pos.z)));
      }
      cam.vel.set(0, 0);
      me.speed = 0;
      me.stride = 0;
      me.backwards = false;
      if (s.canStepUp) useGame.setState({ canStepUp: false });
    }

    // Keep the HUD power meter in sync with the pull, ~20 Hz.
    if (s.control === "aim" && state.clock.elapsedTime - cam.lastPowerPush > 0.05) {
      cam.lastPowerPush = state.clock.elapsedTime;
      if (Math.abs(s.power - rt.cue.pull) > 0.005) useGame.setState({ power: rt.cue.pull });
    }

    // ---- Eyes ----
    const calm = reducedMotion();
    const stance: Stance = table && cue ? "table" : "stand";
    if (stance !== cam.stance) {
      cam.stance = stance;
      cam.stanceTime = 0;
    }
    cam.stanceTime += delta;

    if (stance === "table" && cue) {
      const a = rt.cue.angle - cam.tremor - cam.drift; // steady eyes, shaky cue
      const p = rt.cam.aimPitch;
      const d = cam.reach;
      // The head stays still through the stroke. Raising the view is straightening your back.
      // Over a steep cue you have to stand taller to see past it.
      const clear = CAMERA.aimClearance + d * Math.cos(p) * Math.tan(rt.cue.lift);
      cam.targetPos.set(
        cue.pos.x - Math.cos(a) * d * Math.cos(p),
        Math.min(BALL_Y + Math.max(CAMERA.aimHeight + d * Math.sin(p), clear), rt.eye.height),
        TABLE_Z + cue.pos.z - Math.sin(a) * d * Math.cos(p),
      );
      cam.targetDir.set(cue.pos.x + Math.cos(a) * 0.15, BALL_Y, TABLE_Z + cue.pos.z + Math.sin(a) * 0.15).sub(cam.targetPos).normalize();
    } else {
      // Your shot is rolling: watch it, unless you'd rather look around.
      if (s.control === "shooting" && rt.cue.owner === rt.me && rt.playback && !cam.looked) followBalls(delta);
      const moving = Math.min(1, me.speed / WALK.speed);
      cam.bob += delta * (me.speed > 2.6 ? 11 : 7.5) * moving;
      const sway = calm ? 0 : moving;
      const cp = Math.cos(rt.cam.pitch);
      cam.targetDir.set(-Math.sin(rt.cam.yaw) * cp, -Math.sin(rt.cam.pitch), -Math.cos(rt.cam.yaw) * cp);
      const side = Math.sin(cam.bob) * 0.012 * sway;
      // Up from a shot into a crouch: straight there, not up and down again.
      const rising = Math.max(0, 1 - cam.stanceTime / BLEND_TIME);
      const level = THREE.MathUtils.lerp(eyeLevel(), me.crouching ? rt.eye.crouched : rt.eye.height, rising);
      cam.targetPos.set(
        me.pos.x - Math.sin(rt.cam.yaw) * 0.06 + Math.cos(rt.cam.yaw) * side,
        level + Math.sin(cam.bob * 2) * 0.016 * sway,
        me.pos.z - Math.cos(rt.cam.yaw) * 0.06 - Math.sin(rt.cam.yaw) * side,
      );
    }

    if (!cam.placed) {
      cam.placed = true;
      cam.pos.copy(cam.targetPos);
      cam.dir.copy(cam.targetDir);
    }
    const blend = Math.max(0, 1 - cam.stanceTime / BLEND_TIME) * BLEND_EXTRA;
    smoothDampVec3(cam.pos, cam.targetPos, cam.posVel, FEEL[stance].pos + blend, delta);
    smoothDampVec3(cam.dir, cam.targetDir, cam.dirVel, FEEL[stance].look + blend, delta);

    // Your body hangs off the eyes.
    const eye = rt.eye;
    eye.pos.copy(cam.pos);
    eye.yaw = Math.atan2(cam.dir.x, cam.dir.z);
    eye.pitch = -Math.asin(THREE.MathUtils.clamp(cam.dir.y / (cam.dir.length() || 1), -1, 1));
    eye.lean = THREE.MathUtils.clamp((eyeLevel() - 0.03 - eye.pos.y) / LEAN_DROP, 0, 1);
    me.yaw = eye.yaw;
    director.broadcast(performance.now());

    camera.position.copy(cam.pos);
    const to = stance === "table" && cue ? { x: cue.pos.x, z: TABLE_Z + cue.pos.z } : cam.pos;
    for (const b of rt.people) b.blocking = blocksView(b, cam.pos, to);
    // The neck bends, and item moves take the head with them.
    const upright = 1 - eye.lean;
    const down = Math.max(0, Math.sin(eye.pitch)) * upright;
    const m = bodyMotion(me);
    const feel = calm ? 0.25 : 1;
    const push = down * NECK.forward + m.lunge * feel;
    camera.position.x += Math.sin(eye.yaw) * push;
    camera.position.z += Math.cos(eye.yaw) * push;
    camera.position.y -= down * down * NECK.down + Math.max(0, m.bend) * 0.12 * feel;

    const scare = calm ? 0 : me.startle / STARTLE_TIME;
    const shake = Math.max(cam.shake, scare * 0.9);
    if (shake > 0.001) {
      const t = state.clock.elapsedTime;
      const k = shake * shake * 0.03;
      camera.position.x += shakeNoise(t, 1) * k;
      camera.position.y += shakeNoise(t, 7) * k;
      cam.shake = Math.max(0, cam.shake - delta * 2.5);
    }
    camera.lookAt(cam.hit.copy(camera.position).add(cam.dir));
    camera.rotateX(-m.nod * feel);
    camera.rotateY(m.twist * 0.07 * feel);
    camera.rotateZ(m.twist * 0.05 * feel);
    if (tipsy.level > 0 && !calm) {
      const t = state.clock.elapsedTime;
      const k = tipsy.level * THREE.MathUtils.lerp(TIPSY.sway, TIPSY.swayAiming, eye.lean);
      camera.rotateZ((Math.sin(t * 0.9) * 0.7 + Math.sin(t * 1.7 + 2) * 0.3) * k);
      camera.rotateY((Math.sin(t * 0.7 + 1) * 0.6 + Math.sin(t * 1.3) * 0.2) * k);
      camera.rotateX(Math.sin(t * 1.1 + 0.5) * 0.45 * k);
    }
    eye.quat.copy(camera.quaternion);
    eye.mouth.set(...MOUTH).applyQuaternion(camera.quaternion).add(camera.position);

    // FOV: tension while drawing the cue back, a punch on the strike.
    const striking = rt.cue.owner === rt.me && rt.cue.strike >= 0 && rt.cue.strike < SHOT.strikeTime + 0.03;
    const fovTarget = calm ? 0 : striking ? 3 : s.control === "aim" ? -rt.cue.pull * 4 : 0;
    cam.fovOffset = smoothDamp(cam.fovOffset, fovTarget, cam.fovVel, striking ? 0.04 : 0.22, delta);
    if (camera instanceof THREE.PerspectiveCamera) {
      const narrow = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(CAMERA.minWidthFov / 2)) / camera.aspect));
      const fov = Math.max(getSettings().fov, narrow) + cam.fovOffset;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }
    aimThrow();
    if (s.control === "placing" && !s.paused) aimPlacing();
  }, ORDER);

  return null;
}

/** People closer than this (m) gently push you off, so nobody stands inside anybody. */
const ROOM_FOR_ONE = 0.45;

/** Out of the others' way, slowly: they can't block a door or your shot. */
function stepAside(p: { x: number; z: number }, delta: number): void {
  for (const b of rt.people) {
    if (!b.visible) continue;
    const dx = p.x - b.pos.x;
    const dz = p.z - b.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= ROOM_FOR_ONE) continue;
    const push = Math.min(ROOM_FOR_ONE - d, 1.2 * delta);
    p.x += (d > 1e-3 ? dx / d : 1) * push;
    p.z += (d > 1e-3 ? dz / d : 0) * push;
  }
}

/** Somebody stands on the line from your eyes to `to` (on foot: right where your eyes are). */
function blocksView({ pos, blocking }: AvatarRuntime, eyes: THREE.Vector3, to: { x: number; z: number }): boolean {
  const dx = to.x - eyes.x;
  const dz = to.z - eyes.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? THREE.MathUtils.clamp(((pos.x - eyes.x) * dx + (pos.z - eyes.z) * dz) / len2, 0, 1) : 0;
  const d = Math.hypot(pos.x - eyes.x - dx * t, pos.z - eyes.z - dz * t);
  const limit = len2 === 0 ? BLOCKING.onFeet : blocking ? BLOCKING.out : BLOCKING.in;
  return d < limit;
}

/** Turns the head towards the middle of everything still rolling. */
function followBalls(delta: number): void {
  let n = 0;
  let x = 0;
  let z = 0;
  for (let i = 0; i < rt.ballMoving.length; i++) {
    if (!rt.ballMoving[i]) continue;
    x += rt.ballPos[i * 2];
    z += rt.ballPos[i * 2 + 1];
    n++;
  }
  if (n === 0) return;
  const dx = x / n - rt.me.pos.x;
  const dz = TABLE_Z + z / n - rt.me.pos.z;
  const k = 1 - Math.exp(-FOLLOW_RATE * delta);
  rt.cam.yaw = wrapAngle(rt.cam.yaw + wrapAngle(Math.atan2(-dx, -dz) - rt.cam.yaw) * k);
  rt.cam.pitch += (Math.atan2(eyeLevel() - TABLE_H, Math.max(0.5, Math.hypot(dx, dz))) - rt.cam.pitch) * k;
}
