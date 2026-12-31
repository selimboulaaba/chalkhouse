// Procedural poses layered over the idle, walk and run clips: leaning over a shot with both
// hands on the cue, carrying the cue and other things, and the item moves in core/gestures.ts.

import * as THREE from "three";
import { BALL_R, BALL_Y } from "../../core/constants";
import { between, bodyMotion, GESTURES, HOLD, HOLD_BOTH, type HandKey } from "../../core/gestures";
import { JOINTS, rt, type AvatarRuntime } from "../../core/runtime";
import { useGame } from "../../core/store";
import { mood, sideOf, STARTLE_TIME } from "../items/mood";
import { aimHand, face, place, reach, turn } from "./bones";
import { eyeFrame, makeFrame, toDir, toPoint } from "./frame";

const NAMES = [
  "Root", "Body", "Hips", "Abdomen", "Torso", "Chest", "Neck", "Head", "HatAt",
  "UpperArmL", "LowerArmL", "WristL", "Index2L", "Middle2L", "Pinky2L",
  "UpperArmR", "LowerArmR", "WristR", "Index2R", "Middle2R", "Pinky2R",
  "UpperLegL", "LowerLegL", "LowerLegL_end", "FootL",
  "UpperLegR", "LowerLegR", "LowerLegR_end", "FootR",
] as const;
type BoneName = (typeof NAMES)[number];
type Side = "L" | "R";
export type Bones = Record<BoneName, THREE.Object3D> & { fingers: Record<Side, THREE.Object3D[]>; thumbs: Record<Side, THREE.Object3D[]> };

export function findBones(root: THREE.Object3D): Bones {
  const out = { fingers: { L: [], R: [] }, thumbs: { L: [], R: [] } } as unknown as Bones;
  for (const n of NAMES) {
    const bone = root.getObjectByName(n);
    if (!bone) throw new Error(`Character model has no bone "${n}"`);
    out[n] = bone;
  }
  root.traverse((o) => {
    // Joint 1 of a finger is inside the palm: it doesn't bend.
    const m = /^(?:(Thumb)[23]|(?:Index|Middle|Ring|Pinky)[234])([LR])$/.exec(o.name);
    if (m) out[m[1] ? "thumbs" : "fingers"][m[2] as Side].push(o);
  });
  return out;
}

export type PoseWeights = {
  /** 0..1, leaning over the table. */
  lean: number;
  /** 0..1, right hand out in front holding something. */
  carry: number;
  /** 0..1, both hands in front (the TV). */
  both: number;
  /** 0..1, left hand on the cue. */
  cue: number;
  /** 0..1, the right arm follows the gesture. */
  move: number;
};

/** Eyes and mouth from the hat line, in the head's own axes (up, forward). */
const EYES = { up: -0.085, forward: 0.075 };
const MOUTH = { up: -0.17, forward: 0.1 };
/** Bent over a shot your body sits this far ahead of the eyes, or these short arms would be out of view. */
const LEAN_FORWARD = 0.13;
/** Where the left hand holds the cue while walking, meters from the tip. */
export const CARRY_GRIP = 0.86;

const UP = new THREE.Vector3(0, 1, 0);
const fwd = new THREE.Vector3();
const left = new THREE.Vector3();
const right = new THREE.Vector3();
const v = new THREE.Vector3();
const t = new THREE.Vector3();
const pole = new THREE.Vector3();
const along = new THREE.Vector3();
const side = new THREE.Vector3();
const palm = new THREE.Vector3();
const shot = new THREE.Vector3();
const eyes = new THREE.Vector3();
const point = new THREE.Vector3();
const point2 = new THREE.Vector3();
const n1 = new THREE.Vector3();
const n2 = new THREE.Vector3();
const n3 = new THREE.Vector3();
const q = new THREE.Quaternion();
const headQ = new THREE.Quaternion();
const neckQ = new THREE.Quaternion();
const footL = new THREE.Vector3();
const footR = new THREE.Vector3();
const basis = new THREE.Matrix4();
const FINGER_AXIS = new THREE.Vector3(1, 0, 0);
const frame = makeFrame();

const pitch = (bone: THREE.Object3D, angle: number) => turn(bone, q.setFromAxisAngle(left, angle));
const posOf = (bone: THREE.Object3D, out: THREE.Vector3) => out.setFromMatrixPosition(bone.matrixWorld);

/** `f` forward, `l` to the left and `h` up from the player's feet. */
function local(body: AvatarRuntime, f: number, l: number, h: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(body.pos).addScaledVector(fwd, f).addScaledVector(left, l).setY(h);
}

function leg(b: Bones, s: Side, at: THREE.Vector3, w: number): void {
  const foot = b[`Foot${s}`];
  const end = b[`LowerLeg${s}_end`];
  // The model's feet are separate from its legs: keep the gap between them as it was.
  posOf(foot, v);
  posOf(end, t).sub(v);
  at.setY(v.y).lerpVectors(v, at, w);
  place(foot, at);
  reach(b[`UpperLeg${s}`], b[`LowerLeg${s}`], end, v.copy(at).add(t), pole.copy(fwd).addScaledVector(left, s === "L" ? 0.25 : -0.25), w);
}

/** A point on the head, from the hat line. */
function onHead(b: Bones, at: { up: number; forward: number }, out: THREE.Vector3): THREE.Vector3 {
  b.HatAt.getWorldQuaternion(q);
  return posOf(b.HatAt, out).add(n1.set(0, at.up, at.forward).applyQuaternion(q));
}

/** Eye height of a character in its resting pose. World matrices must be fresh. */
export function eyeHeight(b: Bones): number {
  return onHead(b, EYES, eyes).y;
}

/** Bends over the table: feet planted, hips back and off the line of the shot. */
function leanPose(b: Bones, body: AvatarRuntime, w: number): void {
  b.Head.getWorldQuaternion(headQ);
  b.Neck.getWorldQuaternion(neckQ);
  posOf(b.FootL, footL);
  posOf(b.FootR, footR);

  // The cue passes beside the right hip.
  posOf(b.Body, v).addScaledVector(fwd, -0.2 * w).addScaledVector(left, 0.17 * w);
  v.y -= 0.07 * w;
  place(b.Body, v);
  leg(b, "L", local(body, 0.1, 0.27, 0, footL), w);
  leg(b, "R", local(body, -0.34, 0.06, 0, footR), w);

  turn(b.Hips, q.setFromAxisAngle(UP, -0.28 * w));
  pitch(b.Hips, 0.55 * w);
  pitch(b.Abdomen, 0.36 * w);
  pitch(b.Torso, 0.34 * w);
  pitch(b.Chest, 0.2 * w);
  // Bridge shoulder towards the ball, the other one back for the stroke.
  turn(b.Chest, q.setFromAxisAngle(UP, -0.42 * w));

  // Eyes along the cue.
  face(b.Neck, b.Neck.getWorldQuaternion(q).slerp(neckQ, 0.55 * w));
  headQ.premultiply(q.setFromAxisAngle(left, 0.12));
  face(b.Head, b.Head.getWorldQuaternion(q).slerp(headQ, w));
}

/** Torso and head of a gesture, and the flinch when an air horn goes off. */
function torsoPose(b: Bones, body: AvatarRuntime): void {
  const m = bodyMotion(body);
  const scare = Math.sin(Math.min(1, mood.startle[sideOf(body)] / STARTLE_TIME) * Math.PI);
  if (m.twist !== 0) {
    turn(b.Abdomen, q.setFromAxisAngle(UP, m.twist * 0.45));
    turn(b.Chest, q.setFromAxisAngle(UP, m.twist * 0.55));
    turn(b.Neck, q.setFromAxisAngle(UP, -m.twist * 0.8)); // eyes stay on the target
  }
  const bend = m.bend + scare * 0.3;
  if (bend !== 0) {
    pitch(b.Abdomen, bend * 0.5);
    pitch(b.Chest, bend * 0.5);
  }
  const nod = m.nod + scare * 0.25;
  if (nod !== 0) {
    pitch(b.Neck, nod * 0.7);
    pitch(b.Head, nod * 0.9);
  }
}

function curl(b: Bones, s: Side, angle: number): void {
  for (const f of b.fingers[s]) f.quaternion.multiply(q.setFromAxisAngle(FINGER_AXIS, -angle));
  for (const f of b.thumbs[s]) f.quaternion.multiply(q.setFromAxisAngle(FINGER_AXIS, -angle * 0.45));
}

/**
 * Puts the middle of the palm on `palm`, fingers along `along`, index side towards `side`.
 * `elbow` is where the elbow points.
 */
function hand(b: Bones, s: Side, elbow: THREE.Vector3, w: number, grip: number): void {
  if (w < 0.001) return;
  const wrist = b[`Wrist${s}`];
  const middle = b[`Middle2${s}`];
  const size = posOf(wrist, v).distanceTo(posOf(middle, t)) * 0.8;
  along.normalize();
  t.copy(palm).addScaledVector(along, -size);
  reach(b[`UpperArm${s}`], b[`LowerArm${s}`], wrist, t, elbow, w);
  aimHand(b[`LowerArm${s}`], wrist, middle, b[`Index2${s}`], b[`Pinky2${s}`], along, side, w);
  curl(b, s, grip * 1.15 * w);
}

/** Left hand as the bridge at the table and around the shaft while walking; right hand on the wrap. */
function cueHands(b: Bones, body: AvatarRuntime, w: PoseWeights): void {
  const { tip, dir, aim } = body.cue;
  if (w.cue < 0.001) return;
  shot.copy(dir).negate();
  eyeFrame(body, frame, true);

  // Bridge as close to the ball as the arm allows, on the cloth under the cue.
  const ball = useGame.getState().game?.balls[0];
  if (ball && aim > 0.001) {
    v.set(ball.pos.x, BALL_Y, ball.pos.z);
    posOf(b.UpperArmL, n1);
    posOf(b.LowerArmL, n2);
    const arm = (n1.distanceTo(n2) + n2.distanceTo(posOf(b.WristL, n3))) * 0.95;
    n1.sub(v);
    const back = n1.dot(dir);
    const off = Math.sqrt(Math.max(0, n1.lengthSq() - back * back));
    const wristBack = Math.max(0.3, back - Math.sqrt(Math.max(0, arm * arm - off * off)));
    point.copy(v).addScaledVector(dir, wristBack - 0.075);
  } else point.copy(tip).addScaledVector(dir, CARRY_GRIP);

  // Carrying: knuckles out, the cue upright in the fist.
  toDir(frame, [0.45, -0.05, 0.9], n1);
  n2.copy(shot);
  // Bridge: palm down, fingers at the ball, resting on the cloth just under the cue.
  along.copy(shot).setY(0).normalize().addScaledVector(UP, -0.16);
  side.copy(right);
  along.lerp(n1, 1 - aim);
  side.lerp(n2, 1 - aim);
  point2.copy(tip).addScaledVector(dir, CARRY_GRIP);
  // The shaft lies in the fingers, not in the middle of the hand.
  point2.addScaledVector(n3.crossVectors(n1, n2).normalize(), -0.03);
  point.y -= 0.017;
  point.addScaledVector(left, 0.022);
  palm.lerpVectors(point2, point, aim);
  pole.copy(left).addScaledVector(UP, THREE.MathUtils.lerp(-1.2, 0.2, aim)); // clear of the rail at the table
  hand(b, "L", pole, w.cue, THREE.MathUtils.lerp(0.95, 0.12, aim));

  if (aim < 0.001) return;
  // Grip right under the shoulder, so the forearm hangs and swings like a pendulum. Its place on
  // the cue is fixed, so the hand travels with the stroke while the bridge stays still.
  const gap = v.set(ball?.pos.x ?? tip.x, BALL_Y, ball?.pos.z ?? tip.z).sub(tip).length() - BALL_R;
  const rest = gap - 0.012;
  const s = THREE.MathUtils.clamp(posOf(b.UpperArmR, n1).sub(tip).dot(dir) + rest + 0.12, 0.85, 1.3);
  palm.copy(tip).addScaledVector(dir, s).addScaledVector(right, 0.022);
  along.copy(UP).negate().addScaledVector(shot, 0.1).addScaledVector(right, -0.25);
  side.copy(shot);
  pole.copy(UP).multiplyScalar(0.7).addScaledVector(shot, -1).addScaledVector(right, 0.4);
  hand(b, "R", pole, w.cue * aim * (1 - w.move), 0.95);
}

/** Loads a pose from the gesture tables into palm, along and side. */
function load(a: HandKey, c: HandKey, k: number, mirror: boolean): void {
  palm.lerpVectors(toPoint(frame, a.p, n1, mirror), toPoint(frame, c.p, n2, mirror), k);
  // Blend the orientation, not the axes: they can turn past each other.
  handQuat(toDir(frame, a.along, n1, mirror), toDir(frame, a.side, n2, mirror), headQ);
  handQuat(toDir(frame, c.along, n1, mirror), toDir(frame, c.side, n2, mirror), neckQ);
  headQ.slerp(neckQ, k);
  side.set(0, 1, 0).applyQuaternion(headQ);
  along.set(0, 0, 1).applyQuaternion(headQ);
}

/** Axes of a held item: up along `s`, facing along `a`. */
function handQuat(a: THREE.Vector3, s: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  a.normalize();
  s.addScaledVector(a, -a.dot(s)).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(n3.crossVectors(s, a), s, a));
}

function elbowR(mirror: boolean): THREE.Vector3 {
  return pole.copy(frame.r).multiplyScalar(mirror ? -0.8 : 0.8).addScaledVector(UP, -1).addScaledVector(frame.f, -0.35);
}

/** The free hand: carrying, winding up, and the item moves. */
function freeHand(b: Bones, body: AvatarRuntime, w: PoseWeights): void {
  const g = body.gesture;
  const carry = Math.max(w.carry, w.both);
  if (carry < 0.001 && w.move < 0.001) return;
  eyeFrame(body, frame);
  const two = w.both > w.carry || g?.kind === "heave";
  const sides: Side[] = two ? ["R", "L"] : ["R"];

  for (const s of sides) {
    const mirror = s === "L";
    if (carry > 0.001) {
      const ready = two ? HOLD_BOTH : HOLD;
      if (body.charge > 0) {
        const def = GESTURES[two ? "heave" : "throw"];
        const [a, c, k] = between(def.hand, body.charge * def.cocked);
        load(a, c, k, mirror);
        hand(b, s, elbowR(mirror), carry, a.curl + (c.curl - a.curl) * k);
      } else {
        load(ready, ready, 0, mirror);
        hand(b, s, elbowR(mirror), carry, ready.curl);
      }
    }
    if (g && w.move > 0.001) {
      const [a, c, k] = between(GESTURES[g.kind].hand, g.t);
      load(a, c, k, mirror);
      if (g.at) {
        // Reaching for something: blend towards it, as far as the arm goes.
        const pull = g.t < 0.17 ? g.t / 0.17 : Math.max(0, 1 - (g.t - 0.17) / 0.2);
        palm.lerp(point.set(g.at.x, g.at.y, g.at.z), pull * pull * (3 - 2 * pull));
      }
      hand(b, s, elbowR(mirror), w.move, a.curl + (c.curl - a.curl) * k);
    }
  }
}

function palmOf(b: Bones, s: Side, out: THREE.Vector3): THREE.Vector3 {
  return posOf(b[`Wrist${s}`], out).lerp(posOf(b[`Middle2${s}`], n1), 0.8);
}

/** Tells the items where the hand really ended up, and the spit where the mouth is. */
function report(b: Bones, body: AvatarRuntime): void {
  const out = body.hand;
  along.subVectors(posOf(b.Middle2R, n1), posOf(b.WristR, n2));
  side.subVectors(posOf(b.Index2R, n1), posOf(b.Pinky2R, n2));
  handQuat(along, side, out.quat);
  palmOf(b, "R", out.pos);
  if (body.both || body.gesture?.kind === "heave") {
    // Level between the hands, tilting with them.
    out.pos.add(palmOf(b, "L", n2)).multiplyScalar(0.5);
    side.set(0, 1, 0).applyQuaternion(out.quat);
    eyeFrame(body, frame);
    side.addScaledVector(frame.r, -frame.r.dot(side));
    n1.crossVectors(side, frame.r).negate();
    handQuat(n1.dot(frame.f) < 0 ? n1.negate() : n1, side, out.quat);
    out.pos.addScaledVector(n2.set(0, 1, 0).applyQuaternion(out.quat), 0.07);
  } else out.pos.addScaledVector(n2.set(1, 0, 0).applyQuaternion(out.quat), 0.028); // into the palm

  if (body === rt.me) toPoint(eyeFrame(body, frame), [0, -0.085, 0.09], body.mouth);
  else onHead(b, MOUTH, body.mouth);
  body.rigged = true;
}

/**
 * Applies the poses. Call after the animation mixer, with the character's world matrices fresh.
 * `scene` is the model itself: your own is moved so that its eyes are where the camera is.
 */
export function applyPose(b: Bones, scene: THREE.Object3D, body: AvatarRuntime, w: PoseWeights): void {
  fwd.set(Math.sin(body.yaw), 0, Math.cos(body.yaw));
  left.set(Math.cos(body.yaw), 0, -Math.sin(body.yaw));
  right.copy(left).negate();
  // Sideways steps: the legs turn with the direction of travel, the upper body doesn't.
  if (body.stride !== 0) {
    turn(b.Root, q.setFromAxisAngle(UP, body.stride));
    turn(b.Abdomen, q.setFromAxisAngle(UP, -body.stride));
  }
  if (w.lean > 0.001) leanPose(b, body, w.lean);
  torsoPose(b, body);
  if (body === rt.me) {
    onHead(b, EYES, eyes);
    v.subVectors(rt.eye.pos, eyes).addScaledVector(fwd, LEAN_FORWARD * Math.min(1, rt.eye.lean * 1.8));
    v.y *= Math.min(1, rt.eye.lean * 3); // on your feet the soles stay on the floor
    scene.position.add(v.applyAxisAngle(UP, -body.yaw));
    scene.updateMatrixWorld(true);
  }
  cueHands(b, body, w);
  freeHand(b, body, w);
  report(b, body);
  for (const j of JOINTS) posOf(b[j], body.joints.at[j]);
  body.joints.fresh = true;
}
