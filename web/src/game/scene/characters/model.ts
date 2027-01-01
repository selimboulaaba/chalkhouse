// A character model ready to render: cloned, dressed, with its materials set.

import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { loseHead } from "./firstPerson";
import { dress } from "./outfit";

/** Both packs stand a little taller than the room was built for. */
export const SCALE = { m: 0.965, w: 0.935 };

/** Hats that leave the top of the hair in view. */
const OPEN_HATS = new Set(["none", "crown", "party", "halo"]);

const bakedMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color().setScalar(1.4), roughness: 0.78 });

export type Model = { scene: THREE.Object3D; tint: THREE.MeshStandardMaterial; gear: THREE.Object3D[]; hair: THREE.Object3D[] };
export type Wear = { top?: THREE.Object3D; bottom?: THREE.Object3D };

/** `own`: your own body, seen from inside it, so without a head. Dispose of `tint` when done. */
export function buildModel(from: THREE.Object3D, wear: Wear, own = false): Model {
  const scene = SkeletonUtils.clone(from);
  dress(scene, from, wear);
  if (own) loseHead(scene);
  const tint = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  const gear: THREE.Object3D[] = [];
  const hair: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name === "own-shadow") return;
    const part = (o.material as THREE.Material).name;
    o.castShadow = !own; // yours is cast by the copy that still has a head
    // The pose moves far from the bind pose the bounds are made from.
    o.frustumCulled = false;
    o.material = part === "tint" ? tint : bakedMat;
    if (part === "gear") gear.push(o);
    if (part === "hair") hair.push(o);
  });
  return { scene, tint, gear, hair };
}

/** Sets the outfit color, and hides what would stick out of the hat. */
export function paintModel(model: Model, look: { color: string; hat: string }): void {
  model.tint.color.set(look.color);
  for (const g of model.gear) g.visible = look.hat === "none";
  for (const h of model.hair) h.visible = OPEN_HATS.has(look.hat);
}
