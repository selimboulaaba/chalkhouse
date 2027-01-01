// Materials and small canvas textures for the sabotage items, one per role (same scheme as
// room/materials.ts). Created on first use and shared by every copy of an item.

import * as THREE from "three";

export type ItemMatKey =
  | "tvWood"
  | "tvPlastic"
  | "tvDark"
  | "tvScreen"
  | "chrome"
  | "chicken"
  | "comb"
  | "beak"
  | "white"
  | "black"
  | "spit"
  | "gum"
  | "mugGlass"
  | "beer"
  | "foam"
  | "soap"
  | "soapLabel"
  | "butter"
  | "bomb"
  | "bombBand"
  | "ember"
  | "rope"
  | "towel";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("2D canvas unavailable");
  return [c, g];
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Late-night TV: snow and scan lines over a ghost of a pool programme. */
function screenTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 192);
  const sky = g.createRadialGradient(128, 90, 10, 128, 96, 160);
  sky.addColorStop(0, "#a9cfe6");
  sky.addColorStop(0.55, "#4c7a9c");
  sky.addColorStop(1, "#0b1a28");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 192);
  g.fillStyle = "rgba(20,48,40,0.75)";
  g.beginPath();
  g.moveTo(30, 150);
  g.lineTo(86, 92);
  g.lineTo(176, 92);
  g.lineTo(230, 150);
  g.fill();
  g.fillStyle = "rgba(240,240,225,0.9)";
  for (const [x, y, r] of [[96, 128, 9], [140, 112, 7], [172, 126, 8]] as const) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 2600; i++) {
    const v = Math.random();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${v * 0.28})` : `rgba(0,10,20,${0.35 - v * 0.4})`;
    g.fillRect(Math.random() * 256, Math.random() * 192, 2, 1);
  }
  g.fillStyle = "rgba(0,8,16,0.26)";
  for (let y = 0; y < 192; y += 4) g.fillRect(0, y, 256, 2);
  g.fillStyle = "rgba(235,250,255,0.22)";
  g.fillRect(0, 40, 256, 12);
  return tex(c);
}

function soapLabelTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  g.fillStyle = "#F6F2E4";
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#1D4FA0";
  g.fillRect(0, 0, 256, 16);
  g.fillRect(0, 112, 256, 16);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "800 46px 'Arial Narrow', Arial, sans-serif";
  // The front of the bottle is where the texture wraps around.
  for (const x of [0, 128, 256]) g.fillText("SLICK", x, 56);
  g.fillStyle = "#C4302B";
  g.font = "700 17px Arial, sans-serif";
  for (const x of [0, 128, 256]) g.fillText("DISH SOAP", x, 91);
  return tex(c);
}

function towelTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = "#EFE9DA";
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#2C62A8";
  for (const x of [12, 20, 100, 108]) g.fillRect(x, 0, 5, 128);
  g.fillStyle = "rgba(60,50,30,0.09)";
  for (let y = 0; y < 128; y += 4) g.fillRect(0, y, 128, 1.5);
  for (let x = 0; x < 128; x += 4) g.fillRect(x, 0, 1.5, 128);
  // It is a bar towel: it has seen things.
  g.fillStyle = "rgba(150,100,40,0.16)";
  g.beginPath();
  g.arc(70, 84, 20, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

let cached: Record<ItemMatKey, THREE.Material> | null = null;

/** Shared item materials. Created once per page and never disposed, like roomMaterials(). */
export function itemMaterials(): Record<ItemMatKey, THREE.Material> {
  if (cached) return cached;
  const screen = screenTexture();
  const std = (color: string, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const glossy = (color: string, roughness: number, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 1, clearcoatRoughness: 0.08, ...extra });
  cached = {
    tvWood: glossy("#6A3F22", 0.45, { clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    tvPlastic: std("#CFC2A2", 0.45),
    tvDark: std("#1C1A19", 0.6),
    tvScreen: glossy("#0A1016", 0.12, { emissive: "#ffffff", emissiveMap: screen, emissiveIntensity: 0.55 }),
    chrome: std("#D8DDE3", 0.15, { metalness: 1 }),
    chicken: glossy("#F2C21B", 0.38, { clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    comb: glossy("#CF2A20", 0.4, { clearcoat: 0.5 }),
    beak: glossy("#EE7D1C", 0.4, { clearcoat: 0.5 }),
    white: std("#F6F2E8", 0.35),
    black: std("#121212", 0.35),
    spit: glossy("#DDEFF2", 0.04, { transparent: true, opacity: 0.72, emissive: "#8FB4BC", emissiveIntensity: 0.18 }),
    gum: glossy("#F07FA8", 0.3, { clearcoat: 0.7 }),
    mugGlass: glossy("#8FA6AE", 0.04, { transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8 }),
    beer: glossy("#C97508", 0.12, { emissive: "#A85A08", emissiveIntensity: 0.3 }),
    foam: std("#FFF6E0", 0.85),
    soap: glossy("#35B98F", 0.1, { transparent: true, opacity: 0.9 }),
    butter: glossy("#F7D861", 0.35, { clearcoat: 0.4, clearcoatRoughness: 0.35 }),
    soapLabel: std("#ffffff", 0.55, { map: soapLabelTexture() }),
    bomb: glossy("#2B2E38", 0.3, { clearcoat: 0.8 }),
    bombBand: std("#9AA3B0", 0.4, { metalness: 0.4 }),
    ember: std("#FFD08A", 0.5, { emissive: "#FF7A1E", emissiveIntensity: 4 }),
    rope: std("#CDB58A", 0.9),
    towel: std("#ffffff", 0.95, { map: towelTexture(), side: THREE.DoubleSide }),
  };
  return cached;
}
