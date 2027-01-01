// Clothes. Every model is a head, a top, a bottom and shoes on the same bones, so a character can
// wear another one's: its own are cut away and the other's are hung on its bones. Men and women
// differ a little in proportions and skin, so clothes from the other set are altered first (refit.ts).

import * as THREE from "three";
import { bareLeg, bindPoint, isSkin, refit, setOfMesh, tuck } from "./refit";

export type Region = "head" | "top" | "bottom" | "shoes";
export type Wear = { top?: THREE.Object3D; bottom?: THREE.Object3D; shoes?: THREE.Object3D };
type Parts = { region: Region[]; /** Height of the vertices of a bare leg and foot in one piece. */ leg: Map<number, number>; /** Belongs to the trousers or skirt itself, not to a belt or a shoe. */ seat: boolean[] };

const HEAD = /^(Head|Neck|HatAt)/;
const TOP = /^(Shoulder|UpperArm|LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb|Chest|Torso)/;
const LEGS = /^(UpperLeg|LowerLeg|Foot|PT)/;

const partCache = new WeakMap<THREE.BufferGeometry, Parts>();
const cutCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

/** Shoes start below `from` and never reach `to` (m). A bare foot is theirs up to `bare`, and the leg goes on down to `leg`. */
const SHOES = { from: 0.115, to: 0.46, trousers: 0.6, bare: 0.2, leg: 0.12 };

/** Where a vertex is when the model stands in its rest pose, in meters. */
function restPoint(mesh: THREE.SkinnedMesh, n: number, out = new THREE.Vector3()): THREE.Vector3 {
  return mesh.applyBoneTransform(n, out.fromBufferAttribute(mesh.geometry.attributes.position, n)).applyMatrix4(mesh.matrixWorld);
}

/** Which part of the outfit each vertex belongs to. Connected surfaces are never split. */
export function partsOf(mesh: THREE.SkinnedMesh): Parts {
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
  // Shoes, socks and ankles: whatever stands on the floor and ends below the knee.
  const leg = new Map<number, number>();
  const low: { verts: number[]; min: number; max: number }[] = [];
  let boots = 0;
  for (const { verts } of pieces.values()) {
    if (region[verts[0]] !== "bottom") continue;
    const ys = verts.map((v) => bindPoint(mesh, v, at).y);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    if (min >= SHOES.from) {
      low.push({ verts, min, max });
    } else if (max < SHOES.to) {
      for (const v of verts) region[v] = "shoes";
      boots = Math.max(boots, max);
    } else if (min < 0.06) verts.forEach((v, i) => leg.set(v, ys[i]));
  }
  // What is sewn to a shoe is part of it, and so are buckles and cuffs high on a boot.
  // Turn-ups are that low too, but they touch the trousers or nothing at all.
  const shoes = new Set<string>();
  for (let v = 0; v < position.count; v++) if (region[v] === "shoes") shoes.add(place(v));
  const trousers = new Set<string>();
  for (const { verts, max } of low) if (max > SHOES.trousers) for (const v of verts) if (!isSkin(mesh, v)) trousers.add(place(v));
  for (const { verts, max } of low) {
    const sewn = max < SHOES.to && verts.some((v) => shoes.has(place(v)));
    const cuff = boots > 0.25 && max < boots + (boots > 0.33 ? 0.12 : 0.02);
    if ((sewn || cuff) && !verts.some((v) => trousers.has(place(v)))) for (const v of verts) region[v] = "shoes";
  }
  const out = { region, seat, leg };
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
    const { region, leg } = partsOf(mesh);
    const kept = (a: number, b: number, c: number): boolean => {
      if (!leg.has(a)) return keep.includes(region[a]);
      const y = (leg.get(a)! + leg.get(b)! + leg.get(c)!) / 3;
      return (keep.includes("bottom") && y > SHOES.leg) || (keep.includes("shoes") && y < SHOES.bare);
    };
    const from = src.index!;
    const index: number[] = [];
    for (let i = 0; i < from.count; i += 3) {
      if (kept(from.getX(i), from.getX(i + 1), from.getX(i + 2))) index.push(from.getX(i), from.getX(i + 1), from.getX(i + 2));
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

type Piece = { mesh: THREE.SkinnedMesh; geometry: THREE.BufferGeometry };
const soleCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Shoes without the bare ankle above them, which only fits inside the trousers it came with. */
function withoutAnkles({ mesh, geometry }: Piece): THREE.BufferGeometry {
  let g = soleCache.get(geometry);
  if (!g) {
    const from = geometry.index!.array;
    const at = new THREE.Vector3();
    const index: number[] = [];
    for (let i = 0; i < from.length; i += 3) {
      const tri = [from[i], from[i + 1], from[i + 2]];
      const y = tri.reduce((sum, v) => sum + bindPoint(mesh, v, at).y, 0) / 3;
      if (y < SHOES.leg || !tri.every((v) => isSkin(mesh, v))) index.push(...tri);
    }
    g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(index);
    soleCache.set(geometry, g);
  }
  return g;
}

/** Lowest and highest point of cut pieces, standing straight. `shaft`: only of what covers the shin, not bare skin or a flap behind it. */
function reach(pieces: Piece[], shaft = false): { min: number; max: number } {
  const at = new THREE.Vector3();
  let min = Infinity;
  let max = -Infinity;
  for (const { mesh, geometry } of pieces) {
    for (const v of new Set(geometry.index!.array)) {
      const { y, z } = bindPoint(mesh, v, at);
      if (shaft && (z < 0 || isSkin(mesh, v))) continue;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  return { min, max };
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

/** Changes the clothes of `scene`, a fresh clone of the model `own`. `wear` holds loaded models; leave out what stays. */
export function dress(scene: THREE.Object3D, own: THREE.Object3D, wear: Wear): void {
  if (!wear.top && !wear.bottom && !wear.shoes) return;
  for (const model of [own, wear.top, wear.bottom, wear.shoes]) model?.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  const body = skinned(own)[0];
  const mine = skinned(scene);
  const { bones } = mine[0].skeleton;
  const parent = mine[0].parent!;
  const hang = (from: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, part: Region) => {
    const foreign = setOfMesh(from) !== setOfMesh(body);
    // Each file packs its vertices its own way, and its bind matrices undo that.
    const m = foreign ? body : from;
    const piece = new THREE.SkinnedMesh(foreign ? refit(from, geometry, body) : geometry, from.material);
    piece.userData.region = part;
    piece.position.copy(m.position);
    piece.quaternion.copy(m.quaternion);
    piece.scale.copy(m.scale);
    parent.add(piece);
    piece.bind(new THREE.Skeleton(bones, m.skeleton.boneInverses), m.bindMatrix);
  };
  const cuts = (model: THREE.Object3D, part: Region) =>
    skinned(model).flatMap((mesh) => {
      const geometry = cut(mesh, [part]);
      return geometry ? [{ mesh, geometry }] : [];
    });
  const bottom = wear.bottom ?? own;
  const shoes = wear.shoes ?? own;
  // Trousers made for other shoes may have to go into these.
  const mixed = bottom !== shoes;
  const keep: Region[] = ["head"];
  if (!wear.top) keep.push("top");
  if (!wear.bottom && !mixed) keep.push("bottom");
  if (!wear.shoes && !mixed) keep.push("shoes");
  for (const m of mine) {
    const g = cut(m, keep);
    if (g) m.geometry = g;
    else m.removeFromParent();
  }
  if (wear.top) for (const c of cuts(wear.top, "top")) hang(c.mesh, c.geometry, "top");
  const feet = wear.shoes || mixed ? cuts(shoes, "shoes") : [];
  for (const c of feet) hang(c.mesh, mixed ? withoutAnkles(c) : c.geometry, "shoes");
  if (wear.bottom || mixed) {
    const legs = cuts(bottom, "bottom");
    const top = mixed ? reach(feet, true).max : 0;
    for (const c of legs) hang(c.mesh, mixed ? tuck(c.mesh, c.geometry, top) : c.geometry, "bottom");
    const hem = reach(legs).min;
    // Legs that stop above the shoes: show the shin in between.
    if (mixed && hem > top - 0.03) {
      const skin = mine.find((m) => (m.material as THREE.Material).name === "body") ?? mine[0];
      const leg = bareLeg(body, Math.max(0.06, top - (top > 0.3 ? 0.03 : 0.08)), Math.max(hem, top) + 0.06);
      const piece = new THREE.SkinnedMesh(leg, skin.material);
      piece.userData.region = "bottom" satisfies Region;
      piece.position.copy(body.position);
      piece.quaternion.copy(body.quaternion);
      piece.scale.copy(body.scale);
      parent.add(piece);
      piece.bind(new THREE.Skeleton(bones, body.skeleton.boneInverses), body.bindMatrix);
    }
  }
  const band = (wear.top ?? own) !== bottom && waistband(bottom);
  if (band) hang(band.mesh, band.geometry, "bottom");
}
