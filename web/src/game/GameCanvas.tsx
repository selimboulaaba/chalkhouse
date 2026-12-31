"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useState } from "react";
import * as THREE from "three";
import { COSMETICS } from "@/lib/economy";
import { useSettings } from "@/lib/settings";
import { rt } from "./core/runtime";
import { useGame, type AvatarLook } from "./core/store";
import { AimGuide, KitchenLine } from "./scene/AimGuide";
import { PocketFx } from "./scene/PocketFx";
import { Avatar } from "./scene/Avatar";
import { Balls } from "./scene/Balls";
import { Cue } from "./scene/Cue";
import { Hall } from "./scene/Hall";
import { HandItems } from "./scene/items/HandItems";
import { Hazards } from "./scene/items/Hazards";
import { ItemFx } from "./scene/items/ItemFx";
import { Projectiles } from "./scene/items/Projectiles";
import { SmokeClouds } from "./scene/items/SmokeClouds";
import { Table } from "./scene/Table";
import { wireAudio } from "./systems/audio";
import { FpsProbe } from "./systems/fps";
import { wireItemSfx } from "./systems/itemSfx";
import { Rig } from "./systems/Rig";

const FALLBACK_LOOK: AvatarLook = { color: "#C9A04E", hat: "none", cue: "walnut" };
/** Adaptive resolution never drops below this fraction of the chosen resolution. */
const ADAPTIVE_FLOOR = 0.6;

/** Applies the resolution to the renderer whenever it changes. */
function DprSync({ dpr }: { dpr: number }) {
  const setDpr = useThree((s) => s.setDpr);
  useEffect(() => setDpr(dpr), [dpr, setDpr]);
  return null;
}

export function GameCanvas() {
  const control = useGame((s) => s.control);
  const seats = useGame((s) => s.seats);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const resolutionScale = useSettings((s) => s.resolutionScale);
  const maxPixelRatio = useSettings((s) => s.maxPixelRatio);
  const adaptive = useSettings((s) => s.adaptiveResolution);
  const shadows = useSettings((s) => s.shadows);
  const antialias = useSettings((s) => s.antialias);
  const fov = useSettings((s) => s.fov);
  const roomDetail = useSettings((s) => s.roomDetail);
  const showFps = useSettings((s) => s.showFps);
  // 1 = full chosen resolution; adaptive mode lowers it while the frame rate struggles.
  const [adaptFactor, setAdaptFactor] = useState(1);

  useEffect(() => wireAudio(), []);
  useEffect(() => wireItemSfx(), []);

  const deviceRatio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const dpr = Math.max(0.5, Math.min(deviceRatio, maxPixelRatio) * resolutionScale * (adaptive ? adaptFactor : 1));

  const me = seats[mySeat];
  const rival = mode === "practice" ? null : seats[1 - mySeat];
  const engine = rt.engine;
  // Your own table wears your cloth, whoever you play against.
  const cloth = COSMETICS.cloth.find((c) => c.id === me?.avatar.cloth)?.color;

  return (
    <Canvas
      // Anti-aliasing and the shadow map can only be set when the renderer is created.
      key={`${antialias}-${shadows === "off" ? "noshadow" : "shadow"}`}
      shadows={shadows === "off" ? false : "percentage"}
      dpr={dpr}
      gl={{ antialias, powerPreference: "high-performance" }}
      camera={{ fov, near: 0.03, far: 60, position: [-4, 2.4, 3] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.2;
      }}
      style={{ position: "absolute", inset: 0, touchAction: "none" }}
    >
      {adaptive && (
        <PerformanceMonitor
          onDecline={() => setAdaptFactor((f) => Math.max(ADAPTIVE_FLOOR, f - 0.1))}
          onIncline={() => setAdaptFactor((f) => Math.min(1, f + 0.1))}
        />
      )}
      <DprSync dpr={dpr} />
      {showFps && <FpsProbe />}
      <color attach="background" args={["#101012"]} />
      <fog attach="fog" args={["#101012", 9, 18]} />
      <Suspense fallback={null}>
        <Hall shadows={shadows} roomDetail={roomDetail} />
        {engine && control !== "loading" && (
          <>
            <Table table={engine.table} cloth={cloth} />
            <Balls />
            <Cue body={rt.me} cue={me?.avatar.cue} />
            {rival && <Cue body={rt.other} cue={rival.avatar.cue} />}
            <AimGuide />
            <KitchenLine />
            <PocketFx />
            <Hazards />
            <SmokeClouds />
            <Projectiles />
            <HandItems />
            <ItemFx />
          </>
        )}
        <Avatar body={rt.me} look={me?.avatar ?? FALLBACK_LOOK} name={me?.name} showTag={false} />
        {rival && <Avatar body={rt.other} look={rival.avatar} name={rival.name} />}
      </Suspense>
      <Rig />
    </Canvas>
  );
}
