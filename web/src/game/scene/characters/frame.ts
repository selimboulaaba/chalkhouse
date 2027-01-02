// The axes that hands and items are placed in: right, up and forward from someone's eyes.
// Yours follow where you look, so what you hold stays in view; other players' follow their body.

import * as THREE from "three";
import { CROUCH } from "../../core/crouch";
import type { V3 } from "../../core/gestures";
import { rt, type AvatarRuntime } from "../../core/runtime";

export type Frame = { eye: THREE.Vector3; r: THREE.Vector3; u: THREE.Vector3; f: THREE.Vector3 };

export const makeFrame = (): Frame => ({ eye: new THREE.Vector3(), r: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3() });

/** Arms follow the head only part of the way up and down. */
const PITCH = { follow: 0.8, up: -0.75, down: 0.7 };
/** Other people hold things a little lower: nobody carries a beer at eye level. */
const OTHER_EYE = 1.52;

export function eyeFrame(body: AvatarRuntime, out: Frame, level = false): Frame {
  let yaw: number;
  let pitch = 0;
  if (body === rt.me) {
    yaw = rt.eye.yaw;
    if (!level) pitch = THREE.MathUtils.clamp(rt.eye.pitch * PITCH.follow, PITCH.up, PITCH.down);
    out.eye.copy(rt.eye.pos);
  } else {
    yaw = body.yaw;
    const ahead = 0.08 + body.crouch * CROUCH.head.forward;
    out.eye.set(body.pos.x + Math.sin(yaw) * ahead, OTHER_EYE - body.crouch * CROUCH.head.down, body.pos.z + Math.cos(yaw) * ahead);
  }
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  out.r.set(-c, 0, s);
  out.f.set(s * cp, -sp, c * cp);
  out.u.set(s * sp, cp, c * sp);
  return out;
}

/** `mirror` swaps left and right. */
export function toDir(fr: Frame, d: V3, out: THREE.Vector3, mirror = false): THREE.Vector3 {
  return out.set(0, 0, 0).addScaledVector(fr.r, mirror ? -d[0] : d[0]).addScaledVector(fr.u, d[1]).addScaledVector(fr.f, d[2]);
}

export function toPoint(fr: Frame, p: V3, out: THREE.Vector3, mirror = false): THREE.Vector3 {
  return toDir(fr, p, out, mirror).add(fr.eye);
}
