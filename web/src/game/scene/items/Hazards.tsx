"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useSettings } from "@/lib/settings";
import type { TableSpec } from "../../core/tables";
import type { Hazard, TableGeometry } from "../../core/pool";
import { gameAt } from "../../core/sides";
import { HazardView, holesOf, isHazardKind, type Holes } from "./hazardViews";

const SPLAT_TIME = 0.28;
const DRY_TIME = 0.6;
/** Opacity by shots left; the last shot still has to be readable. */
const FADE = [0.55, 0.62, 0.82, 1];
const LIFT = 0.0007;

type Slot = { view: HazardView; hazard: Hazard; age: number; angle: number; fade: number; gone: number };

/** The pool of puddles, kept in step with `game.hazards`. */
class HazardLayer {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private spare: HazardView[] = [];
  private seen: Hazard[] | null = null;
  private time = 0;

  /** `y`: height of the cloth. */
  constructor(private fancy: boolean, private holes: Holes, private y: number) {}

  private sync(hazards: Hazard[]): void {
    if (hazards === this.seen) return;
    this.seen = hazards;
    for (const s of this.slots) {
      // State snapshots are fresh objects, so match by what and where.
      const now = hazards.find((h) => h.kind === s.hazard.kind && h.pos.x === s.hazard.pos.x && h.pos.z === s.hazard.pos.z && h.shots_left <= s.hazard.shots_left);
      if (now && s.gone < 0) s.hazard = now;
      else if (s.gone < 0) s.gone = 0;
    }
    for (const h of hazards) {
      if (!isHazardKind(h.kind) || this.slots.some((s) => s.gone < 0 && s.hazard === h)) continue;
      const i = this.spare.findIndex((v) => v.kind === h.kind);
      const view = i >= 0 ? this.spare.splice(i, 1)[0] : new HazardView(h.kind, this.fancy, this.holes);
      this.group.add(view.group);
      this.slots.push({ view, hazard: h, age: 0, angle: ((h.pos.x * 13.7 + h.pos.z * 29.3) % 1) * Math.PI * 2, fade: 1, gone: -1 });
    }
  }

  update(hazards: Hazard[], dt: number): void {
    this.sync(hazards);
    this.time += dt;
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const s = this.slots[i];
      s.age += dt;
      if (s.gone >= 0) {
        s.gone += dt;
        if (s.gone > DRY_TIME) {
          this.group.remove(s.view.group);
          this.spare.push(s.view);
          this.slots.splice(i, 1);
          continue;
        }
      }
      const target = FADE[Math.min(3, s.hazard.kind === "magnet" ? s.hazard.shots_left + 1 : s.hazard.shots_left)];
      s.fade += (target - s.fade) * (1 - Math.exp(-4 * dt));
      // Overshoots a little, then settles on the exact radius.
      const k = Math.min(1, s.age / SPLAT_TIME) - 1;
      const grow = 1 + 2.4 * k * k * k + 1.4 * k * k;
      s.view.update(s.hazard, i, s.angle, Math.max(0.02, grow), s.fade * (s.gone >= 0 ? 1 - s.gone / DRY_TIME : 1), this.time, this.y + LIFT);
    }
  }

  dispose(): void {
    for (const s of this.slots) s.view.dispose();
    for (const v of this.spare) v.dispose();
    this.group.clear();
    this.slots = [];
    this.spare = [];
    this.seen = null;
  }
}

const NONE: Hazard[] = [];

/** Spit, gum, beer, soap and the magnet's field, flat on the cloth under the balls. */
export function Hazards({ table, spec, geometry, z }: { table: number; spec: TableSpec; geometry: TableGeometry; z: number }) {
  const fancy = useSettings((s) => s.shadows !== "off");
  const layer = useMemo(() => new HazardLayer(fancy, holesOf(geometry.pockets, z), spec.height), [fancy, geometry, z, spec]);
  useEffect(() => () => layer.dispose(), [layer]);
  useFrame((_, dt) => layer.update(gameAt(table)?.hazards ?? NONE, Math.min(dt, 0.05)));
  return <primitive object={layer.group} name="hazards" />;
}
