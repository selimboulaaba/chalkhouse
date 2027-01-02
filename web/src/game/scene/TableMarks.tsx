"use client";

import { useMemo } from "react";
import * as THREE from "three";
import type { TableSpec } from "../core/tables";

const LINE = 0.0035;

/** What is drawn on the cloth: the foot spot in pool; baulk line, D and color spots in snooker. */
export function TableMarks({ spec }: { spec: TableSpec }) {
  const { kind, height, hz, baulkX, dRadius, spots } = spec;
  const snooker = kind === "snooker";
  const ink = useMemo(
    () => new THREE.MeshBasicMaterial({ color: snooker ? "#F5F5F6" : "#101012", transparent: true, opacity: snooker ? 0.6 : 0.45, depthWrite: false }),
    [snooker],
  );
  return (
    <group rotation-x={-Math.PI / 2} position={[0, height + 0.0008, 0]}>
      {snooker && (
        <>
          <mesh material={ink} position={[baulkX, 0, 0]} renderOrder={1}>
            <planeGeometry args={[LINE, hz * 2]} />
          </mesh>
          <mesh material={ink} position={[baulkX, 0, 0]} renderOrder={1}>
            <ringGeometry args={[dRadius - LINE / 2, dRadius + LINE / 2, 64, 1, Math.PI / 2, Math.PI]} />
          </mesh>
        </>
      )}
      {spots.map(([x, z]) => (
        <mesh key={`${x} ${z}`} material={ink} position={[x, -z, 0.0002]} renderOrder={1}>
          <circleGeometry args={[0.005, 20]} />
        </mesh>
      ))}
    </group>
  );
}
