"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useState } from "react";
import * as THREE from "three";
import { COSMETICS } from "@/lib/economy";
import { isSnooker } from "@/lib/games";
import { DEFAULT_SETTINGS, useSettings } from "@/lib/settings";
import { rt } from "./core/runtime";
import { useGame, type AvatarLook } from "./core/store";
import { AimGuide, KitchenLine, TargetRing } from "./scene/AimGuide";
import { TableMarks } from "./scene/TableMarks";
import { PocketFx } from "./scene/PocketFx";
import { Avatar } from "./scene/Avatar";
import { Balls } from "./scene/Balls";
import { Cue } from "./scene/Cue";
import { Hall } from "./scene/Hall";
import { Cigarettes } from "./scene/items/Cigarettes";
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
/** Denser screens than this cost a lot more and look the same. */
const MAX_PIXEL_RATIO = 2;
/** One object for good: a new one makes the canvas replace the camera. Rig.tsx drives it, field of view included. */
const CAMERA_SETUP = { fov: DEFAULT_SETTINGS.fov, near: 0.03, far: 60, position: [-4, 2.4, 3] as [number, number, number] };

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
  const rules = useGame((s) => s.rules);
  const resolutionScale = useSettings((s) => s.resolutionScale);
  const adaptive = useSettings((s) => s.adaptiveResolution);
  const shadows = useSettings((s) => s.shadows);
  const antialias = useSettings((s) => s.antialias);
  const roomDetail = useSettings((s) => s.roomDetail);
  const showFps = useSettings((s) => s.showFps);
  // 1 = full chosen resolution; adaptive mode lowers it while the frame rate struggles.
  const [adaptFactor, setAdaptFactor] = useState(1);

  useEffect(() => wireAudio(), []);
  useEffect(() => wireItemSfx(), []);

  const deviceRatio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const dpr = Math.max(0.5, Math.min(deviceRatio, MAX_PIXEL_RATIO) * resolutionScale * (adaptive ? adaptFactor : 1));

  const me = seats[mySeat];
  const rival = mode === "practice" ? null : seats[1 - mySeat];
  const engine = rt.engine;
  // Your own table wears your cloth, whoever you play against.
  const mine = me?.avatar.cloth;
  // Snooker is played on green: the free blue is for pool.
  const clothId = isSnooker(rules) && (!mine || mine === "blue") ? "green" : mine;
  const cloth = COSMETICS.cloth.find((c) => c.id === clothId)?.color;

  return (
    <Canvas
      // Anti-aliasing can only be set when the renderer is created.
      key={antialias ? "smooth" : "jagged"}
      // Always on: with shadows off no light casts any (Hall.tsx), which costs nothing.
      shadows="percentage"
      dpr={dpr}
      gl={{ antialias, powerPreference: "high-performance" }}
      camera={CAMERA_SETUP}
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
            <Table key={rules} table={engine.table(rules)} cloth={cloth} />
            <TableMarks />
            <Balls />
            <Cue body={rt.me} cue={me?.avatar.cue} />
            {rival && <Cue body={rt.other} cue={rival.avatar.cue} />}
            <TargetRing />
            <AimGuide />
            <KitchenLine />
            <PocketFx />
            <Hazards />
            <SmokeClouds />
            <Projectiles />
            <HandItems />
            <Cigarettes />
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
