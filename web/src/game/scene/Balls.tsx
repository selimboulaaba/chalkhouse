"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BALL_R, BALL_Y, FRAME_STRIDE } from "../core/constants";
import { bus } from "../core/events";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { ballTexture } from "./textures";

const SETTLE_PAUSE = 0.35;
const DROP_TIME = 0.35;
const DROP_DEPTH = 0.09;

/** Renders the 16 balls and plays back simulation frames from the engine. */
export function Balls() {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const geo = useMemo(() => new THREE.SphereGeometry(BALL_R, 48, 32), []);
  const mats = useMemo(
    () =>
      Array.from(
        { length: 16 },
        (_, i) =>
          new THREE.MeshPhysicalMaterial({
            map: ballTexture(i),
            roughness: 0.12,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
            sheen: 0,
          }),
      ),
    [],
  );
  const game = useGame((s) => s.game);

  // Static placement from the authoritative state whenever no shot is playing.
  useEffect(() => {
    if (!game || rt.playback) return;
    game.balls.forEach((b, i) => {
      const m = refs.current[i];
      if (!m) return;
      m.visible = b.on_table;
      m.position.set(b.pos.x, BALL_Y, b.pos.z);
      m.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      m.scale.setScalar(1);
    });
  }, [game]);

  useFrame((_, delta) => {
    const pb = rt.playback;
    const meshes = refs.current;

    // Ball-in-hand preview follows the pointer.
    if (rt.placing.active && meshes[0]) {
      meshes[0].visible = true;
      meshes[0].position.set(rt.placing.x, BALL_Y, rt.placing.z);
    }
    if (!pb) return;

    pb.t += Math.min(delta, 0.05);
    const f = pb.frames;
    const n = f.length / FRAME_STRIDE;
    const ft = Math.min(pb.t * 60, n - 1);
    const i0 = Math.floor(ft);
    const i1 = Math.min(i0 + 1, n - 1);
    const k = ft - i0;
    const o0 = i0 * FRAME_STRIDE + 1;
    const o1 = i1 * FRAME_STRIDE + 1;
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();

    for (let b = 0; b < 16; b++) {
      const m = meshes[b];
      if (!m) continue;
      const a = o0 + b * 7;
      const c = o1 + b * 7;
      const onTable = f[c + 6] > 0.5;
      if (!onTable && f[a + 6] > 0.5 && rt.ballDrop[b] < 0) rt.ballDrop[b] = 0;
      const wasOn = f[a + 6] > 0.5 || rt.ballDrop[b] >= 0;
      if (!wasOn && rt.ballDrop[b] < 0) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      if (rt.ballDrop[b] >= 0) {
        // Fall into the pocket.
        rt.ballDrop[b] += delta;
        const d = Math.min(rt.ballDrop[b] / DROP_TIME, 1);
        m.position.set(f[c], BALL_Y - DROP_DEPTH * d * d, f[c + 1]);
        if (d >= 1) m.visible = false;
        continue;
      }
      m.position.set(f[a] + (f[c] - f[a]) * k, BALL_Y, f[a + 1] + (f[c + 1] - f[a + 1]) * k);
      qa.set(f[a + 2], f[a + 3], f[a + 4], f[a + 5]);
      qb.set(f[c + 2], f[c + 3], f[c + 4], f[c + 5]);
      m.quaternion.copy(qa.slerp(qb, k));
    }

    // Fire sound events as playback passes them.
    while (pb.nextEvent < pb.events.length && pb.events[pb.nextEvent].t <= pb.t) {
      const e = pb.events[pb.nextEvent++];
      if (e.kind === "ball_ball") bus.emit("ball:hit", { speed: e.speed });
      else if (e.kind === "cushion") bus.emit("ball:cushion", { speed: e.speed });
      else bus.emit("ball:pocket", { ball: e.ball, pocket: e.pocket });
    }

    if (pb.t >= pb.duration + SETTLE_PAUSE) pb.onDone();
  });

  return (
    <group name="balls">
      {mats.map((mat, i) => (
        <mesh
          key={i}
          ref={(m) => {
            refs.current[i] = m;
          }}
          geometry={geo}
          material={mat}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
}
