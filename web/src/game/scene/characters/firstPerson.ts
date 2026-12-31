// Your own body, seen from inside it: the same model without its head. The full model still
// casts the shadow, so on the floor you have a head.

import * as THREE from "three";

const HEAD_BONES = new Set(["Head", "Head_end", "HatAt", "Neck"]);
const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** The geometry without the triangles that move with the head or neck. */
function headless(mesh: THREE.SkinnedMesh): THREE.BufferGeometry {
  const src = mesh.geometry;
  const done = cache.get(src);
  if (done) return done;
  const joints = src.attributes.skinIndex;
  const weights = src.attributes.skinWeight;
  const isHead = mesh.skeleton.bones.map((b) => HEAD_BONES.has(b.name));
  const onHead = (v: number): boolean => {
    let w = 0;
    for (let i = 0; i < 4; i++) if (isHead[joints.getComponent(v, i)]) w += weights.getComponent(v, i);
    return w > 0.35;
  };
  const count = src.index ? src.index.count : src.attributes.position.count;
  const index: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const tri = [0, 1, 2].map((k) => (src.index ? src.index.getX(i + k) : i + k));
    if (!tri.some(onHead)) index.push(...tri);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr);
  g.setIndex(index);
  cache.set(src, g);
  return g;
}

/** Call once on a fresh clone, before its materials are replaced. */
export function loseHead(scene: THREE.Object3D): void {
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) meshes.push(o);
  });
  for (const m of meshes) {
    const shadow = new THREE.SkinnedMesh(m.geometry, shadowOnly);
    shadow.name = "own-shadow";
    shadow.bind(m.skeleton, m.bindMatrix);
    shadow.position.copy(m.position);
    shadow.quaternion.copy(m.quaternion);
    shadow.scale.copy(m.scale);
    shadow.castShadow = true;
    shadow.frustumCulled = false;
    m.parent!.add(shadow);
    m.geometry = headless(m);
  }
}
