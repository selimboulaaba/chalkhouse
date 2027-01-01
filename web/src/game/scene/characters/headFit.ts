// Hats that fit. Heads and haircuts differ in size, so each head is measured once, in the space of
// the HatAt bone: origin at the hat line, y up, face toward +z. Hair that would come through the hat
// is pressed flat under it.

import * as THREE from "three";
import { partsOf } from "./outfit";

/** Half the width and depth of the head at the hat line, how far its middle is forward, and how high the hair goes (m). */
export type HeadFit = { a: number; b: number; z: number; top: number };

/** Room between the hair and the hat. */
const GAP = 0.002;
/** Inside height of a closed hat. */
const DOME = 0.098;
/** How deep a party hat sits in the hair, and the size of its cone. */
export const PARTY = { sink: 0.034, radius: 0.062, height: 0.17 };
/** The crown stands on the hair from here up. */
export const CROWN_AT = 0.04;

const fits = new WeakMap<THREE.Object3D, HeadFit>();
const pressed = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferAttribute>>();

/** From a mesh's vertices that move with the head to the space of the hat. */
function toHat(model: THREE.Object3D, mesh: THREE.SkinnedMesh): THREE.Matrix4 {
  const { bones, boneInverses } = mesh.skeleton;
  const head = bones.findIndex((b) => b.name === "Head");
  const hat = model.getObjectByName("HatAt")!;
  return hat.matrixWorld.clone().invert().multiply(bones[head].matrixWorld).multiply(boneInverses[head]).multiply(mesh.bindMatrix);
}

const materialName = (mesh: THREE.Mesh) => (mesh.material as THREE.Material).name;

/** `model` is a loaded file, in its rest pose. */
export function headFit(model: THREE.Object3D): HeadFit {
  const done = fits.get(model);
  if (done) return done;
  model.updateMatrixWorld(true);
  let [side, front, back, top] = [0, 0, 0, 0];
  const p = new THREE.Vector3();
  model.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh) || materialName(o) === "gear") return;
    const { region } = partsOf(o);
    const m = toHat(model, o);
    for (let n = 0; n < region.length; n++) {
      if (region[n] !== "head") continue;
      p.fromBufferAttribute(o.geometry.attributes.position, n).applyMatrix4(m);
      top = Math.max(top, p.y);
      if (p.y < -0.01 || p.y > 0.035) continue;
      side = Math.max(side, Math.abs(p.x));
      front = Math.max(front, p.z);
      back = Math.max(back, -p.z);
    }
  });
  const { clamp } = THREE.MathUtils;
  // Loose strands don't make a head bigger: they go under the hat.
  front = clamp(front, 0.104, 0.116);
  back = clamp(back, 0.088, 0.115);
  const fit = { a: clamp(side, 0.084, 0.101) + GAP, b: (front + back) / 2 + GAP, z: (front - back) / 2, top: clamp(top, 0.068, 0.1) };
  fits.set(model, fit);
  return fit;
}

type Shape = "closed" | "crown" | "party";
const shapeOf = (hat: string): Shape | null => (hat === "none" || hat === "halo" ? null : hat === "crown" || hat === "party" ? hat : "closed");

/** Moves a point of the hair inside the hat. */
function press(p: THREE.Vector3, shape: Shape, fit: HeadFit): void {
  const x = p.x / fit.a;
  const z = (p.z - fit.z) / fit.b;
  const r = Math.hypot(x, z);
  let k = 1;
  if (shape === "closed") {
    const up = Math.max(0, p.y) / DOME;
    const far = Math.hypot(r, up);
    if (far <= 0.94) return;
    const inside = THREE.MathUtils.lerp(1, 0.94 / far, THREE.MathUtils.smoothstep(p.y, -0.022, 0.002));
    if (p.y > 0) p.y *= inside;
    k = inside;
  } else if (shape === "crown") {
    if (r > 0.9) k = THREE.MathUtils.lerp(1, 0.9 / r, THREE.MathUtils.smoothstep(p.y, CROWN_AT - 0.025, CROWN_AT));
  } else {
    const above = p.y - (fit.top - PARTY.sink);
    if (above <= 0) return;
    const reach = Math.hypot(p.x, p.z - fit.z);
    const max = PARTY.radius * 0.9 * Math.max(0.1, 1 - above / PARTY.height);
    // Only what is near the cone: the head is wider than it a little lower down.
    if (reach > max) p.y -= Math.min(above, reach - max);
    return;
  }
  p.x *= k;
  p.z = fit.z + (p.z - fit.z) * k;
}

/** The vertex positions of `mesh`, from the loaded file `model`, with the hair under `hat`. */
export function underHat(model: THREE.Object3D, mesh: THREE.SkinnedMesh, hat: string): THREE.BufferAttribute | THREE.InterleavedBufferAttribute {
  const from = mesh.geometry.attributes.position;
  const shape = shapeOf(hat);
  const { region } = partsOf(mesh);
  if (!shape || materialName(mesh) === "gear" || !region.includes("head")) return from;
  let done = pressed.get(mesh.geometry);
  if (!done) pressed.set(mesh.geometry, (done = new Map()));
  let out = done.get(shape);
  if (!out) {
    const fit = headFit(model);
    const m = toHat(model, mesh);
    const back = m.clone().invert();
    const data = new Float32Array(from.count * 3);
    const p = new THREE.Vector3();
    for (let n = 0; n < from.count; n++) {
      p.fromBufferAttribute(from, n);
      if (region[n] === "head") {
        p.applyMatrix4(m);
        if (p.y > -0.022) press(p, shape, fit);
        p.applyMatrix4(back);
      }
      p.toArray(data, n * 3);
    }
    done.set(shape, (out = new THREE.BufferAttribute(data, 3)));
  }
  return out;
}
