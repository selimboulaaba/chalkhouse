"use client";

// The sabotage items as 3D models. Each kind is built once and shared, so the copy in the
// hand, the one in the air and the one on its stand use the same geometry.

import * as THREE from "three";
import type { SabotageId } from "@/lib/economy";
import { Kit } from "../room/kit";
import { itemMaterials, type ItemMatKey } from "./itemMaterials";

type ThrownKind = Extract<SabotageId, "tv" | "chicken" | "spit" | "gum" | "beer" | "soap" | "magnet" | "smoke" | "towel">;
/** The thrown items, plus what only shows up in a hand or as the liquid that leaves it. */
export type ItemModelKind = ThrownKind | "airhorn" | "camera" | "butter" | "remote" | "towelHeld" | "mugEmpty" | "beerSplash" | "soapSquirt";

const MODELS: ThrownKind[] = ["tv", "chicken", "spit", "gum", "beer", "soap", "magnet", "smoke", "towel"];
/** Instant items (air horn, flash...) are never seen in the air. */
export const hasModel = (id: SabotageId): id is ThrownKind => (MODELS as string[]).includes(id);

/** What someone has in their hand when they use it, or have it ready. */
export function handModel(id: SabotageId): ItemModelKind | null {
  if (id === "flash") return "camera";
  if (id === "blackout") return "remote";
  if (id === "airhorn" || id === "butter") return id;
  return id !== "spit" && hasModel(id) ? id : null;
}

/** TV cabinet, antennas not included. The origin of the model is the center of this box. */
export const TV = { w: 0.45, h: 0.36, d: 0.34 };

type Part = { key: ItemMatKey; geometry: THREE.BufferGeometry };
type K = Kit<ItemMatKey>;
const PI = Math.PI;
const cache = new Map<ItemModelKind, Part[]>();

/** A picture tube face: rounded corners, bulging toward the viewer, uv over the whole face. */
function crtFace(w: number, h: number, bulge: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 16, 12);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2);
    const y = p.getY(i) / (h / 2);
    // Pull the corners in; the edges stay almost straight.
    const pull = 1 - 0.11 * x * x * y * y;
    p.setXYZ(i, (x * pull * w) / 2, (y * pull * h) / 2, bulge * (1 - x * x) * (1 - y * y));
  }
  g.computeVertexNormals();
  return g;
}

function tv(k: K): void {
  const base = -TV.h / 2;
  k.rbox("tvWood", [TV.w, TV.h - 0.02, 0.21], 0.022, [0, 0.01, 0.045]);
  // The tube needs room behind the cabinet.
  k.rbox("tvDark", [0.36, 0.27, 0.14], 0.03, [0, 0.0, -0.095]);
  for (let i = 0; i < 5; i++) k.box("black", [0.2, 0.006, 0.004], [0, 0.07 - i * 0.022, -0.166]);
  k.rbox("tvPlastic", [0.425, 0.312, 0.026], 0.012, [0, 0.012, 0.15]);
  k.rbox("tvDark", [0.3, 0.244, 0.02], 0.01, [-0.047, 0.012, 0.158]);
  k.add("tvScreen", crtFace(0.274, 0.218, 0.014), [-0.047, 0.012, 0.1685]);
  // Dials, power light and speaker slots
  for (const [y, r] of [[0.105, 0.024], [0.04, 0.02]] as const) {
    k.cyl("tvDark", r + 0.006, r + 0.006, 0.006, [0.158, y, 0.164], [PI / 2, 0, 0], 20);
    k.cyl("chrome", r, r * 1.05, 0.022, [0.158, y, 0.173], [PI / 2, 0, 0], 20);
    k.box("tvDark", [0.004, r * 1.5, 0.003], [0.158, y + r * 0.12, 0.1845], [0, 0, -0.5]);
  }
  k.sphere("ember", 0.004, [0.158, -0.002, 0.164], 8);
  for (let i = 0; i < 6; i++) k.box("tvDark", [0.062, 0.005, 0.003], [0.158, -0.03 - i * 0.015, 0.1635]);
  for (const x of [-0.17, 0.17]) for (const z of [-0.02, 0.11]) k.cyl("black", 0.014, 0.01, 0.02, [x, base + 0.01, z], [0, 0, 0], 10);
  // Rabbit ears, one of them bent
  k.sphere("tvDark", 0.034, [0, TV.h / 2 + 0.002, 0.02], 14, [1, 0.6, 1]);
  const ear = (tilt: number, len: number) => {
    const x = Math.sin(tilt);
    const y = Math.cos(tilt);
    k.cyl("chrome", 0.0022, 0.0034, len, [(x * len) / 2, TV.h / 2 + 0.01 + (y * len) / 2, 0.02], [0, 0, -tilt], 6);
    k.sphere("chrome", 0.0065, [x * len, TV.h / 2 + 0.01 + y * len, 0.02], 8);
  };
  ear(-0.62, 0.3);
  ear(0.48, 0.34);
}

function chicken(k: K): void {
  // Pear body running straight into a long, silly neck.
  k.lathe(
    "chicken",
    [[0.001, -0.115], [0.034, -0.108], [0.054, -0.082], [0.06, -0.05], [0.055, -0.015], [0.04, 0.025], [0.026, 0.06], [0.021, 0.1], [0.022, 0.135], [0.026, 0.15], [0.001, 0.165]],
    [0, 0, 0],
    20,
  );
  k.sphere("chicken", 0.033, [0, 0.165, 0.004], 18, [0.95, 1.05, 1.1]);
  for (const [y, z, r] of [[0.198, 0.016, 0.011], [0.203, -0.002, 0.014], [0.193, -0.021, 0.011]] as const) k.sphere("comb", r, [0, y, z], 10, [0.55, 1.25, 1]);
  // Beak wide open, mid-scream
  k.add("beak", new THREE.ConeGeometry(0.013, 0.036, 10), [0, 0.172, 0.05], [PI / 2 - 0.35, 0, 0], [1.2, 1, 0.55]);
  k.add("beak", new THREE.ConeGeometry(0.012, 0.03, 10), [0, 0.15, 0.045], [PI / 2 + 0.45, 0, 0], [1.2, 1, 0.5]);
  k.sphere("comb", 0.008, [0, 0.135, 0.04], 8, [0.8, 1.6, 0.6]);
  for (const s of [-1, 1]) {
    k.sphere("white", 0.011, [s * 0.02, 0.18, 0.025], 12);
    k.sphere("black", 0.0052, [s * 0.0235, 0.181, 0.0338], 8);
    // Stubby wings and dangling legs
    k.add("chicken", new THREE.SphereGeometry(0.036, 14, 10), [s * 0.056, -0.03, 0], [0.2, 0, s * 0.45], [0.35, 1.25, 0.8]);
    k.cyl("beak", 0.0055, 0.0055, 0.1, [s * 0.022, -0.155, 0.004], [0.08, 0, s * 0.12], 8);
    for (const a of [-0.5, 0, 0.5]) k.add("beak", new THREE.CapsuleGeometry(0.0045, 0.026, 3, 6), [s * 0.028 + Math.sin(a) * 0.014, -0.207, 0.012 + Math.cos(a) * 0.012], [PI / 2, 0, -a]);
  }
  k.add("chicken", new THREE.ConeGeometry(0.02, 0.05, 10), [0, -0.085, -0.055], [-1.1, 0, 0], [1.3, 1, 0.5]);
}

function towelGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.34, 0.26, 26, 20);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    // Crumpled toward the middle, corners flapping.
    const z = Math.sin(x * 34 + y * 11) * 0.014 + Math.sin(y * 41 - x * 17) * 0.011 - (x * x + y * y) * 1.1;
    p.setXYZ(i, x * 0.86, z + 0.02, y * 0.86);
  }
  g.computeVertexNormals();
  return g;
}

/** The same towel gathered in a fist: a little above it, the rest hanging in folds. */
function gatheredTowel(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 40, 16);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2; // -1..1 across
    const v = 0.5 - p.getY(i); // 0 top, 1 bottom
    const drop = Math.max(0, v - 0.16) / 0.84;
    const wide = v < 0.16 ? 0.02 + (0.16 - v) * 0.2 : 0.02 + 0.075 * Math.sqrt(drop);
    const fold = Math.sin(u * 9 + v * 2) * (0.008 + 0.016 * drop);
    p.setXYZ(i, fold + u * u * 0.012, 0.045 - v * (0.3 - 0.05 * u * u) - Math.sin(u * 4) * 0.018 * drop, u * wide);
  }
  g.computeVertexNormals();
  return g;
}

/** A lump with shallow dents. */
function lump(r: number, amount: number, freq: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 24, 16);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r;
    const y = p.getY(i) / r;
    const z = p.getZ(i) / r;
    const n = Math.sin(x * freq + y * 2.1) * Math.sin(y * freq - z * 1.7) + 0.5 * Math.sin(z * freq * 1.3 + x);
    const s = r * (1 + n * amount);
    p.setXYZ(i, x * s, y * s, z * s);
  }
  g.computeVertexNormals();
  return g;
}

/** A splash strung out along its flight (z), biggest blob first. */
function splash(k: K, key: ItemMatKey, size: number, length: number, blobs: number): void {
  for (let i = 0; i < blobs; i++) {
    const s = i / (blobs - 1);
    const a = i * 2.39996;
    const r = size * (1 - s * 0.75) * (0.8 + 0.2 * Math.sin(i * 5.1));
    const off = size * 0.9 * Math.sqrt(s);
    k.sphere(key, r, [Math.cos(a) * off, Math.sin(a) * off, length * (0.35 - s)], 12, [1, 0.9, 1.7]);
  }
}

function mug(k: K, full: boolean): void {
  const b = -0.075;
  k.lathe("mugGlass", [[0.001, 0], [0.043, 0], [0.045, 0.02], [0.044, 0.145], [0.04, 0.145], [0.0395, 0.01], [0.001, 0.01]], [0, b, 0], 24);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    k.cyl("mugGlass", 0.006, 0.006, 0.1, [Math.cos(a) * 0.044, b + 0.07, Math.sin(a) * 0.044], [0, 0, 0], 6);
  }
  k.torus("mugGlass", 0.034, 0.0075, [0.056, b + 0.075, 0], [0, 0, -PI / 2], PI, 20);
  if (!full) {
    // A last sip and some foam on the glass
    k.lathe("beer", [[0.001, 0.012], [0.036, 0.012], [0.036, 0.022], [0.001, 0.022]], [0, b, 0], 20);
    for (let i = 0; i < 5; i++) k.sphere("foam", 0.006, [Math.cos(i * 1.9) * 0.034, b + 0.03 + i * 0.017, Math.sin(i * 1.9) * 0.034], 8, [1, 0.6, 1]);
    return;
  }
  k.lathe("beer", [[0.001, 0.012], [0.036, 0.012], [0.038, 0.118], [0.001, 0.118]], [0, b, 0], 20);
  k.cyl("foam", 0.0395, 0.0385, 0.026, [0, b + 0.13, 0], [0, 0, 0], 20);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996;
    const r = 0.031 * Math.sqrt(i / 8);
    k.sphere("foam", 0.013 + (i % 3) * 0.002, [Math.cos(a) * r, b + 0.145, Math.sin(a) * r], 10, [1, 0.8, 1]);
  }
  k.sphere("foam", 0.009, [0.03, b + 0.122, 0.034], 10, [0.8, 1.9, 0.8]);
}

function build(kind: ItemModelKind): Part[] {
  const k = new Kit<ItemMatKey>();
  switch (kind) {
    case "tv":
      tv(k);
      break;
    case "chicken":
      chicken(k);
      break;
    case "spit":
      // Long axis on z: Projectiles points it along the flight.
      k.add("spit", lump(0.02, 0.1, 3), [0, 0, 0.012], [0, 0, 0], [1, 0.9, 1.35]);
      for (const [x, y, z, r] of [[0.004, 0.003, -0.026, 0.01], [-0.003, -0.002, -0.046, 0.007], [0.013, -0.006, -0.036, 0.005], [-0.012, 0.007, -0.062, 0.004], [0.002, 0.004, -0.076, 0.0032]] as const)
        k.sphere("spit", r, [x, y, z], 10, [1, 1, 1.3]);
      break;
    case "gum":
      k.add("gum", lump(0.019, 0.13, 3.4), [0, 0, 0], [0, 0, 0], [1.15, 0.8, 1]);
      break;
    case "beer":
      mug(k, true);
      break;
    case "mugEmpty":
      mug(k, false);
      break;
    case "beerSplash":
      splash(k, "beer", 0.034, 0.2, 13);
      splash(k, "foam", 0.018, 0.24, 7);
      break;
    case "soapSquirt":
      splash(k, "soap", 0.014, 0.26, 12);
      break;
    case "airhorn":
      // Can in the fist, trumpet pointing forward
      k.cyl("comb", 0.027, 0.027, 0.13, [0, -0.02, 0], [0, 0, 0], 22);
      k.cyl("white", 0.0274, 0.0274, 0.03, [0, -0.045, 0], [0, 0, 0], 22);
      k.cyl("chrome", 0.012, 0.024, 0.016, [0, 0.053, 0], [0, 0, 0], 18);
      k.cyl("black", 0.013, 0.013, 0.03, [0, 0.074, 0], [0, 0, 0], 16);
      k.cyl("comb", 0.009, 0.009, 0.012, [0, 0.094, -0.002], [0, 0, 0], 12);
      k.add("comb", new THREE.CylinderGeometry(0.036, 0.007, 0.12, 24, 1, true), [0, 0.078, 0.07], [PI / 2, 0, 0]);
      k.torus("comb", 0.036, 0.003, [0, 0.078, 0.13], [0, 0, 0], PI * 2, 28);
      k.cyl("black", 0.03, 0.03, 0.002, [0, 0.078, 0.112], [PI / 2, 0, 0], 20);
      break;
    case "camera":
      k.rbox("black", [0.125, 0.075, 0.045], 0.008, [0, 0, 0]);
      k.box("chrome", [0.126, 0.014, 0.046], [0, 0.032, 0]);
      k.cyl("tvDark", 0.027, 0.029, 0.035, [0.006, -0.006, 0.036], [PI / 2, 0, 0], 24);
      k.cyl("chrome", 0.0285, 0.0285, 0.005, [0.006, -0.006, 0.054], [PI / 2, 0, 0], 24);
      k.sphere("black", 0.021, [0.006, -0.006, 0.047], 16, [1, 1, 0.6]);
      // Flash unit on the shoe
      k.rbox("tvDark", [0.06, 0.042, 0.034], 0.005, [0.006, 0.062, 0]);
      k.box("white", [0.05, 0.03, 0.003], [0.006, 0.063, 0.018]);
      k.cyl("comb", 0.006, 0.006, 0.006, [-0.045, 0.042, 0], [0, 0, 0], 12);
      break;
    case "butter":
      // Half a stick, still in its wrapper at the bottom
      k.rbox("butter", [0.034, 0.07, 0.034], 0.004, [0, 0.03, 0]);
      k.rbox("white", [0.037, 0.05, 0.037], 0.003, [0, -0.02, 0]);
      for (const [x, z, r] of [[0.017, 0, 0.35], [-0.017, 0, -0.35]] as const) k.box("white", [0.001, 0.018, 0.034], [x + r * 0.012, 0.012, z], [0, 0, -r]);
      for (const [x, z, r] of [[0, 0.017, 0.35], [0, -0.017, -0.35]] as const) k.box("white", [0.034, 0.018, 0.001], [x, 0.012, z + r * 0.012], [r, 0, 0]);
      break;
    case "remote":
      // Lies along the fingers, buttons up
      k.rbox("black", [0.02, 0.042, 0.13], 0.006, [0, 0, 0]);
      k.cyl("comb", 0.007, 0.007, 0.004, [-0.0105, 0, 0.04], [0, 0, PI / 2], 14);
      for (let i = 0; i < 6; i++) k.cyl("white", 0.0045, 0.0045, 0.003, [-0.0105, i % 2 ? 0.009 : -0.009, 0.016 - Math.floor(i / 2) * 0.017], [0, 0, PI / 2], 10);
      k.box("comb", [0.012, 0.024, 0.002], [0, 0, 0.0655]);
      break;
    case "soap":
      k.add("soap", new THREE.LatheGeometry([[0.001, 0], [0.036, 0], [0.04, 0.008], [0.041, 0.06], [0.034, 0.085], [0.038, 0.12], [0.036, 0.15], [0.016, 0.172], [0.014, 0.18], [0.001, 0.18]].map(([x, y]) => new THREE.Vector2(x, y)), 28), [0, -0.105, 0], [0, 0, 0], [1.1, 1, 0.72]);
      k.add("soapLabel", new THREE.CylinderGeometry(0.042, 0.042, 0.046, 28, 1, true), [0, -0.073, 0], [0, 0, 0], [1.1, 1, 0.72]);
      k.cyl("white", 0.017, 0.018, 0.018, [0, 0.083, 0], [0, 0, 0], 18);
      k.cyl("white", 0.006, 0.01, 0.024, [0, 0.103, 0], [0, 0, 0], 14);
      break;
    case "magnet": {
      const [r, t, leg] = [0.04, 0.015, 0.045];
      k.add("comb", new THREE.TorusGeometry(r, t, 12, 28, PI), [0, 0.015, 0]);
      for (const s of [-1, 1]) {
        k.cyl("comb", t, t, leg, [s * r, 0.015 - leg / 2, 0], [0, 0, 0], 14);
        k.cyl("bombBand", t * 1.02, t * 1.02, 0.022, [s * r, 0.015 - leg - 0.011, 0], [0, 0, 0], 14);
      }
      break;
    }
    case "smoke":
      k.sphere("bomb", 0.046, [0, -0.008, 0], 26);
      k.torus("bombBand", 0.0462, 0.0035, [0, -0.008, 0], [PI / 2, 0, 0], PI * 2, 30);
      k.cyl("bombBand", 0.013, 0.015, 0.018, [0, 0.043, 0], [0, 0, 0], 16);
      k.add("rope", new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.05, 0], [0.003, 0.066, 0], [0.014, 0.077, 0.004], [0.027, 0.075, 0.006]].map(([x, y, z]) => new THREE.Vector3(x, y, z))), 12, 0.0028, 6));
      k.sphere("ember", 0.0055, [0.028, 0.075, 0.006], 10);
      break;
    case "towel":
      k.add("towel", towelGeometry());
      break;
    case "towelHeld":
      k.add("towel", gatheredTowel());
      break;
  }
  return k.build();
}

export function itemParts(kind: ItemModelKind): Part[] {
  let parts = cache.get(kind);
  if (!parts) cache.set(kind, (parts = build(kind)));
  return parts;
}

/** The same model as plain three.js objects, for pools that live outside React. */
export function createItemObject(kind: ItemModelKind, shadows: boolean): THREE.Group {
  const group = new THREE.Group();
  const mats = itemMaterials();
  for (const { key, geometry } of itemParts(kind)) {
    const m = new THREE.Mesh(geometry, mats[key]);
    m.castShadow = shadows && !mats[key].transparent;
    group.add(m);
  }
  return group;
}

export function ItemModel({ kind, shadows = false }: { kind: ItemModelKind; shadows?: boolean }) {
  const mats = itemMaterials();
  return (
    <>
      {/* dispose={null}: the geometry is shared and outlives any single item. */}
      {itemParts(kind).map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key]} castShadow={shadows && !mats[key].transparent} receiveShadow dispose={null} />
      ))}
    </>
  );
}
