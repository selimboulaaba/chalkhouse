// Procedural poses layered over the idle, walk and run clips: leaning over a shot with both
// hands on the cue, carrying the cue and other things, and the item moves in core/gestures.ts.

import * as THREE from "three";
import { BALL_R, BALL_Y } from "../../core/tables";
import { between, bodyMotion, GESTURES, HOLD, HOLD_BOTH, throwOf, type Fingers, type Gesture, type HandKey } from "../../core/gestures";
import { holdOf, twoHanded } from "../../core/hands";
import { JOINTS, rt, type AvatarRuntime } from "../../core/runtime";
import { useGame } from "../../core/store";
import { mood, sideOf, STARTLE_TIME } from "../items/mood";
import { aimHand, face, place, reach, turn } from "./bones";
import { eyeFrame, makeFrame, toDir, toPoint } from "./frame";

const NAMES = [
  "Root", "Body", "Hips", "Abdomen", "Torso", "Chest", "Neck", "Head", "HatAt",
  "UpperArmL", "LowerArmL", "WristL", "Index2L", "Middle2L", "Pinky2L",
  "UpperArmR", "LowerArmR", "WristR", "Index2R", "Middle2R", "Pinky2R",
  "UpperLegL", "LowerLegL", "LowerLegL_end", "FootL", "FootL_end",
  "UpperLegR", "LowerLegR", "LowerLegR_end", "FootR", "FootR_end",
] as const;
type BoneName = (typeof NAMES)[number];
type Side = "L" | "R";
/** `rest`: how it sits in a relaxed hand. */
type Finger = { bone: THREE.Object3D; rest: THREE.Quaternion; /** Place in `Fingers`. */ digit: number };
const DIGITS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
export type Bones = Record<BoneName, THREE.Object3D> & { fingers: Record<Side, Finger[]>; thumbs: Record<Side, Finger[]> };

export function findBones(root: THREE.Object3D, idle: THREE.AnimationClip): Bones {
  const out = { fingers: { L: [], R: [] }, thumbs: { L: [], R: [] } } as unknown as Bones;
  for (const n of NAMES) {
    const bone = root.getObjectByName(n);
    if (!bone) throw new Error(`Character model has no bone "${n}"`);
    out[n] = bone;
  }
  root.traverse((o) => {
    // Joint 1 of a finger is inside the palm: it doesn't bend.
    const m = /^(?:(Thumb)[23]|(Index|Middle|Ring|Pinky)[234])([LR])$/.exec(o.name);
    if (m) out[m[1] ? "thumbs" : "fingers"][m[3] as Side].push({ bone: o, rest: relaxed(o, idle), digit: DIGITS.indexOf(m[1] ?? m[2]) });
  });
  return out;
}

function relaxed(bone: THREE.Object3D, idle: THREE.AnimationClip): THREE.Quaternion {
  const track = idle.tracks.find((k) => k.name === `${bone.name}.quaternion`);
  return track ? new THREE.Quaternion().fromArray(track.values) : bone.quaternion.clone();
}

export type PoseWeights = {
  /** 0..1, leaning over the table. */
  lean: number;
  /** 0..1, standing still: the rest is the walk and run clips. */
  still: number;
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
/** Chalking: how far the palm sits above the tip, and behind it along the fingers. */
const CHALK_HAND = { up: 0.08, back: 0.02 };

/** Crouching: how far the hips go down and back, how far the knees point out, the bend of the back, and where the feet are (meters, radians). */
const SQUAT = { down: 0.42, back: 0.13, knees: 0.35, bend: 0.62, stance: { front: 0.13, back: -0.17, wide: 0.05, heel: 0.6, lift: 0.05 } } as const;

/** Middle of the shoulders (right, up, forward of the eyes) in the pose the chalking was made for. */
const SHOULDERS = [0, -0.21, -0.05] as const;

/**
 * The cue on the back, like a sword: butt by the right hip, tip over the left shoulder. Offsets
 * from the shoulder line and the hips, in the torso's own axes (right, up, back).
 */
const SLING = { top: [-0.13, 0.1, 0.13], low: [0.15, 0.02, 0.155], grip: 0.5 } as const;
/** The way there goes around the left shoulder, not through it. */
const SLING_VIA = [-0.3, 0.12, 0.08] as const;
/** The left hand has let go of it from here on. */
const SLING_LET_GO = [0.72, 0.95] as const;
export const handOnCue = (sling: number) => 1 - THREE.MathUtils.smoothstep(sling, ...SLING_LET_GO);

/** Where the two thumb bones point when it lies over the fingers: out of the palm, to the index side, along the fingers. */
const THUMB_OVER = { base: [0.62, -0.4, 0.75], tip: [0.3, -0.85, 0.45] } as const;

/** The shaft lies in the curled fingers, this far out of the palm. */
const IN_FIST = 0.03;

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
const bent = new THREE.Quaternion();
const headQ = new THREE.Quaternion();
const neckQ = new THREE.Quaternion();
/** Where the legs go, which isn't where the body faces when walking sideways. */
const ahead = new THREE.Vector3();
const ankles = { L: new THREE.Vector3(), R: new THREE.Vector3() };
const knees = { L: new THREE.Vector3(), R: new THREE.Vector3() };
const footL = new THREE.Vector3();
const footR = new THREE.Vector3();
const basis = new THREE.Matrix4();
const backR = new THREE.Vector3();
const backU = new THREE.Vector3();
const backOut = new THREE.Vector3();
const backTop = new THREE.Vector3();
const backLow = new THREE.Vector3();
const backVia = new THREE.Vector3();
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

/**
 * Down on bent knees. The feet keep the steps of the clip, so they stay on the floor and never
 * slide; the hips come down and the legs fold to fit. `still`: one foot ahead, the back heel up.
 */
function crouchPose(b: Bones, body: AvatarRuntime, w: number, still: number): void {
  b.Head.getWorldQuaternion(headQ);
  b.Neck.getWorldQuaternion(neckQ);
  ahead.copy(fwd).applyAxisAngle(UP, body.stride);
  for (const s of ["L", "R"] as const) {
    const foot = b[`Foot${s}`];
    const at = ankles[s];
    // Which way the knee points in the clip: it turns outwards on the way down.
    posOf(b[`UpperLeg${s}`], n1);
    n2.subVectors(posOf(b[`LowerLeg${s}_end`], n2), n1).normalize();
    const knee = knees[s].subVectors(posOf(b[`LowerLeg${s}`], knees[s]), n1);
    knee.addScaledVector(n2, -n2.dot(knee)).normalize();
    const out = s === "L" ? 1 : -1;
    // They step there one after the other instead of sliding.
    const stance = s === "L" ? THREE.MathUtils.smoothstep(still * w, 0, 0.6) : THREE.MathUtils.smoothstep(still * w, 0.4, 1);
    posOf(foot, v);
    at.subVectors(posOf(b[`LowerLeg${s}_end`], at), v);
    v.addScaledVector(ahead, (s === "L" ? SQUAT.stance.front : SQUAT.stance.back) * stance).addScaledVector(left, out * SQUAT.stance.wide * stance);
    v.y += Math.sin(stance * Math.PI) * SQUAT.stance.lift;
    place(foot, v);
    if (s === "R" && stance > 0) {
      // Up on the ball of the foot: it turns around the toes.
      posOf(b.FootR_end, t).setY(v.y);
      q.setFromAxisAngle(side.crossVectors(UP, ahead), SQUAT.stance.heel * stance);
      turn(foot, q);
      place(foot, v.sub(t).applyQuaternion(q).add(t));
      at.applyQuaternion(q);
    }
    at.add(v);
  }

  posOf(b.Body, v).addScaledVector(fwd, -SQUAT.back * w);
  v.y -= SQUAT.down * w;
  place(b.Body, v);
  for (const s of ["L", "R"] as const) {
    pole.copy(ahead).addScaledVector(left, s === "L" ? SQUAT.knees : -SQUAT.knees).normalize();
    pole.lerpVectors(knees[s], pole, THREE.MathUtils.smoothstep(w, 0, 0.7));
    reach(b[`UpperLeg${s}`], b[`LowerLeg${s}`], b[`LowerLeg${s}_end`], ankles[s], pole, 1);
  }

  pitch(b.Hips, SQUAT.bend * 0.4 * w);
  pitch(b.Abdomen, SQUAT.bend * 0.35 * w);
  pitch(b.Torso, SQUAT.bend * 0.25 * w);
  // Still looking ahead.
  face(b.Neck, b.Neck.getWorldQuaternion(q).slerp(neckQ, 0.5 * w));
  face(b.Head, b.Head.getWorldQuaternion(q).slerp(headQ, w));
}

/** Eye height of a character all the way down. Leaves it in that pose. */
export function crouchedEyeHeight(b: Bones, body: AvatarRuntime): number {
  axes(body);
  crouchPose(b, body, 1, 1);
  return eyeHeight(b);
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

const grips = { L: [0, 0, 0, 0, 0], R: [0, 0, 0, 0, 0] };

/** Every finger between two keys. The result is reused by the next call for this hand. */
function gripOf(a: HandKey, c: HandKey, k: number, s: Side): Fingers {
  const out = grips[s] as [number, number, number, number, number];
  for (let i = 0; i < 5; i++) {
    const from = a.fingers?.[i] ?? a.curl;
    out[i] = from + ((c.fingers?.[i] ?? c.curl) - from) * k;
  }
  return out;
}

/** Closes the hand, from relaxed: the run clip makes fists, and bending those further leaves no room for the cue. */
function curl(b: Bones, s: Side, grip: number | Fingers, w: number): void {
  const angle = (f: Finger) => (typeof grip === "number" ? grip : f.digit === 0 ? THREE.MathUtils.clamp(grip[0], -0.1, 1) : grip[f.digit]) * 1.15;
  for (const f of b.fingers[s]) f.bone.quaternion.slerp(bent.copy(f.rest).multiply(q.setFromAxisAngle(FINGER_AXIS, -angle(f))), w);
  for (const f of b.thumbs[s]) f.bone.quaternion.slerp(bent.copy(f.rest).multiply(q.setFromAxisAngle(FINGER_AXIS, -angle(f) * 0.45)), w);
}

/** Turns the thumb at its base, out to the side (-1) or over the fingers (2). The hand's axes must be in `along` and `side`. */
function thumb(b: Bones, s: Side, grip: number, w: number): void {
  const k = THREE.MathUtils.clamp(grip < 0 ? (-grip - 0.2) / 0.8 : grip - 1, 0, 1) * w;
  if (k === 0) return;
  const [base, end] = b.thumbs[s];
  // `side` is only roughly square to the fingers.
  n2.copy(side).addScaledVector(along, -along.dot(side)).normalize();
  if (grip < 0) {
    n1.subVectors(posOf(end.bone, n1), posOf(base.bone, n3)).normalize();
    turn(base.bone, q.setFromUnitVectors(n1, n2).slerp(bent.identity(), 1 - k));
    return;
  }
  // Out past the curled fingers first, then the tip lies down over them.
  const out = point.crossVectors(side, along).normalize().multiplyScalar(s === "R" ? 1 : -1);
  const across = point2.copy(n2);
  const aim = (bone: THREE.Object3D, [o, i, a]: readonly [number, number, number]) => {
    n2.copy(out).multiplyScalar(o).addScaledVector(across, i).addScaledVector(along, a).normalize();
    n1.set(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(bent)); // bones point along their own y
    turn(bone, q.setFromUnitVectors(n1, n2).slerp(bent.identity(), 1 - k));
  };
  aim(base.bone, THUMB_OVER.base);
  aim(end.bone, THUMB_OVER.tip);
}

/**
 * Puts the middle of the palm on `palm`, fingers along `along`, index side towards `side`.
 * `elbow` is where the elbow points.
 */
function hand(b: Bones, s: Side, elbow: THREE.Vector3, w: number, grip: number | Fingers): void {
  if (w < 0.001) return;
  const wrist = b[`Wrist${s}`];
  const middle = b[`Middle2${s}`];
  const size = posOf(wrist, v).distanceTo(posOf(middle, t)) * 0.8;
  along.normalize();
  t.copy(palm).addScaledVector(along, -size);
  reach(b[`UpperArm${s}`], b[`LowerArm${s}`], wrist, t, elbow, w);
  aimHand(b[`LowerArm${s}`], wrist, middle, b[`Index2${s}`], b[`Pinky2${s}`], along, side, w);
  curl(b, s, grip, w);
  if (typeof grip !== "number") thumb(b, s, grip[0], w);
}

/**
 * The arm can't always get to where the cue is carried (jogging, looking around), so the cue
 * comes to the hand. At the table the shot decides where the cue is, and the hands follow it.
 */
function seatCue(b: Bones, body: AvatarRuntime): void {
  const { tip, dir, aim, grip, sling } = body.cue;
  if (aim >= 1 || sling >= 1) return;
  along.subVectors(posOf(b.Middle2L, n1), posOf(b.WristL, n2)).normalize();
  side.subVectors(posOf(b.Index2L, n1), posOf(b.Pinky2L, n2));
  palmOf(b, "L", point).addScaledVector(n3.crossVectors(along, side).normalize(), IN_FIST);
  tip.lerp(point.addScaledVector(dir, -grip), (1 - aim) * handOnCue(sling));
}

/** Moves the carried cue over the left shoulder and onto the back, where it goes along with the torso. */
function slingCue(b: Bones, body: AvatarRuntime): void {
  const c = body.cue;
  const k = THREE.MathUtils.smootherstep(c.sling, 0, 1) * (1 - c.aim);
  if (k <= 0) return;
  posOf(b.UpperArmL, n1);
  posOf(b.UpperArmR, n2);
  const r = backR.subVectors(n2, n1).normalize();
  const top = backTop.copy(n1).lerp(n2, 0.5);
  const low = posOf(b.Hips, backLow);
  const u = backU.subVectors(top, low);
  u.addScaledVector(r, -u.dot(r)).normalize();
  const out = backOut.crossVectors(u, r).negate();
  const put = (at: THREE.Vector3, [x, y, z]: readonly [number, number, number]) => at.addScaledVector(r, x).addScaledVector(u, y).addScaledVector(out, z);
  const via = put(backVia.copy(top), SLING_VIA);
  put(top, SLING.top);
  put(low, SLING.low);
  // The point the hand holds moves along a curve, and the cue turns with it.
  const held = point.copy(c.tip).addScaledVector(c.dir, c.grip);
  held.multiplyScalar((1 - k) * (1 - k)).addScaledVector(via, 2 * k * (1 - k)).addScaledVector(top, k * k);
  c.dir.lerp(low.sub(top).normalize(), k).normalize();
  c.grip = THREE.MathUtils.lerp(c.grip, SLING.grip, k);
  c.tip.copy(held).addScaledVector(c.dir, -c.grip);
}

/** Left hand as the bridge at the table and around the shaft while walking; right hand on the wrap. */
function cueHands(b: Bones, body: AvatarRuntime, w: PoseWeights): void {
  const { tip, dir, aim } = body.cue;
  if (w.cue < 0.001) return;
  shot.copy(dir).negate();
  eyeFrame(body, frame, true);
  if (body.cue.reach > 0) {
    // Cue, chalk and both hands go with the shoulders as one: walking swings them further than the arms can make up for.
    posOf(b.UpperArmL, n1).lerp(posOf(b.UpperArmR, n2), 0.5).sub(toPoint(frame, SHOULDERS, n2));
    tip.addScaledVector(n1, THREE.MathUtils.smootherstep(body.cue.reach, 0, 1) * (1 - aim));
  }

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
  } else point.copy(tip).addScaledVector(dir, body.cue.grip);

  // Carrying: knuckles out, the cue upright in the fist.
  const over = THREE.MathUtils.smoothstep(body.cue.sling, 0.1, 0.8);
  toDir(frame, [0.45, -0.05, 0.9], n1).lerp(toDir(frame, [0.45, 0.35, -0.8], n2), over);
  n2.copy(shot);
  // Bridge: palm down, fingers at the ball, resting on the cloth just under the cue.
  along.copy(shot).setY(0).normalize().addScaledVector(UP, -0.16);
  side.copy(right);
  along.lerp(n1, 1 - aim);
  side.lerp(n2, 1 - aim);
  point2.copy(tip).addScaledVector(dir, body.cue.grip);
  point2.addScaledVector(n3.crossVectors(n1, n2).normalize(), -IN_FIST);
  point.y -= 0.017;
  point.addScaledVector(left, 0.022);
  palm.lerpVectors(point2, point, aim);
  pole.copy(left).addScaledVector(UP, THREE.MathUtils.lerp(-1.2, 0.2, aim)); // clear of the rail at the table
  pole.lerp(n1.copy(left).multiplyScalar(0.7).addScaledVector(UP, 0.5).addScaledVector(fwd, 0.8), over * (1 - aim)); // reaching over the shoulder
  hand(b, "L", pole, w.cue, THREE.MathUtils.lerp(0.95, 0.12, aim));
  seatCue(b, body);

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

/** Where a key puts the palm. */
function spot(b: Bones, body: AvatarRuntime, k: HandKey, out: THREE.Vector3, mirror: boolean): THREE.Vector3 {
  const own = body === rt.me;
  if (own && k.mine) return toPoint(frame, k.mine.p, out, mirror);
  if (!k.mouth) return toPoint(frame, k.p, out, mirror);
  toDir(frame, k.p, out, mirror);
  return out.add(own ? rt.eye.mouth : onHead(b, MOUTH, n3));
}

/** Loads a pose from the gesture tables into palm, along and side. */
function load(b: Bones, body: AvatarRuntime, a: HandKey, c: HandKey, k: number, mirror: boolean): void {
  spot(b, body, a, palm, mirror);
  palm.lerp(spot(b, body, c, n2, mirror), k);
  // Blend the orientation, not the axes: they can turn past each other.
  const mine = body === rt.me;
  const facing = (key: HandKey, out: THREE.Quaternion) =>
    handQuat(toDir(frame, (mine && key.mine?.along) || key.along, n1, mirror), toDir(frame, (mine && key.mine?.side) || key.side, n2, mirror), out);
  facing(a, headQ);
  facing(c, neckQ);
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

/** Brings the loaded pose over the cue tip, turning with the chalk. */
function chalkHand(body: AvatarRuntime): void {
  const { tip, dir, reach: k, twist } = body.cue;
  q.setFromAxisAngle(dir, twist);
  along.applyQuaternion(q);
  side.applyQuaternion(q);
  point.copy(tip).addScaledVector(dir, -CHALK_HAND.up).addScaledVector(along, -CHALK_HAND.back);
  palm.lerp(point, k);
}

const needsBoth = (g: Gesture | null) => g?.kind === "heave" || g?.kind === "lift";
const movesBoth = (g: Gesture | null) => needsBoth(g) || g?.kind === "clap";
/** Moves start from, and end in, the way this very thing is held. */
const own = (k: HandKey, ready: HandKey): HandKey => (k.p === HOLD.p || k.p === HOLD_BOTH.p ? ready : k);

/** The free hand: carrying, winding up, and the item moves. */
function freeHand(b: Bones, body: AvatarRuntime, w: PoseWeights): void {
  const g = body.gesture;
  const carry = Math.max(w.carry, w.both);
  if (carry < 0.001 && w.move < 0.001) return;
  eyeFrame(body, frame);
  const two = w.both > w.carry || movesBoth(g);
  const sides: Side[] = two ? ["R", "L"] : ["R"];

  const ready = holdOf(body);
  for (const s of sides) {
    const mirror = s === "L";
    const free = mirror ? 1 - w.cue : 1; // the left hand puts the cue away first
    if (carry > 0.001) {
      if (body.charge > 0) {
        const def = GESTURES[throwOf(body.holding)];
        const [a0, c0, k] = between(def.hand, body.charge * def.cocked);
        const [a, c] = [own(a0, ready), own(c0, ready)];
        load(b, body, a, c, k, mirror);
        hand(b, s, elbowR(mirror), carry * free, gripOf(a, c, k, s));
      } else {
        load(b, body, ready, ready, 0, mirror);
        hand(b, s, elbowR(mirror), carry * free, ready.curl);
      }
    }
    if (g && w.move > 0.001) {
      const [a0, c0, k] = between(GESTURES[g.kind].hand, g.t);
      const [a, c] = [own(a0, ready), own(c0, ready)];
      // The cue stays upright wherever you look, so the hand on it does too.
      if (g.kind === "chalk") eyeFrame(body, frame, true);
      load(b, body, a, c, k, mirror);
      if (g.at) {
        // Reaching for something: blend towards it, as far as the arm goes.
        const { from, release, end } = GESTURES[g.kind];
        const pull = g.t < release ? Math.max(0, (g.t - from) / (release - from)) : Math.max(0, 1 - (g.t - release) / ((end - release) * 0.7));
        point.set(g.at.x, g.at.y, g.at.z);
        if (two) point.addScaledVector(frame.r, mirror ? -ready.p[0] : ready.p[0]); // a hand on each side
        palm.lerp(point, pull * pull * (3 - 2 * pull));
      }
      if (g.kind === "chalk") chalkHand(body);
      hand(b, s, elbowR(mirror), w.move * free, gripOf(a, c, k, s));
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
  if (twoHanded(body.holding) || needsBoth(body.gesture)) {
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
  b.HatAt.getWorldQuaternion(body.face);
  body.rigged = true;
}

function axes(body: AvatarRuntime): void {
  fwd.set(Math.sin(body.yaw), 0, Math.cos(body.yaw));
  left.set(Math.cos(body.yaw), 0, -Math.sin(body.yaw));
  right.copy(left).negate();
}

/**
 * Applies the poses. Call after the animation mixer, with the character's world matrices fresh.
 * `scene` is the model itself: your own is moved so that its eyes are where the camera is.
 */
export function applyPose(b: Bones, scene: THREE.Object3D, body: AvatarRuntime, w: PoseWeights): void {
  axes(body);
  // Sideways steps: the legs turn with the direction of travel, the upper body doesn't.
  if (body.stride !== 0) {
    turn(b.Root, q.setFromAxisAngle(UP, body.stride));
    turn(b.Abdomen, q.setFromAxisAngle(UP, -body.stride));
  }
  if (body.crouch > 0.001) crouchPose(b, body, body.crouch, w.still);
  if (w.lean > 0.001) leanPose(b, body, w.lean);
  torsoPose(b, body);
  if (body === rt.me) {
    onHead(b, EYES, eyes);
    v.subVectors(rt.eye.pos, eyes).addScaledVector(fwd, LEAN_FORWARD * Math.min(1, rt.eye.lean * 1.8));
    v.y *= Math.min(1, rt.eye.lean * 3); // on your feet the soles stay on the floor
    scene.position.add(v.applyAxisAngle(UP, -body.yaw));
    scene.updateMatrixWorld(true);
  }
  slingCue(b, body);
  cueHands(b, body, w);
  freeHand(b, body, w);
  report(b, body);
  for (const j of JOINTS) posOf(b[j], body.joints.at[j]);
  body.joints.fresh = true;
}
