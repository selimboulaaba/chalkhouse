"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects by design. */

import { useGLTF } from "@react-three/drei";
import { createPortal, useFrame } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { animationsUrl, characterUrl, resolveCharacter, resolveClothes, type CharacterInfo } from "@/lib/characters";
import { CROUCH } from "../core/crouch";
import { GESTURES } from "../core/gestures";
import { wrapAngle } from "../core/geometry";
import type { AvatarRuntime } from "../core/runtime";
import { rt } from "../core/runtime";
import { useGame, type AvatarLook } from "../core/store";
import { buildModel, SCALE } from "./characters/model";
import { applyPose, crouchedEyeHeight, eyeHeight, handOnCue, findBones, type PoseWeights } from "./characters/pose";
import { DETAIL_RANGE } from "./detail";
import { Glasses } from "./Glasses";
import { Hat } from "./Hats";

type Props = { body: AvatarRuntime; look: AvatarLook; name?: string; showTag?: boolean };

/** Ground speed of the walk and run clips at normal rate, meters per second. */
const CLIP_SPEED = { m: { walk: 1.21, run: 2.42 }, w: { walk: 0.99, run: 2.0 } };

const shadowGeo = new THREE.CircleGeometry(0.34, 32);
const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.3, depthWrite: false });

/** Names of people further away than this (m) aren't shown. */
const TAG_RANGE = 9;
/** Characters further away than this (m) are posed every other frame, or every fourth. */
const LESS_OFTEN = { half: 5.5, quarter: 9 };
const ahead = new THREE.Vector3();

/** How many frames a character can keep its pose: far away or behind you nobody sees the difference. */
function poseEvery(body: AvatarRuntime, camera: THREE.Camera): number {
  camera.getWorldDirection(ahead);
  const dx = body.pos.x - camera.position.x;
  const dz = body.pos.z - camera.position.z;
  const d = Math.hypot(dx, dz);
  if (d > 1.5 && dx * ahead.x + dz * ahead.z < 0) return 6;
  return d > LESS_OFTEN.quarter ? 4 : d > LESS_OFTEN.half ? 2 : 1;
}

/** Closer than this (m) you may see their shadow while they stand behind you. */
const SHADOW_NEAR = 3;
/** Seconds between looks at how far away somebody is. */
const DETAIL_EVERY = 0.4;

const frustum = new THREE.Frustum();
const view = new THREE.Matrix4();
const around = new THREE.Sphere(new THREE.Vector3(), 1.5);

/** Skinned meshes aren't culled one by one (their bounds don't follow the bones), so people are as a whole. */
function inView(body: AvatarRuntime, camera: THREE.Camera): boolean {
  around.center.set(body.pos.x, 1, body.pos.z);
  if (around.center.distanceTo(camera.position) < SHADOW_NEAR) return true;
  view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return frustum.setFromProjectionMatrix(view).intersectsSphere(around);
}

/** Switches the shadows of everything under `o` on or off. */
function castShadows(o: THREE.Object3D, on: boolean): void {
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    m.userData.casts ??= m.castShadow;
    m.castShadow = on && m.userData.casts;
  });
}

/** Frame order: camera (Rig), cue, then bodies, then the characters whose hands go on the cue. */
const ORDER = { body: -20, character: -10 };

/** Pool player: a rigged character with walk and run clips, plus shooting, carrying and item poses. */
export function Avatar({ body, look, name, showTag = true }: Props) {
  const root = useRef<THREE.Group>(null);
  const tag = useRef<THREE.Group>(null);
  const detailIn = useRef(0);
  const info = resolveCharacter(look.character, name ?? look.color);

  useFrame(({ camera }, delta) => {
    const r = root.current;
    if (!r) return;
    r.visible = body.visible && !body.blocking;
    if (!body.visible) return;
    if (useGame.getState().mode !== "bot") follow(body, delta); // the bot walks by itself: botWalk.ts
    r.position.copy(body.pos);
    r.rotation.y = body.yaw;
    if (body !== rt.me) {
      r.visible &&= inView(body, camera);
      detailIn.current -= delta;
      if (detailIn.current <= 0) {
        detailIn.current = DETAIL_EVERY;
        castShadows(r, camera.position.distanceTo(body.pos) < DETAIL_RANGE);
      }
    }
    if (tag.current) tag.current.visible = camera.position.distanceToSquared(body.pos) < TAG_RANGE ** 2;
    tag.current?.position.set(0, -body.crouch * CROUCH.head.down, body.crouch * CROUCH.head.forward);
  }, ORDER.body);

  return (
    <group ref={root}>
      <mesh geometry={shadowGeo} material={shadowMat} rotation-x={-Math.PI / 2} position={[0, 0.002, 0]} />
      <ModelBoundary key={info.id}>
        <Suspense fallback={null}>
          <Character info={info} body={body} look={look} />
        </Suspense>
      </ModelBoundary>
      <group ref={tag}>{showTag && name && <NameTag name={name} />}</group>
    </group>
  );
}

/** If a model fails to download, the game goes on with just the name tag and shadow. */
class ModelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    console.warn(`Character model failed to load: ${e.message}`);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Online: smooths the moves the others send. */
function follow(body: AvatarRuntime, delta: number): void {
  let heading = 0;
  if (!body.target) {
    if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-8 * delta));
    return;
  }
  const dx = body.target.x - body.pos.x;
  const dz = body.target.z - body.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > 0.02) {
    // Never slower than this, or the last bit takes forever. Crouching is slow anyway.
    const step = Math.min(d, Math.max((body.crouching ? 0.4 : 1.6) * delta, d * Math.min(1, delta * 6)));
    body.pos.x += (dx / d) * step;
    body.pos.z += (dz / d) * step;
    body.speed = step / Math.max(delta, 1e-3);
    if (body.crouching) {
      // Sneaking along the table, they keep looking at it: the legs go sideways, like yours (Rig.tsx).
      if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-10 * delta));
      heading = wrapAngle(Math.atan2(dx, dz) - body.yaw);
    } else if (d > 0.15) body.yaw = lerpAngle(body.yaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * delta));
    if (body.anim !== "aim") body.anim = "walk";
  } else {
    body.speed = 0;
    if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-8 * delta));
    if (body.anim === "walk") body.anim = "idle";
  }
  body.backwards = Math.abs(heading) > 1.75;
  if (body.backwards) heading = wrapAngle(heading + Math.PI);
  body.stride += (heading - body.stride) * (1 - Math.exp(-10 * delta));
}

function Character({ info, body, look }: { info: CharacterInfo; body: AvatarRuntime; look: AvatarLook }) {
  const { top: topId, bottom: bottomId, shoes: shoesId } = resolveClothes(look, info);
  const model = useGLTF(characterUrl(info.id), false, true).scene;
  const top = useGLTF(characterUrl(topId), false, true).scene;
  const bottom = useGLTF(characterUrl(bottomId), false, true).scene;
  const shoes = useGLTF(characterUrl(shoesId), false, true).scene;
  const clips = useGLTF(animationsUrl(info.set), false, true).animations;

  const mine = body === rt.me;

  const rig = useMemo(() => {
    const other = (from: THREE.Group) => (from === model ? undefined : from);
    const built = buildModel(model, { top: other(top), bottom: other(bottom), shoes: other(shoes) }, { top: topId, bottom: bottomId, shoes: shoesId }, mine);
    const { scene } = built;
    const clipOf = (n: string) => {
      const clip = clips.find((c) => c.name === n);
      if (!clip) throw new Error(`Missing "${n}" animation`);
      return clip;
    };
    const bones = findBones(scene, clipOf("idle"));

    const mixer = new THREE.AnimationMixer(scene);
    const action = (n: string) => mixer.clipAction(clipOf(n)).play();
    const actions = { idle: action("idle"), walk: action("walk"), run: action("run") };
    actions.walk.setEffectiveWeight(0);
    actions.run.setEffectiveWeight(0);
    // The clips' own pose, kept apart from what applyPose adds.
    const clean: { bone: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.Bone) clean.push({ bone: o, pos: o.position.clone(), quat: o.quaternion.clone() });
    });
    return { ...built, bones, mixer, actions, clean, posed: false, measured: false };
  }, [model, top, bottom, shoes, topId, bottomId, shoesId, clips, mine]);

  useEffect(() => {
    // Started here too: React may run the cleanup and mount again with the same rig.
    for (const a of Object.values(rig.actions)) a.play();
    return () => void rig.mixer.stopAllAction();
  }, [rig]);

  useEffect(() => {
    rig.paint(look);
  }, [rig, look]);

  const pose = useRef<PoseWeights>({ lean: 0, still: 1, carry: 0, both: 0, cue: 1, move: 0 });
  const gait = useRef({ walk: 0, run: 0 });

  const skipped = useRef({ frames: body.slot, time: 0 }); // not everybody in the same frame

  // Runs after Avatar's own frame callback has moved the group.
  useFrame(({ camera }, dt) => {
    if (!body.visible) return;
    const skip = skipped.current;
    skip.time += dt;
    if (!mine && body.rigged && ++skip.frames < poseEvery(body, camera)) return;
    const delta = Math.min(skip.time, 0.1);
    skip.frames = skip.time = 0;
    const p = pose.current;
    const g = gait.current;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * delta));

    g.walk = ease(g.walk, body.anim === "walk" ? 1 : 0, 10);
    g.run = ease(g.run, body.anim === "jog" ? 1 : 0, 10);
    const { idle, walk, run } = rig.actions;
    p.still = Math.max(0, 1 - g.walk - g.run);
    idle.setEffectiveWeight(p.still);
    walk.setEffectiveWeight(g.walk);
    run.setEffectiveWeight(g.run);
    // Steps match the ground speed, so the feet don't slide.
    const rate = CLIP_SPEED[info.set];
    const s = SCALE[info.set];
    const dir = body.backwards ? -1 : 1;
    walk.setEffectiveTimeScale(dir * THREE.MathUtils.clamp(body.speed / (rate.walk * s), 0.6, 2.2));
    run.setEffectiveTimeScale(dir * THREE.MathUtils.clamp(body.speed / (rate.run * s), 0.6, 1.8));
    // The mixer skips bones whose value didn't change, so undo last frame's pose first.
    if (rig.posed) {
      for (const c of rig.clean) {
        c.bone.position.copy(c.pos);
        c.bone.quaternion.copy(c.quat);
      }
    }
    rig.mixer.update(delta);

    const move = body.gesture;
    const def = move && GESTURES[move.kind];
    p.lean = mine ? rt.eye.lean : ease(p.lean, body.anim === "aim" ? 1 : 0, 6);
    p.carry = ease(p.carry, body.carrying && !body.both ? 1 : 0, 14);
    p.both = ease(p.both, body.carrying && body.both ? 1 : 0, 14);
    p.cue = body.cue.shown ? handOnCue(body.cue.sling) : 0;
    // In quickly, and back to the arm's own swing over the last bit of the move.
    if (move && def) {
      p.move = THREE.MathUtils.smoothstep(move.t, def.from, def.from + 0.1) * (1 - THREE.MathUtils.smoothstep(move.t, def.end - 0.22, def.end));
    } else p.move = ease(p.move, 0, 20);

    for (const c of rig.clean) {
      c.pos.copy(c.bone.position);
      c.quat.copy(c.bone.quaternion);
    }
    rig.posed = true;
    rig.scene.position.set(0, 0, 0);
    rig.scene.updateWorldMatrix(true, true);
    if (mine && !rig.measured) {
      rig.measured = true;
      rt.eye.height = eyeHeight(rig.bones);
      rt.eye.crouched = crouchedEyeHeight(rig.bones, body);
      for (const c of rig.clean) {
        c.bone.position.copy(c.pos);
        c.bone.quaternion.copy(c.quat);
      }
      rig.scene.updateWorldMatrix(true, true);
    }
    applyPose(rig.bones, rig.scene, body, p);
  }, ORDER.character);

  return (
    <>
      <primitive object={rig.scene} scale={SCALE[info.set]} />
      {!mine && look.hat !== "none" && createPortal(<Hat id={look.hat} color={look.hat_color} fit={rig.fit} body={body} />, rig.bones.HatAt)}
      {!mine && createPortal(<Glasses id={look.glasses} fit={rig.fit} />, rig.bones.HatAt)}
    </>
  );
}

function lerpAngle(a: number, b: number, t: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

/** Pill-shaped name label drawn to a canvas, always facing the camera at a constant size. */
function NameTag({ name }: { name: string }) {
  const { map, aspect } = useMemo(() => {
    const c = document.createElement("canvas");
    const g = c.getContext("2d")!;
    const font = '600 44px "Instrument Sans", "Helvetica Neue", Arial, sans-serif';
    g.font = font;
    const w = Math.ceil(g.measureText(name).width) + 56;
    c.width = w;
    c.height = 72;
    g.font = font;
    g.fillStyle = "rgba(20,20,22,0.88)";
    g.beginPath();
    g.roundRect(2, 2, w - 4, 68, 34);
    g.fill();
    g.strokeStyle = "rgba(245,245,246,0.3)";
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = "#F5F5F6";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name, w / 2, 38);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { map: t, aspect: w / 72 };
  }, [name]);
  return (
    <sprite position={[0, 2.08, 0]} scale={[0.028 * aspect, 0.028, 1]} renderOrder={5}>
      <spriteMaterial map={map} transparent depthWrite={false} sizeAttenuation={false} />
    </sprite>
  );
}
