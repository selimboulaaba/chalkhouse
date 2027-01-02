"use client";

// The authored room: walls, bar, lounge, jukebox, cue rack, scoreboard, dartboard, door,
// plants, posters, sconces and the trash bin. Things you can pick up are props (layout.ts). Every static part is merged per material by
// Kit, so the furniture costs about one draw call per material.

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { ROOM } from "../../core/constants";
import { TABLE_SPOTS } from "../../core/rooms";
import { Kit } from "./kit";
import {
  BAR,
  BELL,
  BENCHES,
  BIN,
  CUE_RACK,
  DARTBOARD,
  DOOR,
  DRINK_RAIL,
  JUKEBOX,
  KIND,
  LOUNGE,
  PLANTS,
  SCOREBOARD,
  TV_STAND,
} from "./layout";
import { NEON_UV, POSTER_UV, roomMaterials, type RoomMatKey } from "./materials";

type K = Kit<RoomMatKey>;
type V3 = [number, number, number];

/** Half the size of the room being built, and its height. */
let { halfX: W, halfZ: D, height: H } = ROOM;
const PI = Math.PI;

function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---------------------------------------------------------------- shell

function walls(k: K): void {
  const sides: [number, number, number, number][] = [
    [0, -D, 0, W * 2],
    [0, D, PI, W * 2],
    [-W, 0, PI / 2, D * 2],
    [W, 0, -PI / 2, D * 2],
  ];
  for (const [x, z, ry, w] of sides) {
    k.at([x, 0, z], ry, () => {
      k.quad("plaster", w, H, [0, H / 2, 0]);
      k.box("wainscot", [w, 1.0, 0.04], [0, 0.5, 0.02]);
      k.box("brass", [w, 0.03, 0.02], [0, 1.02, 0.045]);
      k.box("walnut", [w, 0.12, 0.03], [0, 0.06, 0.05]);
      k.box("walnut", [w, 0.1, 0.06], [0, H - 0.05, 0.03]);
    });
  }
  // Ceiling beams; every table lamp hangs from one.
  for (const z of KIND === "hall" ? [-6.6, ...TABLE_SPOTS, -2.1, 2.1, 6.6] : [-2.7, 0, 2.7]) k.box("beam", [W * 2, 0.2, 0.18], [0, H - 0.1, z]);
}

// ---------------------------------------------------------------- bar

function bottle(k: K, pos: V3, h: number, r: number, glass: RoomMatKey, label: boolean): void {
  k.lathe(
    glass,
    [
      [0.001, 0],
      [r, 0],
      [r, h * 0.6],
      [r * 0.78, h * 0.7],
      [r * 0.34, h * 0.8],
      [r * 0.32, h * 0.98],
      [0.001, h],
    ],
    pos,
    10,
  );
  if (label) k.cyl("label", r * 1.02, r * 1.02, h * 0.24, [pos[0], pos[1] + h * 0.32, pos[2]], [0, 0, 0], 10, true);
}

function bar(k: K, detail: boolean): void {
  const { x, z, hz } = BAR;
  const len = hz * 2;
  const front = x - 0.26;
  // Counter
  k.box("blackMetal", [0.5, 0.08, len - 0.04], [x + 0.03, 0.04, z]);
  k.box("walnutDark", [0.56, 0.96, len], [x + 0.03, 0.56, z]);
  const panels = 6;
  for (let i = 0; i < panels; i++) {
    const pz = z - hz + (i + 0.5) * (len / panels);
    k.rbox("walnut", [0.03, 0.66, len / panels - 0.1], 0.012, [front - 0.01, 0.56, pz]);
  }
  k.rbox("walnut", [0.72, 0.06, len + 0.1], 0.025, [x - 0.03, 1.07, z]);
  // Brass foot rail on brackets
  k.cyl("brass", 0.022, 0.022, len - 0.1, [x - 0.44, 0.22, z], [PI / 2, 0, 0], 12);
  for (let i = 0; i < 5; i++) {
    const pz = z - hz + 0.1 + i * ((len - 0.2) / 4);
    k.cyl("brass", 0.012, 0.012, 0.18, [x - 0.35, 0.22, pz], [0, 0, PI / 2], 8);
  }
  // Beer taps on a drip tray
  k.box("chrome", [0.12, 0.02, 0.46], [x + 0.06, 1.11, z + 0.25]);
  k.cyl("chrome", 0.035, 0.035, 0.32, [x + 0.08, 1.26, z + 0.25], [PI / 2, 0, 0], 12);
  for (let i = 0; i < 3; i++) {
    const tz = z + 0.1 + i * 0.15;
    k.cyl("chrome", 0.012, 0.012, 0.08, [x + 0.04, 1.24, tz], [0, 0, PI / 2], 8);
    k.cyl(i === 1 ? "walnut" : "blackMetal", 0.014, 0.01, 0.13, [x + 0.01, 1.32, tz], [0, 0, 0], 8);
  }

  // Service bell
  k.cyl("blackMetal", 0.04, 0.042, 0.01, [BELL.x, BELL.y + 0.005, BELL.z], [0, 0, 0], 20);
  k.lathe("brass", [[0.036, 0], [0.035, 0.014], [0.026, 0.03], [0.012, 0.038], [0.001, 0.039]], [BELL.x, BELL.y + 0.012, BELL.z], 20);
  k.cyl("chrome", 0.005, 0.005, 0.014, [BELL.x, BELL.y + 0.056, BELL.z], [0, 0, 0], 10);

  // Back bar: cabinet, mirror, shelves of bottles
  const bx = BAR.backX;
  k.box("walnutDark", [0.46, 0.9, 3.8], [bx, 0.45, z]);
  k.rbox("walnut", [0.5, 0.04, 3.9], 0.015, [bx, 0.92, z]);
  for (let i = 0; i < 4; i++) k.box("walnut", [0.01, 0.6, 0.85], [bx - 0.235, 0.47, z - 1.43 + i * 0.95]);
  k.box("mirror", [0.02, 0.9, 3.5], [W - 0.012, 1.66, z]);
  k.box("walnut", [0.04, 0.06, 3.6], [W - 0.02, 2.14, z]);
  for (const sy of [1.32, 1.78]) {
    k.box("walnut", [0.24, 0.03, 3.6], [W - 0.12, sy, z]);
    for (const sz of [-1.6, 0, 1.6]) k.box("brass", [0.2, 0.04, 0.02], [W - 0.11, sy - 0.035, z + sz]);
  }
  if (detail) {
    const r = rand(11);
    const glass: RoomMatKey[] = ["glassAmber", "glassGreen", "glassClear"];
    const rows: { y: number; xs: number }[] = [
      { y: 0.94, xs: bx + 0.05 },
      { y: 1.335, xs: W - 0.12 },
      { y: 1.795, xs: W - 0.12 },
    ];
    rows.forEach((row, ri) => {
      for (let i = 0; i < 11; i++) {
        const bz = z - 1.65 + i * 0.33 + (r() - 0.5) * 0.06;
        const h = 0.22 + r() * 0.12;
        bottle(k, [row.xs + (r() - 0.5) * 0.04, row.y, bz], h, 0.03 + r() * 0.012, glass[(i + ri) % 3], r() > 0.35);
      }
    });
  }
  // Pendants over the counter
  for (const pz of [-1.2, 0.2, 1.6]) {
    const py = 2.2;
    k.cyl("blackMetal", 0.004, 0.004, H - py - 0.12, [x - 0.02, (H + py + 0.12) / 2, z + pz], [0, 0, 0], 6);
    k.lathe("blackMetal", [[0.02, 0.16], [0.06, 0.13], [0.13, 0.03], [0.15, 0]], [x - 0.02, py - 0.04, z + pz], 20);
    k.sphere("warmGlow", 0.04, [x - 0.02, py - 0.02, z + pz], 10);
  }
  // Stools
  for (const sz of BAR.stoolZ) {
    k.at([BAR.stoolX, 0, sz], 0, () => {
      k.cyl("chrome", 0.19, 0.21, 0.03, [0, 0.015, 0], [0, 0, 0], 20);
      k.cyl("chrome", 0.025, 0.025, 0.68, [0, 0.37, 0], [0, 0, 0], 10);
      k.torus("chrome", 0.15, 0.011, [0, 0.29, 0], [PI / 2, 0, 0], PI * 2, 24);
      k.cyl("blackMetal", 0.17, 0.12, 0.05, [0, 0.7, 0], [0, 0, 0], 20);
      k.cyl("leather", BAR.stoolR, BAR.stoolR, 0.05, [0, 0.735, 0], [0, 0, 0], 24);
      k.sphere("leather", BAR.stoolR - 0.01, [0, 0.758, 0], 18, [1, 0.12, 1]);
    });
  }
}

// ---------------------------------------------------------------- lounge

function sofa(k: K, w: number, d: number, seats: number, detail: boolean): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl("brass", 0.018, 0.024, 0.08, [sx * (w / 2 - 0.1), 0.04, sz * (d / 2 - 0.1)], [0, 0, 0], 8);
  k.rbox("leather", [w, 0.22, d], 0.04, [0, 0.19, 0]);
  const inner = w - 0.36;
  const cw = inner / seats;
  for (let i = 0; i < seats; i++) k.rbox("leather", [cw - 0.015, 0.16, d - 0.26], 0.05, [-inner / 2 + cw * (i + 0.5), 0.37, 0.1]);
  k.rbox("leather", [w - 0.2, 0.56, 0.22], 0.06, [0, 0.58, -d / 2 + 0.12]);
  for (const sx of [-1, 1]) {
    k.rbox("leather", [0.18, 0.34, d], 0.05, [sx * (w / 2 - 0.09), 0.45, 0]);
    k.cyl("leather", 0.09, 0.09, d, [sx * (w / 2 - 0.09), 0.56, 0], [PI / 2, 0, 0], 16);
  }
  if (detail) {
    // Chesterfield buttons on the back
    const span = w - 0.5;
    const cols = Math.max(3, Math.round(span / 0.2) + 1);
    const step = span / (cols - 1);
    for (let r = 0; r < 2; r++)
      for (let i = 0; i < cols - r; i++) k.sphere("leatherDark", 0.012, [-span / 2 + (i + r * 0.5) * step, 0.62 + r * 0.14, -d / 2 + 0.235], 6);
  }
}

function lounge(k: K, detail: boolean): void {
  const { rug, sofa: S, armchair: A, coffee: C, lamp } = LOUNGE;
  k.quad("rug", rug.w, rug.d, [rug.x, 0.006, rug.z], [-PI / 2, 0, 0]);
  k.at([S.x, 0, S.z], 0, () => sofa(k, S.w, S.d, 2, detail));
  k.at([A.x, 0, A.z], PI / 2, () => sofa(k, A.w, A.d, 1, detail));
  // Coffee table
  k.at([C.x, 0, C.z], 0, () => {
    k.rbox("walnut", [C.w, 0.05, C.d], 0.02, [0, C.h - 0.025, 0]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl("walnut", 0.022, 0.016, C.h - 0.05, [sx * (C.w / 2 - 0.07), (C.h - 0.05) / 2, sz * (C.d / 2 - 0.07)], [0, 0, 0], 8);
    k.box("walnutDark", [C.w - 0.12, 0.02, C.d - 0.12], [0, 0.12, 0]);
  });
  // Floor lamp
  k.at([lamp.x, 0, lamp.z], 0, () => {
    k.cyl("blackMetal", 0.15, 0.17, 0.03, [0, 0.015, 0], [0, 0, 0], 20);
    k.cyl("brass", 0.012, 0.012, 1.5, [0, 0.78, 0], [0, 0, 0], 8);
    k.cyl("shadeFabric", 0.15, 0.23, 0.3, [0, 1.57, 0], [0, 0, 0], 24, true);
    k.sphere("warmGlow", 0.04, [0, 1.5, 0], 10);
  });
}

// ---------------------------------------------------------------- jukebox

function jukebox(k: K, detail: boolean): void {
  k.at([JUKEBOX.x, 0, JUKEBOX.z], JUKEBOX.ry, () => {
    k.box("walnutDark", [0.82, 0.1, 0.52], [0, 0.05, 0]);
    for (const sx of [-1, 1]) k.rbox("walnut", [0.12, 1.12, 0.5], 0.03, [sx * 0.34, 0.66, 0]);
    // Speaker with brass grille
    k.box("jukeGrille", [0.56, 0.52, 0.44], [0, 0.36, -0.02]);
    for (let i = 0; i < 7; i++) k.cyl("brass", 0.006, 0.006, 0.46, [-0.21 + i * 0.07, 0.36, 0.205], [0, 0, 0], 6);
    // Selector deck
    k.rbox("walnut", [0.58, 0.12, 0.46], 0.02, [0, 0.68, 0]);
    k.box("ivory", [0.5, 0.06, 0.01], [0, 0.7, 0.232], [-0.2, 0, 0]);
    if (detail) for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) k.box(r ? "brass" : "chrome", [0.035, 0.018, 0.02], [-0.21 + i * 0.06, 0.65 - r * 0.03, 0.235]);
    // Window with the record
    k.box("walnutDark", [0.56, 0.48, 0.4], [0, 0.98, -0.04]);
    k.cyl("blackMetal", 0.14, 0.14, 0.008, [0, 0.98, 0.1], [PI / 2, 0, 0], 32);
    k.cyl("ivory", 0.035, 0.035, 0.01, [0, 0.98, 0.104], [PI / 2, 0, 0], 16);
    // Arched top
    k.add("walnut", new THREE.CylinderGeometry(0.4, 0.4, 0.5, 28, 1, false, PI / 2, PI), [0, 1.22, 0], [PI / 2, 0, 0]);
    // Glow tubes: the arch and the sides (animated "now playing" material)
    k.add("jukeGlow", new THREE.TorusGeometry(0.36, 0.02, 8, 32, PI), [0, 1.22, 0.255]);
    for (const sx of [-1, 1]) k.cyl("jukeGlow", 0.02, 0.02, 1.0, [sx * 0.36, 0.72, 0.255], [0, 0, 0], 8);
    k.sphere("jukeGlow", 0.05, [0, 1.63, 0.05], 14);
    k.cyl("brass", 0.06, 0.07, 0.03, [0, 1.6, 0.05], [0, 0, 0], 16);
  });
}

// ---------------------------------------------------------------- walls

function cueRack(k: K): void {
  k.at([-W, 0, CUE_RACK.z], PI / 2, () => {
    const w = CUE_RACK.w;
    k.box("walnut", [w, 1.34, 0.03], [0, 0.97, 0.015]);
    k.rbox("walnut", [w + 0.06, 0.07, 0.1], 0.015, [0, 1.6, 0.06]);
    k.rbox("walnut", [w + 0.06, 0.04, 0.2], 0.012, [0, CUE_RACK.ledgeY - 0.02, 0.1]);
    k.box("brass", [w - 0.1, 0.015, 0.01], [0, 1.56, 0.112]);
  });
}

function scoreboard(k: K, detail: boolean): void {
  k.at([-W, SCOREBOARD.y, SCOREBOARD.z], PI / 2, () => {
    const w = SCOREBOARD.w;
    k.rbox("walnut", [w, 0.44, 0.04], 0.015, [0, 0, 0.02]);
    k.box("brass", [w - 0.06, 0.01, 0.008], [0, 0.2, 0.042]);
    k.box("brass", [w - 0.06, 0.01, 0.008], [0, -0.2, 0.042]);
    for (const [row, y] of [[0, 0.09], [1, -0.09]] as const) {
      k.cyl("brass", 0.004, 0.004, w - 0.1, [0, y, 0.06], [0, 0, PI / 2], 6);
      if (!detail) continue;
      const left = row ? 4 : 7;
      for (let i = 0; i < 15; i++) {
        const bx = -w / 2 + 0.1 + i * 0.055 + (i >= left ? 0.42 : 0);
        k.cyl(i % 5 === 4 ? "brass" : "ivory", 0.024, 0.024, 0.05, [bx, y, 0.06], [0, 0, PI / 2], 14);
      }
    }
  });
}

function sconce(k: K, pos: V3, ry: number): void {
  k.at(pos, ry, () => {
    k.box("brass", [0.08, 0.16, 0.02], [0, 0, 0.01]);
    k.cyl("brass", 0.008, 0.008, 0.1, [0, 0, 0.06], [PI / 2, 0, 0], 6);
    k.cyl("shadeFabric", 0.06, 0.085, 0.14, [0, 0.05, 0.11], [0, 0, 0], 16, true);
    k.sphere("warmGlow", 0.028, [0, 0.03, 0.11], 8);
  });
}

function poster(k: K, pos: V3, ry: number, w: number, h: number, which: number): void {
  k.at(pos, ry, () => {
    k.box("walnut", [w + 0.06, h + 0.06, 0.025], [0, 0, 0.0125]);
    k.quad("posters", w, h, [0, 0, 0.027], [0, 0, 0], POSTER_UV[which]);
  });
}

function backWall(k: K, detail: boolean): void {
  // Drink rail on brackets
  k.rbox("walnut", [DRINK_RAIL.hx * 2, 0.04, DRINK_RAIL.depth], 0.012, [0, DRINK_RAIL.y - 0.02, -D + DRINK_RAIL.depth / 2]);
  for (let i = 0; i < 5; i++) k.box("brass", [0.025, 0.12, 0.18], [-DRINK_RAIL.hx + 0.2 + i * ((DRINK_RAIL.hx * 2 - 0.4) / 4), DRINK_RAIL.y - 0.1, -D + 0.1]);
  if (!detail) return;
  // Neon sign on a dark board
  k.box("blackMetal", [2.5, 0.7, 0.02], [0, 2.22, -D + 0.012]);
  k.quad("neon", 2.4, 0.6, [0, 2.22, -D + 0.026], [0, 0, 0], NEON_UV.sign);
  poster(k, [-1.95, 1.9, -D], 0, 0.5, 0.75, 0);
  poster(k, [1.95, 1.9, -D], 0, 0.5, 0.75, 1);
  poster(k, [LOUNGE.sofa.x, 1.78, -D], 0, 0.6, 0.9, 2);
  sconce(k, [-3.1, 2.15, -D], 0);
  sconce(k, [3.1, 2.15, -D], 0);
}

function frontWall(k: K, detail: boolean): void {
  // Dartboard cabinet with open doors
  k.at([DARTBOARD.x, DARTBOARD.y, D], PI, () => {
    k.box("walnut", [0.62, 0.7, 0.04], [0, 0, 0.02]);
    for (const s of [-1, 1]) {
      const a = 1.15;
      k.at([s * 0.31, 0, 0.04], [0, -s * a, 0], () => {
        k.box("walnut", [0.31, 0.7, 0.025], [s * 0.155, 0, 0]);
        k.box("leatherDark", [0.26, 0.6, 0.004], [s * 0.155, 0, 0.014]);
      });
    }
    k.cyl("blackMetal", 0.245, 0.245, 0.03, [0, 0, 0.055], [PI / 2, 0, 0], 40);
    k.add("dartboard", new THREE.CircleGeometry(DARTBOARD.r, 48), [0, 0, 0.0715]);
  });

  // Door with EXIT sign
  k.at([DOOR.x, 0, D], PI, () => {
    const { w, h } = DOOR;
    for (const s of [-1, 1]) k.box("walnut", [0.08, h + 0.04, 0.1], [s * (w / 2 + 0.04), (h + 0.04) / 2, 0.05]);
    k.box("walnut", [w + 0.16, 0.08, 0.1], [0, h + 0.04, 0.05]);
    k.box("walnutDark", [w, h, 0.05], [0, h / 2, 0.025]);
    for (const sx of [-1, 1]) {
      k.rbox("walnut", [0.36, 0.86, 0.02], 0.006, [sx * 0.22, 1.5, 0.055]);
      k.rbox("walnut", [0.36, 0.7, 0.02], 0.006, [sx * 0.22, 0.6, 0.055]);
    }
    k.sphere("brass", 0.03, [w / 2 - 0.1, 1.0, 0.085], 12);
    k.cyl("brass", 0.03, 0.03, 0.02, [w / 2 - 0.1, 1.0, 0.055], [PI / 2, 0, 0], 12);
    k.box("brass", [w - 0.1, 0.18, 0.006], [0, 0.1, 0.053]);
    k.box("blackMetal", [0.34, 0.17, 0.06], [0, h + 0.27, 0.04]);
    if (detail) k.quad("neon", 0.3, 0.15, [0, h + 0.27, 0.072], [0, 0, 0], NEON_UV.exit);
  });
  if (detail) {
    poster(k, [0.3, 1.8, D], PI, 0.5, 0.75, 3);
    sconce(k, [-0.95, 2.15, D], PI);
    sconce(k, [4.3, 2.15, D], PI);
  }
}

/** Sofas along the walls of the hall, a picture and two lamps over each. */
function benches(k: K, detail: boolean): void {
  BENCHES.forEach((b, i) => {
    k.at([b.x, 0, b.z], b.ry, () => sofa(k, b.w, b.d, 2, detail));
    if (!detail) return;
    const wall = Math.sign(b.x) * W;
    poster(k, [wall, 1.78, b.z], b.ry, 0.6, 0.9, i % 4);
    for (const s of [-0.85, 0.85]) sconce(k, [wall, 1.95, b.z + s], b.ry);
  });
}

// ---------------------------------------------------------------- props on the floor

function trashBin(k: K): void {
  k.at([BIN.x, 0, BIN.z], 0, () => {
    k.cyl("binMetal", BIN.r, BIN.r - 0.03, BIN.h, [0, BIN.h / 2, 0], [0, 0, 0], 24, true);
    k.cyl("binMetal", BIN.r - 0.03, BIN.r - 0.03, 0.01, [0, 0.005, 0], [0, 0, 0], 24);
    k.torus("brass", BIN.r, 0.012, [0, BIN.h, 0], [PI / 2, 0, 0], PI * 2, 28);
    k.torus("brass", BIN.r - 0.025, 0.008, [0, 0.06, 0], [PI / 2, 0, 0], PI * 2, 28);
  });
}

/** AV cart: two walnut shelves on brass legs, the house tapes go below. */
function tvStand(k: K): void {
  const { w, d, top } = TV_STAND;
  k.at([TV_STAND.x, 0, TV_STAND.z], TV_STAND.ry, () => {
    k.rbox("walnut", [w, 0.04, d], 0.01, [0, top - 0.02, 0]);
    k.rbox("walnutDark", [w - 0.04, 0.03, d - 0.04], 0.008, [0, 0.16, 0]);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        k.cyl("brass", 0.011, 0.011, top - 0.08, [x * (w / 2 - 0.05), top / 2 + 0.01, z * (d / 2 - 0.05)], [0, 0, 0], 8);
        k.cyl("jukeGrille", 0.028, 0.028, 0.018, [x * (w / 2 - 0.05), 0.028, z * (d / 2 - 0.05)], [0, 0, PI / 2], 12);
      }
  });
}

function leafShape(w: number, h: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(w, h * 0.45, 0, h);
  s.quadraticCurveTo(-w, h * 0.45, 0, 0);
  return new THREE.ShapeGeometry(s, 6);
}

function plant(k: K, x: number, z: number, kind: "snake" | "palm", seed: number): void {
  const r = rand(seed);
  k.at([x, 0, z], r() * PI, () => {
    k.lathe("terracotta", [[0.001, 0], [0.14, 0], [0.18, 0.36], [0.2, 0.38], [0.2, 0.44], [0.17, 0.44], [0.165, 0.41], [0.001, 0.41]], [0, 0, 0], 20);
    k.cyl("soil", 0.165, 0.165, 0.01, [0, 0.41, 0], [0, 0, 0], 16);
    if (kind === "snake") {
      for (let i = 0; i < 11; i++) {
        const a = i * 2.39996;
        const h = 0.55 + r() * 0.45;
        const tilt = 0.08 + r() * 0.22;
        k.at([Math.cos(a) * 0.06, 0.41, Math.sin(a) * 0.06], [0, -a + PI / 2, 0], () => {
          k.add("leaf", leafShape(0.045 + r() * 0.02, h), [0, 0, 0], [-tilt, 0, (r() - 0.5) * 0.3]);
        });
      }
    } else {
      k.cyl("walnutDark", 0.025, 0.035, 0.9, [0, 0.85, 0], [0, 0, 0], 8);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.39996;
        k.at([0, 1.28, 0], [0, a, 0], () => {
          k.add("leaf", leafShape(0.11, 0.7 + r() * 0.15), [0, 0, 0], [-(0.9 + r() * 0.5), 0, 0]);
        });
      }
    }
  });
}

// ---------------------------------------------------------------- component

/** The room that is laid out now (layout.ts). */
function build(detail: boolean) {
  ({ halfX: W, halfZ: D, height: H } = ROOM);
  const k = new Kit<RoomMatKey>();
  walls(k);
  bar(k, detail);
  lounge(k, detail);
  jukebox(k, detail);
  cueRack(k);
  scoreboard(k, detail);
  backWall(k, detail);
  frontWall(k, detail);
  benches(k, detail);
  trashBin(k);
  tvStand(k);
  if (detail) PLANTS.forEach((p, i) => plant(k, p.x, p.z, p.kind, 31 + i * 17));
  return k.build();
}

export function Furniture({ detail, shadows }: { detail: boolean; shadows: boolean }) {
  const parts = useMemo(() => build(detail), [detail]);

  useEffect(() => () => parts.forEach((p) => p.geometry.dispose()), [parts]);

  const mats = roomMaterials();
  return (
    <group name="furniture">
      {parts.map(({ key, geometry }) => {
        const m = mats[key];
        const glowing = key === "neon" || key === "warmGlow" || key === "jukeGlow" || key === "posters";
        const transparent = m.transparent;
        return (
          <mesh
            key={key}
            name={key}
            geometry={geometry}
            material={m}
            castShadow={shadows && !glowing && !transparent && key !== "plaster" && key !== "wainscot"}
            receiveShadow={!glowing && !transparent}
          />
        );
      })}
    </group>
  );
}
