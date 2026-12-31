// Where sounds come from, as heard by the player's camera.

import * as THREE from "three";
import type { SoundSpot } from "../core/events";

let camera: THREE.Camera | null = null;
const p = new THREE.Vector3();

export function setEar(c: THREE.Camera | null): void {
  camera = c;
}

/** How a sound at this point of the room reaches the player, `delay` seconds from now. */
export function heardAt(x: number, y: number, z: number, delay = 0): SoundSpot {
  if (!camera) return { delay, pan: 0, gain: 1 };
  p.set(x, y, z);
  const dist = p.distanceTo(camera.position);
  p.applyMatrix4(camera.matrixWorldInverse);
  return {
    delay,
    pan: (0.6 * p.x) / Math.max(dist, 0.5),
    gain: THREE.MathUtils.clamp((2 / Math.max(dist, 0.1)) ** 0.6, 0.4, 1.1),
  };
}
