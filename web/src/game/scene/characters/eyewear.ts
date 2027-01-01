// Every pair of glasses in the catalog, hung on the same point as the hats: the center of the
// head at the hat line, y up, face toward +z. Both packs have their eyes in the same place.

import * as THREE from "three";
import { Kit } from "../room/kit";
import type { HeadFit } from "./headFit";

type Role = "frame" | "lens" | "clear" | "gold" | "amber" | "pink" | "strap" | "glow" | "shell";
type Parts = { key: Role; geometry: THREE.BufferGeometry }[];

const PI = Math.PI;
const EYE = { x: 0.041, y: -0.048, z: 0.126 };
/** The glasses reach back to the ears here, `out` from the side of the head. */
const EAR = { out: 0.003, z: 0.012 };

const cache = new Map<string, Parts>();
let materials: Record<Role, THREE.Material> | null = null;

export function eyewearMaterials(): Record<Role, THREE.Material> {
  const std = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return (materials ??= {
    frame: std("#17161B", 0.4),
    lens: std("#0E1116", 0.12, 0.3),
    clear: new THREE.MeshStandardMaterial({ color: "#DCEBF5", roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
    gold: std("#D0A24A", 0.28, 1),
    amber: std("#6B3A12", 0.14, 0.3),
    pink: std("#FF4F93", 0.3),
    strap: std("#1B1714", 0.75),
    glow: new THREE.MeshStandardMaterial({ color: "#7FF6FF", emissive: "#19D9F2", emissiveIntensity: 1.8, roughness: 0.25 }),
    shell: std("#2A2D35", 0.35, 0.5),
  });
}

/** A flat shape with some thickness, facing forward. */
function plate(points: THREE.Vector2[], depth: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

const circle = (r: number, sx = 1, sy = 1, n = 24) =>
  Array.from({ length: n }, (_, i) => new THREE.Vector2(Math.cos((i / n) * PI * 2) * r * sx, Math.sin((i / n) * PI * 2) * r * sy));

const heart = (r: number) =>
  Array.from({ length: 36 }, (_, i) => {
    const t = (i / 36) * PI * 2;
    return new THREE.Vector2(Math.sin(t) ** 3 * r * 1.1, ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 15) * r);
  });

/** Wide at the brow, narrower and pulled outward at the cheek. */
const teardrop = (r: number, side: number) =>
  circle(r).map((p) => new THREE.Vector2(p.x * (p.y > 0 ? 1.1 : 1.02) + side * (p.y < 0 ? -p.y * 0.18 : 0), p.y * (p.y > 0 ? 0.72 : 1.05)));

const boxy = (r: number) => circle(r).map((p) => new THREE.Vector2(Math.sign(p.x) * Math.abs(p.x / r) ** 0.5 * r * 1.05, Math.sign(p.y) * Math.abs(p.y / r) ** 0.6 * r * 0.78));

/** The outline of a lens, as a ring around it. */
function rim(points: THREE.Vector2[], tube: number): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, p.y, 0)), true);
  return new THREE.TubeGeometry(path, points.length * 2, tube, 6, true);
}

function arms(k: Kit<Role>, key: Role, from: number, thick: number, fit: HeadFit): void {
  const ear = fit.a + EAR.out;
  for (const s of [-1, 1]) {
    const dx = ear - from;
    const dz = EAR.z - (EYE.z - 0.014);
    k.box(key, [thick, thick * 1.8, Math.hypot(dx, dz)], [(s * (from + ear)) / 2, EYE.y + 0.006, (EYE.z - 0.014 + EAR.z) / 2], [0, Math.atan2(s * dx, dz), 0]);
  }
}

function pair(k: Kit<Role>, shape: (side: number) => THREE.Vector2[], frame: Role, lens: Role, tube: number, fit: HeadFit): void {
  for (const s of [-1, 1]) {
    k.at([s * EYE.x, EYE.y, EYE.z], [0, s * 0.2, 0], () => {
      k.add(lens, plate(shape(s), 0.003));
      k.add(frame, rim(shape(s), tube));
    });
  }
  k.cyl(frame, tube, tube, 0.022, [0, EYE.y + 0.007, EYE.z + 0.006], [0, 0, PI / 2], 8);
  arms(k, frame, 0.074, tube * 1.5, fit);
}

function build(id: string, fit: HeadFit): Parts {
  const k = new Kit<Role>();
  switch (id) {
    case "round":
      pair(k, () => circle(0.03), "frame", "clear", 0.0026, fit);
      break;
    case "shades":
      pair(k, () => boxy(0.033), "frame", "lens", 0.004, fit);
      break;
    case "hearts":
      pair(k, () => heart(0.035), "pink", "lens", 0.0042, fit);
      break;
    case "aviators":
      pair(k, (s) => teardrop(0.034, s), "gold", "amber", 0.0022, fit);
      k.cyl("gold", 0.0018, 0.0018, 0.05, [0, EYE.y + 0.02, EYE.z + 0.004], [0, 0, PI / 2], 8);
      break;
    case "monocle":
      k.at([EYE.x, EYE.y, EYE.z], [0, 0.2, 0], () => {
        k.add("clear", plate(circle(0.03), 0.003));
        k.add("gold", rim(circle(0.03), 0.0034));
      });
      // The chain hangs from the outer edge down to the collar.
      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        k.sphere("gold", 0.0024, [0.071 + Math.sin(t * PI) * 0.012, EYE.y - 0.006 - t * 0.135, 0.112 - t * 0.05], 6);
      }
      break;
    case "eyepatch":
      k.at([EYE.x, EYE.y, EYE.z], [0, 0.25, 0], () => k.add("strap", plate(circle(0.031, 1, 1.05), 0.006)));
      // Around the head, over the patched eye and under the other ear.
      k.add("strap", new THREE.TorusGeometry(0.1, 0.0026, 6, 48).scale((fit.a + 0.003) / 0.1, (fit.b + 0.006) / 0.1, 1), [0, -0.026, fit.z], [PI / 2, -0.17, 0]);
      break;
    case "visor":
      k.add("shell", new THREE.CylinderGeometry(0.129, 0.127, 0.052, 40, 1, true, -1.45, 2.9), [0, EYE.y, 0.002]);
      k.add("glow", new THREE.CylinderGeometry(0.1305, 0.1295, 0.02, 40, 1, true, -1.15, 2.3), [0, EYE.y + 0.002, 0.002]);
      for (const s of [-1, 1]) k.cyl("shell", 0.02, 0.02, 0.014, [s * 0.122, EYE.y, 0.014], [0, 0, PI / 2], 20);
      break;
  }
  return k.build();
}

/** "none" and unknown ids give no parts. Shared by everyone with the same head who wears them. */
export function eyewear(id: string, fit: HeadFit): Parts {
  const key = `${id},${fit.a},${fit.b},${fit.z}`;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = build(id, fit)));
  return p;
}
