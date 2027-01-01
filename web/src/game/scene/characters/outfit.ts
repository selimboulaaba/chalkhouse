// Clothes. Every model in a set (men, women) has the same skeleton and skin, and is made of a
// head, a top and a bottom that were modelled to fit each other. So a character can wear
// another one's top or bottom: its own is cut away and the other's is hung on its bones.

import * as THREE from "three";

export type Region = "head" | "top" | "bottom";
type Parts = { region: Region[]; /** Belongs to the trousers or skirt itself, not to a belt or a shoe. */ seat: boolean[] };

const HEAD = /^(Head|Neck|HatAt)/;
const TOP = /^(Shoulder|UpperArm|LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb|Chest|Torso)/;
const LEGS = /^(UpperLeg|LowerLeg|Foot|PT)/;

const partCache = new WeakMap<THREE.BufferGeometry, Parts>();
const cutCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

/** Where a vertex is when the model stands in its rest pose, in meters. */
function restPoint(mesh: THREE.SkinnedMesh, n: number, out = new THREE.Vector3()): THREE.Vector3 {
  return mesh.applyBoneTransform(n, out.fromBufferAttribute(mesh.geometry.attributes.position, n)).applyMatrix4(mesh.matrixWorld);
}

/** Which part of the outfit each vertex belongs to. Connected surfaces are never split. */
function partsOf(mesh: THREE.SkinnedMesh): Parts {
  const geo = mesh.geometry;
  const done = partCache.get(geo);
  if (done) return done;
  const { position, skinIndex, skinWeight } = geo.attributes;
  const index = geo.index!;
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = root(index.getX(i));
    parent[root(index.getX(i + 1))] = a;
    parent[root(index.getX(i + 2))] = a;
  }
  const kinds = mesh.skeleton.bones.map((b) => (HEAD.test(b.name) ? 0 : TOP.test(b.name) ? 1 : LEGS.test(b.name) ? 2 : 3));
  const pieces = new Map<number, { verts: number[]; sum: number[] }>();
  for (let v = 0; v < position.count; v++) {
    const r = root(v);
    let p = pieces.get(r);
    if (!p) pieces.set(r, (p = { verts: [], sum: [0, 0, 0, 0] }));
    p.verts.push(v);
    for (let k = 0; k < 4; k++) p.sum[kinds[skinIndex.getComponent(v, k)]] += skinWeight.getComponent(v, k);
  }
  const region: Region[] = new Array(position.count);
  const seat: boolean[] = new Array(position.count).fill(false);
  const unsure: number[][] = [];
  const at = new THREE.Vector3();
  for (const { verts, sum } of pieces.values()) {
    const [head, top, legs] = sum.map((x) => x / verts.length);
    // Shirts reach down over the hips, but trousers and belts never reach the chest.
    const r: Region = head > top && head > legs ? "head" : top > 0.095 ? "top" : "bottom";
    for (const v of verts) region[v] = r;
    if (r !== "bottom") continue;
    if (legs > 0.3) for (const v of verts) seat[v] = true;
    const ys = verts.map((v) => restPoint(mesh, v, at).y);
    if (legs < 0.5 && Math.max(...ys) - Math.min(...ys) < 0.06) unsure.push(verts);
  }
  // A narrow strip at the waist is the hem of whatever it touches.
  const place = (v: number) => `${position.getX(v)},${position.getY(v)},${position.getZ(v)}`;
  const strips = new Set(unsure.flat());
  const touching = new Map<string, Region>();
  for (let v = 0; v < position.count; v++) if (!strips.has(v)) touching.set(place(v), region[v]);
  for (const verts of unsure) {
    if (!verts.some((v) => touching.get(place(v)) === "top")) continue;
    for (const v of verts) {
      region[v] = "top";
      seat[v] = false;
    }
  }
  const out = { region, seat };
  partCache.set(geo, out);
  return out;
}

/** The mesh's geometry with only these parts, or null when it has none of them. */
function cut(mesh: THREE.SkinnedMesh, keep: Region[]): THREE.BufferGeometry | null {
  const src = mesh.geometry;
  let cuts = cutCache.get(src);
  if (!cuts) cutCache.set(src, (cuts = new Map()));
  const key = keep.join();
  let g = cuts.get(key);
  if (!g) {
    const { region } = partsOf(mesh);
    const from = src.index!;
    const index: number[] = [];
    for (let i = 0; i < from.count; i += 3) {
      if (keep.includes(region[from.getX(i)])) index.push(from.getX(i), from.getX(i + 1), from.getX(i + 2));
    }
    g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr);
    g.setIndex(index);
    cuts.set(key, g);
  }
  return g.index!.count ? g : null;
}

function skinned(scene: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) out.push(o);
  });
  return out;
}

/** How far the waistband goes up under the other top, and how much narrower it is at each end. */
const BAND = { rise: 0.08, inset: [0.12, 0.21] };
type Band = { mesh: THREE.SkinnedMesh; geometry: THREE.BufferGeometry };
const bandCache = new WeakMap<THREE.Object3D, Band | null>();

/** The outline of some points seen from above, counterclockwise. */
function outline<P extends { at: THREE.Vector3 }>(points: P[]): P[] {
  const sorted = [...points].sort((p, q) => p.at.x - q.at.x || p.at.z - q.at.z);
  const half = (list: P[]) => {
    const out: P[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2].at, out[out.length - 1].at];
        if ((b.x - a.x) * (p.at.z - a.z) - (b.z - a.z) * (p.at.x - a.x) > 1e-9) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Some tops end higher than others. This strip continues the trousers upward, so no gap shows. */
function waistband(model: THREE.Object3D): Band | null {
  const done = bandCache.get(model);
  if (done !== undefined) return done;
  const seats = skinned(model).map((mesh) => {
    const { seat } = partsOf(mesh);
    return { mesh, points: seat.flatMap((yes, n) => (yes ? [{ n, at: restPoint(mesh, n) }] : [])) };
  });
  const top = Math.max(...seats.flatMap((s) => s.points.map((p) => p.at.y)));
  const rims = seats.map(({ mesh, points }) => ({ mesh, points: points.filter((p) => p.at.y > top - 0.035) }));
  const { mesh, points } = rims.reduce((a, b) => (b.points.length > a.points.length ? b : a));
  const ring = outline(points);
  if (ring.length < 3) {
    bandCache.set(model, null);
    return null;
  }
  const middle = ring.reduce((m, p) => m.add(p.at), new THREE.Vector3()).divideScalar(ring.length);
  const hips = mesh.skeleton.bones.findIndex((b) => b.name === "Hips");
  const toLocal = mesh.skeleton.bones[hips].matrixWorld.clone().multiply(mesh.skeleton.boneInverses[hips]).invert();
  const turn = new THREE.Matrix3().setFromMatrix4(toLocal);
  const verts = [...ring, ...ring];
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
    const data = verts.flatMap((p) => Array.from({ length: attr.itemSize }, (_, c) => attr.getComponent(p.n, c)));
    geometry.setAttribute(name, name === "skinIndex" ? new THREE.Uint16BufferAttribute(data, attr.itemSize) : new THREE.Float32BufferAttribute(data, attr.itemSize));
  }
  const v = new THREE.Vector3();
  verts.forEach((p, i) => {
    const upper = i >= ring.length;
    v.subVectors(p.at, middle).setY(0).normalize().applyMatrix3(turn).normalize();
    geometry.attributes.normal.setXYZ(i, v.x, v.y, v.z);
    v.copy(p.at).lerp(middle, BAND.inset[upper ? 1 : 0]);
    v.y = upper ? top + BAND.rise : top - 0.02;
    v.applyMatrix4(toLocal);
    geometry.attributes.position.setXYZ(i, v.x, v.y, v.z);
  });
  const n = ring.length;
  geometry.setIndex(ring.flatMap((_, i) => [i, i + n, (i + 1) % n, (i + 1) % n, i + n, ((i + 1) % n) + n]));
  const band = { mesh, geometry };
  bandCache.set(model, band);
  return band;
}

/** Changes the clothes of `scene`, a fresh clone of the model `own`. `wear` holds loaded models of the same set; leave out what stays. */
export function dress(scene: THREE.Object3D, own: THREE.Object3D, wear: { top?: THREE.Object3D; bottom?: THREE.Object3D }): void {
  if (!wear.top && !wear.bottom) return;
  for (const model of [own, wear.top, wear.bottom]) model?.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  const mine = skinned(scene);
  const { bones } = mine[0].skeleton;
  const parent = mine[0].parent!;
  const hang = (m: THREE.SkinnedMesh, g: THREE.BufferGeometry) => {
    const piece = new THREE.SkinnedMesh(g, m.material);
    piece.position.copy(m.position);
    piece.quaternion.copy(m.quaternion);
    piece.scale.copy(m.scale);
    parent.add(piece);
    // Each file packs its vertices its own way, and its bind matrices undo that.
    piece.bind(new THREE.Skeleton(bones, m.skeleton.boneInverses), m.bindMatrix);
  };
  const keep: Region[] = ["head"];
  if (!wear.top) keep.push("top");
  if (!wear.bottom) keep.push("bottom");
  for (const m of mine) {
    const g = cut(m, keep);
    if (g) m.geometry = g;
    else m.removeFromParent();
  }
  for (const part of ["top", "bottom"] as const) {
    for (const m of wear[part] ? skinned(wear[part]) : []) {
      const g = cut(m, [part]);
      if (g) hang(m, g);
    }
  }
  const band = wear.top !== wear.bottom && waistband(wear.bottom ?? own);
  if (band) hang(band.mesh, band.geometry);
}
