// Mutable per-frame state shared by systems inside the render loop.
// Never put this in React state: it changes every frame.

import * as THREE from "three";
import { BALL_COUNT } from "./constants";
import { keep } from "./keep";
import type { SabotageId } from "@/lib/economy";
import type { Gesture, Holding } from "./gestures";
import type { PoolEngine, SimEvent } from "./pool";
import { PLAYER_BOUNDS } from "../scene/room/layout";

export type AvatarAnim = "idle" | "walk" | "jog" | "aim";

export const JOINTS = [
  "Hips", "Neck", "Head", "HatAt",
  "UpperArmL", "LowerArmL", "WristL", "Middle2L",
  "UpperArmR", "LowerArmR", "WristR", "Middle2R",
  "UpperLegL", "LowerLegL", "FootL",
  "UpperLegR", "LowerLegR", "FootR",
] as const;
export type Joint = (typeof JOINTS)[number];

export type AvatarRuntime = {
  /** Names them in messages and for the things they hold. Yours is 0 outside of shared rooms. */
  slot: number;
  userId: string | null;
  /** The table they have a place at (-1: none), their side there, and whether they are the one of it who shoots next. */
  table: number;
  side: number;
  up: boolean;
  /** Seconds left of a jump scare. */
  startle: number;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  anim: AvatarAnim;
  /** Where the bot walks to (botWalk.ts), or where a player somewhere else was last seen. */
  target: THREE.Vector3 | null;
  targetYaw: number | null;
  visible: boolean;
  /** Between your eyes and your shot: not drawn, but still there. Written by Rig. */
  blocking: boolean;
  /** Direction of travel relative to where the body faces (0 = forward, radians to the left). */
  stride: number;
  /** Walking backwards: the steps play in reverse. */
  backwards: boolean;
  /** They want to be down, how far down they are (0..1), and how fast that changes. Written by updateCrouch(). */
  crouching: boolean;
  crouch: number;
  crouchVel: { v: number };
  /** The item move being played, if any. Started with startGesture(). */
  gesture: Gesture | null;
  /** 0..1 wind-up of a throw that hasn't been let go yet. */
  charge: number;
  /** The hotbar item they chose to have in hand, and the one that is out of the pocket already. */
  wants: SabotageId | null;
  item: SabotageId | null;
  /** What is in the right hand (or both hands), from the hotbar or the room. Written by updateHands(). */
  holding: Holding | null;
  carrying: boolean;
  both: boolean;
  /** Written by the character each frame, once its model is loaded. */
  rigged: boolean;
  /** Middle of the right palm (between both hands when `both`), and how a held item sits in it. */
  hand: { pos: THREE.Vector3; quat: THREE.Quaternion };
  mouth: THREE.Vector3;
  /** Which way the head is turned. */
  face: THREE.Quaternion;
  /** Between their lips, or null. `left`: seconds until it's finished. */
  cigarette: {
    lit: boolean;
    left: number;
    /** Seconds into a drag, or -1, and until the next one comes by itself. */
    drag: number;
    next: number;
    /** A drag they took on purpose: it burns down faster. */
    deep: boolean;
  } | null;
  /** Where the limbs are, for the hitboxes. `fresh` is set each time the character is posed. */
  joints: { at: Record<Joint, THREE.Vector3>; fresh: boolean };
  /** This player's cue in world space: tip, unit direction from tip to butt, and 0..1 at the table. */
  cue: {
    tip: THREE.Vector3;
    dir: THREE.Vector3;
    aim: number;
    shown: boolean;
    /** Where the left hand holds it, meters from the tip. */
    grip: number;
    /** 0..1: in the left hand, or slung across the back because both hands are needed. */
    sling: number;
    /** 0..1: the tip and the chalk are brought together. */
    reach: number;
    /** How far the chalk is turned on the tip (radians). */
    twist: number;
    /** 0..1 chalk on the tip. Only for looks. */
    chalk: number;
  };
};

/** Your eyes. Written by Rig before anything else moves; your own body hangs off it. */
export type EyeRuntime = {
  /** Where the head is, before looking down pushes the eyes forward. */
  pos: THREE.Vector3;
  yaw: number;
  /** Radians, positive looks down. */
  pitch: number;
  /** Eye height of the current character standing up. */
  height: number;
  /** The same, crouching. */
  crouched: number;
  /** 0..1: bent over the table. */
  lean: number;
  /** Where you see your own mouth: a little ahead of the real one, so what's in it is in view. */
  mouth: THREE.Vector3;
  /** The camera's rotation. */
  quat: THREE.Quaternion;
};

export type Playback = {
  frames: Float32Array;
  events: SimEvent[];
  duration: number;
  t: number;
  nextEvent: number;
  onDone: () => void;
  /** Offsets (x, z per ball) that fade out after the paths changed, so nothing jumps. */
  shift: Float32Array;
};

/** A thrown item in flight, in room coordinates. The director adds and removes them; Projectiles.tsx draws them. */
export type Projectile = { id: number; item: SabotageId; from: THREE.Vector3; to: THREE.Vector3; /** How it sat in the hand. */ rot: THREE.Quaternion; t: number };

export type CueRuntime = {
  /** Angle the cue points along (direction of cue-ball travel). */
  angle: number;
  /** 0..1 current pull-back, drawn as distance behind the ball. */
  pull: number;
  /** Seconds since the strike started, or -1. */
  strike: number;
  /** Slope of your cue, butt up (radians). Steeper when the ball is near the rail. */
  lift: number;
  visible: boolean;
  owner: AvatarRuntime | null;
};

export const newCue = (): CueRuntime => ({ angle: 0, pull: 0, strike: -1, lift: 0.07, visible: false, owner: null });

/** Where the left hand holds the cue while walking, meters from the tip. */
export const CARRY_GRIP = 0.86;

export function newBody(slot: number, x = 0, z = 0, yaw = 0): AvatarRuntime {
  return {
    slot,
    userId: null,
    table: -1,
    side: 0,
    up: false,
    startle: 0,
    pos: new THREE.Vector3(x, 0, z),
    yaw,
    speed: 0,
    anim: "idle",
    target: null,
    targetYaw: null,
    visible: true,
    blocking: false,
    stride: 0,
    backwards: false,
    crouching: false,
    crouch: 0,
    crouchVel: { v: 0 },
    gesture: null,
    charge: 0,
    wants: null,
    item: null,
    holding: null,
    carrying: false,
    both: false,
    rigged: false,
    hand: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    mouth: new THREE.Vector3(),
    face: new THREE.Quaternion(),
    cigarette: null,
    joints: { at: Object.fromEntries(JOINTS.map((j) => [j, new THREE.Vector3()])) as Record<Joint, THREE.Vector3>, fresh: false },
    cue: { tip: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), aim: 0, shown: false, grip: CARRY_GRIP, sling: 0, reach: 0, twist: 0, chalk: 0 },
  };
}

export const rt = keep("rt", () => ({
  engine: null as PoolEngine | null,
  me: newBody(0, -2.3, 0.9, Math.PI * 0.5),
  /** The bot. */
  other: newBody(1, 2.4, -1.4, -Math.PI * 0.5),
  /** Everybody else in the room: the bot, or the people you share it with. */
  people: [] as AvatarRuntime[],
  /** Where you look: yaw, pitch (positive = down), and how far upright you are over a shot. */
  cam: { yaw: -Math.PI * 0.55, pitch: 0.22, aimPitch: 0.2 },
  eye: { pos: new THREE.Vector3(-2.3, 1.6, 0.9), yaw: 0, pitch: 0, height: 1.6, crouched: 1.05, lean: 0, mouth: new THREE.Vector3(), quat: new THREE.Quaternion() } as EyeRuntime,
  /** The cue on the ball of the table you are at, whoever holds it. */
  cue: newCue(),
  playback: null as Playback | null,
  /** Cue-ball preview position while placing ball in hand, measured from the table like everything about its balls. */
  placing: { x: 0, z: 0, valid: false, active: false },
  keys: new Set<string>(),
  /** The thumb stick on touch screens, -1..1: x to the right, y forward. */
  stick: { x: 0, y: 0 },
  mouse: { dx: 0, dy: 0, down: false, pullStartY: 0, pullPx: 0 },
  ballDrop: new Float32Array(BALL_COUNT).fill(-1),
  /** Live ball positions (x, z) written by the renderer, so your eyes can follow them. */
  ballPos: new Float32Array(BALL_COUNT * 2),
  /** Live ball velocities (x, z) during playback, m/s. */
  ballVel: new Float32Array(BALL_COUNT * 2),
  /** 1 while a ball lies or rolls on the cloth. */
  ballUp: new Uint8Array(BALL_COUNT),
  /** 1 while a ball is moving during playback. */
  ballMoving: new Uint8Array(BALL_COUNT),
  /** Id of the room prop the player is holding, or null. Set by the interaction system. */
  held: null as string | null,
  projectiles: [] as Projectile[],
  /** Where the selected throwable would land, measured from the table; `valid` when it's on it. */
  throwAim: { x: 0, z: 0, valid: false, active: false },
}));

/** Into the small room, where the table is right in front of you, or through the door of the hall. */
export function resetRuntime(hall = false): void {
  rt.playback = null;
  Object.assign(rt.cue, newCue(), { owner: rt.me });
  rt.people = [];
  rt.placing.active = false;
  rt.projectiles.length = 0;
  rt.throwAim.active = false;
  rt.keys.clear();
  rt.stick.x = rt.stick.y = 0;
  rt.ballDrop.fill(-1);
  rt.ballUp.fill(0);
  rt.ballVel.fill(0);
  for (const body of [rt.me, rt.other]) {
    body.gesture = null;
    body.charge = 0;
    body.wants = body.item = null;
    body.speed = 0;
    body.anim = "idle";
    body.targetYaw = null;
    body.crouching = false;
    body.crouch = body.crouchVel.v = 0;
    body.cue.aim = 0;
    body.cue.sling = 0;
    body.cue.reach = 0;
    body.cue.chalk = 0;
    body.cigarette = null;
    body.startle = 0;
    body.userId = null;
  }
  // Both have the small table to themselves; in the hall the server says who sits where.
  Object.assign(rt.me, { slot: 0, table: hall ? -1 : 0, side: 0, up: !hall });
  Object.assign(rt.other, { slot: 1, table: 0, side: 1, up: true });
  rt.cam.pitch = 0.22;
  if (hall) {
    // Just inside the door, each a little further along.
    rt.me.pos.set(3.4 - Math.random() * 2.2, 0, PLAYER_BOUNDS.maxZ - 0.5 - Math.random() * 0.5);
    rt.me.yaw = Math.PI;
    rt.cam.yaw = 0;
  } else {
    rt.me.pos.set(-2.3, 0, 0.9);
    rt.me.yaw = Math.PI * 0.5;
    rt.cam.yaw = -Math.PI * 0.55;
  }
  rt.other.pos.set(2.4, 0, -1.4);
  rt.other.target = null;
  rt.other.visible = true;
}
