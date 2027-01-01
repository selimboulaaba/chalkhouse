'use client';

import { useGLTF } from '@react-three/drei';
import { Canvas, createPortal, useFrame } from '@react-three/fiber';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import * as THREE from 'three';
import { Glasses } from '@/game/scene/Glasses';
import { Hat } from '@/game/scene/Hats';
import { SCALE, buildModel } from '@/game/scene/characters/model';
import { animationsUrl, characterUrl, resolveClothes, type CharacterInfo } from '@/lib/characters';
import type { Avatar } from '@/lib/types';

const STILL = { anim: 'idle', speed: 0 } as const;
const START_TURN = -0.35;

function Player({ avatar, info, turn, still }: { avatar: Avatar; info: CharacterInfo; turn: { current: number }; still: boolean }) {
  const { top: topId, bottom: bottomId, shoes: shoesId } = resolveClothes(avatar, info);
  const model = useGLTF(characterUrl(info.id), false, true).scene;
  const top = useGLTF(characterUrl(topId), false, true).scene;
  const bottom = useGLTF(characterUrl(bottomId), false, true).scene;
  const shoes = useGLTF(characterUrl(shoesId), false, true).scene;
  const clips = useGLTF(animationsUrl(info.set), false, true).animations;
  const group = useRef<THREE.Group>(null);

  const rig = useMemo(() => {
    const other = (from: THREE.Group) => (from === model ? undefined : from);
    const built = buildModel(model, { top: other(top), bottom: other(bottom), shoes: other(shoes) }, { top: topId, bottom: bottomId, shoes: shoesId });
    return { ...built, mixer: new THREE.AnimationMixer(built.scene), head: built.scene.getObjectByName('HatAt')! };
  }, [model, top, bottom, shoes, topId, bottomId, shoesId]);

  useEffect(() => {
    const idle = clips.find((c) => c.name === 'idle');
    if (idle) rig.mixer.clipAction(idle).play();
    return () => void rig.mixer.stopAllAction();
  }, [rig, clips]);

  useEffect(() => rig.paint(avatar), [rig, avatar]);

  useFrame((_, dt) => {
    // With reduced motion they stand still, but can be turned.
    rig.mixer.update(still ? 0 : Math.min(dt, 0.1));
    if (group.current) group.current.rotation.y += (turn.current - group.current.rotation.y) * (1 - Math.exp(-12 * dt));
  });

  return (
    <group ref={group} rotation-y={START_TURN}>
      <primitive object={rig.scene} scale={SCALE[info.set]} />
      {avatar.hat !== 'none' && createPortal(<Hat id={avatar.hat} color={avatar.hat_color} fit={rig.fit} body={STILL} />, rig.head)}
      {createPortal(<Glasses id={avatar.glasses} fit={rig.fit} />, rig.head)}
    </group>
  );
}

/** No WebGL or a failed download: the still picture is enough. */
class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function LookCanvas({ avatar, character, fallback }: { avatar: Avatar; character: CharacterInfo; fallback: ReactNode }) {
  const turn = useRef(START_TURN);
  const from = useRef<{ x: number; turn: number } | null>(null);
  const [quiet] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, turn: turn.current };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current) turn.current = from.current.turn + (e.clientX - from.current.x) * 0.012;
  };
  const onUp = () => {
    from.current = null;
  };

  return (
    <Boundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Canvas
          style={{ position: 'absolute', inset: 0, touchAction: 'pan-y' }}
          dpr={[1, 2]}
          camera={{ position: [0, 1.15, 5.6], fov: 22 }}
          onCreated={({ camera }) => camera.lookAt(0, 0.96, 0)}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-hidden="true"
        >
          <hemisphereLight args={['#ffffff', '#8a8a92', 2]} />
          <directionalLight position={[1.5, 2.5, 3]} intensity={2} />
          <directionalLight position={[-2, 2, -2]} intensity={1} />
          <Suspense fallback={null}>
            <Player avatar={avatar} info={character} turn={turn} still={quiet} />
          </Suspense>
        </Canvas>
      </Suspense>
    </Boundary>
  );
}
