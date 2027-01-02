// Pooled particles for the item effects: tumbling solids (shards, droplets, sparks) and
// camera-facing puffs of smoke. Every buffer is allocated once; spawning reuses slots.

import * as THREE from "three";
import { HX, HZ, RAIL_Y, TABLE_H, TABLE_OUT_X, TABLE_OUT_Z, TABLE_Z } from "../../core/tables";

const GRAVITY = -7.5;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const c = new THREE.Color();
const X = new THREE.Vector3(1, 0, 0);

export type SolidStyle = {
  /** Fraction of the vertical speed kept when bouncing. 0 = sticks where it lands. */
  bounce: number;
  /** Points along its velocity instead of tumbling (sparks). */
  streak?: boolean;
  gravity?: number;
};

/** Height of whatever is under (x, z): the cloth or rail, else the floor. */
function groundAt(x: number, roomZ: number): number {
  const z = roomZ - TABLE_Z;
  if (Math.abs(x) < HX && Math.abs(z) < HZ) return TABLE_H;
  if (Math.abs(x) < TABLE_OUT_X && Math.abs(z) < TABLE_OUT_Z) return RAIL_Y;
  return 0;
}

/** One instanced mesh of small bodies with gravity, a bounce and a shrinking end. */
export class SolidPool {
  readonly mesh: THREE.InstancedMesh;
  private pos: Float32Array;
  private vel: Float32Array;
  private rot: Float32Array;
  private spin: Float32Array;
  private size: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private live = 0;

  constructor(
    geometry: THREE.BufferGeometry,
    private material: THREE.Material,
    private max: number,
    private style: SolidStyle,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.rot = new Float32Array(max * 3);
    this.spin = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, c.set("#fff"));
    }
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: string): void {
    const i = this.next;
    this.next = (i + 1) % this.max;
    const o = i * 3;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.vel[o] = vx;
    this.vel[o + 1] = vy;
    this.vel[o + 2] = vz;
    for (let k = 0; k < 3; k++) {
      this.rot[o + k] = Math.random() * 6.28;
      this.spin[o + k] = (Math.random() - 0.5) * 22;
    }
    this.size[i] = size;
    this.age[i] = 0;
    this.life[i] = life;
    this.mesh.setColorAt(i, c.set(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
    this.live = 1;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    this.live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const o = i * 3;
      this.age[i] += dt;
      const k = this.age[i] / this.life[i];
      if (k >= 1) {
        this.life[i] = 0;
        this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
        continue;
      }
      this.live++;
      this.vel[o + 1] += (this.style.gravity ?? GRAVITY) * dt;
      for (let a = 0; a < 3; a++) this.pos[o + a] += this.vel[o + a] * dt;
      const half = this.size[i] * 0.3;
      const ground = groundAt(this.pos[o], this.pos[o + 2]) + half;
      if (this.pos[o + 1] < ground && this.pos[o + 1] > ground - 0.12) {
        this.pos[o + 1] = ground;
        const hop = -this.vel[o + 1] * this.style.bounce;
        this.vel[o + 1] = hop > 0.25 ? hop : 0;
        const grip = this.style.bounce > 0 ? 0.6 : 0;
        this.vel[o] *= grip;
        this.vel[o + 2] *= grip;
        for (let a = 0; a < 3; a++) this.spin[o + a] *= grip * 0.8;
      }
      const shrink = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      p.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      if (this.style.streak) {
        s.set(this.vel[o], this.vel[o + 1], this.vel[o + 2]);
        const v = s.length();
        q.setFromUnitVectors(X, s.divideScalar(v || 1));
        s.set(this.size[i] * (0.4 + v * 0.9), this.size[i] * 0.16, this.size[i] * 0.16).multiplyScalar(shrink);
      } else {
        for (let a = 0; a < 3; a++) this.rot[o + a] += this.spin[o + a] * dt;
        q.setFromEuler(e.set(this.rot[o], this.rot[o + 1], this.rot[o + 2]));
        s.setScalar(this.size[i] * shrink);
      }
      this.mesh.setMatrixAt(i, m.compose(p, q, s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.live > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

// ---------------------------------------------------------------- puffs

/** Tiling value-noise clouds, used as the ragged edge of every puff. */
function cloudTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  const layers = [4, 8, 16].map((cells) => ({ cells, v: Float32Array.from({ length: cells * cells }, () => Math.random()) }));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let sum = 0;
      let amp = 0.55;
      for (const { cells, v } of layers) {
        const fx = (x / n) * cells;
        const fy = (y / n) * cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const u = (fx - x0) ** 2 * (3 - 2 * (fx - x0));
        const w = (fy - y0) ** 2 * (3 - 2 * (fy - y0));
        const at = (i: number, j: number) => v[(j % cells) * cells + (i % cells)];
        const top = at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u;
        const bottom = at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u;
        sum += (top * (1 - w) + bottom * w) * amp;
        amp *= 0.5;
      }
      const o = (y * n + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = Math.min(255, sum * 265);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const PUFF_VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aInfo; // size, alpha, rotation, noise offset
attribute vec3 aTint;
varying vec2 vUv;
varying vec4 vInfo;
varying vec3 vTint;
varying float vUp;
varying float vDepth;
varying float vHeight;
void main() {
  vUv = position.xy;
  vInfo = aInfo;
  vTint = aTint;
  float c = cos(aInfo.z), s = sin(aInfo.z);
  vec2 corner = mat2(c, s, -s, c) * position.xy * aInfo.x;
  vUp = corner.y / aInfo.x;
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  mv.xy += corner;
  // Pulled toward the camera so the sprite covers the balls inside it instead of slicing them.
  mv.z += aInfo.x * 0.6;
  vDepth = -mv.z;
  // World height of this corner: element [1][1] is the y of the camera's up axis.
  vHeight = aPos.y + corner.y * viewMatrix[1][1];
  gl_Position = projectionMatrix * mv;
}`;

const PUFF_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform float uLight;
uniform float uFloor;
varying vec2 vUv;
varying vec4 vInfo;
varying vec3 vTint;
varying float vUp;
varying float vDepth;
varying float vHeight;
void main() {
  float r = length(vUv);
  float n = texture2D(uNoise, vUv * 0.42 + vInfo.w).a;
  float body = 1.0 - smoothstep(0.3, 1.0, r + (0.5 - n) * 0.75);
  float a = body * vInfo.y * smoothstep(0.08, 0.3, vDepth);
  // Thins out where it meets the cloth instead of being sliced by it.
  a *= smoothstep(0.0, 0.05, vHeight - uFloor);
  if (a < 0.004) discard;
  // Lit from above by the table lamp, with darker folds.
  vec3 col = vTint * (0.62 + 0.3 * vUp + 0.4 * (n - 0.4)) * uLight;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Camera-facing smoke sprites in one draw call. Callers write slots, then flush(). */
export class PuffCloud {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private pos: THREE.InstancedBufferAttribute;
  private info: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;
  private noise = cloudTexture();

  constructor(readonly max: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    for (const a of [this.pos, this.info, this.tint]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aPos", this.pos);
    g.setAttribute("aInfo", this.info);
    g.setAttribute("aTint", this.tint);
    g.instanceCount = max;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexShader: PUFF_VERT,
        fragmentShader: PUFF_FRAG,
        uniforms: { uNoise: { value: this.noise }, uLight: { value: 1 }, uFloor: { value: TABLE_H - 0.005 } },
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  set(i: number, x: number, y: number, z: number, size: number, alpha: number, rot: number): void {
    this.pos.setXYZ(i, x, y, z);
    this.info.setXYZW(i, size, alpha, rot, i * 0.137);
  }

  setTint(i: number, color: string): void {
    c.set(color);
    this.tint.setXYZ(i, c.r, c.g, c.b);
    this.tint.needsUpdate = true;
  }

  flush(light: number): void {
    this.pos.needsUpdate = true;
    this.info.needsUpdate = true;
    this.mesh.material.uniforms.uLight.value = light;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.noise.dispose();
  }
}

/** Short-lived puffs that drift, grow and fade. */
export class PuffBurst {
  readonly cloud: PuffCloud;
  private state: Float32Array; // x y z vx vy vz age life size alpha rot
  private next = 0;
  private live = 0;

  constructor(max: number) {
    this.cloud = new PuffCloud(max);
    this.state = new Float32Array(max * 11);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number, color: string): void {
    const i = this.next;
    this.next = (i + 1) % this.cloud.max;
    this.state.set([x, y, z, vx, vy, vz, 0, life, size, alpha, Math.random() * 6.28], i * 11);
    this.cloud.setTint(i, color);
    this.live = 1;
  }

  update(dt: number, light: number): void {
    this.cloud.mesh.visible = this.live > 0;
    if (this.live === 0) return;
    this.live = 0;
    const st = this.state;
    for (let i = 0; i < this.cloud.max; i++) {
      const o = i * 11;
      if (st[o + 7] <= 0) continue;
      st[o + 6] += dt;
      const k = st[o + 6] / st[o + 7];
      if (k >= 1) {
        st[o + 7] = 0;
        this.cloud.set(i, 0, -9, 0, 0, 0, 0);
        continue;
      }
      this.live++;
      const slow = Math.exp(-3 * dt);
      for (let a = 0; a < 3; a++) {
        st[o + 3 + a] *= slow;
        st[o + a] += st[o + 3 + a] * dt;
      }
      this.cloud.set(i, st[o], st[o + 1], st[o + 2], st[o + 8] * (0.5 + 1.1 * (1 - (1 - k) ** 2)), st[o + 9] * (1 - k) ** 1.4, st[o + 10] + k * 0.8);
    }
    this.cloud.flush(light);
  }
}
