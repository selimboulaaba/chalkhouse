"use client";

import { AdaptiveDpr, PerformanceMonitor } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { CAMERA } from "./core/constants";
import { rt } from "./core/runtime";
import { useGame, type AvatarLook } from "./core/store";
import { AimGuide, KitchenLine } from "./scene/AimGuide";
import { Avatar } from "./scene/Avatar";
import { Balls } from "./scene/Balls";
import { Cue } from "./scene/Cue";
import { Hall } from "./scene/Hall";
import { Table } from "./scene/Table";
import { wireAudio } from "./systems/audio";
import { Rig } from "./systems/Rig";

export type Quality = "low" | "medium" | "high";
type Props = { quality: Quality; sensitivity: number; invertY: boolean };

const FALLBACK_LOOK: AvatarLook = { color: "#C9A04E", hat: "none", cue: "walnut" };

export function GameCanvas({ quality, sensitivity, invertY }: Props) {
  const control = useGame((s) => s.control);
  const seats = useGame((s) => s.seats);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const [dprCap, setDprCap] = useState(quality === "high" ? 2 : quality === "medium" ? 1.5 : 1);
  const settings = useMemo(() => ({ sensitivity, invertY }), [sensitivity, invertY]);
  useEffect(() => wireAudio(), []);

  const me = seats[mySeat];
  const other = seats[1 - mySeat];
  const engine = rt.engine;

  return (
    <Canvas
      shadows="percentage"
      dpr={[1, dprCap]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: CAMERA.fov, near: 0.03, far: 60, position: [-4, 2.4, 3] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.2;
      }}
      style={{ position: "absolute", inset: 0, touchAction: "none" }}
    >
      <PerformanceMonitor onDecline={() => setDprCap((d) => Math.max(1, d - 0.5))} />
      <AdaptiveDpr pixelated={false} />
      <color attach="background" args={["#0F2D57"]} />
      <fog attach="fog" args={["#0F2D57", 9, 18]} />
      <Suspense fallback={null}>
        <Hall quality={quality} />
        {engine && control !== "loading" && (
          <>
            <Table table={engine.table} />
            <Balls />
            <Cue myCue={me?.avatar.cue} />
            <AimGuide />
            <KitchenLine />
          </>
        )}
        <Avatar body={rt.me} look={me?.avatar ?? FALLBACK_LOOK} name={me?.name} showTag={false} />
        {(mode === "bot" || mode === "online") && other && <Avatar body={rt.other} look={other.avatar} name={other.name} />}
      </Suspense>
      <Rig settings={settings} />
    </Canvas>
  );
}
