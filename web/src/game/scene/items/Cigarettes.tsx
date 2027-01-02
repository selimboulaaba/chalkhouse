"use client";

// A cigarette: out of the pocket, between the lips, lit, and flicked away. Each player's has its
// own lighter and smoke. The moves are in core/gestures.ts, how long it lasts in core/emotes.ts.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { usePeople } from "../usePeople";
import { BURNS, DRAG } from "../../core/emotes";
import { bus } from "../../core/events";
import { rt, type AvatarRuntime } from "../../core/runtime";
import { heardAt } from "../../systems/ear";
import { breathe } from "../../systems/itemSfx";
import { effects } from "./fx";
import { reducedMotion } from "./mood";

/** Meters. It points along +z, filter at the origin. */
const SIZE = { r: 0.0038, filter: 0.021, length: 0.074 };
/** Seconds into "light": out of the pocket, at the lips, let go; the lighter and its flame. */
const LIGHT = { shown: 0.2, near: 0.62, lips: 0.8, lighter: [1.25, 2.9], flame: [1.95, 2.56], catches: 2.15 } as const;
/** Seconds into "discard" when the fingers have it. */
const TAKEN = 0.34;
const WISP_EVERY = 0.32;
/** It shortens to this while it burns. */
const STUB = 0.45;

const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** A bit down and to the side, as it hangs from a lip. */
const HANG = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, -0.22, 0));
/** Held between two fingertips, pointing away from the palm. */
const PINCH = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, -0.5, 0));
const lips = new THREE.Vector3();
const lipsQ = new THREE.Quaternion();
const v = new THREE.Vector3();
const dir = new THREE.Vector3();

const within = (t: number, [a, b]: readonly [number, number]) => t >= a && t < b;

function makeParts() {
  const paper = new THREE.MeshStandardMaterial({ color: "#F4F1EA", roughness: 0.9 });
  const filter = new THREE.MeshStandardMaterial({ color: "#C98F4E", roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: "#C4C8CE", metalness: 1, roughness: 0.25 });
  const body = new THREE.MeshPhysicalMaterial({ color: "#A3231B", roughness: 0.25, clearcoat: 1 });
  const flame = new THREE.MeshBasicMaterial({ color: "#FFC46B", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const core = new THREE.MeshBasicMaterial({ color: "#FFF6DA", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const tube = (r: number, from: number, to: number) => new THREE.CylinderGeometry(r, r, to - from, 10).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2);
  const drop = (r: number, h: number) =>
    new THREE.LatheGeometry([[0, 0], [0.7, 0.1], [1, 0.28], [0.75, 0.52], [0.35, 0.78], [0, 1]].map(([x, y]) => new THREE.Vector2(x * r, y * h)), 12);
  return {
    materials: { paper, filter, steel, body, flame, core },
    geometry: {
      filter: tube(SIZE.r * 1.03, 0, SIZE.filter),
      paper: tube(SIZE.r, 0, 1),
      ember: tube(SIZE.r * 0.98, 0, 0.004),
      case: new THREE.BoxGeometry(0.014, 0.052, 0.024),
      top: new THREE.BoxGeometry(0.013, 0.013, 0.022).translate(0, 0.0325, 0),
      flame: drop(0.0055, 0.03),
      core: drop(0.0028, 0.016),
    },
  };
}

type Parts = ReturnType<typeof makeParts>;

class Smoker {
  readonly group = new THREE.Group();
  private cigarette = new THREE.Group();
  private paper: THREE.Mesh;
  private ember: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private lighter = new THREE.Group();
  private flame = new THREE.Group();
  private wispIn = 0;

  constructor(
    private body: AvatarRuntime,
    { geometry: g, materials: m }: Parts,
  ) {
    this.paper = new THREE.Mesh(g.paper, m.paper);
    this.paper.position.z = SIZE.filter;
    this.ember = new THREE.Mesh(g.ember, new THREE.MeshBasicMaterial({ toneMapped: false }));
    this.cigarette.add(new THREE.Mesh(g.filter, m.filter), this.paper, this.ember);
    this.lighter.add(new THREE.Mesh(g.case, m.body), new THREE.Mesh(g.top, m.steel));
    this.flame.add(new THREE.Mesh(g.flame, m.flame), new THREE.Mesh(g.core, m.core));
    this.group.add(this.cigarette, this.lighter, this.flame);
    for (const o of this.group.children) o.visible = false;
  }

  /** Where the tip is, in the room. */
  private tip(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, this.ember.position.z + 0.004).applyQuaternion(this.cigarette.quaternion).add(this.cigarette.position);
  }

  update(dt: number, time: number): void {
    const { body } = this;
    const mine = body === rt.me;
    const c = body.cigarette;
    const g = body.gesture;
    const seen = body.visible && !body.blocking && body.rigged;
    const lighting = g?.kind === "light" ? g.t : -1;
    this.cigarette.visible = seen && c !== null && (c.lit || lighting >= LIGHT.shown);
    this.lighter.visible = seen && within(lighting, LIGHT.lighter);
    this.flame.visible = seen && within(lighting, LIGHT.flame);

    if (mine) {
      lips.copy(rt.eye.mouth);
      lipsQ.copy(rt.eye.quat).multiply(TURN).multiply(HANG);
    } else {
      lips.copy(body.mouth);
      lipsQ.copy(body.face).multiply(HANG);
    }
    dir.set(0, 0, 1).applyQuaternion(mine ? lipsQ : body.face);

    const { hand } = body;
    if (this.lighter.visible) {
      this.lighter.position.set(0.004, 0.038, 0.012).applyQuaternion(hand.quat).add(hand.pos);
      this.lighter.quaternion.copy(hand.quat);
      // A flame points up however you hold it.
      this.flame.position.set(0, 0.038, 0).applyQuaternion(hand.quat).add(this.lighter.position);
      const flicker = reducedMotion() ? 1 : 1 + Math.sin(time * 31) * 0.08 + Math.sin(time * 47) * 0.06;
      this.flame.scale.set(1, flicker, 1);
    }
    if (!c || !this.cigarette.visible) return;

    // From the fingers to the lips, or back.
    const inHand = lighting >= 0 ? 1 - THREE.MathUtils.smoothstep(lighting, LIGHT.near, LIGHT.lips) : g?.kind === "discard" ? THREE.MathUtils.smoothstep(g.t, TAKEN - 0.04, TAKEN + 0.08) : 0;
    this.cigarette.position.copy(lips);
    this.cigarette.quaternion.copy(lipsQ);
    if (inHand > 0) {
      v.set(-0.004, 0.022, 0.072).applyQuaternion(hand.quat).add(hand.pos);
      this.cigarette.position.lerp(v, inHand);
      this.cigarette.quaternion.slerp(new THREE.Quaternion().copy(hand.quat).multiply(PINCH), inHand);
    }

    const burning = c.lit || lighting >= LIGHT.catches;
    const drag = burning && c.drag >= 0 ? THREE.MathUtils.smoothstep(c.drag, 0, 0.5) * (1 - THREE.MathUtils.smoothstep(c.drag, DRAG.glow - 0.3, DRAG.glow)) : 0;
    const length = (SIZE.length - SIZE.filter) * THREE.MathUtils.lerp(STUB, 1, Math.max(0, c.left) / BURNS);
    this.paper.scale.z = length;
    this.ember.position.z = SIZE.filter + length;
    if (burning) this.ember.material.color.setRGB(1.1 + drag * 2.4, 0.22 + drag * 0.75, 0.06 + drag * 0.16);
    else this.ember.material.color.set("#E4DFD4");
    if (!c.lit) return;

    this.wispIn -= dt;
    if (this.wispIn <= 0) {
      this.wispIn = WISP_EVERY;
      effects()?.wisp(this.tip(v), mine);
    }
  }

  /** Out comes the smoke, but not over the shot you're lining up. */
  exhale(deep: boolean): void {
    const { body } = this;
    if (!this.cigarette.visible) return;
    const mine = body === rt.me;
    const from = mine ? rt.eye.mouth : body.mouth;
    dir.set(0, 0, 1).applyQuaternion(mine ? lipsQ.copy(rt.eye.quat).multiply(TURN).multiply(HANG) : body.face);
    if (!mine || rt.eye.lean <= 0.3) effects()?.exhale(v.copy(from).addScaledVector(dir, 0.03), dir, mine, deep);
    breathe(heardAt(from.x, from.y, from.z));
  }

  /** It leaves the hand, or falls from the lips. */
  drop(flicked: boolean): void {
    const { body } = this;
    if (!body.visible || !body.rigged) return;
    dir.set(Math.sin(body.yaw), 0, Math.cos(body.yaw)).multiplyScalar(flicked ? 2.6 : 0.3);
    dir.y = flicked ? 1.3 : 0;
    effects()?.butt(this.cigarette.position, dir);
  }

  dispose(): void {
    this.ember.material.dispose();
  }
}

export function Cigarettes() {
  const others = usePeople();
  const parts = useMemo(() => makeParts(), []);
  const smokers = useMemo(() => new Map([rt.me, ...others].map((who) => [who, new Smoker(who, parts)])), [others, parts]);
  useEffect(() => {
    const offs = [
      bus.on("cigarette:out", ({ who, flicked }) => smokers.get(who)?.drop(flicked)),
      bus.on("cigarette:exhale", ({ who, deep }) => smokers.get(who)?.exhale(deep)),
    ];
    return () => {
      for (const off of offs) off();
      smokers.forEach((s) => s.dispose());
    };
  }, [smokers]);
  useEffect(
    () => () => {
      for (const m of Object.values(parts.materials)) m.dispose();
      for (const g of Object.values(parts.geometry)) g.dispose();
    },
    [parts],
  );
  useEffect(
    () =>
      bus.on("gesture:beat", ({ who, what }) => {
        if (what !== "cap") return;
        dir.set(0, 1, 0).applyQuaternion(who.hand.quat);
        effects()?.cap(v.copy(who.hand.pos).addScaledVector(dir, 0.155), dir);
      }),
    [],
  );
  // After the characters (Avatar.tsx) have moved their hands.
  useFrame(({ clock }, delta) => {
    for (const s of smokers.values()) s.update(Math.min(delta, 0.05), clock.elapsedTime);
  }, -5);
  return (
    <>
      {[...smokers].map(([who, s]) => (
        <primitive key={who.slot} object={s.group} />
      ))}
    </>
  );
}
