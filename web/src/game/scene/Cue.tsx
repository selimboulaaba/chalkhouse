"use client";
/* eslint-disable react-hooks/immutability -- the render loop mutates shared cue materials and refs by design. */

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { GESTURES, isEmote } from "../core/gestures";
import { AIM, SHOT } from "../core/constants";
import { shotOf } from "../core/sides";
import type { TableSpec } from "../core/tables";
import { bus } from "../core/events";
import { CARRY_GRIP, rt, type AvatarRuntime } from "../core/runtime";
import { useGame } from "../core/store";
import { DETAIL_RANGE } from "./detail";
import { eyeFrame, makeFrame, toDir, toPoint } from "./characters/frame";
import { cueLook } from "./cueLooks";
import { cursed } from "./items/mood";

const CUE_LEN = 1.47;
/** Butt raised over the rail (radians): at least this much, more when the ball is close to it. */
const ELEVATION = { min: 0.07, max: 0.42 };
/** Height the middle of the cue needs to pass over the wood, above the center of the ball. */
const railClearance = (t: TableSpec) => t.railTop + 0.022 - t.ballR;

/** How steep the cue has to be to clear the rail behind a ball at (x, z), shooting along `a`. */
function elevation(t: TableSpec, x: number, z: number, a: number): number {
  const bx = -Math.cos(a);
  const bz = -Math.sin(a);
  const dx = Math.abs(bx) < 1e-4 ? Infinity : (Math.sign(bx) * (t.hx + t.cushionWidth) - x) / bx;
  const dz = Math.abs(bz) < 1e-4 ? Infinity : (Math.sign(bz) * (t.hz + t.cushionWidth) - z) / bz;
  return THREE.MathUtils.clamp(Math.atan2(railClearance(t), Math.max(0.05, Math.min(dx, dz))), ELEVATION.min, ELEVATION.max);
}
/** Carried in the left hand while walking: where the hand is, and where the tip points (right, up, forward of the eyes). */
const CARRY = { grip: [-0.29, -0.34, 0.38], up: [-0.02, 0.95, 0.3] } as const;
/** Other players keep it closer: nobody films them from the inside. */
const CARRY_OTHER = { grip: [-0.3, -0.42, 0.2], up: [-0.04, 0.97, 0.16] } as const;
/** Crouching: held further down the shaft, and the butt stays this far off the floor. */
const LOW = { grip: 1.08, floor: 0.04 };
/** Chalking: the hand slides up the shaft and the tip comes down in front of the chest, where both arms still bend. */
const CHALKING = { grip: [-0.1, -0.483, 0.152], up: [0.38, 0.87, 0.33], hold: 0.42 } as const;
/** Seconds to bring tip and chalk together, to put a full coat on, and for one turn of the chalk. */
const CHALK_TIME = { reach: 0.35, coat: 1, turn: 0.28 };
/** Seconds to put the cue on the back, and to take it in hand again. "lift" in gestures.ts waits for it. */
const SLING_TIME = { up: 0.5, down: 0.55 };
const CHALK_TWIST = 0.35;
const TIP_WORN = new THREE.Color("#34465E");
const TIP_CHALKED = new THREE.Color("#7DB8F2");
/** Seconds to bring the cue down to the ball, or back up. */
const SWING_TIME = 0.55;
/** After the camera, before the bodies: the hands go where the cue is. */
const ORDER = -25;
/** After the characters (Avatar.tsx), which seat the carried cue in the hand, and before HandItems. */
const DRAW_ORDER = -8;

const frame = makeFrame();
const tip = new THREE.Vector3();
const dir = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const near = new THREE.Vector3();

/** Upright in the left hand. Hangs lower with a longer stride. */
function carried(body: AvatarRuntime, time: number): void {
  eyeFrame(body, frame, true);
  const c = body === rt.me ? CARRY : CARRY_OTHER;
  const k = THREE.MathUtils.smootherstep(body.cue.reach, 0, 1);
  body.cue.grip = THREE.MathUtils.lerp(THREE.MathUtils.lerp(CARRY_GRIP, LOW.grip, body.crouch), CHALKING.hold, k);
  toDir(frame, c.up, dir).normalize().lerp(toDir(frame, CHALKING.up, near).normalize(), k).normalize();
  toPoint(frame, c.grip, tip).lerp(toPoint(frame, CHALKING.grip, near), k);
  if (body.speed > 0.2) tip.y += Math.sin(time * 7.5) * 0.008 * Math.min(1, body.speed / 2);
  if (body.crouch > 0) {
    // Tilted as far as the floor asks for.
    const steepest = Math.max(0, tip.y - LOW.floor) / (CUE_LEN - body.cue.grip);
    const flat = Math.hypot(dir.x, dir.z);
    if (dir.y > steepest && flat > 1e-4) {
      const s = Math.sqrt(1 - steepest * steepest) / flat;
      dir.set(dir.x * s, steepest, dir.z * s);
    }
  }
  tip.addScaledVector(dir, body.cue.grip);
  dir.negate();
}

/** Brings the tip to the chalk and back, and puts the chalk on. */
function chalkUp(body: AvatarRuntime, delta: number): void {
  const c = body.cue;
  const g = body.gesture?.kind === "chalk" ? body.gesture : null;
  const on = g !== null && g.t < GESTURES.chalk.release;
  c.reach = THREE.MathUtils.clamp(c.reach + ((on ? 1 : -1) * delta) / CHALK_TIME.reach, 0, 1);
  const rubbing = on && c.reach === 1;
  c.twist = rubbing ? Math.sin(((g.t - CHALK_TIME.reach) / CHALK_TIME.turn) * Math.PI) * CHALK_TWIST : c.twist * Math.exp(-12 * delta);
  if (!rubbing) return;
  c.chalk = Math.min(1, c.chalk + delta / CHALK_TIME.coat);
  const turn = (t: number) => Math.floor((t - CHALK_TIME.reach) / CHALK_TIME.turn);
  if (turn(g.t) !== turn(g.t - delta)) bus.emit("cue:chalk", { x: c.tip.x, y: c.tip.y, z: c.tip.z });
}

/** Builds a cue along +x from the tip (x = 0) to the butt. */
function cueParts() {
  const lathe = (pts: [number, number][]) =>
    new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      24,
    ).rotateZ(-Math.PI / 2);
  return {
    tip: lathe([[0, 0], [0.0062, 0.0005], [0.0064, 0.008], [0, 0.008]]),
    ferrule: lathe([[0.0064, 0.008], [0.0065, 0.03], [0, 0.03]]),
    shaft: lathe([[0.0065, 0.03], [0.0068, 0.2], [0.0095, 0.7], [0.0105, 0.74], [0, 0.74]]),
    joint: lathe([[0.0105, 0.74], [0.0108, 0.755], [0, 0.755]]),
    forearm: lathe([[0.0108, 0.755], [0.0125, 1.0], [0, 1.0]]),
    wrap: lathe([[0.0127, 1.0], [0.0136, 1.3], [0, 1.3]]),
    butt: lathe([[0.0136, 1.3], [0.0148, 1.45], [0.0135, CUE_LEN], [0, CUE_LEN]]),
  };
}

/** Outline of the bare cue under the butter: [distance from the tip, radius]. */
const PROFILE = [[0.12, 0.0067], [0.2, 0.0068], [0.7, 0.0095], [0.755, 0.0108], [1, 0.0125], [1.3, 0.0136], [CUE_LEN, 0.0148]];

function cueRadius(x: number): number {
  let i = 1;
  while (i < PROFILE.length - 1 && PROFILE[i][0] < x) i++;
  const [[x0, r0], [x1, r1]] = [PROFILE[i - 1], PROFILE[i]];
  return THREE.MathUtils.mapLinear(x, x0, x1, r0, r1);
}

/** A sagging coat of butter from near the tip to the butt, with drips hanging below. */
function butterGeometry(): THREE.BufferGeometry {
  const rows = 140;
  const seg = 20;
  const pts = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows;
    const ends = Math.min(1, t * 14, (1 - t) * 14) ** 0.5;
    const x = 0.14 + t * 1.28;
    return new THREE.Vector2((cueRadius(x) * 1.12 + 0.0008) * ends, x);
  });
  const g = new THREE.LatheGeometry(pts, seg).rotateZ(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const lumps = 1.2 + 0.12 * Math.sin(x * 61 + z * 300) + 0.08 * Math.sin(x * 143 - y * 260); // never thinner than the cue
    // Drips on the underside, at uneven spacing.
    const drip = Math.max(0, Math.sin(x * 38 + Math.sin(x * 17) * 2)) ** 10 * 0.017 * THREE.MathUtils.smoothstep(x, 0.2, 0.75);
    p.setXYZ(i, x, y * lumps - (y < 0 ? drip : 0), z * lumps * (y < 0 ? 1 - drip * 30 : 1));
  }
  g.computeVertexNormals();
  return g;
}

/** Every cue has the same shape. */
let shared: { parts: ReturnType<typeof cueParts>; butter: THREE.BufferGeometry } | null = null;

/** One player's cue: in their left hand while they walk, on the ball when it's their shot. */
export function Cue({ body, cue: cueId = "walnut" }: { body: AvatarRuntime; cue?: string }) {
  const group = useRef<THREE.Group>(null);
  const { parts, butter } = (shared ??= { parts: cueParts(), butter: butterGeometry() });
  const mats = useMemo(() => {
    return {
      tip: new THREE.MeshStandardMaterial({ color: "#2F6DB5", roughness: 0.9 }),
      ferrule: new THREE.MeshStandardMaterial({ color: "#F1ECE0", roughness: 0.35 }),
      shaft: new THREE.MeshPhysicalMaterial({ color: "#E3C99B", roughness: 0.35, clearcoat: 0.6 }),
      joint: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.3 }),
      wrap: new THREE.MeshStandardMaterial({ color: "#1A1A1C", roughness: 0.85 }),
      butter: new THREE.MeshPhysicalMaterial({ color: "#F7C93B", roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, emissive: "#7A5200", emissiveIntensity: 0.3, transparent: true, opacity: 0 }),
    };
  }, []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const coat = useRef<THREE.Mesh>(null);
  const small = useRef<THREE.Group>(null);
  const swing = useRef(0);
  const lastGap = useRef(0.012);
  const aimTip = useRef(new THREE.Vector3());
  const aimDir = useRef(new THREE.Vector3(1, 0, 0));

  useFrame(({ clock }, rawDelta) => {
    const g = group.current;
    if (!g) return;
    const delta = Math.min(rawDelta, 0.05);
    const mine = body === rt.me;
    const { control } = useGame.getState();
    const shot = shotOf(body);
    const ball = shot?.game?.balls[0];

    const c = body.cue;
    c.shown = body.visible;
    // Both hands needed: the cue goes on the back until they're free again.
    const needed = body.both || body.gesture?.kind === "lift" || body.gesture?.kind === "heave" || body.gesture?.kind === "clap";
    c.sling = THREE.MathUtils.clamp(c.sling + (needed ? delta / SLING_TIME.up : -delta / SLING_TIME.down), 0, 1);
    const shooting = !!shot?.cue.visible && !!ball?.on_table && (!mine || control === "aim" || control === "shooting");
    // Seen from here they are on their shot already.
    if (shooting && (body.gesture?.kind === "chalk" || isEmote(body.gesture?.kind))) body.gesture = null;
    chalkUp(body, delta);
    mats.tip.color.lerpColors(TIP_WORN, TIP_CHALKED, c.chalk);
    const step = delta / SWING_TIME;
    swing.current = THREE.MathUtils.clamp(swing.current + (shooting ? step : -step), 0, 1);
    c.aim = THREE.MathUtils.smootherstep(swing.current, 0, 1);

    // Gap between tip and ball: pull-back, or the quick forward stroke when striking.
    if (shot) {
      const { cue, spec } = shot;
      let gap = 0.012 + cue.pull * AIM.maxPullback;
      if (cue.strike >= 0) {
        cue.strike += delta;
        // Accelerates into the ball, then the arm brakes past it.
        const k = Math.min(cue.strike / SHOT.strikeTime, 1);
        const through = 1 - Math.exp(-Math.max(0, cue.strike - SHOT.strikeTime) * 16);
        gap = gap * (1 - k * k) - spec.ballR * 0.5 * k * k - (0.05 + cue.pull * 0.09) * through;
        if (cue.strike > SHOT.strikeTime + SHOT.followThrough) {
          cue.strike = -1;
          cue.pull = 0;
          cue.visible = false;
        }
      }
      lastGap.current = gap;
    }
    if (shooting && shot && ball) {
      const { spec } = shot;
      // The ball has left by the time the follow-through gets there, so its old spot will do.
      const a = shot.cue.angle;
      const back = spec.ballR + lastGap.current;
      const lift = elevation(spec, ball.pos.x, ball.pos.z, a);
      const level = Math.cos(lift);
      aimDir.current.set(-Math.cos(a) * level, Math.sin(lift), -Math.sin(a) * level);
      aimTip.current.set(ball.pos.x, spec.height + spec.ballR, shot.z + ball.pos.z).addScaledVector(aimDir.current, back);
      if (mine) {
        rt.cue.lift = lift;
        // Hit the ball where the spin says.
        const { spinX, spinY } = useGame.getState();
        const off = cursed("butter", body) ? 0 : spec.ballR * 0.5;
        aimTip.current.x -= Math.sin(a) * spinX * off;
        aimTip.current.z += Math.cos(a) * spinX * off;
        aimTip.current.y += Math.max(-0.4, spinY) * off;
      }
    }
    carried(body, clock.elapsedTime);
    c.tip.lerpVectors(tip, aimTip.current, c.aim);
    c.dir.lerpVectors(dir, aimDir.current, c.aim).normalize();

    g.visible = c.shown && !body.blocking;
    if (!c.shown) return;
    const greasy = cursed("butter", body);
    mats.butter.opacity += ((greasy ? 0.9 : 0) - mats.butter.opacity) * (1 - Math.exp(-6 * delta));
    if (coat.current) coat.current.visible = mats.butter.opacity > 0.02;
  }, ORDER);

  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const near = body === rt.me || camera.position.distanceTo(body.cue.tip) < DETAIL_RANGE;
    if (small.current && small.current.visible !== near) {
      small.current.visible = near;
      // The thick parts, which are the ones that cast a shadow.
      for (const o of g.children) if (o instanceof THREE.Mesh && o !== coat.current) o.castShadow = near;
    }
    // Local +x points from tip to butt.
    g.position.copy(body.cue.tip);
    g.quaternion.setFromUnitVectors(X, body.cue.dir);
  }, DRAW_ORDER);

  const look = cueLook(cueId);
  return (
    <group ref={group} visible={false} dispose={null}>
      <group ref={small}>
        <mesh geometry={parts.tip} material={mats.tip} />
        <mesh geometry={parts.ferrule} material={mats.ferrule} />
        <mesh geometry={parts.joint} material={look.joint ?? mats.joint} />
      </group>
      <mesh geometry={parts.shaft} material={look.shaft ?? mats.shaft} castShadow />
      <mesh geometry={parts.forearm} material={look.butt} castShadow />
      <mesh geometry={parts.wrap} material={look.wrap ?? mats.wrap} castShadow />
      <mesh geometry={parts.butt} material={look.butt} castShadow />
      <mesh ref={coat} geometry={butter} material={mats.butter} visible={false} />
    </group>
  );
}
