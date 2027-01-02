"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { useSettings } from "@/lib/settings";
import type { TableSpec } from "../../core/tables";
import { gameAt } from "../../core/sides";
import type { Curse } from "../../core/pool";
import { mood } from "./mood";
import { PuffCloud } from "./particles";

const CLOUDS = 2;
const GROW = 0.7;
const CLEAR = 1.5;

type Cloud = { x: number; z: number; age: number; clearing: number; on: boolean };

/** Smoke bombs: a churning cloud about half a meter wide that hides the balls under it. */
class SmokeLayer {
  readonly puffs: PuffCloud;
  private clouds: Cloud[] = Array.from({ length: CLOUDS }, () => ({ x: 0, z: 0, age: 0, clearing: -1, on: false }));
  private seen: Curse[] | null = null;

  constructor(private per: number, private y: number) {
    this.puffs = new PuffCloud(CLOUDS * per);
    const tints = ["#B9BDC6", "#A4A9B4", "#CDD0D6", "#969CA8"];
    for (let i = 0; i < CLOUDS * per; i++) this.puffs.setTint(i, tints[i % tints.length]);
  }

  private sync(curses: Curse[]): void {
    this.seen = curses;
    for (const c of this.clouds)
      if (c.on && c.clearing < 0 && !curses.some((k) => k.kind === "smoke" && k.pos.x === c.x && k.pos.z === c.z)) c.clearing = 0;
    for (const k of curses) {
      if (k.kind !== "smoke" || this.clouds.some((c) => c.on && c.clearing < 0 && c.x === k.pos.x && c.z === k.pos.z)) continue;
      const free = this.clouds.find((c) => !c.on) ?? this.clouds[0];
      Object.assign(free, { x: k.pos.x, z: k.pos.z, age: 0, clearing: -1, on: true });
    }
  }

  update(curses: Curse[], dt: number): void {
    if (curses !== this.seen) this.sync(curses);
    this.puffs.mesh.visible = this.clouds[0].on || this.clouds[1].on;
    if (!this.puffs.mesh.visible) return;
    for (let n = 0; n < CLOUDS; n++) {
      const c = this.clouds[n];
      if (c.on) {
        c.age += dt;
        if (c.clearing >= 0) {
          c.clearing += dt;
          c.on = c.clearing < CLEAR;
        }
      }
      const g = 1 - (1 - Math.min(1, c.age / GROW)) ** 3;
      const out = c.clearing < 0 ? 0 : Math.min(1, c.clearing / CLEAR);
      for (let i = 0; i < this.per; i++) {
        const slot = n * this.per + i;
        if (!c.on) {
          this.puffs.set(slot, 0, -9, 0, 0, 0, 0);
          continue;
        }
        const layer = (i + 0.5) / this.per;
        const turn = i % 2 ? 1 : -1;
        const a = i * 2.39996 + c.age * (0.22 + 0.12 * (i % 3)) * turn;
        const spread = 0.155 * Math.sqrt((i * 0.618) % 1) * g * (1 + out * 1.4);
        const y = this.y + 0.045 + layer * 0.12 + Math.sin(c.age * 0.8 + i) * 0.012 + out * (0.12 + 0.2 * layer);
        const size = (0.105 + 0.045 * ((i * 0.37) % 1)) * (0.3 + 0.7 * g) * (1 + out * 0.8);
        this.puffs.set(slot, c.x + Math.cos(a) * spread, y, c.z + Math.sin(a) * spread, size, 0.72 * Math.min(1, c.age * 5) * (1 - out) ** 1.3, i + c.age * 0.12 * turn);
      }
    }
    this.puffs.flush(1 - mood.dark * 0.82);
  }
}

const NONE: Curse[] = [];

export function SmokeClouds({ table, spec }: { table: number; spec: TableSpec }) {
  const fancy = useSettings((s) => s.shadows !== "off");
  const layer = useMemo(() => new SmokeLayer(fancy ? 34 : 18, spec.height), [fancy, spec]);
  useEffect(() => () => layer.puffs.dispose(), [layer]);
  useFrame((_, dt) => layer.update(gameAt(table)?.curses ?? NONE, Math.min(dt, 0.05)));
  return <primitive object={layer.puffs.mesh} name="smoke" />;
}
