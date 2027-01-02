"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { SabotageId } from "@/lib/economy";
import { useSettings } from "@/lib/settings";
import { ITEM } from "../../core/constants";
import { HX, HZ, RAIL_Y, TABLE_H, TABLE_OUT_X, TABLE_OUT_Z, TABLE_Z } from "../../core/tables";
import { rt, type Projectile } from "../../core/runtime";
import { useGame } from "../../core/store";
import { handModel, type ItemModelKind } from "./ItemModel";
import { returnItem, takeItem } from "./itemPool";

type Flying = { id: number; kind: ItemModelKind; obj: THREE.Group; seen: boolean };

const here = new THREE.Vector3();
const ahead = new THREE.Vector3();
const axis = new THREE.Vector3();
const spin = new THREE.Quaternion();
const twirl = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Liquids: the container stays in the hand. */
const LIQUID: Partial<Record<SabotageId, ItemModelKind>> = { spit: "spit", beer: "beerSplash", soap: "soapSquirt" };
/** Turns on the way, end over end. */
const TURNS: Partial<Record<SabotageId, number>> = { tv: 0.9, gum: 1, magnet: 1.5, towel: 1.2 };

/** Point on the arc at `t`: the straight line plus a parabola. */
function arc(p: Projectile, t: number, out: THREE.Vector3): THREE.Vector3 {
  out.lerpVectors(p.from, p.to, t);
  out.y += (ITEM.arcs[p.item] ?? ITEM.arc) * 4 * t * (1 - t);
  return out;
}

class ProjectileLayer {
  readonly group = new THREE.Group();
  private flying: Flying[] = [];

  constructor(private shadows: boolean) {}

  update(): void {
    if (rt.projectiles.length === 0 && this.flying.length === 0) return;
    for (const f of this.flying) f.seen = false;
    for (const p of rt.projectiles) {
      let f = this.flying.find((x) => x.id === p.id);
      if (!f) {
        const kind = LIQUID[p.item] ?? handModel(p.item);
        if (!kind) continue;
        f = { id: p.id, kind, obj: takeItem(kind, this.shadows), seen: true };
        this.flying.push(f);
        this.group.add(f.obj);
      }
      f.seen = true;
      const t = THREE.MathUtils.clamp(p.t, 0, 1);
      f.obj.position.copy(arc(p, t, here));
      if (LIQUID[p.item]) {
        // Keeps its tail behind it, and spreads out as it goes.
        if (t < 0.99) f.obj.lookAt(arc(p, t + 0.01, ahead));
        f.obj.scale.setScalar(p.item === "spit" ? Math.min(0.75, 0.3 + t * 0.6) : Math.min(1.25, 0.35 + t * 2.4));
      } else {
        // Tumbles forward from however it sat in the hand.
        axis.set(p.to.z - p.from.z, 0, p.from.x - p.to.x).normalize();
        spin.setFromAxisAngle(axis, t * (TURNS[p.item] ?? 2) * Math.PI * 2);
        f.obj.quaternion.copy(p.rot).premultiply(spin);
        if (p.item === "towel") f.obj.quaternion.premultiply(twirl.setFromAxisAngle(UP, t * 7));
        f.obj.scale.setScalar(1);
      }
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      if (f.seen) continue;
      returnItem(f.kind, f.obj);
      this.flying.splice(i, 1);
    }
  }

  dispose(): void {
    for (const f of this.flying) returnItem(f.kind, f.obj);
    this.flying.length = 0;
  }
}

// ---------------------------------------------------------------- reticle

/** What each item covers on the cloth (meters), so you see it before you throw. Mirrors sabotage.rs. */
const REACH: Partial<Record<SabotageId, number>> = { spit: 0.07, gum: 0.035, beer: 0.16, soap: 0.16, magnet: 0.22, smoke: 0.25, chicken: 0.4, tv: 0.85, towel: 0.13 };

const RETICLE_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Line widths are in meters, so a small target isn't drawn with a hair and a big one with a tyre.
const RETICLE_FRAG = /* glsl */ `
uniform float uRadius;
uniform float uTime;
uniform vec3 uColor;
uniform float uBad;
varying vec2 vP;
float line(float d, float w) { return 1.0 - smoothstep(w * 0.55, w, abs(d)); }
void main() {
  vec2 p = vP * (uRadius + 0.03);
  float r = length(p);
  float a = atan(p.y, p.x);
  float rim = line(r - uRadius, 0.006);
  float ticks = line(r - uRadius - 0.013, 0.006) * step(0.62, fract(a * 1.2732 - uTime * 0.35));
  float fill = step(r, uRadius) * (0.1 + 0.07 * smoothstep(0.0, uRadius, r));
  float s = min(0.016, uRadius * 0.45);
  float dot0 = 1.0 - smoothstep(0.004, 0.0062, r);
  float cross0 = max(line(p.x - p.y, 0.005), line(p.x + p.y, 0.005)) * step(r, s * 1.6);
  float mark = mix(dot0, cross0, uBad);
  float ink = max(max(rim, ticks), mark);
  // A dark edge keeps it readable on any cloth, even the gold one.
  float edge = max(line(r - uRadius, 0.013), 1.0 - smoothstep(0.007, 0.012, r)) * 0.6;
  float alpha = max(ink, max(edge, fill));
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(mix(uColor, vec3(0.02, 0.02, 0.03), edge / 0.6 * (1.0 - ink)), alpha);
  #include <colorspace_fragment>
}`;

function makeReticle() {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: RETICLE_VERT,
      fragmentShader: RETICLE_FRAG,
      uniforms: { uRadius: { value: 0.1 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uBad: { value: 0 } },
      transparent: true,
      depthWrite: false,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  mesh.visible = false;
  return mesh;
}

const GOOD = new THREE.Color("#F0C75E");
const BAD = new THREE.Color("#E0533F");

function updateReticle(mesh: ReturnType<typeof makeReticle>, time: number): void {
  const aim = rt.throwAim;
  mesh.visible = aim.active;
  if (!aim.active) return;
  const item = useGame.getState().selectedItem;
  // Off the cloth there is nothing to cover: a small marker is enough.
  const over = Math.abs(aim.x) < HX && Math.abs(aim.z) < HZ;
  const onTable = Math.abs(aim.x) < TABLE_OUT_X && Math.abs(aim.z) < TABLE_OUT_Z;
  const r = aim.valid || over ? ((item && REACH[item]) ?? 0.08) : 0.06;
  mesh.position.set(aim.x, over ? TABLE_H + 0.0022 : onTable ? RAIL_Y + 0.003 : 0.012, TABLE_Z + aim.z);
  mesh.scale.setScalar(r + 0.03);
  const u = mesh.material.uniforms;
  u.uRadius.value = r;
  u.uTime.value = time;
  u.uColor.value.copy(aim.valid ? GOOD : BAD);
  u.uBad.value = aim.valid ? 0 : 1;
}

/** Items in the air, and the target on the cloth while you line up a throw. */
export function Projectiles() {
  const shadows = useSettings((s) => s.shadows !== "off");
  const layer = useMemo(() => new ProjectileLayer(shadows), [shadows]);
  const reticle = useMemo(() => makeReticle(), []);
  useEffect(() => () => layer.dispose(), [layer]);
  useEffect(
    () => () => {
      reticle.geometry.dispose();
      reticle.material.dispose();
    },
    [reticle],
  );
  useFrame((state) => {
    layer.update();
    updateReticle(reticle, state.clock.elapsedTime);
  });
  return (
    <>
      <primitive object={layer.group} name="projectiles" />
      <primitive object={reticle} name="throw-reticle" />
    </>
  );
}
