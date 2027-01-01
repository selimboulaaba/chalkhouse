"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { TableSpec } from "../core/tables";
import { useTable } from "../core/useTable";
import type { TableGeometry, V2 } from "../core/pool";
import { CLOTH_BLUE, clothTexture, walnutTexture } from "./textures";

const RAIL_BEVEL = 0.008;
/** Depth of the visible part of a pocket; the table body starts 2 cm below the cloth. */
const POCKET_FLOOR = 0.017;
/** How far the foot of a cushion is cut back from its nose. */
const UNDERCUT = 0.014;
const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;

type Hole = { c: V2; r: number; outward: number; entry: V2; exit: V2 };

/** Pocket holes and where they cut the rectangle at the cushion back line. */
function pocketHoles(table: TableGeometry, { hx, hz, cushionWidth }: TableSpec): Hole[] {
  const backX = hx + cushionWidth;
  const backZ = hz + cushionWidth;
  const holes = table.pockets.map(({ center: c, radius: r }): Hole => {
    const sx = Math.sign(c.x);
    const sz = Math.sign(c.z);
    const alongX = Math.sqrt(r * r - (sz * backZ - c.z) ** 2);
    if (sx === 0) {
      return order({ c, r, outward: Math.atan2(sz, 0), entry: { x: alongX, z: sz * backZ }, exit: { x: -alongX, z: sz * backZ } });
    }
    const onSide = { x: sx * backX, z: c.z - sz * Math.sqrt(r * r - (sx * backX - c.x) ** 2) };
    return order({ c, r, outward: Math.atan2(sz, sx), entry: onSide, exit: { x: c.x - sx * alongX, z: sz * backZ } });
  });
  return holes.sort((a, b) => norm(a.outward) - norm(b.outward));
}

/** Entry is the point from which a counter-clockwise arc reaches the outward direction first. */
function order(h: Hole): Hole {
  const ang = (p: V2) => Math.atan2(p.z - h.c.z, p.x - h.c.x);
  const a = ang(h.entry);
  const b = ang(h.exit);
  return norm(h.outward - a) < norm(b - a) ? h : { ...h, entry: h.exit, exit: h.entry };
}

/**
 * Start angle and length of the wooden rim around a hole, for a ring laid flat with
 * rotation-x = -90°: that turns the ring's y into -z, so the angles change sign.
 */
function rimArc(h: Hole): [number, number] {
  const a = Math.atan2(h.entry.z - h.c.z, h.entry.x - h.c.x);
  const b = Math.atan2(h.exit.z - h.c.z, h.exit.x - h.c.x);
  const sweep = norm(b - a);
  return [-(a + sweep), sweep];
}

/** Outline of the rectangle with pockets either bulging out (rail hole) or biting in (cloth). */
function outline(holes: Hole[], bulge: boolean): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (const h of holes) {
    const a = Math.atan2(h.entry.z - h.c.z, h.entry.x - h.c.x);
    const b = Math.atan2(h.exit.z - h.c.z, h.exit.x - h.c.x);
    const sweep = bulge ? norm(b - a) : norm(b - a) - TAU;
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const t = a + (sweep * i) / n;
      pts.push(new THREE.Vector2(h.c.x + Math.cos(t) * h.r, h.c.z + Math.sin(t) * h.r));
    }
  }
  return pts;
}

/** Extrude a shape drawn in the x/z plane downward from `top` by `depth`. */
function extrudeXZ(shape: THREE.Shape, depth: number, bevel = 0): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geo.rotateX(Math.PI / 2);
  return geo;
}

/** Cuts a cushion's nose line where the jaws reach the wood, at both ends. */
function trimmed(rail: V2[], depth: (p: V2) => number, width: number): V2[] {
  const end = (pts: V2[]): V2[] => {
    const out: V2[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (i > 0 && depth(pts[i]) >= width) {
        const [a, b] = [pts[i - 1], pts[i]];
        const k = (width - depth(a)) / (depth(b) - depth(a));
        return [...out, { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }];
      }
      out.push(pts[i]);
    }
    return out;
  };
  const first = rail.findIndex((p) => depth(p) < 1e-9);
  return [...end(rail.slice(0, first + 1).reverse()).reverse().slice(0, -1), ...end(rail.slice(first))];
}

/** One cushion: the nose follows `rail`, the top slopes up to the wood and the rubber is cut back underneath. */
function cushionGeometry(rail: V2[], { hx, hz, cushionWidth, noseHeight, railTop }: TableSpec): THREE.BufferGeometry {
  const mid = rail.reduce((m, p) => ({ x: m.x + p.x / rail.length, z: m.z + p.z / rail.length }), { x: 0, z: 0 });
  const long = Math.abs(mid.z) > hz - 0.1;
  const depth = (p: V2) => (long ? Math.abs(p.z) - hz : Math.abs(p.x) - hx);
  const pts = trimmed(rail, depth, cushionWidth);
  const height = (p: V2) => noseHeight + ((railTop - 0.002 - noseHeight) * depth(p)) / cushionWidth;

  const pos: number[] = [];
  const uv: number[] = [];
  const top = pts.map((p) => new THREE.Vector2(p.x, p.z));
  for (const face of THREE.ShapeUtils.triangulateShape(top, [])) {
    for (const k of face) {
      pos.push(pts[k].x, height(pts[k]), pts[k].z);
      uv.push(pts[k].x, pts[k].z);
    }
  }
  // Under the nose the rubber slants back into the rail.
  const inward = long ? { x: 0, z: Math.sign(mid.z) } : { x: Math.sign(mid.x), z: 0 };
  const foot = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let n = { x: (b.z - a.z) / len, z: (a.x - b.x) / len };
    const mine = { x: p.x - mid.x - inward.x * cushionWidth, z: p.z - mid.z - inward.z * cushionWidth };
    if (n.x * mine.x + n.z * mine.z > 0) n = { x: -n.x, z: -n.z };
    return { x: p.x + n.x * UNDERCUT, z: p.z + n.z * UNDERCUT };
  });
  let along = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b, c, d] = [pts[i], pts[i + 1], foot[i + 1], foot[i]];
    const next = along + Math.hypot(b.x - a.x, b.z - a.z);
    const quad: [V2, number, number][] = [[a, height(a), along], [b, height(b), next], [c, 0, next], [d, 0, along]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [p, y, u] = quad[k];
      pos.push(p.x, y, p.z);
      uv.push(u, y);
    }
    along = next;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function useTableGeometry(table: TableGeometry, spec: TableSpec) {
  return useMemo(() => {
    const holes = pocketHoles(table, spec);

    // Drawn as (x, -z) then rotated -90° so the face normal points up.
    const clothShape = new THREE.Shape(outline(holes, false).map((p) => new THREE.Vector2(p.x, -p.y)));
    const cloth = new THREE.ShapeGeometry(clothShape, 24);
    cloth.rotateX(-Math.PI / 2);
    // Same outline as the cloth, so the slate does not show through the pockets.
    const slate = extrudeXZ(new THREE.Shape(outline(holes, false)), 0.06);

    const edge = spec.cushionWidth + spec.railWidth - RAIL_BEVEL;
    const railShape = roundedRect(spec.hx + edge, spec.hz + edge, 0.05);
    railShape.holes.push(new THREE.Path(outline(holes, true).reverse()));
    const rail = extrudeXZ(railShape, spec.railTop + 0.02, RAIL_BEVEL);

    return { cloth, slate, rail, cushions: table.rails.map((r) => cushionGeometry(r, spec)), holes };
  }, [table, spec]);
}

function roundedRect(hx: number, hz: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz);
  s.quadraticCurveTo(hx, -hz, hx, -hz + r);
  s.lineTo(hx, hz - r);
  s.quadraticCurveTo(hx, hz, hx - r, hz);
  s.lineTo(-hx + r, hz);
  s.quadraticCurveTo(-hx, hz, -hx, hz - r);
  s.lineTo(-hx, -hz + r);
  s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
  return s;
}

/** Inlaid mother-of-pearl sights, 6 on each long rail and 3 on each short one: x, z, and turned for the long rails. */
function sightPositions({ hx, hz }: TableSpec): [number, number, boolean][] {
  const fromNose = 3.6875 * 0.0254;
  const out: [number, number, boolean][] = [];
  for (const k of [-3, -2, -1, 1, 2, 3]) out.push([(k * hx) / 4, hz + fromNose, true], [(k * hx) / 4, -hz - fromNose, true]);
  for (const k of [-1, 0, 1]) out.push([hx + fromNose, (k * hz) / 2, false], [-hx - fromNose, (k * hz) / 2, false]);
  return out;
}

/** A 1 by 7/16 inch diamond, pointing along x. */
function sightGeometry(): THREE.BufferGeometry {
  const [a, b] = [0.0127, 0.0056];
  return new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(a, 0), new THREE.Vector2(0, b), new THREE.Vector2(-a, 0), new THREE.Vector2(0, -b)]));
}

/** `cloth` is the color of the bed and cushions; the default is the tournament blue. */
export function Table({ table, cloth = CLOTH_BLUE }: { table: TableGeometry; cloth?: string }) {
  const spec = useTable();
  const snooker = spec.kind === "snooker";
  const geo = useTableGeometry(table, spec);
  const felt = useMemo(() => {
    const map = clothTexture(cloth);
    const blue = cloth === CLOTH_BLUE;
    return {
      // The lamp bleaches the blue on purpose; other colors are toned down to stay near their swatch.
      cloth: new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, color: blue ? "#ffffff" : "#a3a3a3" }),
      cushion: new THREE.MeshStandardMaterial({ map, roughness: 0.88, color: blue ? "#e8eefc" : "#b8b6b4", side: THREE.DoubleSide }),
      slate: new THREE.MeshStandardMaterial({ color: blue ? "#163E73" : new THREE.Color(cloth).multiplyScalar(0.6), roughness: 0.95 }),
    };
  }, [cloth]);
  useEffect(() => () => Object.values(felt).forEach((m) => m.dispose()), [felt]);
  const mats = useMemo(() => {
    const walnut = walnutTexture();
    // Snooker tables are mahogany.
    const wood = snooker ? "#E39A78" : "#ffffff";
    return {
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, color: wood, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.25 }),
      apron: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.45, clearcoat: 0.5, color: snooker ? "#C98A6E" : "#c9b3a2" }),
      pearl: new THREE.MeshStandardMaterial({ color: "#EDE6D6", roughness: 0.25, metalness: 0.1 }),
      leather: new THREE.MeshStandardMaterial({ color: "#16110D", roughness: 0.7 }),
      brass: new THREE.MeshStandardMaterial({ color: "#C9A04E", roughness: 0.3, metalness: 1 }),
      hole: new THREE.MeshBasicMaterial({ color: "#020203", side: THREE.DoubleSide }),
    };
  }, [snooker]);

  const legs = useMemo(() => {
    const pts = [
      [0.1, 0], [0.11, 0.04], [0.085, 0.07], [0.075, 0.2], [0.09, 0.3], [0.07, 0.42], [0.08, 0.5], [0.095, 0.56], [0.0, 0.56],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pts, 32);
  }, []);

  const sight = useMemo(() => sightGeometry(), []);

  const { height } = spec;
  const apronH = snooker ? 0.22 : 0.17;
  const outerX = spec.hx + spec.cushionWidth + spec.railWidth;
  const outerZ = spec.hz + spec.cushionWidth + spec.railWidth;
  const railTop = height + spec.railTop;
  // Six legs under a pool table, eight heavier ones under a ton of snooker table.
  const legsX = (snooker ? [-1, -0.34, 0.34, 1] : [-1, 0, 1]).map((k) => k * (outerX - 0.18));
  const thick = snooker ? 1.25 : 1;

  return (
    <group name="table">
      {/* Cloth bed (slate) */}
      <mesh geometry={geo.cloth} material={felt.cloth} position={[0, height, 0]} receiveShadow />
      {/* Slate under the cloth: its top sits 2 mm below the cloth so the two never z-fight. */}
      <mesh geometry={geo.slate} position={[0, height - 0.002, 0]} material={felt.slate} receiveShadow />

      {/* Cushions */}
      {geo.cushions.map((g, i) => (
        <mesh key={i} geometry={g} material={felt.cushion} position={[0, height, 0]} castShadow receiveShadow />
      ))}

      {/* Walnut rail ring */}
      <mesh geometry={geo.rail} material={mats.walnut} position={[0, railTop - RAIL_BEVEL, 0]} castShadow receiveShadow />

      {/* Pocket cups and brass liners */}
      {geo.holes.map((h, i) => (
        <group key={i} position={[h.c.x, height, h.c.z]}>
          {/* The dark bottom sits just above the solid table body, which would show otherwise. */}
          <mesh position={[0, -POCKET_FLOOR / 2, 0]} material={mats.hole}>
            <cylinderGeometry args={[h.r * 0.995, h.r * 0.995, POCKET_FLOOR, 32, 1, true]} />
          </mesh>
          <mesh position={[0, -POCKET_FLOOR, 0]} rotation-x={-Math.PI / 2} material={mats.hole}>
            <circleGeometry args={[h.r, 32]} />
          </mesh>
          <mesh position={[0, railTop - height + 0.0012, 0]} rotation-x={-Math.PI / 2} material={mats.brass}>
            <ringGeometry args={[h.r, h.r + 0.008, 48, 1, ...rimArc(h)]} />
          </mesh>
        </group>
      ))}

      {/* Sights: snooker tables have none */}
      {!snooker &&
        sightPositions(spec).map(([x, z, turned], i) => (
          <mesh key={i} geometry={sight} position={[x, railTop + 0.0012, z]} rotation-x={-Math.PI / 2} rotation-z={turned ? Math.PI / 2 : 0} material={mats.pearl} />
        ))}

      {/* Apron and body */}
      <mesh position={[0, height - apronH / 2 - 0.02, 0]} material={mats.apron} castShadow receiveShadow>
        <boxGeometry args={[outerX * 2 - 0.06, apronH, outerZ * 2 - 0.06]} />
      </mesh>
      <mesh position={[0, height - apronH - 0.035, 0]} material={mats.walnut}>
        <boxGeometry args={[outerX * 2 - 0.02, 0.025, outerZ * 2 - 0.02]} />
      </mesh>

      {/* Legs */}
      {legsX.flatMap((x, i) =>
        [-1, 1].map((iz) => (
          <mesh
            key={`${i}${iz}`}
            geometry={legs}
            material={mats.walnut}
            position={[x, 0, iz * (outerZ - 0.16)]}
            scale={[thick, (height - apronH - 0.04) / 0.56, thick]}
            castShadow
          />
        )),
      )}
    </group>
  );
}
