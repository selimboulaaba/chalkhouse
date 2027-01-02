"use client";

// Rapier world for the room: static furniture, the player's body, and the props you can
// pick up and throw. The pool balls run on the Rust engine; here they are only obstacles that
// follow it, and a hard enough hit is handed back to the engine (ballHits.ts).

import {
  BallCollider,
  CapsuleCollider,
  CoefficientCombineRule,
  CuboidCollider,
  CylinderCollider,
  Physics,
  RigidBody,
  useAfterPhysicsStep,
  useRapier,
  type RapierRigidBody,
} from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { ROOM, WALK } from "../../core/constants";
import { HX, HZ, outerHalf, ROOM_TABLES, TABLE_H, TABLE_Z } from "../../core/tables";
import { bodyOfSlot } from "../../core/sides";
import { director } from "../../core/director";
import { SIPS } from "../../core/emotes";
import { bus } from "../../core/events";
import { resolveTableCollision } from "../../core/geometry";
import { rt } from "../../core/runtime";
import { useGame } from "../../core/store";
import { heardAt } from "../../systems/ear";
import { impactSound, sound } from "../../systems/impacts";
import { Interact } from "../../systems/Interact";
import { TV } from "../items/ItemModel";
import { smashTv } from "../items/fx";
import { STARTLE_TIME } from "../items/mood";
import {
  BIN,
  CAN,
  CUE_STICK,
  DART,
  DIE,
  EIGHTBALL_R,
  FURNITURE_COLLIDERS,
  PLAYER_BOUNDS,
  PROP_LABELS,
  PROP_SPAWNS,
  STOOL_COLLIDERS,
  tableColliders,
  resolveRoomCollision,
  type PropSpawn,
} from "./layout";
import { dartScore, flyDart } from "./darts";
import { dieUp } from "./dice";
import { usePeople } from "../usePeople";
import { BallBodies, CharacterBody, ballOf, slotOf } from "./Hitboxes";
import { hitBall, PROP_MASS } from "./ballHits";
import { hitOn, propSync } from "./propSync";
import { BOTTLE, CHALK, COASTER, CUSHION, MAGAZINE, PAPER_R, PropModel, RUBBER_R, TAPE } from "./PropModel";
import { FLOOR, PLAYER, STOOL, WALL, onTablePart, partName, propName, surfaceAt, tableName } from "./surfaces";
import { mountProp, removeProp, respawnProp, roomProps, roomToast, syncSolid, useRoom, type PropEntry } from "./store";

const THICK = 0.5;
const PLAYER_H = 1.8;
/** Slower hits than this (m/s) are silent: props settling, not landing. */
const QUIET = 0.3;
/** An empty bottle is swapped for a full one at the bar after lying around this long (seconds). */
const EMPTY_LINGER = 30;
/** Sudden changes of speed (m/s) in something already lying there: a bottle tipping over, a cue slapping down. */
const JOLT = 0.5;
/** Hits on a player harder than this (m/s) make them jump. */
const FLINCH_SPEED = 2.5;
const SOUND_GAP = 0.09;
/** A hit this much harder than the last one is heard anyway. */
const LOUDER = 1.6;
/** Seconds before a prop left on the table / out of reach / in the bin goes home. */
const TABLE_LINGER = 3;
const STRANDED_LINGER = 4;
const BIN_LINGER = 2.5;
/** The HUD says the TV is on its stand, so a dropped one goes back there. */
const TV_LINGER = 8;
/** A die has to lie still this long (seconds) before it counts. */
const DIE_STILL = 0.25;
/** Arm's reach used to decide whether a resting prop is still reachable. */
const REACH = 1.4;
/** Seconds before the bar finds another TV after one was smashed. */
const TV_RESTOCK = 20;
/** Shorter when the opponent threw it, so it's back for your turn. */
const TV_RESTOCK_OTHER = 12;
/** The TV is wide: this far past the cushions, its near side is already on the cloth. */
const TV_OVERHANG = 0.15;

function StaticWorld() {
  const { halfX: W, halfZ: D, height: H } = ROOM;
  const segments = 10;
  const chord = Math.tan(Math.PI / segments) * BIN.r;
  return (
    <RigidBody type="fixed" colliders={false} friction={0.8} restitution={0.2}>
      <CuboidCollider name={FLOOR} args={[W + THICK, THICK, D + THICK]} position={[0, -THICK, 0]} />
      <CuboidCollider name={WALL} args={[W + THICK, THICK, D + THICK]} position={[0, H + THICK, 0]} />
      <CuboidCollider name={WALL} args={[THICK, H, D + THICK]} position={[-W - THICK, H / 2, 0]} />
      <CuboidCollider name={WALL} args={[THICK, H, D + THICK]} position={[W + THICK, H / 2, 0]} />
      <CuboidCollider name={WALL} args={[W + THICK, H, THICK]} position={[0, H / 2, -D - THICK]} />
      <CuboidCollider name={WALL} args={[W + THICK, H, THICK]} position={[0, H / 2, D + THICK]} />
      {ROOM_TABLES.flatMap(({ spec, z }) =>
        tableColliders(spec).map((c, i) => (
          <CuboidCollider key={`${spec.kind} ${z} ${i}`} name={tableName(c.on)} args={[c.hx, c.hy, c.hz]} position={[c.x, c.y, z + c.z]} />
        )),
      )}
      {FURNITURE_COLLIDERS.map((c, i) => (
        <CuboidCollider key={i} name={partName(c.on)} args={[c.hx, c.hy, c.hz]} position={[c.x, c.y, c.z]} rotation={[0, c.ry ?? 0, 0]} />
      ))}
      {STOOL_COLLIDERS.map((s) => (
        <CylinderCollider key={s.z} name={STOOL} args={[s.hh, s.r]} position={[s.x, s.hh, s.z]} />
      ))}
      {/* The bin is hollow: a ring of thin walls, open at the top. */}
      {Array.from({ length: segments }, (_, i) => {
        const a = (i / segments) * Math.PI * 2;
        return (
          <CuboidCollider
            key={i}
            name={partName("bin")}
            args={[chord, BIN.h / 2, 0.008]}
            position={[BIN.x + Math.sin(a) * BIN.r, BIN.h / 2, BIN.z + Math.cos(a) * BIN.r]}
            rotation={[0, a, 0]}
          />
        );
      })}
    </RigidBody>
  );
}

/** Props bump off the player instead of passing through. */
function PlayerBody() {
  const body = useRef<RapierRigidBody>(null);
  const height = useRef(PLAYER_H);
  useFrame(() => {
    const b = body.current;
    if (!b || b.numColliders() === 0) return;
    // Crouching, things fly over you.
    const h = PLAYER_H - (rt.eye.height - rt.eye.crouched) * rt.me.crouch;
    if (Math.abs(h - height.current) > 0.005) {
      height.current = h;
      b.collider(0).setHalfHeight(h / 2 - WALK.bodyRadius);
    }
    b.setNextKinematicTranslation({ x: rt.me.pos.x, y: h / 2, z: rt.me.pos.z });
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[rt.me.pos.x, PLAYER_H / 2, rt.me.pos.z]}>
      <CapsuleCollider name={PLAYER} args={[PLAYER_H / 2 - WALK.bodyRadius, WALK.bodyRadius - 0.03]} />
    </RigidBody>
  );
}

function PropCollider({ kind }: { kind: PropSpawn["kind"] }) {
  const name = propName(kind);
  switch (kind) {
    case "bottle":
      return <CylinderCollider name={name} args={[BOTTLE.h / 2, BOTTLE.r]} mass={PROP_MASS.bottle} friction={0.6} restitution={0.25} />;
    case "paper":
      return <BallCollider name={name} args={[PAPER_R]} mass={PROP_MASS.paper} friction={0.9} restitution={0.2} />;
    case "rubber":
      return (
        <BallCollider name={name} args={[RUBBER_R]} mass={PROP_MASS.rubber} friction={0.8} restitution={0.82} restitutionCombineRule={CoefficientCombineRule.Max} />
      );
    case "chalk":
      return <CuboidCollider name={name} args={[CHALK / 2, CHALK / 2, CHALK / 2]} mass={PROP_MASS.chalk} friction={0.8} restitution={0.2} />;
    case "cushion":
      return <CuboidCollider name={name} args={[CUSHION.w / 2 - 0.02, CUSHION.h / 2, CUSHION.d / 2 - 0.02]} mass={PROP_MASS.cushion} friction={1} restitution={0.05} />;
    case "dart":
      return <CapsuleCollider name={name} args={[DART.half - 0.006, 0.006]} rotation={[Math.PI / 2, 0, 0]} mass={PROP_MASS.dart} friction={0.6} restitution={0.15} />;
    case "coaster":
      return <CylinderCollider name={name} args={[COASTER.h / 2, COASTER.r]} mass={PROP_MASS.coaster} friction={0.7} restitution={0.2} />;
    case "magazine":
      return <CuboidCollider name={name} args={[MAGAZINE.w / 2, MAGAZINE.h / 2, MAGAZINE.d / 2]} mass={PROP_MASS.magazine} friction={0.8} restitution={0.05} />;
    case "tape":
      return <CuboidCollider name={name} args={[TAPE.w / 2, TAPE.h / 2, TAPE.d / 2]} mass={PROP_MASS.tape} friction={0.6} restitution={0.2} />;
    case "cue":
      return <CapsuleCollider name={name} args={[CUE_STICK / 2 - 0.013, 0.013]} mass={PROP_MASS.cue} friction={0.6} restitution={0.3} />;
    case "die":
      return <CuboidCollider name={name} args={[DIE / 2, DIE / 2, DIE / 2]} mass={PROP_MASS.die} friction={0.5} restitution={0.35} />;
    case "eightball":
      return <BallCollider name={name} args={[EIGHTBALL_R]} mass={PROP_MASS.eightball} friction={0.7} restitution={0.4} />;
    case "can":
      return <CylinderCollider name={name} args={[CAN.h / 2, CAN.r]} mass={PROP_MASS.can} friction={0.6} restitution={0.2} />;
    case "tv":
      return <CuboidCollider name={name} args={[TV.w / 2, TV.h / 2, TV.d / 2]} mass={PROP_MASS.tv} friction={0.8} restitution={0.12} />;
  }
}

/** Linear, angular damping. Paper is slowed by the air; the cushion flops. */
const DAMPING: Record<PropSpawn["kind"], [number, number]> = {
  bottle: [0.05, 0.6],
  paper: [0.55, 1.5],
  rubber: [0.08, 0.5],
  chalk: [0.05, 0.8],
  cushion: [0.3, 2],
  tv: [0.1, 1.8],
  dart: [0.05, 1.5],
  coaster: [0.3, 0.8],
  magazine: [0.4, 1.5],
  tape: [0.05, 0.8],
  cue: [0.05, 0.8],
  die: [0.1, 0.4],
  eightball: [0.15, 1.5],
  can: [0.1, 0.8],
};

/** Half the length of the long ones (m): their ends hit harder than their middle. */
const REACHES: Partial<Record<PropSpawn["kind"], number>> = { cue: CUE_STICK / 2, tv: TV.w / 2, bottle: BOTTLE.h / 2, magazine: MAGAZINE.d / 2, tape: TAPE.d / 2, dart: DART.half, can: CAN.h / 2 };

/** How fast it came in, straight at what it hit: the bounce has already changed its velocity. */
function speedInto(p: PropEntry, normal: { x: number; y: number; z: number }): number {
  return Math.max(...p.recent.map((v) => Math.abs(v.x * normal.x + v.y * normal.y + v.z * normal.z)));
}

/** `victim`: slot of the person it hit, or -1. */
function makeSound(p: PropEntry, speed: number, victim = -1): void {
  const now = performance.now() / 1000;
  if (!p.on || (now - p.lastSound < SOUND_GAP && speed < p.lastLoud * LOUDER)) return;
  p.lastSound = now;
  p.lastLoud = speed;
  const t = p.body.translation();
  impactSound(p.kind, p.on, speed, heardAt(t.x, t.y, t.z));
  propSync.note(p, "move", { on: victim >= 0 ? hitOn(victim) : p.on, v: speed });
}

/** `p` just hit the collider called `name`. */
function hit(p: PropEntry, name: string | undefined, normal: { x: number; y: number; z: number }): void {
  p.flying = false;
  const now = performance.now() / 1000;
  const ball = ballOf(name);
  // Each player's own throws change the course of the balls, for both.
  if (ball >= 0 && !propSync.follows(p.id) && useGame.getState().mySeat >= 0) hitBall(p, ball, normal, now);
  // Whoever gets hit flinches.
  const victim = slotOf(name);
  if (victim >= 0 && p.recent.some((v) => v.length() > FLINCH_SPEED)) {
    const body = bodyOfSlot(victim);
    if (body) body.startle = Math.max(body.startle, STARTLE_TIME * 0.7);
  }
  p.on = surfaceAt(name, p.body.translation());
  const speed = speedInto(p, normal);
  if (speed < QUIET) return;
  makeSound(p, speed, victim);
  if (p.on === "dartboard" && speed > 1.5) roomToast("You hit the dartboard");
}

function Prop({ spawn, shadows }: { spawn: PropSpawn; shadows: boolean }) {
  const held = useRoom((s) => s.heldId === spawn.id || Object.values(s.othersHold).includes(spawn.id));
  const open = useRoom((s) => s.sips[spawn.id] !== undefined);
  const entry = useRef<PropEntry | null>(null);
  const model = useRef<THREE.Group>(null);

  useFrame(() => {
    const p = entry.current;
    if (!model.current) return;
    model.current.visible = !held && !p?.gone;
    if (p?.mount && model.current.parent) {
      // The physics engine doesn't report bodies that don't move.
      model.current.parent.position.copy(p.mount.pos);
      model.current.parent.quaternion.copy(p.mount.rot);
    } else if (p?.placed && model.current.parent) {
      p.placed = false;
      model.current.parent.position.copy(p.body.translation());
      model.current.parent.quaternion.copy(p.body.rotation());
    }
  });

  const register = useCallback(
    (body: RapierRigidBody | null) => {
      if (!body) return;
      const spawnPos = new THREE.Vector3(...spawn.pos);
      const spawnRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(spawn.rot ?? [0, 0, 0])));
      entry.current = {
        id: spawn.id,
        kind: spawn.kind,
        label: PROP_LABELS[spawn.kind],
        body,
        spawnPos,
        spawnRot,
        held: false,
        lastSpeed: 0,
        recent: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
        lastKnock: 0,
        lastSound: 0,
        lastLoud: 0,
        on: null,
        spin: new THREE.Vector3(),
        tableTime: 0,
        strandedTime: 0,
        respawnIn: -1,
        gone: false,
        armed: false,
        touching: 0,
        contacts: new Map(),
        flying: false,
        rolled: -1,
        mount: spawn.mounted ? { pos: spawnPos, rot: spawnRot } : null,
        mounts: !!spawn.mounted,
        solid: true,
        placed: false,
      };
      roomProps.set(spawn.id, entry.current);
      propSync.mounted(spawn.id);
    },
    [spawn],
  );

  // RigidBody never calls its ref with null, so a prop that leaves the room is taken off the list
  // here. In a layout effect: that runs before the physics engine frees the body, and using a
  // freed body crashes the engine for good.
  useLayoutEffect(() => {
    if (entry.current) roomProps.set(spawn.id, entry.current);
    return () => {
      if (entry.current && roomProps.get(spawn.id) === entry.current) roomProps.delete(spawn.id);
    };
  }, [spawn]);

  const [linear, angular] = DAMPING[spawn.kind];
  return (
    <RigidBody
      ref={register}
      type={spawn.mounted ? "fixed" : "dynamic"}
      colliders={false}
      position={spawn.pos}
      rotation={spawn.rot}
      linearDamping={linear}
      angularDamping={angular}
      ccd
    >
      <PropCollider kind={spawn.kind} />
      <group ref={model} visible={!held}>
        <PropModel kind={spawn.kind} skin={spawn.skin} open={open} shadows={shadows && !spawn.mounted} />
      </group>
    </RigidBody>
  );
}

const feet = { x: 0, z: 0 };

/** On or above a table, wood included. */
const aboveTable = (t: { x: number; y: number; z: number }): boolean =>
  ROOM_TABLES.some(({ spec, z }) => {
    const out = outerHalf(spec);
    return t.y > spec.height && Math.abs(t.x) < out.x + 0.01 && Math.abs(t.z - z) < out.z + 0.01;
  });

/** The player's TV came down on the cloth: sabotage if the rules allow it now, else it just bounces. */
function tvLanded(p: PropEntry, x: number, z: number): void {
  p.armed = false;
  if (!useGame.getState().game?.sabotage) return; // Practice and clean games: just a toy
  if (rt.playback) return; // Too late for sabotage, but it still scatters what it hits
  const refused = director.useItem("tv", x, z - TABLE_Z, true);
  if (refused === null) {
    smashTv(x, z);
    const back = propSync.online ? TV_RESTOCK_OTHER : TV_RESTOCK; // you share it online
    removeProp(p, back);
    propSync.note(p, "gone", { v: back });
  }
}

/** Puts a prop back in its place, for everybody. */
function sendHome(p: PropEntry): void {
  respawnProp(p);
  propSync.note(p, "home");
}

/**
 * Online, whoever sets a thing in motion simulates it for both: you, when you walk into it or
 * something of yours hits it.
 */
function takeOver(p: PropEntry, handle: number, name: string | undefined, byCollider: Map<number, PropEntry>): void {
  if (name === PLAYER) return propSync.claim(p);
  const q = byCollider.get(handle);
  if (q && !q.held && propSync.owns(p.id) && p.recent.some((v) => v.length() > JOLT)) propSync.claim(q);
}

/**
 * Finds what `p` started touching in this physics step. onCollisionEnter would miss quick bounces:
 * it runs once per frame, and with several steps in a frame the contact is already over.
 */
function touch(world: ReturnType<typeof useRapier>["world"], p: PropEntry, nameOf: (handle: number) => string | undefined, byCollider: Map<number, PropEntry>): void {
  if (p.body.numColliders() === 0) return;
  const own = p.body.collider(0);
  const before = p.contacts;
  const after: PropEntry["contacts"] = new Map();
  world.contactPairsWith(own, (other) => {
    world.contactPair(own, other, (m) => {
      if (m.numSolverContacts() > 0 && !after.has(other.handle)) after.set(other.handle, m.normal());
    });
  });
  p.contacts = after;
  p.touching = 0;
  for (const handle of after.keys()) if (onTablePart(nameOf(handle))) p.touching++;
  for (const [handle, normal] of after) {
    if (before.has(handle)) continue;
    if (propSync.online) takeOver(p, handle, nameOf(handle), byCollider);
    hit(p, nameOf(handle), normal);
  }
}

/** Bin scoring, and sending props home when they leave play. */
function PropRules() {
  // There is one TV: when the opponent throws it, it's gone from the stand too.
  useEffect(
    () =>
      bus.on("item:used", ({ use, by }) => {
        if (use.item !== "tv" || by === rt.me) return;
        for (const p of roomProps.values()) if (p.kind === "tv" && !p.held && !p.gone) removeProp(p, TV_RESTOCK_OTHER);
      }),
    [],
  );

  useEffect(
    () =>
      bus.on("ball:knocked", ({ ball, prop, mine }) => {
        const what = PROP_LABELS[prop as PropSpawn["kind"]] ?? "something";
        const which = ball === 0 ? "the cue ball" : `the ${ball}`;
        roomToast(mine ? `You knocked ${which} off course` : `${/^[aeiou]/.test(what) ? "An" : "A"} ${what} knocked ${which} off course`);
      }),
    [],
  );

  const { colliderStates } = useRapier();
  useAfterPhysicsStep((world) => {
    const byCollider = new Map<number, PropEntry>();
    if (propSync.online) for (const p of roomProps.values()) if (p.body.numColliders() > 0) byCollider.set(p.body.collider(0).handle, p);
    for (const p of roomProps.values()) {
      if (p.held || p.mount || p.gone) {
        p.contacts.clear();
        continue;
      }
      const v = p.body.linvel();
      p.lastSpeed = Math.hypot(v.x, v.y, v.z);
      const w = p.body.angvel();
      if (p.on) {
        const before = p.recent[0];
        const turn = Math.hypot(w.x - p.spin.x, w.y - p.spin.y, w.z - p.spin.z) * (REACHES[p.kind] ?? 0) * 0.5;
        const jolt = Math.hypot(v.x - before.x, v.y - before.y, v.z - before.z) + turn;
        if (jolt > JOLT) makeSound(p, jolt);
      }
      p.spin.set(w.x, w.y, w.z);
      const oldest = p.recent.pop()!;
      p.recent.unshift(oldest.set(v.x, v.y, v.z));
      const stuck = p.kind === "dart" && p.flying ? flyDart(p.body) : null;
      if (stuck) {
        mountProp(p, stuck.pos, stuck.rot);
        propSync.note(p, "mount", { on: "dartboard", v: 4 });
        sound("board", 0.9, heardAt(stuck.pos.x, stuck.pos.y, stuck.pos.z));
        roomToast(dartScore(stuck.pos.x, stuck.pos.y));
        continue;
      }
      touch(world, p, (handle) => colliderStates.get(handle)?.object.name, byCollider);
    }
  });

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const { halfX: W, halfZ: D, height: H } = ROOM;
    propSync.frame(dt);
    const tvTaken = rt.people.some((b) => b.item === "tv" || b.gesture?.item === "tv"); // in somebody's arms already
    for (const p of roomProps.values()) {
      if (tvTaken && p.kind === "tv" && !p.held && !p.gone) removeProp(p, TV_RESTOCK_OTHER);
      if (p.held) {
        p.armed = p.kind === "tv" && rt.held === p.id;
        p.touching = 0;
        continue;
      }
      syncSolid(p);
      if (p.mount) continue;
      if (p.respawnIn >= 0) {
        p.respawnIn -= Math.min(rawDelta, 1); // real seconds, even at a low frame rate
        if (p.respawnIn < 0) sendHome(p);
        continue;
      }
      if (propSync.follows(p.id)) continue; // somebody else's browser looks after it
      const t = p.body.translation();
      if (Math.abs(t.x) > W + 0.1 || Math.abs(t.z) > D + 0.1 || t.y < -0.2 || t.y > H + 0.1) {
        sendHome(p);
        continue;
      }
      if (p.armed && p.touching > 0 && t.y > TABLE_H && Math.abs(t.x) < HX + TV_OVERHANG && Math.abs(t.z - TABLE_Z) < HZ + TV_OVERHANG) {
        tvLanded(p, t.x, t.z);
        if (p.gone) continue;
      }
      // The TV is wider than the bin, it can only lean on it.
      if (p.kind !== "tv" && t.y < BIN.h * 0.7 && Math.hypot(t.x - BIN.x, t.z - BIN.z) < BIN.r) {
        const n = useRoom.getState().binShots + 1;
        useRoom.setState({ binShots: n });
        sound("bin", 0.6, heardAt(BIN.x, BIN.h, BIN.z));
        propSync.note(p, "move", { on: "score" });
        roomToast(n === 1 ? "In the bin!" : `In the bin! ${n} so far`);
        p.respawnIn = BIN_LINGER;
        continue;
      }
      if (p.rolled >= 0) {
        p.rolled = p.lastSpeed < 0.03 && p.spin.length() < 0.3 ? p.rolled + dt : 0;
        if (p.rolled > DIE_STILL) {
          p.rolled = -1;
          const n = dieUp(p.body.rotation());
          roomToast(n ? `You rolled a ${n}` : "It landed crooked. Roll again");
          if (n) propSync.note(p, "move", { on: "rolled", v: n });
        }
      }
      // Never leave anything lying on a pool table.
      p.tableTime = aboveTable(t) ? p.tableTime + dt : 0;
      if (p.tableTime > TABLE_LINGER) {
        sendHome(p);
        continue;
      }
      // Behind the bar or the sofa: where would the player have to stand to reach it?
      if (p.lastSpeed < 0.1) {
        feet.x = THREE.MathUtils.clamp(t.x, PLAYER_BOUNDS.minX, PLAYER_BOUNDS.maxX);
        feet.z = THREE.MathUtils.clamp(t.z, PLAYER_BOUNDS.minZ, PLAYER_BOUNDS.maxZ);
        resolveTableCollision(feet);
        resolveRoomCollision(feet, WALK.bodyRadius);
        const stranded = Math.hypot(feet.x - t.x, feet.z - t.z) > REACH || t.y > 2.1 || (t.x > 4.9 && Math.abs(t.z - 0.2) < 2);
        const astray = p.kind === "tv" && Math.hypot(t.x - p.spawnPos.x, t.z - p.spawnPos.z) > 0.6;
        const empty = (useRoom.getState().sips[p.id] ?? 0) >= SIPS;
        p.strandedTime = stranded || astray || empty ? p.strandedTime + dt : 0;
        if (p.strandedTime > (stranded ? STRANDED_LINGER : empty ? EMPTY_LINGER : TV_LINGER)) sendHome(p);
      }
    }
  });
  return null;
}

export function RoomPhysics({ shadows, detail }: { shadows: boolean; detail: boolean }) {
  const touched = useRoom((s) => s.touched);
  const people = usePeople();
  return (
    <Physics timeStep={1 / 60} gravity={[0, -9.81, 0]}>
      <StaticWorld />
      <PlayerBody />
      {people.map((b) => (
        <CharacterBody key={`${b.slot} ${b.userId}`} body={b} />
      ))}
      <BallBodies />
      {PROP_SPAWNS.filter((s) => detail || !s.detail || touched[s.id]).map((s) => (
        <Prop key={s.id} spawn={s} shadows={shadows} />
      ))}
      <PropRules />
      <Interact />
    </Physics>
  );
}
