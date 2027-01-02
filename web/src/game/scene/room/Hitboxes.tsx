"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects by design. */

// Moving obstacles for the props: the other players, limb by limb, and the pool balls. They are
// driven by the game and push props around, never the other way round.

import { BallCollider, CapsuleCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { BALL_COUNT } from "../../core/constants";
import { BALL_Y, TABLE_Z } from "../../core/tables";
import { useTable } from "../../core/useTable";
import { rt, type AvatarRuntime, type Joint } from "../../core/runtime";

const BODY = "character:";
const BALL = "ball:";
export const isBody = (name = ""): boolean => name.startsWith(BODY);
/** Slot of the person a collider belongs to, or -1. */
export const slotOf = (name = ""): number => (isBody(name) ? Number(name.slice(BODY.length)) : -1);
/** Number of the pool ball a collider belongs to, or -1. */
export const ballOf = (name = ""): number => (name.startsWith(BALL) ? Number(name.slice(BALL.length)) : -1);

/** Far below the floor: out of play. */
const AWAY = -20;
/** Bigger moves than this in one frame are jumps, not motion that should hit things. */
const JUMP = 0.5;

const mid = new THREE.Vector3();
const dir = new THREE.Vector3();
const quat = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

function moveTo(body: RapierRigidBody, p: { x: number; y: number; z: number }): void {
  const t = body.translation();
  if (Math.abs(t.x - p.x) + Math.abs(t.y - p.y) + Math.abs(t.z - p.z) > JUMP) body.setTranslation(p, true);
  body.setNextKinematicTranslation(p);
}

/** Capsules between two joints; `r` is the thickness in meters. */
const LIMBS: { from: Joint; to: Joint; r: number }[] = [
  { from: "Head", to: "HatAt", r: 0.115 },
  { from: "Hips", to: "Neck", r: 0.16 },
  { from: "UpperArmL", to: "LowerArmL", r: 0.055 },
  { from: "LowerArmL", to: "WristL", r: 0.045 },
  { from: "WristL", to: "Middle2L", r: 0.045 },
  { from: "UpperArmR", to: "LowerArmR", r: 0.055 },
  { from: "LowerArmR", to: "WristR", r: 0.045 },
  { from: "WristR", to: "Middle2R", r: 0.045 },
  { from: "UpperLegL", to: "LowerLegL", r: 0.085 },
  { from: "LowerLegL", to: "FootL", r: 0.065 },
  { from: "UpperLegR", to: "LowerLegR", r: 0.085 },
  { from: "LowerLegR", to: "FootR", r: 0.065 },
];

/** Hitboxes that follow a character's pose, so things bounce off the arm or head they hit. */
export function CharacterBody({ body }: { body: AvatarRuntime }) {
  const bodies = useRef<(RapierRigidBody | null)[]>([]);
  const halves = useRef<number[]>(LIMBS.map(() => 0.1));

  useFrame(() => {
    const { at, fresh } = body.joints;
    body.joints.fresh = false;
    const shown = fresh && body.visible;
    LIMBS.forEach((l, i) => {
      const b = bodies.current[i];
      if (!b || b.numColliders() === 0) return;
      if (!shown) {
        if (b.translation().y > AWAY / 2) moveTo(b, mid.set(i, AWAY, 0));
        return;
      }
      dir.subVectors(at[l.to], at[l.from]);
      const length = dir.length();
      moveTo(b, mid.addVectors(at[l.from], at[l.to]).multiplyScalar(0.5));
      if (length > 1e-4) b.setNextKinematicRotation(quat.setFromUnitVectors(UP, dir.divideScalar(length)));
      // Characters differ in size, and the spine bends.
      const half = Math.max(0.005, length / 2);
      if (Math.abs(half - halves.current[i]) > 0.008) {
        halves.current[i] = half;
        b.collider(0).setHalfHeight(half);
      }
    });
  });

  return LIMBS.map((l, i) => (
    <RigidBody
      key={i}
      ref={(b) => {
        bodies.current[i] = b;
      }}
      type="kinematicPosition"
      colliders={false}
      position={[i, AWAY, 0]}
    >
      <CapsuleCollider name={`${BODY}${body.slot}`} args={[0.1, l.r]} friction={0.6} restitution={0.45} />
    </RigidBody>
  ));
}

/** A little larger than a ball looks: hitting one that rolls is hard enough. */
const EXTRA_REACH = 0.006;

export function BallBodies() {
  const { ballR } = useTable();
  const bodies = useRef<(RapierRigidBody | null)[]>([]);
  useFrame(() => {
    bodies.current.forEach((b, i) => {
      if (!b) return;
      if (rt.ballUp[i]) moveTo(b, mid.set(rt.ballPos[i * 2], BALL_Y, TABLE_Z + rt.ballPos[i * 2 + 1]));
      else if (b.translation().y > AWAY / 2) moveTo(b, mid.set(i, AWAY, 2));
    });
  });
  return Array.from({ length: BALL_COUNT }, (_, i) => (
    <RigidBody
      key={i}
      ref={(b) => {
        bodies.current[i] = b;
      }}
      type="kinematicPosition"
      colliders={false}
      position={[i, AWAY, 2]}
    >
      <BallCollider name={`${BALL}${i}`} args={[ballR + EXTRA_REACH]} friction={0.3} restitution={0.4} />
    </RigidBody>
  ));
}
