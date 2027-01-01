"use client";

// Every hat in the catalog. Built for a head 0.115 m in radius with hair out to 0.127 m, whose
// crown is 0.103 m above the hat line. Origin = center of the head at the hat line (just above
// the brow, where a cap's rim sits), y up, face toward +z.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import type { AvatarRuntime } from "../core/runtime";
import { Kit } from "./room/kit";

type Role = "main" | "gold" | "white" | "red" | "blue" | "yellow" | "steel" | "horn" | "leather" | "felt" | "black" | "cone" | "halo";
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
    felt: new THREE.MeshStandardMaterial({ color: "#A9733F", roughness: 0.9, side: THREE.DoubleSide }),
    black: new THREE.MeshPhysicalMaterial({ color: "#15141A", roughness: 0.42, sheen: 0.6, sheenColor: new THREE.Color("#6A6A80") }),
    cone: new THREE.MeshPhysicalMaterial({ map: coneTexture(), roughness: 0.45, clearcoat: 0.4 }),
    halo: new THREE.MeshStandardMaterial({ color: "#FFE9A8", emissive: "#FFCF5A", emissiveIntensity: 2.2, roughness: 0.3 }),
  });
}

/** The avatar's color, darkened like the rest of its outfit. */
function mainMaterial(color: string): THREE.Material {
  let m = colorCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).offsetHSL(0, -0.05, -0.3), roughness: 0.8, side: THREE.DoubleSide });
    colorCache.set(color, m);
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

/** Tall crown with a crease on top and a pinch at each side of the front. */
function cowboyCrown(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([[0.128, 0], [0.122, 0.05], [0.113, 0.1], [0.098, 0.13], [0.06, 0.142], [0.001, 0.143]].map(([x, y]) => new THREE.Vector2(x, y)), 36);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const up = THREE.MathUtils.smoothstep(y, 0.06, 0.14);
    const crease = Math.exp(-((x / 0.026) ** 2)) * up * 0.024;
    const pinch = 1 - 0.24 * up * THREE.MathUtils.smoothstep(z, 0, 0.1);
    p.setXYZ(i, x * pinch, y - crease, z * 1.04);
  }
  g.computeVertexNormals();
  return g;
}

function build(id: string): Parts {
  const k: K = new Kit<Role>();
  switch (id) {
    case "cap":
      k.add("main", dome(0.124));
      k.box("main", [0.19, 0.012, 0.11], [0, 0.005, 0.12], [0.12, 0, 0]);
      break;
    case "fedora":
      k.cyl("main", 0.095, 0.115, 0.12, [0, 0.04, 0], [0, 0, 0], 20);
      k.cyl("main", 0.2, 0.2, 0.012, [0, -0.015, 0], [0, 0, 0], 28);
      k.cyl("gold", 0.117, 0.117, 0.022, [0, 0.008, 0], [0, 0, 0], 20);
      break;
    case "beanie":
      k.add("main", dome(0.127), [0, 0.02, 0], [0, 0, 0], [1, 1.15, 1]);
      k.torus("main", 0.122, 0.02, [0, 0.02, 0], [PI / 2, 0, 0]);
      break;
    case "crown":
      k.add("gold", new THREE.CylinderGeometry(0.095, 0.095, 0.055, 24, 1, true), [0, 0.085, 0]);
      k.add("gold", new THREE.CylinderGeometry(0.091, 0.091, 0.055, 24, 1, true).scale(-1, 1, 1), [0, 0.085, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2;
        k.add("gold", new THREE.ConeGeometry(0.018, 0.045, 6), [Math.cos(a) * 0.09, 0.13, Math.sin(a) * 0.09]);
      }
      break;
    case "party":
      k.at([0, 0.07, -0.005], [-0.06, 0, -0.16], () => {
        k.add("cone", new THREE.ConeGeometry(0.078, 0.2, 32, 1, true), [0, 0.1, 0]);
        k.torus("white", 0.077, 0.006, [0, 0.002, 0], [PI / 2, 0, 0]);
        for (let i = 0; i < 14; i++) {
          const y = 1 - (2 * (i + 0.5)) / 14;
          const r = Math.sqrt(1 - y * y);
          k.sphere("yellow", 0.011, [Math.cos(i * 2.4) * r * 0.014, 0.202 + y * 0.014, Math.sin(i * 2.4) * r * 0.014], 6);
        }
      });
      break;
    case "cowboy":
      k.add("felt", cowboyBrim(), [0, 0.006, 0]);
      k.add("felt", cowboyCrown());
      k.add("leather", new THREE.CylinderGeometry(0.1295, 0.1325, 0.024, 36, 1, true), [0, 0.022, 0], [0, 0, 0], [1, 1, 1.045]);
      k.box("gold", [0.026, 0.02, 0.005], [0, 0.022, 0.138]);
      break;
    case "propeller":
      (["red", "yellow", "blue", "red", "yellow", "blue"] as const).forEach((c, i) => k.add(c, dome(0.13, (i / 6) * PI * 2, PI / 3, 6), [0, 0, 0], [0, 0, 0], [1, 0.92, 1]));
      k.add("red", new THREE.CylinderGeometry(0.075, 0.075, 0.01, 24, 1, false, -PI / 2, PI), [0, 0.004, 0.092], [0.12, 0, 0], [1.2, 1, 1]);
      k.sphere("yellow", 0.014, [0, 0.12, 0], 10);
      k.cyl("steel", 0.0035, 0.0035, 0.04, [0, 0.14, 0], [0, 0, 0], 8);
      break;
    case "tophat":
      k.lathe("black", [[0.125, 0.0], [0.118, 0.06], [0.117, 0.12], [0.126, 0.185], [0.122, 0.19], [0.001, 0.19]], [0, -0.004, 0], 36);
      k.torus("black", 0.186, 0.008, [0, 0.004, 0], [PI / 2, 0, 0], PI * 2, 40);
      k.cyl("black", 0.186, 0.186, 0.007, [0, 0.0, 0], [0, 0, 0], 40);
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

function Meshes({ id, color }: { id: string; color: string }) {
  const mats = fixedMaterials();
  return (
    <>
      {/* dispose={null}: shared by every player wearing this hat. */}
      {parts(id).map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key] ?? mainMaterial(color)} castShadow={key !== "halo"} dispose={null} />
      ))}
    </>
  );
}

type Mover = Pick<AvatarRuntime, "anim" | "speed">;

function Blades({ color, body }: { color: string; body: Mover }) {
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
      <Meshes id="blades" color={color} />
    </group>
  );
}

function FloatingHalo({ color }: { color: string }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.position.y = 0.17 + Math.sin(clock.elapsedTime * 1.7) * 0.007;
    ref.current.rotation.x = -0.16 + Math.sin(clock.elapsedTime * 1.1) * 0.03;
  });
  return (
    <group ref={ref} position={[0, 0.17, -0.01]}>
      <Meshes id="halo" color={color} />
    </group>
  );
}

/** `color` is the avatar's color; `body` drives the propeller. "none" and unknown ids render nothing. */
export function Hat({ id, color, body }: { id: string; color: string; body: Mover }) {
  if (id === "halo") return <FloatingHalo color={color} />;
  return (
    <>
      <Meshes id={id} color={color} />
      {id === "propeller" && <Blades color={color} body={body} />}
    </>
  );
}
