"use client";

// Visuals of the things you can pick up. Each kind is built once and shared, so the copy in
// the player's hand and the one in the room use the same geometry.

import * as THREE from "three";
import { ItemModel } from "../items/ItemModel";
import { Kit } from "./kit";
import { CAN, CUE_STICK, DART, DIE, EIGHTBALL_R, type PropKind } from "./layout";
import { roomMaterials, type RoomMatKey } from "./materials";

export const BOTTLE = { h: 0.27, r: 0.034 };
export const PAPER_R = 0.046;
export const RUBBER_R = 0.061;
export const CHALK = 0.025;
export const CUSHION = { w: 0.4, h: 0.15, d: 0.4 };
export const COASTER = { r: 0.045, h: 0.004 };
export const MAGAZINE = { w: 0.23, h: 0.012, d: 0.31 };
export const TAPE = { w: 0.028, h: 0.105, d: 0.19 };

/** Outline of a bottle as parts of its radius and height: round shoulders, or high and square for spirits. */
const ROUND: [number, number][] = [[1, 0.58], [0.8, 0.68], [0.38, 0.8], [0.36, 0.97]];
const SQUARE: [number, number][] = [[1, 0.66], [0.9, 0.71], [0.36, 0.76], [0.34, 0.97]];
/** Long neck, sloping all the way. */
const SLIM: [number, number][] = [[1, 0.46], [0.72, 0.6], [0.4, 0.74], [0.34, 0.97]];
const SHAPES: Partial<Record<RoomMatKey, [number, number][]>> = { glassClear: SQUARE, glassBlue: SLIM };

/** Pips by the axis their side of the die faces. Opposite sides add up to 7. Same as dieUp in dice.ts. */
const PIPS: { rot: [number, number, number]; n: number }[] = [
  { n: 1, rot: [0, 0, 0] },
  { n: 6, rot: [Math.PI, 0, 0] },
  { n: 2, rot: [0, 0, -Math.PI / 2] },
  { n: 5, rot: [0, 0, Math.PI / 2] },
  { n: 3, rot: [Math.PI / 2, 0, 0] },
  { n: 4, rot: [-Math.PI / 2, 0, 0] },
];
const SPOTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, 1], [-1, 1], [1, -1]],
  5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]],
  6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]],
};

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
        [[0.001, 0], [r, 0], ...(SHAPES[skin ?? "glassAmber"] ?? ROUND).map(([x, y]): [number, number] => [x * r, y * h]), [0.001, h * 0.97]],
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
    case "die":
      k.rbox("ivory", [DIE, DIE, DIE], 0.005, [0, 0, 0]);
      for (const { n, rot } of PIPS)
        k.at([0, 0, 0], rot, () => {
          for (const [x, z] of SPOTS[n]) k.cyl("jukeGrille", 0.0042, 0.0042, 0.001, [x * DIE * 0.25, DIE / 2, z * DIE * 0.25], [0, 0, 0], 12);
        });
      break;
    case "eightball": {
      const r = EIGHTBALL_R;
      k.sphere("eightball", r, [0, 0, 0], 28);
      // White spot with the 8, on the side that faces the room.
      k.add("ivory", new THREE.SphereGeometry(r * 1.004, 20, 6, 0, Math.PI * 2, 0, 0.5), [0, 0, 0], [1.1, 0, 0]);
      k.at([0, 0, 0], [1.1, 0, 0], () => {
        for (const [z, size] of [[-0.0058, 0.0048], [0.0052, 0.0062]]) k.torus("jukeGrille", size, 0.0016, [0, r * 1.002, z], [Math.PI / 2, 0, 0], Math.PI * 2, 18);
      });
      break;
    }
    case "can": {
      const { r, h } = CAN;
      k.cyl(skin ?? "leather", r, r, h * 0.84, [0, 0, 0], [0, 0, 0], 20, true);
      k.cyl("ivory", r * 1.01, r * 1.01, h * 0.16, [0, h * 0.06, 0], [0, 0, 0], 20, true);
      for (const s of [-1, 1]) k.cyl("chrome", s > 0 ? r * 0.84 : r, s > 0 ? r : r * 0.84, h * 0.08, [0, s * h * 0.46, 0], [0, 0, 0], 20);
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
