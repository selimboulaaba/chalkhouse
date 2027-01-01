// Alterations: clothes of one set (men, women) made to fit the other, trousers tucked into boots,
// and the bit of leg that shows between short trousers and low shoes.
// Everything is measured in the bind pose, arms out and standing straight, in meters.

import * as THREE from "three";

type BodySet = "m" | "w";

/** Joints of each set. Heights: floor, knee, hip, waist, chest. Out to the side: shoulder and elbow, and the leg. */
const BODY = {
  m: { y: [0, 0.53, 0.96, 1.16, 1.38], arm: [0, 0.15, 0.33], leg: [0, 0.12, 0.24], skin: [0.491, 0.329, 0.188] },
  w: { y: [0, 0.56, 1.04, 1.25, 1.38], arm: [0, 0.12, 0.33], leg: [0, 0.1, 0.22], skin: [0.62, 0.42, 0.24] },
} as const;
/** The files are in centimeters of a meter-sized body. */
const METERS = 100;

const boneIndex = (mesh: THREE.SkinnedMesh, name: string): number => mesh.skeleton.bones.findIndex((b) => b.name === name);
/** From a mesh's packed vertices to its bind pose. */
const toBind = (mesh: THREE.SkinnedMesh): THREE.Matrix4 =>
  new THREE.Matrix4().makeScale(METERS, METERS, METERS).multiply(mesh.skeleton.boneInverses[boneIndex(mesh, "Root")]).multiply(mesh.bindMatrix);
const jointAt = (mesh: THREE.SkinnedMesh, name: string): THREE.Vector3 =>
  new THREE.Vector3().setFromMatrixPosition(toBind(mesh).multiply(mesh.bindMatrix.clone().invert()).multiply(mesh.skeleton.boneInverses[boneIndex(mesh, name)].clone().invert()));

const binds = new WeakMap<THREE.Skeleton, THREE.Matrix4>();
function bindOf(mesh: THREE.SkinnedMesh): THREE.Matrix4 {
  let m = binds.get(mesh.skeleton);
  if (!m) binds.set(mesh.skeleton, (m = toBind(mesh)));
  return m;
}

const sets = new WeakMap<THREE.Skeleton, BodySet>();
export function setOfMesh(mesh: THREE.SkinnedMesh): BodySet {
  let set = sets.get(mesh.skeleton);
  if (!set) sets.set(mesh.skeleton, (set = jointAt(mesh, "UpperLegL").y > 1 ? "w" : "m"));
  return set;
}

export const bindPoint = (mesh: THREE.SkinnedMesh, n: number, out: THREE.Vector3): THREE.Vector3 =>
  out.fromBufferAttribute(mesh.geometry.attributes.position, n).applyMatrix4(bindOf(mesh));

/** Straight lines from knot to knot, and past the last one the same distance from it. */
function along(x: number, from: readonly number[], to: readonly number[]): number {
  for (let i = 1; i < from.length; i++) {
    if (x < from[i]) return to[i - 1] + ((x - from[i - 1]) / (from[i] - from[i - 1])) * (to[i] - to[i - 1]);
  }
  return x + to[to.length - 1] - from[from.length - 1];
}

function warp(p: THREE.Vector3, from: BodySet, to: BodySet): void {
  const [a, b] = [BODY[from], BODY[to]];
  const side = Math.sign(p.x);
  const x = Math.abs(p.x);
  const arm = THREE.MathUtils.smoothstep(p.y, 1.16, 1.34);
  const leg = 1 - THREE.MathUtils.smoothstep(p.y, a.y[2] - 0.1, a.y[2] + 0.08);
  p.x = side * (x + arm * (along(x, a.arm, b.arm) - x) + leg * (along(x, a.leg, b.leg) - x));
  p.y = p.y < 0 ? p.y : along(p.y, a.y, b.y);
}

const fitted = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** `geometry`, cut from `mesh`, in the proportions and skin of the other set's `body`. Bind it like `body`. */
export function refit(mesh: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, body: THREE.SkinnedMesh): THREE.BufferGeometry {
  const [from, to] = [setOfMesh(mesh), setOfMesh(body)];
  // Packed differently in every file, so what fits one body is moved over to the next one.
  const unpack = bindOf(body).clone().invert();
  let worn = fitted.get(geometry);
  if (!worn) {
    worn = geometry.clone();
    const p = new THREE.Vector3();
    const { position, normal, color } = geometry.attributes;
    const pos = new Float32Array(position.count * 3);
    const nor = new Float32Array(position.count * 3);
    const turn = new THREE.Matrix3().getNormalMatrix(bindOf(mesh));
    for (let n = 0; n < position.count; n++) {
      p.fromBufferAttribute(position, n).applyMatrix4(bindOf(mesh));
      warp(p, from, to);
      p.toArray(pos, n * 3);
      p.fromBufferAttribute(normal, n).applyMatrix3(turn).normalize().toArray(nor, n * 3);
    }
    worn.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    worn.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    if (color) {
      const [skin, mine] = [BODY[from].skin, BODY[to].skin];
      const col = new Float32Array(color.count * 3);
      for (let n = 0; n < color.count; n++) {
        const bare = skin.every((c, k) => Math.abs(color.getComponent(n, k) - c) < 0.012);
        for (let k = 0; k < 3; k++) col[n * 3 + k] = bare ? mine[k] : color.getComponent(n, k);
      }
      worn.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    fitted.set(geometry, worn);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(worn.attributes)) out.setAttribute(name, attr);
  out.setIndex(worn.index);
  out.setAttribute("position", worn.attributes.position.clone().applyMatrix4(unpack));
  out.setAttribute("normal", worn.attributes.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(unpack)));
  return out;
}

/** Is this vertex bare skin? */
export function isSkin(mesh: THREE.SkinnedMesh, n: number): boolean {
  const { color } = mesh.geometry.attributes;
  return !!color && (mesh.material as THREE.Material).name !== "tint" && BODY[setOfMesh(mesh)].skin.every((c, k) => Math.abs(color.getComponent(n, k) - c) < 0.012);
}

/** Middle of the left leg, from ankle to knee (m). */
const LEG = { y: [0.12, 0.35, 0.55], x: { m: [0.123, 0.114, 0.113], w: [0.084, 0.096, 0.104] }, z: [-0.016, -0.024, -0.015] };
/** Half the thickness of a bare leg: a bit slim, so it stays inside whatever is worn over it. */
const THICK = { y: [0.1, 0.2, 0.35, 0.55], r: [0.028, 0.029, 0.047, 0.05] };
const curve = (y: number, from: readonly number[], to: readonly number[]): number =>
  along(THREE.MathUtils.clamp(y, from[0], from[from.length - 1]) - from[0], from.map((v) => v - from[0]), to);

/** Boots at least this high have the trousers in them, drawn in to this far from the middle of the leg (m). */
const TUCK = { from: 0.205, radius: 0.026 };

/** Trousers for shoes that reach up to `top`: inside boots, unchanged over low shoes. */
export function tuck(mesh: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, top: number): THREE.BufferGeometry {
  if (top < TUCK.from) return geometry;
  const middle = LEG.x[setOfMesh(mesh)];
  const pack = bindOf(mesh).clone().invert();
  const { position } = geometry.attributes;
  const pos = new Float32Array(position.count * 3);
  const heights = new Float32Array(position.count);
  const p = new THREE.Vector3();
  for (let n = 0; n < position.count; n++) {
    bindPoint(mesh, n, p);
    heights[n] = p.y;
    if (p.y < top) {
      const z = curve(p.y, LEG.y, LEG.z);
      const x = Math.sign(p.x) * curve(p.y, LEG.y, middle);
      const r = Math.hypot(p.x - x, p.z - z);
      const k = THREE.MathUtils.lerp(Math.min(1, TUCK.radius / r), 1, THREE.MathUtils.smoothstep(p.y, top - 0.06, top + 0.02));
      p.x = x + (p.x - x) * k;
      p.z = z + (p.z - z) * k;
    }
    p.applyMatrix4(pack).toArray(pos, n * 3);
  }
  // What is deep inside the boot can't be seen, only stick out when the foot bends.
  const from = geometry.index!.array;
  const index: number[] = [];
  for (let i = 0; i < from.length; i += 3) {
    const tri = [from[i], from[i + 1], from[i + 2]];
    if (tri.some((v) => heights[v] > top - 0.08)) index.push(...tri);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) out.setAttribute(name, attr);
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setIndex(index);
  return out;
}

const AROUND = 12;
const RINGS = 5;

/** Both legs of `body` between two heights. */
export function bareLeg(body: THREE.SkinnedMesh, from: number, to: number): THREE.BufferGeometry {
  const pack = bindOf(body).clone().invert();
  const turn = new THREE.Matrix3().getNormalMatrix(pack);
  const set = setOfMesh(body);
  const { skin } = BODY[set];
  const data = { position: [] as number[], normal: [] as number[], color: [] as number[], skinIndex: [] as number[], skinWeight: [] as number[] };
  const index: number[] = [];
  const v = new THREE.Vector3();
  for (const side of ["L", "R"]) {
    const knee = jointAt(body, `LowerLeg${side}`);
    const first = data.position.length / 3;
    for (let i = 0; i <= RINGS; i++) {
      const y = THREE.MathUtils.lerp(from, to, i / RINGS);
      const r = curve(y, THICK.y, THICK.r);
      const thigh = THREE.MathUtils.smoothstep(y, knee.y - 0.06, knee.y + 0.06);
      for (let k = 0; k < AROUND; k++) {
        const a = (k / AROUND) * Math.PI * 2;
        v.set(Math.sign(knee.x) * curve(y, LEG.y, LEG.x[set]) + Math.sin(a) * r, y, curve(y, LEG.y, LEG.z) + Math.cos(a) * r * 1.12);
        data.position.push(...v.applyMatrix4(pack).toArray());
        data.normal.push(...v.set(Math.sin(a), 0, Math.cos(a)).applyMatrix3(turn).normalize().toArray());
        data.color.push(...skin);
        data.skinIndex.push(boneIndex(body, `LowerLeg${side}`), boneIndex(body, `UpperLeg${side}`), 0, 0);
        data.skinWeight.push(1 - thigh, thigh, 0, 0);
        if (i === RINGS) continue;
        const [p, q] = [first + i * AROUND + k, first + i * AROUND + ((k + 1) % AROUND)];
        index.push(p, q, p + AROUND, q, q + AROUND, p + AROUND);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "color"] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(data[name], 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(data.skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(data.skinWeight, 4));
  g.setIndex(index);
  return g;
}
