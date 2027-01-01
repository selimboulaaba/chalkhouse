// A character model ready to render: cloned, dressed, with its materials set.

import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { BAKED_GAIN, FABRIC, type Fabric } from "@/lib/dyes";
import type { Garment } from "@/lib/economy";
import { loseHead } from "./firstPerson";
import { headFit, underHat, type HeadFit } from "./headFit";
import { dress, partsOf, type Region, type Wear } from "./outfit";

/** Both packs stand a little taller than the room was built for. */
export const SCALE = { m: 0.965, w: 0.935 };

/** Hats that leave the top of the hair in view. */
const OPEN_HATS = new Set(["none", "crown", "party", "halo"]);

const bakedMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color().setScalar(BAKED_GAIN), roughness: 0.78 });
const tintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });

/** One mesh of the model. `region`: which part of the outfit each vertex is, or all of them. */
type Piece = { mesh: THREE.Mesh; tint: boolean; region: Region | Region[]; /** The same mesh in the loaded file, when it has the head. */ from: THREE.SkinnedMesh | null };
export type Model = { scene: THREE.Object3D; fit: HeadFit; paint: (look: Look) => void };

export type Look = { color: string; hat: string; top_color?: string; bottom_color?: string; shoes_color?: string };

const skinned = (scene: THREE.Object3D): THREE.SkinnedMesh[] => {
  const out: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) out.push(o);
  });
  return out;
};

/** `clothes`: the ids of what is worn, its own included. `own`: your own body, seen from inside it, so without a head. */
export function buildModel(from: THREE.Object3D, wear: Wear, clothes: Record<Garment, string>, own = false): Model {
  from.updateMatrixWorld(true);
  const scene = SkeletonUtils.clone(from);
  const loaded = skinned(from);
  const pieces: Piece[] = [];
  // The clone has the same meshes in the same order.
  const kept = new Map(skinned(scene).map((mesh, i) => [mesh as THREE.Mesh, loaded[i]]));
  dress(scene, from, wear);
  if (own) loseHead(scene);
  const gear: THREE.Object3D[] = [];
  const hair: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name === "own-shadow") return;
    const part = (o.material as THREE.Material).name;
    o.castShadow = !own; // yours is cast by the copy that still has a head
    // The pose moves far from the bind pose the bounds are made from.
    o.frustumCulled = false;
    const tint = part === "tint";
    o.material = tint ? tintMat : bakedMat;
    if (part === "gear") gear.push(o);
    if (part === "hair") hair.push(o);
    const source = kept.get(o) ?? null;
    pieces.push({ mesh: o, tint, region: source ? partsOf(source).region : (o.userData.region as Region), from: source });
  });
  const colors = pieces.map(ownColors);
  const fit = headFit(from);

  const paint = (look: Look) => {
    pieces.forEach((piece, i) => dye(piece, colors[i], look, clothes));
    for (const g of gear) g.visible = look.hat === "none";
    for (const h of hair) h.visible = OPEN_HATS.has(look.hat);
    if (own) return;
    for (const { mesh, from: source } of pieces) if (source) mesh.geometry.setAttribute("position", underHat(from, source, look.hat));
  };
  return { scene, fit, paint };
}

/** Gives the piece a color attribute of its own. Returns the colors it came with. */
function ownColors({ mesh }: Piece): Float32Array {
  const src = mesh.geometry;
  const { position, color } = src.attributes;
  const data = new Float32Array(position.count * 3).fill(1);
  if (color) for (let n = 0; n < position.count; n++) for (let k = 0; k < 3; k++) data[n * 3 + k] = color.getComponent(n, k);
  // The rest is shared with everyone who wears this.
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) geometry.setAttribute(name, attr);
  geometry.setIndex(src.index);
  geometry.setAttribute("color", new THREE.BufferAttribute(data.slice(), 3));
  mesh.geometry = geometry;
  return data;
}

const light = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function dye({ mesh, tint, region }: Piece, from: Float32Array, look: Look, clothes: Record<Garment, string>): void {
  const color = mesh.geometry.attributes.color as THREE.BufferAttribute;
  const out = color.array as Float32Array;
  const plain = new THREE.Color(look.color);
  const dyes: Partial<Record<Region, { color: THREE.Color; fabrics: readonly Fabric[] }>> = {};
  for (const part of ["top", "bottom", "shoes"] as const) {
    const picked = look[`${part}_color`];
    if (picked) dyes[part] = { color: new THREE.Color(picked), fabrics: FABRIC[part][clothes[part]] ?? [] };
  }
  out.set(from);
  for (let n = 0; n < color.count; n++) {
    const d = dyes[typeof region === "string" ? region : region[n]];
    if (tint) {
      (d?.fabrics.includes("tint") ? d.color : plain).toArray(out, n * 3);
      continue;
    }
    if (!d) continue;
    const main = d.fabrics[0];
    if (!main || main === "tint") continue;
    const shade = d.fabrics.find((f) => f !== "tint" && f.every((c, k) => Math.abs(from[n * 3 + k] - c) < 0.008));
    if (!shade || shade === "tint") continue;
    const k = light(shade) / light(main) / BAKED_GAIN;
    out[n * 3] = d.color.r * k;
    out[n * 3 + 1] = d.color.g * k;
    out[n * 3 + 2] = d.color.b * k;
  }
  color.needsUpdate = true;
}
