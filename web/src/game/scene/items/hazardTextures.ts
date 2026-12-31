// Puddle textures: color + alpha and a matching normal map, both computed from one height
// field so the wet highlights follow the shape. The disc spans the whole texture, so the
// texture's edge circle is exactly the hazard's radius.

import * as THREE from "three";

export type PuddleKind = "spit" | "gum" | "beer" | "soap";
type Texel = { h: number; r: number; g: number; b: number; a: number };

const SIZE = 256;

// The lamp overexposes the cloth on purpose, so these colors are far darker than the liquids
// look on screen; anything pale would burn out to white.

const hash = (x: number, y: number, s: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

function noise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const u = (x - x0) ** 2 * (3 - 2 * (x - x0));
  const v = (y - y0) ** 2 * (3 - 2 * (y - y0));
  const a = hash(x0, y0, seed) * (1 - u) + hash(x0 + 1, y0, seed) * u;
  const b = hash(x0, y0 + 1, seed) * (1 - u) + hash(x0 + 1, y0 + 1, seed) * u;
  return a * (1 - v) + b * v;
}
const fbm = (x: number, y: number, seed: number) => noise(x, y, seed) * 0.57 + noise(x * 2.1, y * 2.1, seed + 1) * 0.28 + noise(x * 4.3, y * 4.3, seed + 2) * 0.15;
const step = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;

/** Bubble packing: distance to the nearest bubble center and that bubble's radius share, 0 at the center, 1 at its wall. */
const cellOut = { d: 1, id: 0 };
function bubbles(x: number, y: number, seed: number): typeof cellOut {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const px = cx + i + hash(cx + i, cy + j, seed);
      const py = cy + j + hash(cx + i, cy + j, seed + 9);
      const d = Math.hypot(px - x, py - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(cx + i, cy + j, seed + 17);
      } else if (d < d2) d2 = d;
    }
  cellOut.d = d1 / (d2 || 1);
  cellOut.id = id;
  return cellOut;
}

const out: Texel = { h: 0, r: 0, g: 0, b: 0, a: 0 };

function sample(kind: PuddleKind, x: number, y: number): Texel {
  const rho = Math.hypot(x, y);
  const ang = Math.atan2(y, x);
  const lobes = noise(Math.cos(ang) * 1.9 + 7, Math.sin(ang) * 1.9 + 7, 5) - 0.5;
  // The soaked patch reaches the exact radius and ends in a thin tide line.
  const inside = 1 - step(rho, 0.985, 1);
  const tide = step(rho, 0.93, 0.975) * inside;
  switch (kind) {
    case "spit": {
      const edge = 0.7 + lobes * 0.36;
      const body = 1 - step(rho, edge - 0.2, edge);
      const droplet = 1 - step(Math.hypot(x - 0.66, y + 0.45), 0.07, 0.13) + (1 - step(Math.hypot(x + 0.72, y - 0.36), 0.05, 0.1));
      const swirl = Math.sin(ang * 2 + rho * 9) * body;
      let foam = 0;
      const b = bubbles(x * 5.5 + 20, y * 5.5 + 20, 3);
      if (b.id > 0.55 && body > 0.5) foam = step(b.d, 0.5, 0.8) * (1 - step(b.d, 0.82, 1)) * 0.7;
      const wet = Math.max(body, Math.min(1, droplet));
      out.h = wet * 0.9 + swirl * 0.1 + foam * 0.35;
      const white = step(swirl, 0.2, 1) * 0.3 + foam;
      out.r = mix(112, 226, white);
      out.g = mix(142, 236, white);
      out.b = mix(152, 236, white);
      out.a = inside * Math.min(1, 0.2 + tide * 0.3 + wet * (0.34 + white * 0.4));
      break;
    }
    case "gum": {
      out.h = 0;
      out.r = 150;
      out.g = 34;
      out.b = 82;
      out.a = inside * (0.34 + tide * 0.5);
      break;
    }
    case "beer": {
      const depth = 1 - step(rho, 0.6, 1);
      // Froth collects in broken arcs along the edge, with loose bubbles farther in.
      const f = fbm(x * 3.2 + 11, y * 3.2 + 11, 2);
      const arc = step(rho + (f - 0.5) * 0.7 + lobes * 0.35, 0.8, 0.98);
      const b = bubbles(x * 17 + 40, y * 17 + 40, 8);
      const loose = b.id > 0.86 ? (1 - step(b.d, 0.5, 0.72)) * 0.8 : 0;
      const froth = Math.max(arc * (0.35 + 0.65 * (1 - step(b.d, 0.72, 1))), loose) * inside;
      const fizz = froth * (0.8 + 0.2 * (1 - b.d));
      out.h = depth * 0.35 + tide * 0.25 + froth * (0.35 + (1 - b.d) * 0.4);
      out.r = mix(mix(112, 148, depth), 212, fizz);
      out.g = mix(mix(56, 86, depth), 198, fizz);
      out.b = mix(mix(2, 3, depth), 156, fizz);
      out.a = inside * Math.min(0.97, 0.76 + tide * 0.2 + froth * 0.3);
      break;
    }
    case "soap": {
      const flow = fbm(x * 2 + 30, y * 2 + 30, 4);
      const phase = flow * 13 + rho * 3;
      const patch = step(fbm(x * 2.6 + 50, y * 2.6 + 50, 6) + rho * 0.1, 0.56, 0.66) * inside;
      const b = bubbles(x * 9 + 60, y * 9 + 60, 12);
      const wall = step(b.d, 0.72, 0.97) * patch;
      const dome = patch * (1 - b.d * b.d);
      out.h = 0.25 + dome * 0.7 + tide * 0.2;
      // Thin-film colors on the slick, white suds on top.
      out.r = mix(74 + 66 * Math.sin(phase), 214, Math.max(wall, patch * 0.45));
      out.g = mix(138 + 34 * Math.sin(phase + 2.1), 232, Math.max(wall, patch * 0.45));
      out.b = mix(118 + 52 * Math.sin(phase + 4.2), 224, Math.max(wall, patch * 0.45));
      out.a = inside * Math.min(0.95, 0.66 + tide * 0.25 + patch * 0.1 + wall * 0.25);
      break;
    }
  }
  return out;
}

const cache = new Map<PuddleKind, { map: THREE.DataTexture; normal: THREE.DataTexture }>();

/** Cached for the life of the page, like the textures in ../textures.ts. */
export function puddleTextures(kind: PuddleKind): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const hit = cache.get(kind);
  if (hit) return hit;
  const color = new Uint8Array(SIZE * SIZE * 4);
  const height = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const t = sample(kind, ((i + 0.5) / SIZE) * 2 - 1, ((j + 0.5) / SIZE) * 2 - 1);
      const o = j * SIZE + i;
      height[o] = t.h;
      color.set([t.r, t.g, t.b, t.a * 255], o * 4);
    }
  const normals = new Uint8Array(SIZE * SIZE * 4);
  const at = (i: number, j: number) => height[Math.min(SIZE - 1, Math.max(0, j)) * SIZE + Math.min(SIZE - 1, Math.max(0, i))];
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const dx = (at(i - 1, j) - at(i + 1, j)) * 5;
      const dy = (at(i, j - 1) - at(i, j + 1)) * 5;
      const l = 1 / Math.hypot(dx, dy, 1);
      const o = (j * SIZE + i) * 4;
      normals.set([(dx * l * 0.5 + 0.5) * 255, (dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], o);
      // A baked glint keeps the surface looking wet wherever the lamp isn't.
      const glint = Math.max(0, (dx * -0.35 + dy * 0.45 + 0.82) * l) ** 26 * (height[j * SIZE + i] > 0.3 ? 70 : 0);
      for (let k = 0; k < 3; k++) color[o + k] = Math.min(255, color[o + k] + glint);
    }
  const make = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, SIZE, SIZE);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const made = { map: make(color, true), normal: make(normals, false) };
  cache.set(kind, made);
  return made;
}
