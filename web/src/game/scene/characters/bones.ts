// Bone helpers for posing on top of the walk and idle clips. All directions and points are in
// world space.

import * as THREE from "three";

const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const dir = new THREE.Vector3();
const perp = new THREE.Vector3();
const want = new THREE.Vector3();
const goal = new THREE.Vector3();
const from = new THREE.Vector3();
const m1 = new THREE.Matrix4();
const x = new THREE.Vector3();
const y = new THREE.Vector3();
const z = new THREE.Vector3();

/** Turns a bone (and everything below it) by a world-space rotation. */
export function turn(bone: THREE.Object3D, q: THREE.Quaternion): void {
  bone.getWorldQuaternion(q1);
  bone.parent!.getWorldQuaternion(q2).invert();
  bone.quaternion.copy(q2).multiply(q).multiply(q1);
  bone.updateWorldMatrix(false, true);
}

/** Sets a bone's world rotation. */
export function face(bone: THREE.Object3D, world: THREE.Quaternion): void {
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(q2).invert().multiply(world));
  bone.updateWorldMatrix(false, true);
}

/** Moves a bone to a world position. */
export function place(bone: THREE.Object3D, world: THREE.Vector3): void {
  bone.position.copy(bone.parent!.worldToLocal(goal.copy(world)));
  bone.updateWorldMatrix(false, true);
}

const swing = new THREE.Quaternion();

/**
 * Two-bone reach: bends `upper` and `lower` so `end` lands on `target` (or as close as the limb
 * allows), with the joint pointing towards `pole`. `w` blends from the current pose.
 */
export function reach(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, w: number): void {
  if (w < 0.001) return;
  a.setFromMatrixPosition(upper.matrixWorld);
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(end.matrixWorld);
  const la = a.distanceTo(b);
  const lb = b.distanceTo(c);
  goal.lerpVectors(c, target, w);
  dir.subVectors(goal, a);
  const d = THREE.MathUtils.clamp(dir.length(), Math.abs(la - lb) + 1e-3, (la + lb) * 0.998);
  dir.normalize();
  // Which way the joint points now, eased towards the pole.
  perp.subVectors(b, a).addScaledVector(dir, -dir.dot(want.subVectors(b, a)));
  if (perp.lengthSq() > 1e-8) perp.normalize();
  perp.lerp(want.copy(pole).normalize(), w);
  perp.addScaledVector(dir, -dir.dot(perp)).normalize();
  const cos = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
  want.copy(dir).multiplyScalar(cos * la).addScaledVector(perp, Math.sqrt(1 - cos * cos) * la);
  goal.copy(a).addScaledVector(dir, d);

  turn(upper, swing.setFromUnitVectors(from.subVectors(b, a).normalize(), want.normalize()));
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(end.matrixWorld);
  turn(lower, swing.setFromUnitVectors(from.subVectors(c, b).normalize(), want.subVectors(goal, b).normalize()));
}

function basis(along: THREE.Vector3, side: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  y.copy(along).normalize();
  x.copy(side).addScaledVector(y, -y.dot(side)).normalize();
  z.crossVectors(x, y);
  return out.setFromRotationMatrix(m1.makeBasis(x, y, z));
}

const now = new THREE.Quaternion();
const then = new THREE.Quaternion();
const world = new THREE.Quaternion();
const p1 = new THREE.Vector3();
const p2 = new THREE.Vector3();

/**
 * Points the fingers along `along`, with the index-finger side of the hand towards `side`.
 * The forearm takes most of the twist, as real ones do, so the wrist doesn't pinch.
 */
export function aimHand(lower: THREE.Object3D, wrist: THREE.Object3D, middle: THREE.Object3D, index: THREE.Object3D, pinky: THREE.Object3D, along: THREE.Vector3, side: THREE.Vector3, w: number): void {
  if (w < 0.001) return;
  p1.setFromMatrixPosition(middle.matrixWorld).sub(p2.setFromMatrixPosition(wrist.matrixWorld));
  from.setFromMatrixPosition(index.matrixWorld).sub(p2.setFromMatrixPosition(pinky.matrixWorld));
  basis(p1, from, now).invert();
  basis(along, side, then).multiply(now);
  wrist.getWorldQuaternion(world);
  // Twist part of the turn, around the forearm.
  p1.setFromMatrixPosition(wrist.matrixWorld).sub(p2.setFromMatrixPosition(lower.matrixWorld)).normalize();
  let twist = 2 * Math.atan2(then.x * p1.x + then.y * p1.y + then.z * p1.z, then.w);
  if (twist > Math.PI) twist -= Math.PI * 2;
  if (twist < -Math.PI) twist += Math.PI * 2;
  then.multiply(world);
  turn(lower, swing.setFromAxisAngle(p1, twist * 0.7 * w));
  face(wrist, world.slerp(then, w));
}
