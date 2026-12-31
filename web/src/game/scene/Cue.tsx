"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { AIM, BALL_R, BALL_Y, SHOT } from "../core/constants";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { walnutTexture } from "./textures";

const CUE_LEN = 1.47;
const ELEVATION = 0.07; // radians, butt raised over the rail

/** Builds a cue along +x from the tip (x = 0) to the butt. */
function cueParts() {
  const lathe = (pts: [number, number][]) =>
    new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      24,
    ).rotateZ(-Math.PI / 2);
  return {
    tip: lathe([[0, 0], [0.0062, 0.0005], [0.0064, 0.008], [0, 0.008]]),
    ferrule: lathe([[0.0064, 0.008], [0.0065, 0.03], [0, 0.03]]),
    shaft: lathe([[0.0065, 0.03], [0.0068, 0.2], [0.0095, 0.7], [0.0105, 0.74], [0, 0.74]]),
    joint: lathe([[0.0105, 0.74], [0.0108, 0.755], [0, 0.755]]),
    forearm: lathe([[0.0108, 0.755], [0.0125, 1.0], [0, 1.0]]),
    wrap: lathe([[0.0127, 1.0], [0.0136, 1.3], [0, 1.3]]),
    butt: lathe([[0.0136, 1.3], [0.0148, 1.45], [0.0135, CUE_LEN], [0, CUE_LEN]]),
  };
}

export function Cue({ myCue = "walnut" }: { myCue?: string }) {
  const group = useRef<THREE.Group>(null);
  const parts = useMemo(() => cueParts(), []);
  const mats = useMemo(() => {
    const walnut = walnutTexture();
    const woods: Record<string, THREE.Material> = {
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.3, clearcoat: 1 }),
      ebony: new THREE.MeshPhysicalMaterial({ color: "#16120F", roughness: 0.25, clearcoat: 1 }),
      maple: new THREE.MeshPhysicalMaterial({ color: "#D9B98A", roughness: 0.3, clearcoat: 1 }),
    };
    return {
      tip: new THREE.MeshStandardMaterial({ color: "#2F6DB5", roughness: 0.9 }),
      ferrule: new THREE.MeshStandardMaterial({ color: "#F1ECE0", roughness: 0.35 }),
      shaft: new THREE.MeshPhysicalMaterial({ color: "#E3C99B", roughness: 0.35, clearcoat: 0.6 }),
      joint: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.3 }),
      wrap: new THREE.MeshStandardMaterial({ color: "#1A1A1C", roughness: 0.85 }),
      woods,
    };
  }, []);
  const game = useGame((s) => s.game);
  const control = useGame((s) => s.control);
  const butt = mats.woods[myCue] ?? mats.woods.walnut;

  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const cue = game?.balls[0];
    const show = rt.cue.visible && !!cue?.on_table && (control === "aim" || control === "shooting" || rt.cue.owner === "other");
    g.visible = show;
    if (!show || !cue) return;

    // Gap between tip and ball: pull-back, or the quick forward stroke when striking.
    let gap = 0.012 + rt.cue.pull * AIM.maxPullback;
    if (rt.cue.strike >= 0) {
      rt.cue.strike += delta;
      const k = Math.min(rt.cue.strike / SHOT.strikeTime, 1);
      gap = (0.012 + rt.cue.pull * AIM.maxPullback) * (1 - k * k) - 0.03 * k * k;
      if (rt.cue.strike > SHOT.strikeTime + 0.35) {
        rt.cue.strike = -1;
        rt.cue.pull = 0;
        rt.cue.visible = false;
      }
    }
    const a = rt.cue.angle;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const back = BALL_R + gap;
    g.position.set(cue.pos.x - dx * back, BALL_Y + Math.sin(ELEVATION) * back * 0.2, cue.pos.z - dz * back);
    // Local +x points from tip to butt: away from the shot direction, tilted up.
    g.rotation.set(0, -Math.atan2(-dz, -dx), ELEVATION);
  });

  return (
    <group ref={group} visible={false}>
      <mesh geometry={parts.tip} material={mats.tip} />
      <mesh geometry={parts.ferrule} material={mats.ferrule} />
      <mesh geometry={parts.shaft} material={mats.shaft} castShadow />
      <mesh geometry={parts.joint} material={mats.joint} />
      <mesh geometry={parts.forearm} material={butt} castShadow />
      <mesh geometry={parts.wrap} material={mats.wrap} castShadow />
      <mesh geometry={parts.butt} material={butt} castShadow />
    </group>
  );
}
