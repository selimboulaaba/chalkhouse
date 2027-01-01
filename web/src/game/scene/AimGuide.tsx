"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { TABLE_H } from "../core/tables";
import { useTable } from "../core/useTable";
import { rt } from "../core/runtime";
import { legalTargets } from "../core/tips";
import { useSettings } from "@/lib/settings";
import { useGame } from "../core/store";
import { cursed } from "./items/mood";

/** Just above the cloth. */
const onCloth = () => TABLE_H + 0.0015;

/** Lays a flat strip on the cloth from a to b. */
function setStrip(m: THREE.Mesh, ax: number, az: number, bx: number, bz: number, width: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  m.visible = len > 0.002;
  m.position.set((ax + bx) / 2, onCloth(), (az + bz) / 2);
  m.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
  m.scale.set(len, width, 1);
}

function setAimedBall(aimedBall: number | null): void {
  if (useGame.getState().aimedBall !== aimedBall) useGame.setState({ aimedBall });
}

/** Marks the ball you have to hit, when there is only one. Part of the game instructions. */
export function TargetRing() {
  const { ballR } = useTable();
  const ring = useRef<THREE.Mesh>(null);
  const show = useSettings((s) => s.showTips);
  const control = useGame((s) => s.control);
  const game = useGame((s) => s.game);
  const mine = useGame((s) => s.mode === "practice" || s.game?.turn === s.mySeat);
  const on = show && mine && !!game && game.phase !== "over" && (control === "walk" || control === "aim" || control === "placing");
  const targets = on ? legalTargets(game) : [];
  const id = targets.length === 1 ? targets[0] : null;
  useFrame(() => {
    if (id !== null) ring.current?.position.set(rt.ballPos[id * 2], onCloth() + 0.0005, rt.ballPos[id * 2 + 1]);
  });
  if (id === null) return null;
  return (
    <mesh ref={ring} rotation-x={-Math.PI / 2} renderOrder={2}>
      <ringGeometry args={[ballR * 1.35, ballR * 1.75, 48]} />
      <meshBasicMaterial color="#FF5A43" transparent opacity={0.9} depthWrite={false} />
    </mesh>
  );
}

/** Aim line, ghost ball, and where the object and cue balls head after contact. */
export function AimGuide() {
  const { ballR } = useTable();
  const line = useRef<THREE.Mesh>(null);
  const obj = useRef<THREE.Mesh>(null);
  const deflect = useRef<THREE.Mesh>(null);
  const rail = useRef<THREE.Mesh>(null);
  const ghost = useRef<THREE.Mesh>(null);
  const group = useRef<THREE.Group>(null);
  const place = useRef<THREE.Mesh>(null);
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const mats = useMemo(
    () => ({
      line: new THREE.MeshBasicMaterial({ color: "#F5F5F6", transparent: true, opacity: 0.55, depthWrite: false }),
      obj: new THREE.MeshBasicMaterial({ color: "#FF5A43", transparent: true, opacity: 0.9, depthWrite: false }),
      deflect: new THREE.MeshBasicMaterial({ color: "#C4C4CB", transparent: true, opacity: 0.7, depthWrite: false }),
      ring: new THREE.MeshBasicMaterial({ color: "#F5F5F6", transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }),
      ok: new THREE.MeshBasicMaterial({ color: "#7FE0B0", transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
      bad: new THREE.MeshBasicMaterial({ color: "#FF3B22", transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
    }),
    [],
  );
  const control = useGame((s) => s.control);
  const game = useGame((s) => s.game);
  const mode = useSettings((s) => s.aimGuide);

  useFrame(() => {
    const g = group.current;
    const p = place.current;
    if (p) {
      p.visible = rt.placing.active;
      if (rt.placing.active) {
        p.position.set(rt.placing.x, onCloth() + 0.0005, rt.placing.z);
        p.material = rt.placing.valid ? mats.ok : mats.bad;
      }
    }
    if (!g) return;
    const engine = rt.engine;
    const cue = game?.balls[0];
    // Still seeing spots from a camera flash: no aim line for this shot.
    g.visible = mode !== "off" && control === "aim" && !!engine && !!cue?.on_table && !cursed("flash", "me");
    if (!g.visible || !engine || !cue) return setAimedBall(null);

    const pred = engine.predict(rt.cue.angle);
    setAimedBall(pred.hit_ball);
    const c = cue.pos;
    ghost.current!.position.set(pred.ghost.x, onCloth() + 0.0005, pred.ghost.z);
    if (mode === "ghost") {
      // Contact point only: no lines.
      line.current!.visible = obj.current!.visible = deflect.current!.visible = rail.current!.visible = false;
      return;
    }
    setStrip(line.current!, c.x, c.z, pred.ghost.x, pred.ghost.z, 0.0035);

    if (pred.hit_ball !== null && pred.object_dir) {
      const b = game!.balls[pred.hit_ball].pos;
      const L = 0.32;
      setStrip(obj.current!, b.x, b.z, b.x + pred.object_dir.x * L, b.z + pred.object_dir.z * L, 0.005);
      if (pred.cue_dir) {
        setStrip(deflect.current!, pred.ghost.x, pred.ghost.z, pred.ghost.x + pred.cue_dir.x * 0.2, pred.ghost.z + pred.cue_dir.z * 0.2, 0.003);
      } else deflect.current!.visible = false;
    } else {
      obj.current!.visible = false;
      deflect.current!.visible = false;
    }
    if (pred.rail_dir) {
      setStrip(rail.current!, pred.ghost.x, pred.ghost.z, pred.ghost.x + pred.rail_dir.x * 0.25, pred.ghost.z + pred.rail_dir.z * 0.25, 0.003);
    } else rail.current!.visible = false;
  });

  return (
    <>
      <group ref={group} visible={false}>
        <mesh ref={line} geometry={plane} material={mats.line} renderOrder={2} />
        <mesh ref={obj} geometry={plane} material={mats.obj} renderOrder={2} />
        <mesh ref={deflect} geometry={plane} material={mats.deflect} renderOrder={2} />
        <mesh ref={rail} geometry={plane} material={mats.deflect} renderOrder={2} />
        <mesh ref={ghost} rotation-x={-Math.PI / 2} material={mats.ring} renderOrder={2}>
          <ringGeometry args={[ballR * 0.92, ballR, 40]} />
        </mesh>
      </group>
      <mesh ref={place} rotation-x={-Math.PI / 2} visible={false} renderOrder={2}>
        <ringGeometry args={[ballR * 1.15, ballR * 1.4, 40]} />
      </mesh>
    </>
  );
}

/** Head string, shown while the break ball-in-hand is limited to the kitchen. In snooker the D is on the cloth. */
export function KitchenLine() {
  const control = useGame((s) => s.control);
  const kitchen = useGame((s) => !!s.game?.kitchen_only && !s.game.snooker);
  const table = useTable();
  if (control !== "placing" || !kitchen) return null;
  return (
    <mesh position={[table.baulkX, table.height + 0.0015, 0]} rotation-x={-Math.PI / 2} renderOrder={2}>
      <planeGeometry args={[0.004, table.hz * 2]} />
      <meshBasicMaterial color="#F5F5F6" transparent opacity={0.6} depthWrite={false} />
    </mesh>
  );
}
