// Materials of every cue in the catalog. Cached and shared by the cue on the table, the
// avatars and anything else that shows a cue; never disposed.

import * as THREE from "three";
import { walnutTexture } from "./textures";

type CueLook = { butt: THREE.Material; shaft?: THREE.Material; wrap?: THREE.Material; joint?: THREE.Material };

/** Lathe UVs: u runs around the cue, v from tip to butt. */
function pattern(w: number, h: number, repeat: [number, number], draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

const lacquer = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, ...p });

/** Pale culms with a dark node ring and fine fibers. */
function bambooTexture(): THREE.CanvasTexture {
  return pattern(64, 256, [2, 3], (g) => {
    g.fillStyle = "#CDB56A";
    g.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = i % 3 ? "rgba(120,104,38,0.16)" : "rgba(245,232,170,0.22)";
      g.fillRect((i * 23) % 64, 0, 1, 256);
    }
    const node = g.createLinearGradient(0, 108, 0, 150);
    node.addColorStop(0, "rgba(110,120,50,0)");
    node.addColorStop(0.45, "rgba(92,74,24,0.75)");
    node.addColorStop(0.52, "rgba(250,240,190,0.9)");
    node.addColorStop(0.6, "rgba(78,60,20,0.9)");
    node.addColorStop(1, "rgba(140,120,60,0)");
    g.fillStyle = node;
    g.fillRect(0, 108, 64, 42);
  });
}

/** 2x2 twill weave. */
function carbonTexture(): THREE.CanvasTexture {
  return pattern(64, 64, [5, 26], (g) => {
    g.fillStyle = "#0E0F12";
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const warp = (x + y) % 4 < 2;
        const grad = warp ? g.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : g.createLinearGradient(0, y * 16, 0, y * 16 + 16);
        grad.addColorStop(0, warp ? "#1B1D22" : "#101114");
        grad.addColorStop(0.5, warp ? "#565B66" : "#2A2D34");
        grad.addColorStop(1, warp ? "#1B1D22" : "#101114");
        g.fillStyle = grad;
        g.fillRect(x * 16, y * 16, 16, 16);
      }
  });
}

/** Frozen core: cracks and trapped bubbles in blue ice. */
function iceTexture(): THREE.CanvasTexture {
  return pattern(128, 512, [1, 1], (g) => {
    const grad = g.createLinearGradient(0, 0, 128, 0);
    for (let i = 0; i <= 4; i++) grad.addColorStop(i / 4, i % 2 ? "#D8F4FF" : "#6FBCE6");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 46; i++) {
      let x = (i * 47) % 128;
      let y = (i * 131) % 512;
      g.strokeStyle = i % 3 ? "rgba(255,255,255,0.75)" : "rgba(28,98,158,0.55)";
      g.lineWidth = i % 4 ? 1 : 2.5;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 1; k < 5; k++) {
        x += Math.sin(i * 7 + k * 3) * 15;
        y += 9 + Math.cos(i * 3 + k) * 13;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });
}

/** Two light tubes winding around a dark handle. */
function neonTexture(): THREE.CanvasTexture {
  return pattern(128, 256, [1, 5], (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, 128, 256);
    g.lineCap = "round";
    for (const [offset, color] of [[0, "#FF2FA8"], [128, "#22E6FF"]] as const)
      for (const wrap of [-256, 0, 256])
        for (const [w, a] of [[34, 0.25], [20, 1], [7, 1]] as const) {
          g.globalAlpha = a;
          g.strokeStyle = w === 7 ? "#ffffff" : color;
          g.lineWidth = w;
          g.beginPath();
          g.moveTo(-32, offset + wrap - 64);
          g.lineTo(160, offset + wrap + 320);
          g.stroke();
        }
  });
}

function build(id: string): CueLook {
  switch (id) {
    case "ebony":
      return { butt: lacquer({ color: "#16120F", roughness: 0.25 }) };
    case "maple":
      return { butt: lacquer({ color: "#D9B98A" }) };
    case "bamboo":
      return { butt: lacquer({ map: bambooTexture(), roughness: 0.45, clearcoat: 0.5 }), wrap: new THREE.MeshStandardMaterial({ color: "#6E4A24", roughness: 0.95 }) };
    case "cherry":
      return { butt: lacquer({ color: "#A5141E", roughness: 0.18 }) };
    case "carbon":
      return {
        butt: lacquer({ map: carbonTexture(), roughness: 0.35, metalness: 0.35 }),
        shaft: lacquer({ color: "#1B1D21", roughness: 0.4, clearcoat: 0.6 }),
        joint: new THREE.MeshStandardMaterial({ color: "#C4302B", metalness: 0.8, roughness: 0.3 }),
      };
    case "ice":
      return {
        butt: lacquer({ map: iceTexture(), roughness: 0.05, emissive: "#3E9BD0", emissiveIntensity: 0.22, transparent: true, opacity: 0.88, envMapIntensity: 1.8 }),
        shaft: lacquer({ color: "#D3EEFA", roughness: 0.12 }),
        wrap: new THREE.MeshStandardMaterial({ color: "#E9F6FB", roughness: 0.9 }),
        joint: new THREE.MeshStandardMaterial({ color: "#E3EEF4", metalness: 1, roughness: 0.15 }),
      };
    case "neon":
      return {
        butt: lacquer({ color: "#0B0A12", emissive: "#ffffff", emissiveMap: neonTexture(), emissiveIntensity: 1.5 }),
        shaft: lacquer({ color: "#17151F", roughness: 0.3 }),
        wrap: new THREE.MeshStandardMaterial({ color: "#0D0C14", roughness: 0.8 }),
        joint: new THREE.MeshStandardMaterial({ color: "#22E6FF", emissive: "#22E6FF", emissiveIntensity: 1.6 }),
      };
    case "gold":
      return {
        butt: new THREE.MeshPhysicalMaterial({ color: "#F2B632", metalness: 1, roughness: 0.16, clearcoat: 0.6, envMapIntensity: 1.7, emissive: "#6A4300", emissiveIntensity: 0.25 }),
        shaft: new THREE.MeshPhysicalMaterial({ color: "#F6CE72", metalness: 1, roughness: 0.24, envMapIntensity: 1.5, emissive: "#5A3C06", emissiveIntensity: 0.25 }),
        wrap: new THREE.MeshStandardMaterial({ color: "#F3EEE2", roughness: 0.75 }),
      };
    default:
      return { butt: lacquer({ map: walnutTexture(), clearcoatRoughness: 0 }) };
  }
}

const KNOWN = new Set(["walnut", "ebony", "maple", "bamboo", "cherry", "carbon", "ice", "neon", "gold"]);
const cache = new Map<string, CueLook>();

/** Every part a cue design changes; missing parts keep the standard maple shaft, brass and leather. */
export function cueLook(cueId: string): CueLook {
  const id = KNOWN.has(cueId) ? cueId : "walnut";
  let look = cache.get(id);
  if (!look) cache.set(id, (look = build(id)));
  return look;
}

