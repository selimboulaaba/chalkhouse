"use client";

// Whatever is in someone's hand: an item picked from the hotbar, the one being thrown, or a
// thing from the room. Drawn where the hand really is, so it winds up and lets go with it.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useSettings } from "@/lib/settings";
import { GESTURES } from "../../core/gestures";
import { rt, type AvatarRuntime } from "../../core/runtime";
import { useGame } from "../../core/store";
import { PROP_SPAWNS } from "../room/layout";
import { PropModel } from "../room/PropModel";
import { useRoom } from "../room/store";
import { hasModel, type ItemModelKind } from "./ItemModel";
import { returnItem, takeItem } from "./itemPool";

const offset = new THREE.Vector3();
const turned = new THREE.Quaternion();

/** How each model sits in the palm: offset in hand axes (out of the palm, up, forward) and rotation. */
const SEAT: Partial<Record<ItemModelKind, { at: [number, number, number]; rot?: [number, number, number] }>> = {
  chicken: { at: [0.012, 0.03, 0.01], rot: [0, 0.5, 0] },
  beer: { at: [0.03, 0.01, 0.01], rot: [0, -2.4, 0] },
  mugEmpty: { at: [0.03, 0.01, 0.01], rot: [0, -2.4, 0] },
  soap: { at: [0.018, -0.01, 0.01] },
  smoke: { at: [0.024, 0.02, 0.01] },
  magnet: { at: [0.01, 0.045, 0.01] },
  gum: { at: [-0.008, 0.02, 0.035] },
  towel: { at: [0, -0.02, 0.02], rot: [0, 0, 1.2] },
  airhorn: { at: [0.012, 0.01, 0.01] },
  camera: { at: [0.045, 0.03, 0.03] },
};

function inHand(body: AvatarRuntime): ItemModelKind | null {
  const g = body.gesture;
  if (g?.item && g.kind !== "spit") {
    const gone = g.released;
    if (g.item === "airhorn") return "airhorn";
    if (g.item === "flash") return "camera";
    if (gone && !GESTURES[g.kind].keeps) return null;
    if (gone && g.item === "beer") return "mugEmpty";
    return hasModel(g.item) ? g.item : null;
  }
  if (body !== rt.me || g?.kind === "spit") return null;
  const item = useGame.getState().selectedItem;
  return item && item !== "spit" && hasModel(item) ? item : null;
}

class HandSlot {
  readonly group = new THREE.Group();
  private kind: ItemModelKind | null = null;
  private obj: THREE.Group | null = null;

  constructor(
    private body: AvatarRuntime,
    private shadows: boolean,
  ) {}

  update(): void {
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
      }
    }
    if (!want) return;
    this.group.position.copy(this.body.hand.pos);
    this.group.quaternion.copy(this.body.hand.quat);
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
  cushion: [0.05, 0.02, 0.1],
  tv: [0, 0, 0.02],
  dart: [0, 0.03, 0.05],
  coaster: [0.01, 0.02, 0.05],
  magazine: [0.02, 0.02, 0.1],
  tape: [0.02, 0.02, 0.05],
  cue: [0.01, 0.25, 0.01],
};

/** Moves `obj` to where the prop you hold is drawn. Used for letting go of it, too. */
export function heldPose(kind: string, pos: THREE.Vector3, quat: THREE.Quaternion): void {
  const { hand } = rt.me;
  quat.copy(hand.quat);
  pos.copy(hand.pos).add(offset.set(...(PROP_SEAT[kind] ?? [0, 0, 0])).applyQuaternion(turned.copy(hand.quat)));
}

export function HandItems() {
  const shadows = useSettings((s) => s.shadows !== "off");
  const heldId = useRoom((s) => s.heldId);
  const prop = useRef<THREE.Group>(null);
  const slots = useMemo(() => [new HandSlot(rt.me, shadows), new HandSlot(rt.other, shadows)], [shadows]);
  useEffect(() => () => slots.forEach((s) => s.clear()), [slots]);
  const spawn = heldId ? PROP_SPAWNS.find((p) => p.id === heldId) : undefined;

  // After the characters (Avatar.tsx) have moved their hands.
  useFrame(() => {
    for (const s of slots) s.update();
    if (prop.current && spawn) {
      prop.current.visible = rt.held !== null && rt.me.rigged;
      heldPose(spawn.kind, prop.current.position, prop.current.quaternion);
    }
  }, -5);

  return (
    <>
      {slots.map((s, i) => (
        <primitive key={i} object={s.group} />
      ))}
      {spawn && (
        <group ref={prop} visible={false}>
          <PropModel kind={spawn.kind} skin={spawn.skin} shadows={shadows} />
        </group>
      )}
    </>
  );
}
