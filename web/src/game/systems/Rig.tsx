"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects (rt, scratch vectors) by design. */

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { AIM, BALL_Y, CAMERA, HX, HZ, ROOM, SHOT, TABLE_H, WALK } from "../core/constants";
import { director } from "../core/director";
import { distanceToTable, resolveTableCollision, wrapAngle } from "../core/geometry";
import { rt } from "../core/runtime";
import { isMyTurn, useGame } from "../core/store";
import { unlockAudio } from "./audio";

type Settings = { sensitivity: number; invertY: boolean };

/**
 * Input → intents, avatar movement, and the camera. Update order per frame:
 * input → movement/collision → camera.
 */
export function Rig({ settings }: { settings: Settings }) {
  const { camera, gl } = useThree();
  const tmp = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      look: new THREE.Vector3(),
      curLook: new THREE.Vector3(0, TABLE_H, 0),
      raycaster: new THREE.Raycaster(),
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_Y),
      hit: new THREE.Vector3(),
      ndc: new THREE.Vector2(),
      shotClock: 0,
      lastPowerPush: 0,
    }),
    [],
  );

  useEffect(() => {
    const el = gl.domElement;
    const sens = () => settings.sensitivity;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
      const s = useGame.getState();
      rt.keys.add(e.code);
      if (e.code === "KeyE" || e.code === "Enter") {
        if (s.control === "walk") director.stepUp();
      } else if (e.code === "Escape") {
        if (s.control === "aim" || s.control === "placing") director.standUp();
        else if (s.control === "walk" || s.control === "lobby" || s.control === "over") useGame.setState({ paused: !s.paused });
      } else if (e.code === "Tab") {
        e.preventDefault();
        if (s.control !== "placing") useGame.setState({ overview: !s.overview });
      } else if (s.control === "aim") {
        const step = AIM.spinStep;
        if (e.code === "ArrowUp") director.setSpin(s.spinX, s.spinY + step);
        if (e.code === "ArrowDown") director.setSpin(s.spinX, s.spinY - step);
        if (e.code === "ArrowLeft") director.setSpin(s.spinX - step, s.spinY);
        if (e.code === "ArrowRight") director.setSpin(s.spinX + step, s.spinY);
        if (e.code === "KeyC") director.setSpin(0, 0);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => rt.keys.delete(e.code);

    const onPointerDown = (e: PointerEvent) => {
      unlockAudio();
      const s = useGame.getState();
      if (s.paused) return;
      if (s.control === "placing") {
        if (rt.placing.valid) director.placeCue(rt.placing.x, rt.placing.z);
        return;
      }
      if ((s.control === "walk" || s.control === "aim" || s.control === "lobby" || s.control === "over") && document.pointerLockElement !== el) {
        el.requestPointerLock?.()?.catch?.(() => {});
      }
      if (e.button === 0) {
        rt.mouse.down = true;
        rt.mouse.pullPx = 0;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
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
      const s = useGame.getState();
      const locked = document.pointerLockElement === el;
      if (s.control === "placing") {
        const r = el.getBoundingClientRect();
        tmp.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        tmp.raycaster.setFromCamera(tmp.ndc, camera);
        if (tmp.raycaster.ray.intersectPlane(tmp.plane, tmp.hit)) {
          rt.placing.x = THREE.MathUtils.clamp(tmp.hit.x, -HX + 0.03, HX - 0.03);
          rt.placing.z = THREE.MathUtils.clamp(tmp.hit.z, -HZ + 0.03, HZ - 0.03);
          rt.placing.valid = rt.engine?.canPlaceCue({ x: rt.placing.x, z: rt.placing.z }) ?? false;
        }
        return;
      }
      if (!locked && !(e.buttons & 1) && !(e.buttons & 2)) return;
      const dy = e.movementY * (settings.invertY ? -1 : 1);
      if (s.control === "aim") {
        if (rt.mouse.down) {
          // Pull the cue back by drawing the mouse toward you; push forward to ease off.
          rt.mouse.pullPx = Math.max(0, rt.mouse.pullPx + e.movementY);
          rt.cue.pull = Math.min(1, rt.mouse.pullPx / AIM.pullForFullPower);
        } else {
          const fine = rt.keys.has("ShiftLeft") || rt.keys.has("ShiftRight") || (e.buttons & 2) !== 0;
          rt.cue.angle = wrapAngle(rt.cue.angle + e.movementX * (fine ? AIM.fineSensitivity : AIM.sensitivity) * sens());
          rt.cam.aimPitch = THREE.MathUtils.clamp(rt.cam.aimPitch + dy * 0.002 * sens(), CAMERA.aimMinPitch, CAMERA.aimMaxPitch);
        }
        return;
      }
      rt.cam.yaw -= e.movementX * CAMERA.lookSensitivity * sens();
      rt.cam.pitch = THREE.MathUtils.clamp(rt.cam.pitch + dy * CAMERA.lookSensitivity * sens(), CAMERA.minPitch, CAMERA.maxPitch);
    };
    const onLockChange = () => useGame.setState({ pointerLocked: document.pointerLockElement === el });
    const onContext = (e: Event) => e.preventDefault();
    const onBlur = () => {
      rt.keys.clear();
      rt.mouse.down = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    el.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("mousemove", onMouseMove);
    el.addEventListener("contextmenu", onContext);
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("mousemove", onMouseMove);
      el.removeEventListener("contextmenu", onContext);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement === el) document.exitPointerLock();
    };
  }, [gl, camera, settings, tmp]);

  // Release the pointer when a menu or placement needs the cursor.
  useEffect(
    () =>
      useGame.subscribe((s, prev) => {
        const needCursor = s.paused || s.control === "placing" || s.control === "over";
        const hadCursor = prev.paused || prev.control === "placing" || prev.control === "over";
        if (needCursor && !hadCursor && document.pointerLockElement) document.exitPointerLock();
      }),
    [],
  );

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const s = useGame.getState();
    const me = rt.me;

    // ---- Movement ----
    if (s.control === "walk" || s.control === "lobby" || s.control === "over" || (s.control === "shooting" && rt.cue.owner === "other")) {
      let fx = 0;
      let fz = 0;
      if (!s.paused) {
        if (rt.keys.has("KeyW") || rt.keys.has("ArrowUp") || rt.keys.has("KeyZ")) fz += 1;
        if (rt.keys.has("KeyS") || rt.keys.has("ArrowDown")) fz -= 1;
        if (rt.keys.has("KeyA") || rt.keys.has("ArrowLeft") || rt.keys.has("KeyQ")) fx -= 1;
        if (rt.keys.has("KeyD") || rt.keys.has("ArrowRight")) fx += 1;
      }
      const len = Math.hypot(fx, fz);
      const jog = rt.keys.has("ShiftLeft") || rt.keys.has("ShiftRight");
      const targetSpeed = len > 0 ? (jog ? WALK.jogSpeed : WALK.speed) : 0;
      me.speed += (targetSpeed - me.speed) * (1 - Math.exp(-WALK.accel * delta));
      if (len > 0) {
        // Camera-relative: forward is where the camera looks.
        const fwdX = -Math.sin(rt.cam.yaw);
        const fwdZ = -Math.cos(rt.cam.yaw);
        const rightX = -fwdZ;
        const rightZ = fwdX;
        const mx = (fwdX * fz + rightX * fx) / len;
        const mz = (fwdZ * fz + rightZ * fx) / len;
        const targetYaw = Math.atan2(mx, mz);
        me.yaw += wrapAngle(targetYaw - me.yaw) * (1 - Math.exp(-WALK.turnRate * delta));
        me.pos.x += mx * me.speed * delta;
        me.pos.z += mz * me.speed * delta;
      } else if (me.speed > 0.05) {
        me.pos.x += Math.sin(me.yaw) * me.speed * delta;
        me.pos.z += Math.cos(me.yaw) * me.speed * delta;
      }
      const p = { x: me.pos.x, z: me.pos.z };
      resolveTableCollision(p);
      p.x = THREE.MathUtils.clamp(p.x, -ROOM.halfX + 0.45, ROOM.halfX - 1.0);
      p.z = THREE.MathUtils.clamp(p.z, -ROOM.halfZ + 0.4, ROOM.halfZ - 0.4);
      me.pos.x = p.x;
      me.pos.z = p.z;
      me.anim = me.speed > 2.6 ? "jog" : me.speed > 0.2 ? "walk" : "idle";
      me.visible = true;

      const near = distanceToTable(me.pos.x, me.pos.z) < WALK.reach;
      const can = near && isMyTurn() && s.control === "walk" && s.game?.phase !== "over";
      if (can !== s.canStepUp) useGame.setState({ canStepUp: can });
    } else if (s.control === "aim" || s.control === "placing" || (s.control === "shooting" && rt.cue.owner === "me")) {
      // Stand behind the cue ball, leaning over the shot.
      const cue = s.game?.balls[0];
      if (cue && s.control !== "placing") {
        const a = rt.cue.angle;
        const tx = cue.pos.x - Math.cos(a) * 1.0;
        const tz = cue.pos.z - Math.sin(a) * 1.0;
        const p = { x: tx, z: tz };
        resolveTableCollision(p);
        me.pos.x += (p.x - me.pos.x) * (1 - Math.exp(-8 * delta));
        me.pos.z += (p.z - me.pos.z) * (1 - Math.exp(-8 * delta));
        me.yaw += wrapAngle(Math.atan2(Math.cos(a), Math.sin(a)) - me.yaw) * (1 - Math.exp(-10 * delta));
        me.anim = "aim";
      }
      // The shooting camera sits where your head would be: hide your own body.
      me.visible = false;
      if (s.canStepUp) useGame.setState({ canStepUp: false });
    }

    // Keep the HUD power meter in sync with the pull, ~20 Hz.
    if (s.control === "aim" && state.clock.elapsedTime - tmp.lastPowerPush > 0.05) {
      tmp.lastPowerPush = state.clock.elapsedTime;
      if (Math.abs(s.power - rt.cue.pull) > 0.005) useGame.setState({ power: rt.cue.pull });
    }
    director.broadcast(performance.now());

    // ---- Camera ----
    const cue = s.game?.balls[0];
    const k = 1 - Math.exp(-CAMERA.blend * delta);
    if (s.control === "shooting") tmp.shotClock += delta;
    else tmp.shotClock = 0;

    if (s.overview || s.control === "placing") {
      tmp.pos.set(0, 3.0, 0.35);
      tmp.look.set(0, TABLE_H, 0);
    } else if ((s.control === "aim" || (s.control === "shooting" && tmp.shotClock < SHOT.watchDelay)) && cue && rt.cue.owner === "me") {
      const a = rt.cue.angle;
      const p = rt.cam.aimPitch;
      const d = CAMERA.aimDistance;
      tmp.pos.set(cue.pos.x - Math.cos(a) * d * Math.cos(p), BALL_Y + CAMERA.aimHeight * 0.4 + d * Math.sin(p), cue.pos.z - Math.sin(a) * d * Math.cos(p));
      tmp.look.set(cue.pos.x + Math.cos(a) * 0.35, BALL_Y, cue.pos.z + Math.sin(a) * 0.35);
    } else if (s.control === "shooting" && rt.cue.owner === "me") {
      // Watch the shot from behind the line, below the lamp.
      const a = rt.cue.angle;
      const c = cue ?? { pos: { x: 0, z: 0 } };
      tmp.pos.set(c.pos.x - Math.cos(a) * 1.45, 1.62, c.pos.z - Math.sin(a) * 1.45);
      tmp.look.set(c.pos.x + Math.cos(a) * 0.9, TABLE_H, c.pos.z + Math.sin(a) * 0.9);
    } else {
      const head = 1.45;
      const d = CAMERA.followDistance;
      const cp = Math.cos(rt.cam.pitch);
      tmp.look.set(me.pos.x, head, me.pos.z);
      tmp.pos.set(me.pos.x + Math.sin(rt.cam.yaw) * d * cp, head + Math.sin(rt.cam.pitch) * d, me.pos.z + Math.cos(rt.cam.yaw) * d * cp);
      tmp.pos.x = THREE.MathUtils.clamp(tmp.pos.x, -ROOM.halfX + 0.2, ROOM.halfX - 0.2);
      tmp.pos.z = THREE.MathUtils.clamp(tmp.pos.z, -ROOM.halfZ + 0.2, ROOM.halfZ - 0.2);
      tmp.pos.y = THREE.MathUtils.clamp(tmp.pos.y, 0.5, ROOM.height - 0.2);
    }
    const kk = s.control === "aim" ? Math.max(k, 1 - Math.exp(-14 * delta)) : k;
    camera.position.lerp(tmp.pos, kk);
    tmp.curLook.lerp(tmp.look, kk);
    camera.lookAt(tmp.curLook);
  });

  return null;
}
