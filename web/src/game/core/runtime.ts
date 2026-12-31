// Mutable per-frame state shared by systems inside the render loop.
// Never put this in React state: it changes every frame.

import * as THREE from "three";
import type { PoolEngine, SimEvent } from "./pool";

export type AvatarAnim = "idle" | "walk" | "jog" | "aim";

export type AvatarRuntime = {
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  anim: AvatarAnim;
  /** Target for scripted moves (bot walking to its shot, remote player smoothing). */
  target: THREE.Vector3 | null;
  targetYaw: number | null;
  visible: boolean;
};

export type Playback = {
  frames: Float32Array;
  events: SimEvent[];
  duration: number;
  t: number;
  nextEvent: number;
  onDone: () => void;
};

export type CueRuntime = {
  /** Angle the cue points along (direction of cue-ball travel). */
  angle: number;
  /** 0..1 current pull-back, drawn as distance behind the ball. */
  pull: number;
  /** Seconds since the strike started, or -1. */
  strike: number;
  visible: boolean;
  owner: "me" | "other";
};

function avatar(x: number, z: number, yaw: number): AvatarRuntime {
  return { pos: new THREE.Vector3(x, 0, z), yaw, speed: 0, anim: "idle", target: null, targetYaw: null, visible: true };
}

export const rt = {
  engine: null as PoolEngine | null,
  me: avatar(-2.3, 0.9, Math.PI * 0.5),
  other: avatar(2.4, -1.4, -Math.PI * 0.5),
  cam: { yaw: -Math.PI * 0.55, pitch: 0.32, aimPitch: 0.22 },
  cue: { angle: 0, pull: 0, strike: -1, visible: false, owner: "me" } as CueRuntime,
  playback: null as Playback | null,
  /** Cue-ball preview position while placing ball in hand. */
  placing: { x: 0, z: 0, valid: false, active: false },
  keys: new Set<string>(),
  mouse: { dx: 0, dy: 0, down: false, pullStartY: 0, pullPx: 0 },
  ballDrop: new Float32Array(16).fill(-1),
  shake: 0,
};

export function resetRuntime(): void {
  rt.playback = null;
  rt.cue.visible = false;
  rt.cue.strike = -1;
  rt.cue.pull = 0;
  rt.placing.active = false;
  rt.keys.clear();
  rt.ballDrop.fill(-1);
  rt.me.pos.set(-2.3, 0, 0.9);
  rt.me.yaw = Math.PI * 0.5;
  rt.other.pos.set(2.4, 0, -1.4);
  rt.other.target = null;
  rt.other.visible = true;
}
