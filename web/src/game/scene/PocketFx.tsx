"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates per-frame effect state by design. */

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { TABLE_H, TABLE_Z } from "../core/tables";
import { ballColor, ballName } from "../core/ballset";
import { useGame } from "../core/store";
import { bus } from "../core/events";
import { rt } from "../core/runtime";

const LIFE = 0.9;
const MAX = 8;

type Burst = { age: number; x: number; z: number; color: THREE.Color };

/** Black balls glow gold: black light can't be seen. */
function pocketColor(ball: number): string {
  const { rules } = useGame.getState();
  return ballName(ball, rules) === "8" || ballName(ball, rules) === "black" ? "#C9A04E" : ballColor(ball, rules);
}

/** A ring of light that blooms out of the pocket when a ball drops, in the ball's color. */
export function PocketFx() {
  const bursts = useRef<Burst[]>([]);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const glows = useRef<(THREE.Mesh | null)[]>([]);
  const geo = useMemo(() => ({ ring: new THREE.RingGeometry(0.06, 0.075, 48), glow: new THREE.CircleGeometry(0.07, 32) }), []);
  const mats = useMemo(
    () =>
      Array.from({ length: MAX }, () => ({
        ring: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
        glow: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      })),
    [],
  );

  useEffect(
    () =>
      bus.on("ball:pocket", ({ ball, pocket, table }) => {
        if (table !== useGame.getState().table) return;
        const pk = rt.engine?.table(useGame.getState().rules).pockets[pocket];
        if (!pk) return;
        const list = bursts.current;
        if (list.length >= MAX) list.shift();
        list.push({ age: 0, x: pk.center.x, z: TABLE_Z + pk.center.z, color: new THREE.Color(pocketColor(ball)) });
      }),
    [],
  );

  useFrame((_, delta) => {
    const list = bursts.current;
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].age += delta;
      if (list[i].age > LIFE) list.splice(i, 1);
    }
    for (let i = 0; i < MAX; i++) {
      const r = rings.current[i];
      const g = glows.current[i];
      const b = list[i];
      if (!r || !g) continue;
      r.visible = g.visible = !!b;
      if (!b) continue;
      const k = b.age / LIFE;
      const ease = 1 - (1 - k) * (1 - k);
      r.position.set(b.x, TABLE_H + 0.06, b.z);
      r.scale.setScalar(1 + ease * 2.6);
      mats[i].ring.color.copy(b.color);
      mats[i].ring.opacity = (1 - k) * 0.95;
      g.position.set(b.x, TABLE_H + 0.055, b.z);
      g.scale.setScalar(1 + ease * 0.6);
      mats[i].glow.color.copy(b.color);
      mats[i].glow.opacity = (1 - k) * (1 - k) * 0.8;
    }
  });

  return (
    <group name="pocket-fx">
      {mats.map((m, i) => (
        <group key={i}>
          <mesh
            ref={(el) => {
              rings.current[i] = el;
            }}
            geometry={geo.ring}
            material={m.ring}
            rotation-x={-Math.PI / 2}
            visible={false}
            renderOrder={4}
          />
          <mesh
            ref={(el) => {
              glows.current[i] = el;
            }}
            geometry={geo.glow}
            material={m.glow}
            rotation-x={-Math.PI / 2}
            visible={false}
            renderOrder={4}
          />
        </group>
      ))}
    </group>
  );
}
