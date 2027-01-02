"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BALL_COUNT, FRAME_STRIDE } from "../core/constants";
import { bus } from "../core/events";
import type { GameState } from "../core/pool";
import { rt } from "../core/runtime";
import { ballsAt, gameAt, racks } from "../core/sides";
import { useGame } from "../core/store";
import type { Rules } from "@/lib/games";
import { isSnooker } from "@/lib/games";
import type { TableSpec } from "../core/tables";
import { heardAt, setEar } from "../systems/ear";
import { ballTexture } from "./textures";

const SETTLE_PAUSE = 0.35;
const DROP_TIME = 0.35;
const DROP_DEPTH = 0.09;
/** How fast a correction after a changed path fades out (1/s). */
const SHIFT_FADE = 14;

/** Renders the balls of a table and plays back simulation frames from the engine. `z`: where the table stands. */
export function Balls({ table, spec, rules, z }: { table: number; spec: TableSpec; rules: Rules; z: number }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const { ballR, height } = spec;
  const BALL_Y = height + ballR;
  const geo = useMemo(() => new THREE.SphereGeometry(ballR, 48, 32), [ballR]);
  const far = useMemo(() => new THREE.SphereGeometry(ballR, 20, 14), [ballR]);
  // The two pool games share their balls.
  const snooker = isSnooker(rules);
  const mats = useMemo(
    () =>
      Array.from(
        { length: BALL_COUNT },
        (_, i) =>
          new THREE.MeshPhysicalMaterial({
            map: ballTexture(i, snooker ? "snooker" : "eight_ball"),
            roughness: 0.12,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
            sheen: 0,
          }),
      ),
    [snooker],
  );
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const placed = useRef<{ game: GameState | null; run: object | null }>({ game: null, run: null });

  // Static placement from the authoritative state whenever no shot is playing.
  const place = (game: GameState, run: ReturnType<typeof ballsAt>) => {
    game.balls.forEach((b, i) => {
      const m = refs.current[i];
      if (!m) return;
      m.visible = b.on_table;
      m.position.set(b.pos.x, BALL_Y, b.pos.z);
      m.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      m.scale.setScalar(1);
      run.ballPos[i * 2] = b.pos.x;
      run.ballPos[i * 2 + 1] = b.pos.z;
      run.ballMoving[i] = 0;
      run.ballVel[i * 2] = run.ballVel[i * 2 + 1] = 0;
      run.ballUp[i] = b.on_table ? 1 : 0;
    });
  };

  useFrame(({ camera }, delta) => {
    setEar(camera);
    const focus = useGame.getState().table === table;
    const run = ballsAt(table);
    const pb = run.playback;
    const meshes = refs.current;
    // Nobody plays: the balls wait in their rack.
    const game = gameAt(table) ?? racks.get(rules) ?? null;
    if (game && !pb && (placed.current.game !== game || placed.current.run !== run)) {
      const shape = focus ? geo : far;
      if (meshes[0] && meshes[0].geometry !== shape) for (const m of meshes) if (m) m.geometry = shape;
      place(game, run);
      placed.current = { game, run };
    }

    // Ball-in-hand preview follows the pointer.
    if (focus && rt.placing.active && meshes[0]) {
      meshes[0].visible = true;
      meshes[0].position.set(rt.placing.x, BALL_Y, rt.placing.z);
    }
    if (!pb) {
      run.ballMoving.fill(0);
      run.ballVel.fill(0);
      return;
    }

    const t0 = pb.t;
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

    let rollSpeed = 0;
    const fade = Math.exp(-SHIFT_FADE * delta);
    for (let b = 0; b < BALL_COUNT; b++) {
      const m = meshes[b];
      if (!m) continue;
      const a = o0 + b * 7;
      const c = o1 + b * 7;
      const onTable = f[c + 6] > 0.5;
      if (!onTable && f[a + 6] > 0.5 && run.ballDrop[b] < 0) run.ballDrop[b] = 0;
      const wasOn = f[a + 6] > 0.5 || run.ballDrop[b] >= 0;
      if (!wasOn && run.ballDrop[b] < 0) {
        m.visible = false;
        run.ballUp[b] = 0;
        continue;
      }
      m.visible = true;
      run.ballMoving[b] = 0;
      run.ballVel[b * 2] = run.ballVel[b * 2 + 1] = 0;
      run.ballUp[b] = run.ballDrop[b] >= 0 ? 0 : 1;
      if (run.ballDrop[b] >= 0) {
        // Fall into the pocket.
        run.ballDrop[b] += delta;
        const d = Math.min(run.ballDrop[b] / DROP_TIME, 1);
        m.position.set(f[c], BALL_Y - DROP_DEPTH * d * d, f[c + 1]);
        if (d >= 1) m.visible = false;
        continue;
      }
      const sx = (pb.shift[b * 2] *= fade);
      const sz = (pb.shift[b * 2 + 1] *= fade);
      m.position.set(f[a] + (f[c] - f[a]) * k + sx, BALL_Y, f[a + 1] + (f[c + 1] - f[a + 1]) * k + sz);
      run.ballPos[b * 2] = m.position.x;
      run.ballPos[b * 2 + 1] = m.position.z;
      run.ballVel[b * 2] = (f[c] - f[a]) * 60;
      run.ballVel[b * 2 + 1] = (f[c + 1] - f[a + 1]) * 60;
      rollSpeed += Math.hypot(f[c] - f[a], f[c + 1] - f[a + 1]) * 60;
      run.ballMoving[b] = Math.abs(f[c] - f[a]) + Math.abs(f[c + 1] - f[a + 1]) > 1e-5 ? 1 : 0;
      qa.set(f[a + 2], f[a + 3], f[a + 4], f[a + 5]);
      qb.set(f[c + 2], f[c + 3], f[c + 4], f[c + 5]);
      m.quaternion.copy(qa.slerp(qb, k));
    }

    if (focus) bus.emit("balls:roll", { speed: rollSpeed });

    // Fire sound events as playback passes them. The offset inside the frame is kept,
    // so clicks a few milliseconds apart stay apart.
    while (pb.nextEvent < pb.events.length && pb.events[pb.nextEvent].t <= pb.t) {
      const e = pb.events[pb.nextEvent++];
      const b = e.kind === "ball_ball" ? e.a : e.ball;
      const spot = heardAt(run.ballPos[b * 2], BALL_Y, z + run.ballPos[b * 2 + 1], Math.max(e.t - t0, 0));
      if (e.kind === "ball_ball") bus.emit("ball:hit", { ...spot, speed: e.speed });
      else if (e.kind === "cushion") bus.emit("ball:cushion", { ...spot, speed: e.speed });
      else bus.emit("ball:pocket", { ...spot, ball: e.ball, pocket: e.pocket, table });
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
