// Static-geometry builder: furniture is authored from many small parts, then every part that
// shares a material is merged into one mesh. The whole room costs one draw call per material.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

type V3 = [number, number, number];

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();

export class Kit<K extends string> {
  private parts = new Map<K, THREE.BufferGeometry[]>();
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  /** Runs `fn` with a local frame at `pos`, rotated `ry` around y (and optional x/z). */
  at(pos: V3, rot: number | V3, fn: () => void): void {
    const r: V3 = typeof rot === "number" ? [0, rot, 0] : rot;
    const m = new THREE.Matrix4().compose(tmpP.set(...pos), tmpQ.setFromEuler(tmpE.set(...r)), tmpS.set(1, 1, 1));
    this.stack.push(this.top().clone().multiply(m));
    fn();
    this.stack.pop();
  }

  private top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }

  /** Adds a geometry (consumed) at a local transform. */
  add(mat: K, geo: THREE.BufferGeometry, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): void {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    if (!g.attributes.uv) {
      g = g.clone();
      g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    tmpM.compose(tmpP.set(...pos), tmpQ.setFromEuler(tmpE.set(...rot)), tmpS.set(...scale));
    g.applyMatrix4(this.top().clone().multiply(tmpM));
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  box(mat: K, size: V3, pos: V3, rot: V3 = [0, 0, 0]): void {
    this.add(mat, new THREE.BoxGeometry(...size), pos, rot);
  }

  rbox(mat: K, size: V3, radius: number, pos: V3, rot: V3 = [0, 0, 0]): void {
    this.add(mat, new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(radius, Math.min(...size) / 2 - 1e-3)), pos, rot);
  }

  cyl(mat: K, rTop: number, rBot: number, h: number, pos: V3, rot: V3 = [0, 0, 0], seg = 16, open = false): void {
    this.add(mat, new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open), pos, rot);
  }

  sphere(mat: K, r: number, pos: V3, seg = 12, scale: V3 = [1, 1, 1]): void {
    this.add(mat, new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.66))), pos, [0, 0, 0], scale);
  }

  torus(mat: K, r: number, tube: number, pos: V3, rot: V3 = [0, 0, 0], arc = Math.PI * 2, seg = 24): void {
    this.add(mat, new THREE.TorusGeometry(r, tube, 6, seg, arc), pos, rot);
  }

  lathe(mat: K, profile: [number, number][], pos: V3, seg = 16): void {
    this.add(mat, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg), pos);
  }

  /** A flat quad showing the sub-rectangle [u0,v0]-[u1,v1] of its material's texture. */
  quad(mat: K, w: number, h: number, pos: V3, rot: V3 = [0, 0, 0], uv: [number, number, number, number] = [0, 0, 1, 1]): void {
    const g = new THREE.PlaneGeometry(w, h);
    const a = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
    this.add(mat, g, pos, rot);
  }

  /** One merged geometry per material key. */
  build(): { key: K; geometry: THREE.BufferGeometry }[] {
    const out: { key: K; geometry: THREE.BufferGeometry }[] = [];
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      out.push({ key, geometry: merged });
    }
    this.parts.clear();
    return out;
  }
}
