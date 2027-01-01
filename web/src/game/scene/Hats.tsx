"use client";

// Every hat in the catalog. Built around a round head 0.1 m in radius, hair included, and then
// stretched to the head that wears it (characters/headFit.ts). Origin = center of the head at the
// hat line (just above the brow, where a cap's rim sits), y up, face toward +z.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { hatColor } from "@/lib/dyes";
import type { AvatarRuntime } from "../core/runtime";
import { CROWN_AT, PARTY, type HeadFit } from "./characters/headFit";
import { Kit } from "./room/kit";

type Role = "main" | "trim" | "gold" | "white" | "red" | "blue" | "yellow" | "steel" | "horn" | "leather" | "cone" | "halo";
type Parts = { key: Role; geometry: THREE.BufferGeometry }[];
type K = Kit<Role>;

const PI = Math.PI;

const geoCache = new Map<string, Parts>();
const colorCache = new Map<string, THREE.Material>();
let fixed: Partial<Record<Role, THREE.Material>> | null = null;

/** Party stripes, confetti included. */
function coneTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const colors = ["#E24A6A", "#F6C945", "#35A7D8", "#F3EEE2"];
  for (let i = -8; i < 16; i++) {
    g.fillStyle = colors[((i % 4) + 4) % 4];
    g.beginPath();
    g.moveTo(i * 32, 0);
    g.lineTo(i * 32 + 32, 0);
    g.lineTo(i * 32 + 32 + 128, 256);
    g.lineTo(i * 32 + 128, 256);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function fixedMaterials(): Partial<Record<Role, THREE.Material>> {
  const std = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return (fixed ??= {
    gold: std("#C9A04E", 0.3, 1),
    white: std("#F3EEE2", 0.7),
    red: std("#C4302B", 0.6),
    blue: std("#2C62B8", 0.6),
    yellow: std("#EDB92E", 0.6),
    steel: std("#A9B2BC", 0.32, 1),
    horn: new THREE.MeshPhysicalMaterial({ color: "#EADFC2", roughness: 0.4, clearcoat: 0.4 }),
    leather: std("#3A2012", 0.7),
    cone: new THREE.MeshPhysicalMaterial({ map: coneTexture(), roughness: 0.45, clearcoat: 0.4 }),
    halo: new THREE.MeshStandardMaterial({ color: "#FFE9A8", emissive: "#FFCF5A", emissiveIntensity: 2.2, roughness: 0.3 }),
  });
}

/** The cloth of the hat, and a darker shade of it for brims and seams. */
function clothMaterial(color: string, trim: boolean): THREE.Material {
  const key = `${color}${trim}`;
  let m = colorCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(trim ? 0.62 : 1), roughness: 0.85, side: THREE.DoubleSide });
    colorCache.set(key, m);
  }
  return m;
}

const dome = (r: number, from = 0, sweep = PI * 2, seg = 20) => new THREE.SphereGeometry(r, seg, 10, from, sweep, 0, PI / 2);

/** Curved horn, thick at the head and pointed at the tip. */
function hornGeometry(side: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    [[0.108, 0, 0], [0.165, 0.006, 0.004], [0.208, 0.052, 0.01], [0.214, 0.125, 0.006]].map(([x, y, z]) => new THREE.Vector3(x * side, y, z)),
  );
  const rows = 18;
  const around = 12;
  const g = new THREE.TubeGeometry(curve, rows, 1, around, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    curve.getPointAt(i / rows, c);
    const r = 0.03 * (1 - i / rows) ** 0.75 + 0.0015;
    for (let j = 0; j <= around; j++) {
      const n = i * (around + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Wide felt brim, rolled up at the sides and dipping at the front and back. */
function cowboyBrim(): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.1, 0.235, 48, 8).rotateX(-PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const k = Math.max(0, (Math.hypot(x, z) - 0.12) / 0.115);
    const side = Math.abs(x) / Math.hypot(x, z);
    const lift = k * k * (0.085 * side ** 3 - 0.02 * (1 - side));
    p.setXYZ(i, x * (1 - 0.13 * k * side), lift, z * 1.06);
  }
  g.computeVertexNormals();
  return g;
}

/** Crown with a crease on top and a pinch at each side of the front. */
function creased(profile: [number, number][], crease: number, pinched: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40);
  const top = profile[profile.length - 1][1];
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const up = THREE.MathUtils.smoothstep(y, top * 0.42, top);
    const dip = Math.exp(-((x / 0.026) ** 2)) * up * crease;
    p.setXYZ(i, x * (1 - pinched * up * THREE.MathUtils.smoothstep(z, 0, 0.09)), y - dip, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Felt brim that dips at the front and turns up at the back. */
function fedoraBrim(): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.1, 0.158, 48, 6).rotateX(-PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    const r = Math.hypot(x, z);
    const k = Math.max(0, (r - 0.104) / 0.054);
    p.setY(i, k * k * (z > 0 ? -0.014 * (z / r) ** 2 + 0.01 * (x / r) ** 2 : 0.01 + 0.014 * (z / r) ** 2));
  }
  g.computeVertexNormals();
  return g;
}

/** The peak of a cap: curved down at the sides, with a top and an underside. */
function peak(): THREE.BufferGeometry {
  const [across, out] = [24, 8];
  const pos: number[] = [];
  const index: number[] = [];
  for (const under of [0, 1]) {
    for (let i = 0; i <= across; i++) {
      const u = (i / across) * 2 - 1;
      const a = u * 1.08;
      const long = 0.1 * Math.max(0, 1 - Math.abs(u) ** 2.6);
      for (let j = 0; j <= out; j++) {
        const v = j / out;
        const x = Math.sin(a) * 0.105 * (1 - 0.06 * v);
        const edge = under * 0.0045 * (1 - v ** 6) * (1 - Math.abs(u) ** 8);
        pos.push(x, 0.006 - v * 0.012 - 0.022 * (x / 0.1) ** 2 * (0.35 + 0.65 * v) - edge, Math.cos(a) * 0.105 + v * long);
      }
    }
    const first = under * (across + 1) * (out + 1);
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < out; j++) {
        const p = first + i * (out + 1) + j;
        const q = p + out + 1;
        index.push(...(under ? [p, q, p + 1, p + 1, q, q + 1] : [p, p + 1, q, p + 1, q + 1, q]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Knitted ribs, all the way around. */
function ribbed(g: THREE.BufferGeometry, ribs: number, depth: number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    const k = 1 + Math.cos(Math.atan2(z, x) * ribs) * depth;
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** How each hat sits: its size against the head, how high, and how far it leans back. */
const SIT: Record<string, { size?: [number, number]; up?: number; lean?: number }> = {
  cap: { lean: 0.1, up: -0.002 },
  fedora: { lean: 0.07 },
  beanie: { lean: 0.16, up: -0.002 },
  crown: { up: CROWN_AT, lean: 0.06 },
  cowboy: { size: [0.83, 0.88], lean: 0.06 },
  propeller: { size: [0.82, 0.88], lean: 0.08 },
  tophat: { size: [0.85, 0.85], lean: 0.05 },
  viking: { size: [0.83, 0.84], lean: 0.05 },
};

function build(id: string): Parts {
  const k: K = new Kit<Role>();
  switch (id) {
    case "cap":
      k.lathe("main", [[0.106, -0.006], [0.107, 0.02], [0.103, 0.05], [0.09, 0.08], [0.066, 0.1], [0.034, 0.111], [0.001, 0.114]], [0, 0, 0], 36);
      k.add("trim", peak());
      k.sphere("trim", 0.008, [0, 0.114, 0], 10, [1, 0.6, 1]);
      // Seams between the panels.
      for (let i = 0; i < 3; i++) k.add("trim", new THREE.TorusGeometry(0.1065, 0.0011, 4, 40, PI).scale(1, 1.073, 1), [0, 0, 0], [0, (i / 3) * PI + PI / 2, 0]);
      break;
    case "fedora":
      k.add("main", creased([[0.108, 0], [0.105, 0.05], [0.097, 0.095], [0.084, 0.114], [0.05, 0.12], [0.001, 0.121]], 0.024, 0.26));
      k.add("main", fedoraBrim(), [0, 0.003, 0]);
      k.cyl("leather", 0.1075, 0.1095, 0.026, [0, 0.016, 0], [0, 0, 0], 40, true);
      break;
    case "beanie":
      k.add("main", ribbed(new THREE.SphereGeometry(0.108, 96, 14, 0, PI * 2, 0, PI / 2).scale(1, 1.14, 1), 24, 0.008));
      k.add("trim", ribbed(new THREE.LatheGeometry([[0.106, -0.014], [0.112, -0.013], [0.1155, -0.004], [0.1155, 0.018], [0.112, 0.027], [0.106, 0.028]].map(([x, y]) => new THREE.Vector2(x, y)), 96), 24, 0.01));
      k.sphere("white", 0.021, [0, 0.134, 0], 14);
      break;
    case "crown":
      k.lathe("gold", [[0.096, 0], [0.101, 0], [0.101, 0.006], [0.0985, 0.008], [0.101, 0.042], [0.098, 0.043], [0.095, 0.008], [0.096, 0]], [0, 0, 0], 40);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * PI * 2;
        const [x, z] = [Math.sin(a), Math.cos(a)];
        k.add("gold", new THREE.ConeGeometry(0.025, 0.042, 4).rotateY(PI / 4).scale(1, 1, 0.16), [x * 0.1, 0.061, z * 0.1], [0, a, 0]);
        k.sphere("gold", 0.0055, [x * 0.1, 0.084, z * 0.1], 8);
        k.sphere(i % 2 ? "blue" : "red", 0.0075, [x * 0.1, 0.025, z * 0.1], 10, [1, 1.2, 1]);
      }
      break;
    case "party":
      k.at([0, 0, 0], 0, () => {
        k.add("cone", new THREE.ConeGeometry(PARTY.radius, PARTY.height, 32, 1, true), [0, PARTY.height / 2, 0]);
        k.torus("white", PARTY.radius, 0.005, [0, 0.002, 0], [PI / 2, 0, 0]);
        for (let i = 0; i < 14; i++) {
          const y = 1 - (2 * (i + 0.5)) / 14;
          const r = Math.sqrt(1 - y * y);
          k.sphere("yellow", 0.011, [Math.cos(i * 2.4) * r * 0.014, PARTY.height + y * 0.014, Math.sin(i * 2.4) * r * 0.014], 6);
        }
      });
      break;
    case "cowboy":
      k.add("main", cowboyBrim(), [0, 0.006, 0]);
      k.add("main", creased([[0.128, 0], [0.122, 0.05], [0.113, 0.1], [0.098, 0.13], [0.06, 0.142], [0.001, 0.143]], 0.024, 0.24));
      k.add("leather", new THREE.CylinderGeometry(0.1295, 0.1325, 0.024, 36, 1, true), [0, 0.022, 0]);
      k.box("gold", [0.026, 0.02, 0.005], [0, 0.022, 0.132]);
      break;
    case "propeller":
      (["red", "yellow", "blue", "red", "yellow", "blue"] as const).forEach((c, i) => k.add(c, dome(0.13, (i / 6) * PI * 2, PI / 3, 6), [0, 0, 0], [0, 0, 0], [1, 0.92, 1]));
      k.add("red", new THREE.CylinderGeometry(0.075, 0.075, 0.01, 24, 1, false, -PI / 2, PI), [0, 0.004, 0.092], [0.12, 0, 0], [1.2, 1, 1]);
      k.sphere("yellow", 0.014, [0, 0.12, 0], 10);
      k.cyl("steel", 0.0035, 0.0035, 0.04, [0, 0.14, 0], [0, 0, 0], 8);
      break;
    case "tophat":
      k.lathe("main", [[0.125, 0.0], [0.118, 0.06], [0.117, 0.12], [0.126, 0.185], [0.122, 0.19], [0.001, 0.19]], [0, -0.004, 0], 36);
      k.torus("main", 0.186, 0.008, [0, 0.004, 0], [PI / 2, 0, 0], PI * 2, 40);
      k.cyl("main", 0.186, 0.186, 0.007, [0, 0.0, 0], [0, 0, 0], 40);
      k.cyl("red", 0.1205, 0.1255, 0.032, [0, 0.022, 0], [0, 0, 0], 36, true);
      break;
    case "viking":
      k.add("steel", dome(0.13, 0, PI * 2, 28), [0, 0, 0], [0, 0, 0], [1, 1, 1]);
      k.torus("gold", 0.13, 0.0095, [0, 0.002, 0], [PI / 2, 0, 0], PI * 2, 36);
      k.torus("gold", 0.1315, 0.0065, [0, 0, 0], [0, 0, 0], PI, 24);
      k.torus("gold", 0.1315, 0.0065, [0, 0, 0], [0, PI / 2, 0], PI, 24);
      k.box("gold", [0.022, 0.06, 0.008], [0, -0.024, 0.134]);
      for (let i = 0; i < 12; i++) k.sphere("gold", 0.0055, [Math.cos((i / 12) * PI * 2 + 0.26) * 0.138, 0.002, Math.sin((i / 12) * PI * 2 + 0.26) * 0.138], 6);
      for (const s of [-1, 1]) {
        k.add("horn", hornGeometry(s), [0, 0.045, 0]);
        k.cyl("gold", 0.033, 0.033, 0.014, [s * 0.121, 0.045, 0], [0, 0, PI / 2], 16);
      }
      break;
    case "halo":
      k.torus("halo", 0.105, 0.0095, [0, 0, 0], [PI / 2, 0, 0], PI * 2, 40);
      break;
    case "blades":
      for (const s of [-1, 1]) {
        k.add(s > 0 ? "red" : "blue", new THREE.SphereGeometry(1, 14, 8), [s * 0.052, 0, 0], [s * 0.4, 0, 0], [0.052, 0.0035, 0.017]);
      }
      k.sphere("yellow", 0.009, [0, 0.002, 0], 10);
      break;
  }
  return k.build();
}

function parts(id: string): Parts {
  let p = geoCache.get(id);
  if (!p) geoCache.set(id, (p = build(id)));
  return p;
}

function Meshes({ id, color }: { id: string; color?: string }) {
  const mats = fixedMaterials();
  return (
    <>
      {/* dispose={null}: shared by every player wearing this hat. */}
      {parts(id).map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key] ?? clothMaterial(hatColor(id, color), key === "trim")} castShadow={key !== "halo"} dispose={null} />
      ))}
    </>
  );
}

type Mover = Pick<AvatarRuntime, "anim" | "speed">;

function Blades({ body }: { body: Mover }) {
  const ref = useRef<THREE.Group>(null);
  const speed = useRef(0);
  useFrame((_, dt) => {
    // Winds up with your walking speed and keeps turning a moment after you stop.
    const moving = body.anim === "walk" || body.anim === "jog";
    const target = moving ? 7 + body.speed * 9 : 0.5;
    speed.current += (target - speed.current) * (1 - Math.exp(-2 * dt));
    if (ref.current) ref.current.rotation.y += speed.current * dt;
  });
  return (
    <group ref={ref} position={[0, 0.162, 0]}>
      <Meshes id="blades" />
    </group>
  );
}

function FloatingHalo({ fit }: { fit: HeadFit }) {
  const ref = useRef<THREE.Group>(null);
  const y = fit.top + 0.065;
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.position.y = y + Math.sin(clock.elapsedTime * 1.7) * 0.007;
    ref.current.rotation.x = -0.16 + Math.sin(clock.elapsedTime * 1.1) * 0.03;
  });
  return (
    <group ref={ref} position={[0, y, fit.z]}>
      <Meshes id="halo" />
    </group>
  );
}

/** `color` is what it is dyed, empty for its own; `fit` the head it goes on; `body` drives the propeller. "none" and unknown ids render nothing. */
export function Hat({ id, color, fit, body }: { id: string; color?: string; fit: HeadFit; body: Mover }) {
  if (id === "halo") return <FloatingHalo fit={fit} />;
  if (id === "party") {
    return (
      <group position={[0, fit.top - PARTY.sink, fit.z]} rotation={[-0.04, 0, -0.07]}>
        <Meshes id={id} />
      </group>
    );
  }
  const { size = [1, 1], up = 0, lean = 0 } = SIT[id] ?? {};
  return (
    <group position={[0, up, fit.z]} rotation-x={-lean} scale={[(fit.a / 0.1) * size[0], size[1], (fit.b / 0.1) * size[0]]}>
      <Meshes id={id} color={color} />
      {id === "propeller" && <Blades body={body} />}
    </group>
  );
}
