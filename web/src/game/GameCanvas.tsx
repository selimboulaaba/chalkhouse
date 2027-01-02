"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { COSMETICS } from "@/lib/economy";
import { isSnooker } from "@/lib/games";
import { DEFAULT_SETTINGS, useSettings } from "@/lib/settings";
import { useHall } from "./core/hallStore";
import { rt } from "./core/runtime";
import { ROOM_TABLES, TABLE_Z, type TableSpec } from "./core/tables";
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
import { TableSign } from "./scene/TableSign";
import { usePeople } from "./scene/usePeople";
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

/** What belongs to the table you are at, measured from its middle. */
function AtTable({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => void group.current?.position.setZ(TABLE_Z), -30);
  return <group ref={group}>{children}</group>;
}

/**
 * One table of the room with everything on it. `spec` and `z` are handed down because ROOM_TABLES changes on the way out of a
 * room, a moment before this is gone.
 */
function PlacedTable({ table, spec, z, cloth: mine }: { table: number; spec: TableSpec; z: number; cloth?: string }) {
  const online = useGame((s) => s.mode === "online");
  const here = useGame((s) => (s.table === table ? s.rules : null));
  const elsewhere = useHall((s) => s.tables[table].rules);
  const rules = here ?? elsewhere;
  // Snooker is played on green: the free blue is for pool.
  const clothId = isSnooker(rules) && (!mine || mine === "blue") ? "green" : mine;
  const cloth = COSMETICS.cloth.find((c) => c.id === clothId)?.color;
  const geometry = rt.engine?.table(rules);
  // The same for all games on one table, so choosing another one doesn't build it again.
  const [shape] = useState(geometry);
  if (!shape) return null;
  return (
    <group position={[0, 0, z]}>
      <Table table={shape} spec={spec} cloth={cloth} />
      <TableMarks spec={spec} />
      <Balls table={table} spec={spec} rules={rules} z={z} />
      <Hazards table={table} spec={spec} geometry={shape} z={z} />
      <SmokeClouds table={table} spec={spec} />
      {online && <TableSign table={table} spec={spec} />}
    </group>
  );
}

/** Everybody else, with their cues. */
function People() {
  const people = usePeople();
  const online = useGame((s) => s.mode === "online");
  const rival = useGame((s) => s.seats[1]);
  const users = useHall((s) => s.people);
  return people.map((body) => {
    const user = online ? users.find((p) => p.slot === body.slot)?.user : null;
    const look = user?.avatar ?? rival?.avatar;
    const name = online ? (user?.username ?? "Player") : rival?.name;
    if (!look) return null;
    return (
      <group key={`${body.slot} ${body.userId}`}>
        <Cue body={body} cue={look.cue} />
        <Avatar body={body} look={look} name={name} />
      </group>
    );
  });
}

export function GameCanvas() {
  const control = useGame((s) => s.control);
  const ready = useGame((s) => s.ready);
  const seats = useGame((s) => s.seats);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const myTable = useGame((s) => s.table);
  const online = mode === "online";
  const myself = useHall((s) => s.people.find((p) => p.slot === s.you)?.user);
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

  const look = online ? myself?.avatar : seats[mySeat]?.avatar;
  const engine = rt.engine;
  // In the hall fog starts behind the furthest table you'd want to watch.
  const [near, far] = online ? [14, 30] : [9, 18];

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
      <fog attach="fog" key={near} args={["#101012", near, far]} />
      <Suspense fallback={null}>
        {ready && <Hall key={online ? "hall" : "small"} shadows={shadows} roomDetail={roomDetail} />}
        {engine && control !== "loading" && (
          <>
            {ROOM_TABLES.map(({ spec, z }, i) => (
              // Your own table wears your cloth, whoever you play against.
              <PlacedTable key={`${i} ${spec.kind}`} table={i} spec={spec} z={z} cloth={!online || (i === myTable && mySeat >= 0) ? look?.cloth : undefined} />
            ))}
            <Cue body={rt.me} cue={look?.cue} />
            <AtTable>
              <TargetRing />
              <AimGuide />
              <KitchenLine />
            </AtTable>
            <PocketFx />
            <Projectiles />
            <HandItems />
            <Cigarettes />
            <ItemFx />
          </>
        )}
        <Avatar body={rt.me} look={look ?? FALLBACK_LOOK} name={online ? (myself?.username ?? undefined) : seats[mySeat]?.name} showTag={false} />
        {ready && <People />}
      </Suspense>
      <Rig />
    </Canvas>
  );
}
