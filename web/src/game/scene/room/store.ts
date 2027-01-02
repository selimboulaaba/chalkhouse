// Room interaction state: low-frequency values the InteractHud renders, plus the registry of
// live props the interaction system queries every frame (never React state).

import type { RapierRigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { create } from "zustand";
import { keep } from "../../core/keep";
import type { SurfaceName } from "../../systems/impacts";
import type { Song } from "../../systems/music";
import type { PropKind } from "./layout";

export type InteractTarget = { id: string; kind: "prop" | "jukebox" | "bell"; label: string };
export type RoomToast = { id: number; text: string };

type RoomStore = {
  target: InteractTarget | null;
  /** Id of the held prop, or null (mirrors rt.held for React). */
  heldId: string | null;
  /** Ids of the props others hold (online), by their slot. */
  othersHold: Readonly<Record<number, string>>;
  /** Props somebody has touched online: shown even when room detail is off. */
  touched: Record<string, true>;
  /** Label of the held prop, or null. */
  holding: string | null;
  /** You are chalking your cue, drinking, or shaking the 8-ball. */
  chalking: boolean;
  /** 0 when not charging a throw, else 0..1 of the full charge. */
  charge: number;
  binShots: number;
  /** Bottles without their cap, by id: how often someone drank from them. */
  sips: Record<string, number>;
  /** You had too much. */
  tipsy: boolean;
  /** You have a lit cigarette. */
  smoking: boolean;
  toast: RoomToast | null;
  /** What the jukebox is playing, or null. */
  song: Song | null;
};

export const useRoom = keep("room-store", () =>
  create<RoomStore>(() => ({ target: null, heldId: null, othersHold: {}, touched: {}, holding: null, chalking: false, charge: 0, binShots: 0, sips: {}, tipsy: false, smoking: false, toast: null, song: null })),
);

let toastId = 0;
export function roomToast(text: string): void {
  useRoom.setState({ toast: { id: ++toastId, text } });
}

export type PropEntry = {
  id: string;
  kind: PropKind;
  label: string;
  body: RapierRigidBody;
  spawnPos: THREE.Vector3;
  spawnRot: THREE.Quaternion;
  /** In somebody's hand. */
  held: boolean;
  /** Speed at the end of the previous step, for impact sounds. */
  lastSpeed: number;
  /** Velocities after the last few steps, newest first: a hit is only reported after the bounce. */
  recent: THREE.Vector3[];
  lastKnock: number;
  lastSound: number;
  /** Speed of the hit that made that sound (m/s). */
  lastLoud: number;
  /** What it touched last, or null if nothing since it left a hand or its place. */
  on: SurfaceName | null;
  /** Spin at the end of the previous step (rad/s). */
  spin: THREE.Vector3;
  /** Seconds spent resting on the pool table. */
  tableTime: number;
  /** Seconds spent somewhere the player can't reach. */
  strandedTime: number;
  /** Seconds until a scored prop goes back to its spawn (-1 = not scheduled). */
  respawnIn: number;
  /** Smashed: hidden and out of the simulation until it respawns. */
  gone: boolean;
  /** Left the player's hands and has not hit the cloth yet (the TV's one shot at sabotage). */
  armed: boolean;
  /** Parts of the pool table (balls included) it is in contact with. */
  touching: number;
  /** Everything it is in contact with: collider handle and contact normal. */
  contacts: Map<number, { x: number; y: number; z: number }>;
  /** Thrown, and hasn't hit anything yet. */
  flying: boolean;
  /** A die somebody let go of: seconds it has been lying still, or -1 when nobody is waiting for it. */
  rolled: number;
  /** Where it hangs or stands, out of the simulation (null: it moves freely). */
  mount: { pos: THREE.Vector3; rot: THREE.Quaternion } | null;
  /** Its place in the room is a mount. */
  mounts: boolean;
  /** Its colliders are on. */
  solid: boolean;
  /** Put somewhere asleep: the physics engine won't move the model there by itself. */
  placed: boolean;
};

/** Live props by id. Filled by Props.tsx, read by Interact.tsx. */
export const roomProps = keep("room-props", () => new Map<string, PropEntry>());

type BodyType = Parameters<RapierRigidBody["setBodyType"]>[0];
const DYNAMIC = 0 as BodyType; // RigidBodyType.Dynamic and .Fixed, without loading the engine here
const FIXED = 1 as BodyType;

/** Nothing bumps into a prop that hangs in its place. Colliders appear a moment after the body. */
export function syncSolid(p: PropEntry): void {
  const want = p.mount === null;
  const n = p.body.numColliders();
  if (want === p.solid || n === 0) return;
  for (let i = 0; i < n; i++) p.body.collider(i).setEnabled(want);
  p.solid = want;
}

/** Fixes a prop in place: back in its rack, or a dart in the board. */
export function mountProp(p: PropEntry, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  p.mount = { pos: pos.clone(), rot: rot.clone() };
  p.flying = false;
  p.body.setBodyType(FIXED, false);
  p.body.setTranslation(pos, false);
  p.body.setRotation(rot, false);
  syncSolid(p);
}

export function unmountProp(p: PropEntry): void {
  if (!p.mount) return;
  p.mount = null;
  p.body.setBodyType(DYNAMIC, true);
  syncSolid(p);
}

/** Puts a prop back where it started, at rest. */
export function respawnProp(p: PropEntry): void {
  const { [p.id]: opened, ...sips } = useRoom.getState().sips;
  if (opened !== undefined) useRoom.setState({ sips }); // a fresh bottle
  const b = p.body;
  b.setTranslation(p.spawnPos, true);
  b.setRotation(p.spawnRot, true);
  b.setLinvel({ x: 0, y: 0, z: 0 }, true);
  b.setAngvel({ x: 0, y: 0, z: 0 }, true);
  p.on = null;
  p.tableTime = 0;
  p.strandedTime = 0;
  p.respawnIn = -1;
  p.armed = false;
  p.touching = 0;
  p.flying = false;
  p.rolled = -1;
  if (p.gone) {
    p.gone = false;
    b.setEnabled(true);
  }
  if (p.mounts) mountProp(p, p.spawnPos, p.spawnRot);
}

/** Lays a prop down somewhere, asleep until something touches it. */
export function layProp(p: PropEntry, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  const b = p.body;
  unmountProp(p);
  b.setTranslation(pos, false);
  b.setRotation(rot, false);
  b.setLinvel({ x: 0, y: 0, z: 0 }, false);
  b.setAngvel({ x: 0, y: 0, z: 0 }, false);
  for (const v of p.recent) v.set(0, 0, 0);
  p.spin.set(0, 0, 0);
  p.on = null;
  p.flying = false;
  p.placed = true;
  b.sleep();
}

/** Takes a prop out of the room for `seconds`, then puts it back where it started. */
export function removeProp(p: PropEntry, seconds: number): void {
  p.gone = true;
  p.on = null;
  p.armed = false;
  p.touching = 0;
  p.respawnIn = seconds;
  p.body.setEnabled(false);
}
