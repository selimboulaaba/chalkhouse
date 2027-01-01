"use client";

// Visuals of the things you can pick up. Each kind is built once and shared, so the copy in
// the player's hand and the one in the room use the same geometry.

import * as THREE from "three";
import { ItemModel } from "../items/ItemModel";
import { Kit } from "./kit";
import { CUE_STICK, DART, type PropKind } from "./layout";
import { roomMaterials, type RoomMatKey } from "./materials";

export const BOTTLE = { h: 0.27, r: 0.034 };
export const PAPER_R = 0.046;
export const RUBBER_R = 0.061;
export const CHALK = 0.025;
export const CUSHION = { w: 0.4, h: 0.15, d: 0.4 };
export const COASTER = { r: 0.045, h: 0.004 };
export const MAGAZINE = { w: 0.23, h: 0.012, d: 0.31 };
export const TAPE = { w: 0.028, h: 0.105, d: 0.19 };

type Part = { key: RoomMatKey; geometry: THREE.BufferGeometry };
const cache = new Map<string, Part[]>();

/** An icosphere with dented vertices. Shared corners move together, so it stays closed. */
function crumpled(r: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 311 + v.y * 173) * Math.sin(v.y * 257 - v.z * 199) + Math.sin(v.z * 283 + v.x * 97) * 0.5;
    v.multiplyScalar(0.92 + n * 0.12);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function build(kind: PropKind, skin: RoomMatKey | undefined, open: boolean): Part[] {
  const k = new Kit<RoomMatKey>();
  switch (kind) {
    case "bottle": {
      const { h, r } = BOTTLE;
      const base = -h / 2;
      k.lathe(
        skin ?? "glassAmber",
        [[0.001, 0], [r, 0], [r, h * 0.58], [r * 0.8, h * 0.68], [r * 0.38, h * 0.8], [r * 0.36, h * 0.97], [0.001, h * 0.97]],
        [0, base, 0],
        20,
      );
      k.cyl("label", r * 1.02, r * 1.02, h * 0.26, [0, base + h * 0.3, 0], [0, 0, 0], 20, true);
      if (!open) k.cyl("brass", r * 0.42, r * 0.42, 0.012, [0, base + h - 0.006, 0], [0, 0, 0], 14);
      break;
    }
    case "paper":
      k.add("paper", crumpled(PAPER_R));
      break;
    case "rubber":
      k.sphere("rubber", RUBBER_R, [0, 0, 0], 24);
      break;
    case "chalk":
      k.rbox("chalk", [CHALK, CHALK, CHALK], 0.002, [0, 0, 0]);
      k.cyl("leatherDark", 0.007, 0.007, 0.001, [0, CHALK / 2 + 0.0002, 0], [0, 0, 0], 14);
      break;
    case "cushion":
      k.sphere("cushion", 0.5, [0, 0, 0], 24, [CUSHION.w * 0.92, CUSHION.h, CUSHION.d * 0.92]);
      k.rbox("cushion", [CUSHION.w, CUSHION.h * 0.5, CUSHION.d], 0.035, [0, 0, 0]);
      break;
    case "dart": {
      // Point towards +z.
      const { half } = DART;
      const turn: [number, number, number] = [Math.PI / 2, 0, 0];
      k.cyl("chrome", 0.0006, 0.0012, 0.03, [0, 0, half - 0.015], turn, 6);
      k.cyl("brass", 0.003, 0.004, 0.05, [0, 0, half - 0.055], turn, 8);
      k.cyl("blackMetal", 0.0025, 0.0025, 0.05, [0, 0, half - 0.105], turn, 6);
      // Flights: thin boxes, so they show from both sides.
      k.box("ivory", [0.001, 0.034, 0.032], [0, 0, -half + 0.018]);
      k.box("ivory", [0.034, 0.001, 0.032], [0, 0, -half + 0.018]);
      break;
    }
    case "coaster":
      k.cyl("ivory", COASTER.r, COASTER.r, COASTER.h, [0, 0, 0], [0, 0, 0], 20);
      break;
    case "magazine":
      k.box(skin ?? "fabric", [MAGAZINE.w, MAGAZINE.h, MAGAZINE.d], [0, 0, 0]);
      break;
    case "tape":
      k.box(skin ?? "jukeGrille", [TAPE.w, TAPE.h, TAPE.d], [0, 0, 0]);
      k.box("ivory", [0.018, 0.07, 0.002], [0, 0.0025, TAPE.d / 2 + 0.001]);
      break;
    case "cue": {
      const h = CUE_STICK;
      k.cyl(skin ?? "walnut", 0.0065, 0.0145, h, [0, 0, 0], [0, 0, 0], 10);
      k.cyl("leatherDark", 0.0152, 0.0152, 0.26, [0, 0.36 - h / 2, 0], [0, 0, 0], 10);
      k.cyl("ivory", 0.0068, 0.0068, 0.025, [0, h / 2 - 0.012, 0], [0, 0, 0], 8);
      break;
    }
    case "tv":
      break; // Drawn by ItemModel
  }
  return k.build();
}

/** `open`: a bottle without its cap. */
export function PropModel({ kind, skin, open = false, shadows }: { kind: PropKind; skin?: RoomMatKey; open?: boolean; shadows: boolean }) {
  if (kind === "tv") return <ItemModel kind="tv" shadows={shadows} />;
  const id = `${kind}-${skin ?? ""}${open ? "-open" : ""}`;
  let parts = cache.get(id);
  if (!parts) cache.set(id, (parts = build(kind, skin, open)));
  const mats = roomMaterials();
  return (
    <>
      {/* dispose={null}: the geometry is shared and outlives any single prop. */}
      {parts.map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key]} castShadow={shadows} receiveShadow dispose={null} />
      ))}
    </>
  );
}
