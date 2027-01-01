"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects by design. */

import { useGLTF } from "@react-three/drei";
import { createPortal, useFrame } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { animationsUrl, characterUrl, resolveCharacter, type CharacterInfo } from "@/lib/characters";
import { GESTURES } from "../core/gestures";
import type { AvatarRuntime } from "../core/runtime";
import { rt } from "../core/runtime";
import type { AvatarLook } from "../core/store";
import { loseHead } from "./characters/firstPerson";
import { applyPose, eyeHeight, handOnCue, findBones, type PoseWeights } from "./characters/pose";
import { Hat } from "./Hats";

type Props = { body: AvatarRuntime; look: AvatarLook; name?: string; showTag?: boolean };

/** Both packs stand a little taller than the room was built for. */
const SCALE = { m: 0.965, w: 0.935 };
/** Ground speed of the walk and run clips at normal rate, meters per second. */
const CLIP_SPEED = { m: { walk: 1.21, run: 2.42 }, w: { walk: 0.99, run: 2.0 } };

/** Hats that leave the top of the hair in view. */
const OPEN_HATS = new Set(["none", "crown", "party", "halo"]);

const shadowGeo = new THREE.CircleGeometry(0.34, 32);
const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.3, depthWrite: false });
const bakedMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color().setScalar(1.4), roughness: 0.78 });

/** Frame order: camera (Rig), cue, then bodies, then the characters whose hands go on the cue. */
const ORDER = { body: -20, character: -10 };

/** Pool player: a rigged character with walk and run clips, plus shooting, carrying and item poses. */
export function Avatar({ body, look, name, showTag = true }: Props) {
  const root = useRef<THREE.Group>(null);
  const info = resolveCharacter(look.character, name ?? look.color);

  useFrame((_, delta) => {
    const r = root.current;
    if (!r) return;
    r.visible = body.visible && !body.blocking;
    if (!body.visible) return;
    follow(body, delta);
    r.position.copy(body.pos);
    r.rotation.y = body.yaw;
  }, ORDER.body);

  return (
    <group ref={root}>
      <mesh geometry={shadowGeo} material={shadowMat} rotation-x={-Math.PI / 2} position={[0, 0.002, 0]} />
      <ModelBoundary key={info.id}>
        <Suspense fallback={null}>
          <Character info={info} body={body} look={look} />
        </Suspense>
      </ModelBoundary>
      {showTag && name && <NameTag name={name} />}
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

/** Scripted moves (bot walking, remote smoothing). */
function follow(body: AvatarRuntime, delta: number): void {
  if (!body.target) {
    if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-8 * delta));
    return;
  }
  const dx = body.target.x - body.pos.x;
  const dz = body.target.z - body.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > 0.02) {
    const step = Math.min(d, Math.max(1.6 * delta, d * Math.min(1, delta * 6)));
    body.pos.x += (dx / d) * step;
    body.pos.z += (dz / d) * step;
    body.speed = step / Math.max(delta, 1e-3);
    if (d > 0.15) body.yaw = lerpAngle(body.yaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * delta));
    if (body.anim !== "aim") body.anim = "walk";
  } else {
    body.speed = 0;
    if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-8 * delta));
    if (body.anim === "walk") body.anim = "idle";
  }
}

function Character({ info, body, look }: { info: CharacterInfo; body: AvatarRuntime; look: AvatarLook }) {
  const model = useGLTF(characterUrl(info.id), false, true);
  const clips = useGLTF(animationsUrl(info.set), false, true).animations;

  const mine = body === rt.me;

  const rig = useMemo(() => {
    const scene = SkeletonUtils.clone(model.scene);
    if (mine) loseHead(scene);
    const tint = new THREE.MeshStandardMaterial({ roughness: 0.78 });
    const gear: THREE.Object3D[] = [];
    const hair: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name === "own-shadow") return;
      const part = (o.material as THREE.Material).name;
      o.castShadow = !mine; // yours is cast by the copy that still has a head
      // The pose moves far from the bind pose the bounds are made from.
      o.frustumCulled = false;
      o.material = part === "tint" ? tint : bakedMat;
      if (part === "gear") gear.push(o);
      if (part === "hair") hair.push(o);
    });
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
    return { scene, tint, gear, hair, bones, mixer, actions, clean, posed: false, measured: false };
  }, [model.scene, clips, mine]);

  useEffect(() => {
    // Started here too: React may run the cleanup and mount again with the same rig.
    for (const a of Object.values(rig.actions)) a.play();
    return () => {
      rig.mixer.stopAllAction();
      rig.tint.dispose();
    };
  }, [rig]);

  useEffect(() => {
    rig.tint.color.set(look.color);
    for (const g of rig.gear) g.visible = look.hat === "none";
    for (const h of rig.hair) h.visible = OPEN_HATS.has(look.hat);
  }, [rig, look.color, look.hat]);

  const pose = useRef<PoseWeights>({ lean: 0, carry: 0, both: 0, cue: 1, move: 0 });
  const gait = useRef({ walk: 0, run: 0 });

  // Runs after Avatar's own frame callback has moved the group.
  useFrame((_, dt) => {
    if (!body.visible) return;
    const delta = Math.min(dt, 0.1);
    const p = pose.current;
    const g = gait.current;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * delta));

    g.walk = ease(g.walk, body.anim === "walk" ? 1 : 0, 10);
    g.run = ease(g.run, body.anim === "jog" ? 1 : 0, 10);
    const { idle, walk, run } = rig.actions;
    idle.setEffectiveWeight(Math.max(0, 1 - g.walk - g.run));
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
    }
    applyPose(rig.bones, rig.scene, body, p);
  }, ORDER.character);

  return (
    <>
      <primitive object={rig.scene} scale={SCALE[info.set]} />
      {!mine && look.hat !== "none" && createPortal(<Hat id={look.hat} color={look.color} body={body} />, rig.bones.HatAt)}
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
