"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { CUSHION_DEPTH, CUSHION_H, HX, HZ, RAIL_H, RAIL_W, TABLE_H, TABLE_L, TABLE_W } from "../core/constants";
import type { TableGeometry, V2 } from "../core/pool";
import { CLOTH_BLUE, clothTexture, walnutTexture } from "./textures";

const XR = HX + CUSHION_DEPTH;
const RAIL_BEVEL = 0.008;
const ZT = HZ + CUSHION_DEPTH;
const CORNER_HOLE_R = 0.066;
const SIDE_HOLE_R = 0.062;
/** Depth of the visible part of a pocket; the table body starts 2 cm below the cloth. */
const POCKET_FLOOR = 0.017;
const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;

type Hole = { c: V2; r: number; outward: number; entry: V2; exit: V2 };

/** Pocket holes and where they cut the rectangle at the cushion back line. */
function pocketHoles(table: TableGeometry): Hole[] {
  const holes = table.pockets.map((p): Hole => {
    const { x: cx, z: cz } = p.center;
    const sx = Math.sign(cx);
    const sz = Math.sign(cz);
    if (sx === 0) {
      const r = SIDE_HOLE_R;
      const s = Math.sqrt(r * r - (sz * ZT - cz) ** 2);
      const a = { x: s, z: sz * ZT };
      const b = { x: -s, z: sz * ZT };
      return order({ c: p.center, r, outward: Math.atan2(sz, 0), entry: a, exit: b });
    }
    const r = CORNER_HOLE_R;
    const onSide = { x: sx * XR, z: cz - sz * Math.sqrt(r * r - (sx * XR - cx) ** 2) };
    const onEnd = { x: cx - sx * Math.sqrt(r * r - (sz * ZT - cz) ** 2), z: sz * ZT };
    return order({ c: p.center, r, outward: Math.atan2(sz, sx), entry: onSide, exit: onEnd });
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

function useTableGeometry(table: TableGeometry) {
  return useMemo(() => {
    const holes = pocketHoles(table);

    // Drawn as (x, -z) then rotated -90° so the face normal points up.
    const clothShape = new THREE.Shape(outline(holes, false).map((p) => new THREE.Vector2(p.x, -p.y)));
    const cloth = new THREE.ShapeGeometry(clothShape, 24);
    cloth.rotateX(-Math.PI / 2);
    // Same outline as the cloth, so the slate does not show through the pockets.
    const slate = extrudeXZ(new THREE.Shape(outline(holes, false)), 0.06);

    const outerX = XR + RAIL_W;
    const outerZ = ZT + RAIL_W;
    const railShape = roundedRect(outerX, outerZ, 0.05);
    railShape.holes.push(new THREE.Path(outline(holes, true).reverse()));
    const rail = extrudeXZ(railShape, RAIL_H + CUSHION_H, RAIL_BEVEL);

    // Cushions: one prism per straight cushion, ends follow the jaw angles.
    const isMain = (s: { a: V2; b: V2 }) =>
      (Math.abs(s.a.z - s.b.z) < 1e-9 && Math.abs(Math.abs(s.a.z) - HZ) < 1e-9) ||
      (Math.abs(s.a.x - s.b.x) < 1e-9 && Math.abs(Math.abs(s.a.x) - HX) < 1e-9);
    const mains = table.cushions.filter(isMain);
    const jaws = table.cushions.filter((s) => !isMain(s));
    const jawFrom = (p: V2) => jaws.find((j) => Math.abs(j.a.x - p.x) < 1e-9 && Math.abs(j.a.z - p.z) < 1e-9);
    const cushions = mains.map((m) => {
      const horizontal = Math.abs(m.a.z - m.b.z) < 1e-9;
      const n = horizontal ? { x: 0, z: Math.sign(m.a.z) } : { x: Math.sign(m.a.x), z: 0 };
      const back = (p: V2) => {
        const j = jawFrom(p);
        if (!j) return { x: p.x + n.x * CUSHION_DEPTH, z: p.z + n.z * CUSHION_DEPTH };
        const d = { x: j.b.x - j.a.x, z: j.b.z - j.a.z };
        const k = CUSHION_DEPTH / (d.x * n.x + d.z * n.z);
        return { x: p.x + d.x * k, z: p.z + d.z * k };
      };
      const ba = back(m.a);
      const bb = back(m.b);
      const shape = new THREE.Shape([
        new THREE.Vector2(m.a.x, m.a.z),
        new THREE.Vector2(m.b.x, m.b.z),
        new THREE.Vector2(bb.x, bb.z),
        new THREE.Vector2(ba.x, ba.z),
      ]);
      return extrudeXZ(shape, CUSHION_H);
    });

    return { cloth, slate, rail, cushions, holes };
  }, [table]);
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

/** Inlaid mother-of-pearl sights: 6 per long rail, 3 per short rail. */
function diamondPositions(): [number, number][] {
  const out: [number, number][] = [];
  const midX = XR + RAIL_W * 0.5;
  const midZ = ZT + RAIL_W * 0.5;
  for (let k = -3; k <= 3; k++) {
    if (k === 0) continue;
    const x = (k * TABLE_L) / 8;
    out.push([x, midZ], [x, -midZ]);
  }
  for (let k = -1; k <= 1; k++) {
    const z = (k * TABLE_W) / 4;
    out.push([midX, z], [-midX, z]);
  }
  return out;
}

/** `cloth` is the color of the bed and cushions; the default is the tournament blue. */
export function Table({ table, cloth = CLOTH_BLUE }: { table: TableGeometry; cloth?: string }) {
  const geo = useTableGeometry(table);
  const felt = useMemo(() => {
    const map = clothTexture(cloth);
    const blue = cloth === CLOTH_BLUE;
    return {
      // The lamp bleaches the blue on purpose; other colors are toned down to stay near their swatch.
      cloth: new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, color: blue ? "#ffffff" : "#a3a3a3" }),
      cushion: new THREE.MeshStandardMaterial({ map, roughness: 0.88, color: blue ? "#e8eefc" : "#b8b6b4" }),
      slate: new THREE.MeshStandardMaterial({ color: blue ? "#163E73" : new THREE.Color(cloth).multiplyScalar(0.6), roughness: 0.95 }),
    };
  }, [cloth]);
  useEffect(() => () => Object.values(felt).forEach((m) => m.dispose()), [felt]);
  const mats = useMemo(() => {
    const walnut = walnutTexture();
    return {
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.25 }),
      apron: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.45, clearcoat: 0.5, color: "#c9b3a2" }),
      pearl: new THREE.MeshStandardMaterial({ color: "#EDE6D6", roughness: 0.25, metalness: 0.1 }),
      leather: new THREE.MeshStandardMaterial({ color: "#16110D", roughness: 0.7 }),
      brass: new THREE.MeshStandardMaterial({ color: "#C9A04E", roughness: 0.3, metalness: 1 }),
      hole: new THREE.MeshBasicMaterial({ color: "#020203", side: THREE.DoubleSide }),
    };
  }, []);

  const legs = useMemo(() => {
    const pts = [
      [0.1, 0], [0.11, 0.04], [0.085, 0.07], [0.075, 0.2], [0.09, 0.3], [0.07, 0.42], [0.08, 0.5], [0.095, 0.56], [0.0, 0.56],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pts, 32);
  }, []);

  const apronH = 0.17;
  const outerX = XR + RAIL_W;
  const outerZ = ZT + RAIL_W;
  // Top surface of the rail: the extrusion's cap plus its bevel.
  const railTop = TABLE_H + RAIL_H + CUSHION_H - 0.01 + RAIL_BEVEL;

  return (
    <group name="table">
      {/* Cloth bed (slate) */}
      <mesh geometry={geo.cloth} material={felt.cloth} position={[0, TABLE_H, 0]} receiveShadow />
      {/* Slate under the cloth: its top sits 2 mm below the cloth so the two never z-fight. */}
      <mesh geometry={geo.slate} position={[0, TABLE_H - 0.002, 0]} material={felt.slate} receiveShadow />

      {/* Cushions */}
      {geo.cushions.map((g, i) => (
        <mesh key={i} geometry={g} material={felt.cushion} position={[0, TABLE_H + CUSHION_H, 0]} castShadow receiveShadow />
      ))}

      {/* Walnut rail ring */}
      <mesh geometry={geo.rail} material={mats.walnut} position={[0, TABLE_H + RAIL_H + CUSHION_H - 0.01, 0]} castShadow receiveShadow />

      {/* Pocket cups and brass liners */}
      {geo.holes.map((h, i) => (
        <group key={i} position={[h.c.x, TABLE_H, h.c.z]}>
          {/* The dark bottom sits just above the solid table body, which would show otherwise. */}
          <mesh position={[0, -POCKET_FLOOR / 2, 0]} material={mats.hole}>
            <cylinderGeometry args={[h.r * 0.995, h.r * 0.995, POCKET_FLOOR, 32, 1, true]} />
          </mesh>
          <mesh position={[0, -POCKET_FLOOR, 0]} rotation-x={-Math.PI / 2} material={mats.hole}>
            <circleGeometry args={[h.r, 32]} />
          </mesh>
          <mesh position={[0, railTop - TABLE_H + 0.0012, 0]} rotation-x={-Math.PI / 2} material={mats.brass}>
            <ringGeometry args={[h.r, h.r + 0.008, 48, 1, ...rimArc(h)]} />
          </mesh>
        </group>
      ))}

      {/* Sights */}
      {diamondPositions().map(([x, z], i) => (
        <mesh key={i} position={[x, railTop + 0.0012, z]} rotation-x={-Math.PI / 2} rotation-z={Math.PI / 4} material={mats.pearl}>
          <planeGeometry args={[0.014, 0.014]} />
        </mesh>
      ))}

      {/* Apron and body */}
      <mesh position={[0, TABLE_H - apronH / 2 - 0.02, 0]} material={mats.apron} castShadow receiveShadow>
        <boxGeometry args={[outerX * 2 - 0.06, apronH, outerZ * 2 - 0.06]} />
      </mesh>
      <mesh position={[0, TABLE_H - apronH - 0.035, 0]} material={mats.walnut}>
        <boxGeometry args={[outerX * 2 - 0.02, 0.025, outerZ * 2 - 0.02]} />
      </mesh>

      {/* Legs */}
      {[-1, 0, 1].flatMap((ix) =>
        [-1, 1].map((iz) => (
          <mesh
            key={`${ix}${iz}`}
            geometry={legs}
            material={mats.walnut}
            position={[ix * (outerX - 0.16), 0, iz * (outerZ - 0.14)]}
            scale={[1, (TABLE_H - apronH - 0.04) / 0.56, 1]}
            castShadow
          />
        )),
      )}
    </group>
  );
}
