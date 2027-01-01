// One view per hazard on the cloth. Built from plain three.js objects so Hazards.tsx can pool
// them without React; the disc is unit sized and scaled to the exact radius the physics uses.

import { useGame } from "../../core/store";
import * as THREE from "three";
import type { Hazard } from "../../core/pool";
import { rt } from "../../core/runtime";
import { puddleTextures, type PuddleKind } from "./hazardTextures";

export type HazardKind = PuddleKind | "magnet";
export const isHazardKind = (k: string): k is HazardKind => k === "spit" || k === "gum" || k === "beer" || k === "soap" || k === "magnet";

/** Radius the pockets cut out of a puddle (corner, side), so nothing floats over a hole. */
const HOLE = { corner: 0.068, side: 0.064 };
const holes = { value: Array.from({ length: 6 }, () => new THREE.Vector3(99, 99, 0)) };

export function syncHoles(): void {
  const pockets = rt.engine?.table(useGame.getState().rules).pockets;
  if (!pockets) return;
  pockets.forEach((p, i) => holes.value[i]?.set(p.center.x, p.center.z, p.center.x === 0 ? HOLE.side : HOLE.corner));
}

const HOLE_PARS = /* glsl */ `
uniform vec3 uHoles[6];
varying vec2 vCloth;`;
const HOLE_CUT = /* glsl */ `
for (int i = 0; i < 6; i++) if (distance(vCloth, uHoles[i].xy) < uHoles[i].z) discard;`;

/** Cuts the pockets out of a lit material. */
function cutHoles(m: THREE.Material): void {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHoles = holes;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCloth;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCloth = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>${HOLE_PARS}`).replace("#include <clipping_planes_fragment>", HOLE_CUT);
  };
  m.customProgramCacheKey = () => "cloth-holes";
}

const FIELD_VERT = /* glsl */ `
varying vec2 vUv2;
varying vec2 vCloth;
void main() {
  vUv2 = position.xz;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vCloth = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Field lines crawl toward the center, where a horseshoe shows faintly through the cloth.
const FIELD_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv2;
${HOLE_PARS}
float band(float d, float w) { return 1.0 - smoothstep(w * 0.4, w, abs(d)); }
void main() {
  ${HOLE_CUT}
  float r = length(vUv2);
  if (r > 1.0) discard;
  float a = atan(vUv2.y, vUv2.x);
  float pulse = fract(r * 3.0 + uTime * 0.55);
  float rings = smoothstep(0.62, 0.95, pulse) * (1.0 - smoothstep(0.95, 1.0, pulse)) * smoothstep(0.2, 0.5, r) * (1.0 - r * 0.45);
  float edge = band(r - 0.975, 0.03);
  float dashes = band(r - 0.975, 0.03) * step(0.35, fract(a * 3.8197 - uTime * 0.12));
  vec2 p = vUv2 * 4.6;
  float arch = p.y > 0.0 ? band(length(p) - 0.72, 0.26) : 0.0;
  float legs = p.y <= 0.0 && p.y > -0.75 ? band(abs(p.x) - 0.72, 0.26) : 0.0;
  float tip = step(p.y, -0.42) * legs;
  float shoe = max(arch, legs);
  vec3 red = vec3(0.75, 0.05, 0.03);
  vec3 blue = vec3(0.02, 0.05, 0.3);
  float field = rings * 0.6 + edge * 0.25 + dashes * 0.6 + 0.12;
  vec3 col = mix(blue, red, smoothstep(0.8, 0.3, r));
  col = mix(col, mix(red * 0.8, vec3(0.7), tip), shoe);
  gl_FragColor = vec4(col, max(field, shoe * 0.75) * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function flatDisc(): THREE.BufferGeometry {
  return new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2);
}

/** Flattened wad of gum with a thumb dent, as wide as its radius and a few millimeters high. */
function gumBlob(): THREE.BufferGeometry {
  const rings = 10;
  const seg = 40;
  const g = new THREE.CircleGeometry(1, seg);
  const pos: number[] = [0, 1, 0];
  const index: number[] = [];
  for (let r = 1; r <= rings; r++)
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const k = r / rings;
      const edge = 0.86 + 0.06 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5 + 2);
      const h = Math.sqrt(1 - k * k) * (0.85 + 0.2 * Math.sin(a * 2 + k * 5)) - 0.45 * Math.exp(-((k - 0.35) ** 2) * 18) * Math.max(0, Math.cos(a - 0.8));
      pos.push(Math.cos(a) * k * edge, h, Math.sin(a) * k * edge);
      const i = 1 + (r - 1) * seg + s;
      const n = 1 + (r - 1) * seg + ((s + 1) % seg);
      if (r === 1) index.push(0, n, i);
      else index.push(i, i - seg, n - seg, i, n - seg, n);
    }
  g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(index);
  out.computeVertexNormals();
  return out;
}

const geos: { disc?: THREE.BufferGeometry; blob?: THREE.BufferGeometry; bubble?: THREE.BufferGeometry } = {};
let squashed: THREE.Material | null = null;
const SUDS = 14;
const mm = new THREE.Matrix4();

const GUM_H = 0.0045;

export class HazardView {
  readonly group = new THREE.Group();
  private disc: THREE.Mesh;
  private field: THREE.ShaderMaterial | null = null;
  private lit: THREE.MeshPhysicalMaterial | null = null;
  private blob: THREE.Mesh | null = null;
  private suds: THREE.InstancedMesh | null = null;

  constructor(
    readonly kind: HazardKind,
    fancy: boolean,
  ) {
    const disc = (geos.disc ??= flatDisc());
    if (kind === "magnet") {
      this.field = new THREE.ShaderMaterial({
        vertexShader: FIELD_VERT,
        fragmentShader: FIELD_FRAG,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uHoles: holes },
        transparent: true,
        depthWrite: false,
      });
      this.disc = new THREE.Mesh(disc, this.field);
    } else {
      const { map, normal } = puddleTextures(kind);
      this.lit = new THREE.MeshPhysicalMaterial({
        map,
        normalMap: fancy ? normal : null,
        roughness: kind === "gum" ? 0.5 : 0.1,
        clearcoat: kind === "gum" ? 0 : 1,
        clearcoatRoughness: 0.05,
        transparent: true,
        depthWrite: false,
      });
      cutHoles(this.lit);
      this.disc = new THREE.Mesh(disc, this.lit);
      this.disc.receiveShadow = true;
    }
    // Under the aim guide (renderOrder 2) and always below the balls.
    this.disc.renderOrder = 1;
    this.group.add(this.disc);
    if (kind === "gum") {
      this.blob = new THREE.Mesh((geos.blob ??= gumBlob()), (squashed ??= new THREE.MeshPhysicalMaterial({ color: "#B8295F", roughness: 0.32, clearcoat: 0.6 })));
      this.blob.receiveShadow = true;
      this.group.add(this.blob);
    }
    if (kind === "soap" && fancy) {
      const mat = new THREE.MeshPhysicalMaterial({ color: "#E8FFFA", roughness: 0.02, clearcoat: 1, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 2.2 });
      this.suds = new THREE.InstancedMesh((geos.bubble ??= new THREE.SphereGeometry(1, 14, 10)), mat, SUDS);
      this.suds.frustumCulled = false;
      this.suds.renderOrder = 3;
      this.group.add(this.suds);
    }
  }

  /** `grow` 0..1.1 = splat scale, `fade` 0..1 = opacity. */
  update(h: Hazard, layer: number, angle: number, grow: number, fade: number, time: number, y: number): void {
    this.group.position.set(h.pos.x, y + layer * 0.00012, h.pos.z);
    const r = h.r * grow;
    this.disc.scale.set(r, 1, r * (this.kind === "magnet" ? 1 : h.swirl < 0 ? -1 : 1));
    this.disc.rotation.y = this.kind === "magnet" ? 0 : angle;
    if (this.field) {
      this.field.uniforms.uTime.value = time;
      this.field.uniforms.uOpacity.value = fade;
    }
    if (this.lit) this.lit.opacity = fade;
    if (this.blob) {
      this.blob.scale.set(r, GUM_H * (0.35 + 0.65 * fade), r);
      this.blob.rotation.y = angle;
      this.blob.visible = fade > 0.02;
    }
    if (this.suds) {
      // Little bubbles swell on the slick and pop, each on its own clock.
      for (let i = 0; i < SUDS; i++) {
        const t = (time * (0.16 + (i % 5) * 0.035) + i * 0.381) % 1;
        const a = i * 2.39996 + angle;
        const d = h.r * 0.86 * Math.sqrt((i + 0.6) / SUDS) * grow;
        const size = (0.004 + (i % 4) * 0.0022) * Math.min(1, t * 2.4) * (t > 0.96 ? 0 : 1) * fade;
        const rise = Math.max(0, t - 0.45) * 0.05 * (i % 3 === 0 ? 1 : 0);
        mm.makeScale(size, size, size).setPosition(Math.cos(a) * d, size * 0.7 + rise, Math.sin(a) * d);
        this.suds.setMatrixAt(i, mm);
      }
      this.suds.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.lit?.dispose();
    this.field?.dispose();
    if (this.suds) {
      (this.suds.material as THREE.Material).dispose();
      this.suds.dispose();
    }
  }
}
