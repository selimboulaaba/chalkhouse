"use client";

// Whatever is in someone's hand: an item picked from the hotbar, the one being thrown, or a
// thing from the room. Drawn where the hand really is, so it winds up and lets go with it.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { SabotageId } from "@/lib/economy";
import { useSettings } from "@/lib/settings";
import { GESTURES, type GestureKind } from "../../core/gestures";
import { rt, type AvatarRuntime } from "../../core/runtime";
import { PROP_SPAWNS } from "../room/layout";
import { CHALK, PropModel } from "../room/PropModel";
import { useRoom } from "../room/store";
import { usePeople } from "../usePeople";
import { handModel, type ItemModelKind } from "./ItemModel";
import { returnItem, takeItem } from "./itemPool";

const offset = new THREE.Vector3();
const swing = new THREE.Vector3();
const turned = new THREE.Quaternion();

/** How each model sits in the palm: offset in hand axes (out of the palm, up, forward) and rotation. */
const SEAT: Partial<Record<ItemModelKind, { at: [number, number, number]; rot?: [number, number, number] }>> = {
  chicken: { at: [0.02, -0.1, 0.01], rot: [0, 0.5, 0] },
  beer: { at: [0.03, 0.01, 0.01], rot: [0, -2.4, 0] },
  mugEmpty: { at: [0.03, 0.01, 0.01], rot: [0, -2.4, 0] },
  soap: { at: [0.018, -0.01, 0.01] },
  smoke: { at: [0.024, 0.02, 0.01] },
  magnet: { at: [0.01, 0.045, 0.01] },
  gum: { at: [-0.008, 0.02, 0.035] },
  towelHeld: { at: [0.015, 0, 0.01] },
  airhorn: { at: [0.012, 0.01, 0.01] },
  camera: { at: [0.045, 0.03, 0.03] },
  butter: { at: [0.02, 0.02, 0.015] },
  remote: { at: [0.03, 0.012, 0.07] },
};

/** Limp things hang from the hand and trail behind it when it moves. */
const LIMP = new Set<ItemModelKind>(["chicken", "towelHeld"]);
/** How much speed (m/s) pulls against gravity, and how quickly they catch up. */
const TRAIL = { pull: 0.45, rate: 16 };

/** Used straight from the pocket: in sight once the hand has been there (seconds). */
const FROM_POCKET = new Set<GestureKind>(["raise", "click"]);
const OUT_OF_POCKET = 0.1;

/** Flying it is spread out; in a fist it is bunched up. */
const held = (item: SabotageId) => (item === "towel" ? "towelHeld" : handModel(item));

function inHand(body: AvatarRuntime): ItemModelKind | null {
  const g = body.gesture;
  if (g?.item && g.kind !== "spit") {
    if (g.released && !GESTURES[g.kind].keeps) return null;
    if (g.released && g.item === "beer") return "mugEmpty";
    return g.t < (FROM_POCKET.has(g.kind) ? OUT_OF_POCKET : 0) ? null : held(g.item);
  }
  // The TV needs both hands, and the left one is still busy with the cue.
  if (!body.item || (body.both && body.cue.sling < 0.95)) return null;
  return held(body.item);
}

class HandSlot {
  readonly group = new THREE.Group();
  private kind: ItemModelKind | null = null;
  private obj: THREE.Group | null = null;
  /** Which way a limp thing hangs, and where the hand was. */
  private down = new THREE.Vector3(0, -1, 0);
  private last = new THREE.Vector3();

  constructor(
    private body: AvatarRuntime,
    private shadows: boolean,
  ) {}

  update(delta: number): void {
    const want = this.body.visible && !this.body.blocking && this.body.rigged ? inHand(this.body) : null;
    if (want !== this.kind) {
      this.clear();
      this.kind = want;
      if (want) {
        this.obj = takeItem(want, this.shadows);
        const seat = SEAT[want];
        this.obj.position.set(...(seat?.at ?? [0, 0, 0]));
        this.obj.rotation.set(...(seat?.rot ?? [0, 0, 0]));
        this.group.add(this.obj);
        this.down.set(0, -1, 0);
        this.last.copy(this.body.hand.pos);
      }
    }
    if (!want) return;
    this.group.position.copy(this.body.hand.pos);
    this.group.quaternion.copy(this.body.hand.quat);
    if (!LIMP.has(want) || delta <= 0) return;
    swing.subVectors(this.last, this.body.hand.pos).multiplyScalar(TRAIL.pull / delta).clampLength(0, 3);
    swing.y -= 1;
    this.down.lerp(swing.normalize(), 1 - Math.exp(-TRAIL.rate * delta)).normalize();
    this.last.copy(this.body.hand.pos);
    swing.set(0, -1, 0).applyQuaternion(this.group.quaternion);
    this.group.quaternion.premultiply(turned.setFromUnitVectors(swing, this.down));
  }

  clear(): void {
    if (this.kind && this.obj) returnItem(this.kind, this.obj);
    this.kind = this.obj = null;
  }
}

/** How a thing from the room sits in the hand, by half its width. */
const PROP_SEAT: Record<string, [number, number, number]> = {
  bottle: [0.012, 0.02, 0.01],
  paper: [0.022, 0.015, 0.02],
  rubber: [0.035, 0.015, 0.025],
  chalk: [0, 0.02, 0.045],
  cushion: [0, -0.07, 0],
  tv: [0, 0, 0.02],
  dart: [0.02, 0.03, 0.065],
  coaster: [0.01, 0.022, 0.085],
  magazine: [0.02, 0.02, 0.1],
  tape: [0.02, 0.02, 0.05],
  cue: [0.01, 0.25, 0.01],
  die: [0.022, 0.012, 0.025],
  eightball: [0.032, 0.015, 0.025],
  can: [0.014, 0.01, 0.01],
};

/** The dart points across the fingers, not along them. */
const DART_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.1);

const onTip = new THREE.Vector3();
const turn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Where the prop someone holds is drawn. Used for letting go of yours, too. */
export function heldPose(kind: string, pos: THREE.Vector3, quat: THREE.Quaternion, body: AvatarRuntime = rt.me): void {
  const { hand, cue } = body;
  quat.copy(hand.quat);
  pos.copy(hand.pos).add(offset.set(...(PROP_SEAT[kind] ?? [0, 0, 0])).applyQuaternion(turned.copy(hand.quat)));
  if (kind === "dart") quat.multiply(DART_TURN);
  if (kind !== "chalk" || cue.reach === 0) return;
  // On the cue tip, hollow side down.
  turn.setFromAxisAngle(cue.dir, cue.twist).multiply(turned.setFromUnitVectors(UP, cue.dir));
  pos.lerp(onTip.copy(cue.tip).addScaledVector(cue.dir, 0.003 - CHALK / 2), cue.reach);
  quat.slerp(turn, cue.reach);
}

/** The thing from the room someone holds. */
function HeldProp({ id, body, shadows }: { id: string | null; body: AvatarRuntime; shadows: boolean }) {
  const prop = useRef<THREE.Group>(null);
  const spawn = id ? PROP_SPAWNS.find((p) => p.id === id) : undefined;
  const open = useRoom((s) => id !== null && s.sips[id] !== undefined);
  // After the characters (Avatar.tsx) have moved their hands.
  useFrame(() => {
    if (!prop.current || !spawn) return;
    prop.current.visible = body.rigged && (body === rt.me ? rt.held !== null : body.visible && !body.blocking);
    heldPose(spawn.kind, prop.current.position, prop.current.quaternion, body);
  }, -5);
  return (
    spawn && (
      <group ref={prop} visible={false}>
        <PropModel kind={spawn.kind} skin={spawn.skin} open={open} shadows={shadows} />
      </group>
    )
  );
}

export function HandItems() {
  const shadows = useSettings((s) => s.shadows !== "off");
  const heldId = useRoom((s) => s.heldId);
  const othersHold = useRoom((s) => s.othersHold);
  const others = usePeople();
  const slots = useMemo(() => [rt.me, ...others].map((b) => new HandSlot(b, shadows)), [others, shadows]);
  useEffect(() => () => slots.forEach((s) => s.clear()), [slots]);

  // After the characters (Avatar.tsx) have moved their hands.
  useFrame((_, delta) => {
    for (const s of slots) s.update(Math.min(delta, 0.05));
  }, -5);

  return (
    <>
      {slots.map((s, i) => (
        <primitive key={i} object={s.group} />
      ))}
      <HeldProp id={heldId} body={rt.me} shadows={shadows} />
      {others.map((b) => (
        <HeldProp key={b.slot} id={othersHold[b.slot] ?? null} body={b} shadows={shadows} />
      ))}
    </>
  );
}
