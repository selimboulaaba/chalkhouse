// Shared material kit for the room (technical-art: named roles, one material per role) and the
// procedural canvas textures it needs: rug, posters, neon, dartboard, bottle labels.

import * as THREE from "three";
import { plasterTexture, walnutTexture } from "../textures";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The display face loaded by next/font, resolved from the CSS variable. */
function displayFont(): string {
  if (typeof document === "undefined") return "'Arial Black', sans-serif";
  const v = getComputedStyle(document.body).getPropertyValue("--font-display").trim();
  return v || "'Arial Black', sans-serif";
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- textures

function rugTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const r = rng(7);
  g.fillStyle = "#a32a1c";
  g.fillRect(0, 0, 512, 512);
  // Border bands
  const band = (inset: number, w: number, color: string) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.strokeRect(inset, inset, 512 - inset * 2, 512 - inset * 2);
  };
  band(14, 18, "#141416");
  band(30, 4, "#f1ece4");
  band(48, 10, "#141416");
  band(62, 3, "#f1ece4");
  // Medallion field
  g.save();
  g.translate(256, 256);
  for (let ring = 0; ring < 3; ring++) {
    g.rotate(Math.PI / 8);
    g.strokeStyle = ring % 2 ? "#f1ece4" : "#141416";
    g.lineWidth = 6;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rr = 70 + ring * 46;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.stroke();
  }
  g.restore();
  // Wool fibre noise
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 26;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return tex(c);
}

/** 4 posters side by side, each 256 x 384 (2:3). */
export const POSTER_UV = [0, 1, 2, 3].map((i) => [i / 4, 0, (i + 1) / 4, 1] as [number, number, number, number]);

function drawPosters(g: CanvasRenderingContext2D): void {
  const font = displayFont();
  const W = 256;
  const H = 384;
  // The display face has one weight and runs wide, so each line is sized to fit its poster.
  const type = (size: number, text: string, x: number, y: number) => {
    g.font = `${size}px ${font}`;
    const w = g.measureText(text).width;
    if (w > W - 40) g.font = `${(size * (W - 40)) / w}px ${font}`;
    g.fillText(text, x, y);
  };
  const paper = ["#ff5a43", "#f5f5f6", "#d8d8dc", "#141416"];
  const ink = ["#141416", "#141416", "#141416", "#ff5a43"];
  for (let i = 0; i < 4; i++) {
    const x0 = i * W;
    g.fillStyle = paper[i];
    g.fillRect(x0, 0, W, H);
    g.fillStyle = ink[i];
    g.textAlign = "center";
    if (i === 0) {
      // "8-Ball Night" with a big 8 ball
      g.fillStyle = "#121212";
      g.beginPath();
      g.arc(x0 + W / 2, 160, 74, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#f3eee2";
      g.beginPath();
      g.arc(x0 + W / 2, 160, 34, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#121212";
      type(44, "8", x0 + W / 2, 176);
      g.fillStyle = ink[i];
      type(46, "8-BALL", x0 + W / 2, 290);
      type(30, "FRIDAY NIGHTS", x0 + W / 2, 328);
    } else if (i === 1) {
      // Triangle rack diagram
      g.fillStyle = "#d2301a";
      const cx = x0 + W / 2;
      for (let row = 0; row < 5; row++) {
        for (let k = 0; k <= row; k++) {
          g.beginPath();
          g.arc(cx - row * 15 + k * 30, 70 + row * 26, 12, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = ink[i];
      type(52, "LEAGUE", cx, 268);
      type(28, "THURSDAYS · 8 PM", cx, 306);
      type(28, "ALL LEVELS", cx, 340);
    } else if (i === 2) {
      // Cue silhouette and slogan
      g.save();
      g.translate(x0 + W / 2, 190);
      g.rotate(-0.9);
      g.fillStyle = "#b5843f";
      g.fillRect(-150, -5, 300, 10);
      g.fillStyle = "#f3eee2";
      g.fillRect(140, -4, 14, 8);
      g.restore();
      g.fillStyle = "#f3eee2";
      g.beginPath();
      g.arc(x0 + 70, 290, 13, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = ink[i];
      type(40, "CHALK", x0 + W / 2, 70);
      type(40, "UP", x0 + W / 2, 112);
      type(24, "CALL YOUR POCKET", x0 + W / 2, 350);
    } else {
      // House rules card
      type(40, "HOUSE", x0 + W / 2, 70);
      type(40, "RULES", x0 + W / 2, 112);
      ["NO JUMP SHOTS", "NO DRINKS ON RAILS", "LOSER RACKS", "TWO SHOTS ON FOUL", "BE NICE"].forEach((t, k) => {
        type(22, t, x0 + W / 2, 170 + k * 36);
      });
    }
  }
}

function posterTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 384);
  drawPosters(g);
  const t = tex(c);
  // Redraw once the display font has loaded so the type matches the HUD.
  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => {
      drawPosters(g);
      t.needsUpdate = true;
    });
  }
  return t;
}

/** Neon atlas: top = "CHALKHOUSE" sign (1024 x 256), bottom-left = "EXIT" (256 x 128). */
export const NEON_UV = {
  sign: [0, 0.5, 1, 1] as [number, number, number, number],
  exit: [0, 0.25, 0.25, 0.5] as [number, number, number, number],
};

function drawNeon(g: CanvasRenderingContext2D): void {
  const font = displayFont();
  g.clearRect(0, 0, 1024, 512);
  g.textAlign = "center";
  g.textBaseline = "middle";
  const glow = (text: string, x: number, y: number, size: number, color: string, blur: number, max: number) => {
    g.font = `${size}px ${font}`;
    const w = g.measureText(text).width;
    if (w > max) g.font = `${(size * max) / w}px ${font}`;
    g.shadowColor = color;
    for (const b of [blur, blur * 0.5]) {
      g.shadowBlur = b;
      g.fillStyle = color;
      g.fillText(text, x, y);
    }
    g.shadowBlur = 0;
    g.fillStyle = "#ffffff";
    g.globalAlpha = 0.85;
    g.fillText(text, x, y);
    g.globalAlpha = 1;
  };
  glow("Chalkhouse", 512, 112, 150, "#ff5a43", 34, 900);
  // Cue underline
  g.shadowColor = "#ffffff";
  g.shadowBlur = 20;
  g.fillStyle = "#ffffff";
  g.fillRect(250, 196, 524, 8);
  g.beginPath();
  g.arc(800, 200, 13, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;
  glow("EXIT", 128, 320, 76, "#ff6a4d", 18, 210);
}

function neonTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 512);
  drawNeon(g);
  const t = tex(c);
  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => {
      drawNeon(g);
      t.needsUpdate = true;
    });
  }
  return t;
}

function dartboardTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const cx = 256;
  const R = 250;
  g.fillStyle = "#111";
  g.fillRect(0, 0, 512, 512);
  const seg = 20;
  const ring = (r0: number, r1: number, colors: [string, string]) => {
    for (let i = 0; i < seg; i++) {
      const a0 = ((i - 0.5) / seg) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((i + 0.5) / seg) * Math.PI * 2 - Math.PI / 2;
      g.fillStyle = colors[i % 2];
      g.beginPath();
      g.arc(cx, cx, r1, a0, a1);
      g.arc(cx, cx, r0, a1, a0, true);
      g.closePath();
      g.fill();
    }
  };
  const s = R / 225;
  ring(0, 170 * s, ["#1b1712", "#efe2c2"]);
  ring(162 * s, 170 * s, ["#b8322b", "#1f7a3d"]);
  ring(99 * s, 107 * s, ["#b8322b", "#1f7a3d"]);
  g.fillStyle = "#1f7a3d";
  g.beginPath();
  g.arc(cx, cx, 16 * s, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#b8322b";
  g.beginPath();
  g.arc(cx, cx, 6.4 * s, 0, Math.PI * 2);
  g.fill();
  // Wire spider + numbers
  g.strokeStyle = "rgba(220,220,220,0.55)";
  g.lineWidth = 1.5;
  for (let i = 0; i < seg; i++) {
    const a = ((i + 0.5) / seg) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 16 * s, cx + Math.sin(a) * 16 * s);
    g.lineTo(cx + Math.cos(a) * 170 * s, cx + Math.sin(a) * 170 * s);
    g.stroke();
  }
  const nums = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  g.fillStyle = "#f3eee2";
  g.font = "600 26px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  nums.forEach((n, i) => {
    const a = (i / seg) * Math.PI * 2 - Math.PI / 2;
    g.fillText(String(n), cx + Math.cos(a) * 200 * s, cx + Math.sin(a) * 200 * s);
  });
  return tex(c);
}

function labelTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 64);
  g.fillStyle = "#efe4c8";
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#b8322b";
  g.fillRect(0, 6, 256, 6);
  g.fillRect(0, 52, 256, 6);
  g.fillStyle = "#2a190e";
  g.font = "700 26px serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("CHALKHOUSE ALE", 128, 33);
  return tex(c);
}

// ---------------------------------------------------------------- the kit

export type RoomMatKey =
  | "plaster"
  | "wainscot"
  | "brass"
  | "walnut"
  | "walnutDark"
  | "ceiling"
  | "beam"
  | "leather"
  | "leatherDark"
  | "fabric"
  | "rug"
  | "ivory"
  | "blackMetal"
  | "chrome"
  | "mirror"
  | "terracotta"
  | "soil"
  | "leaf"
  | "glassAmber"
  | "glassGreen"
  | "glassClear"
  | "glassBlue"
  | "label"
  | "posters"
  | "neon"
  | "warmGlow"
  | "shadeFabric"
  | "dartboard"
  | "binMetal"
  | "paper"
  | "chalk"
  | "rubber"
  | "eightball"
  | "cushion"
  | "jukeGlow"
  | "jukeGrille";

let cached: Record<RoomMatKey, THREE.Material> | null = null;

/** Shared room materials. Created once per page; the room never disposes them. */
export function roomMaterials(): Record<RoomMatKey, THREE.Material> {
  if (cached) return cached;
  const walnut = walnutTexture();
  const glass = (color: string, opacity = 0.78) =>
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity, envMapIntensity: 1.6 });
  cached = {
    plaster: new THREE.MeshStandardMaterial({ map: plasterTexture(), roughness: 0.95 }),
    wainscot: new THREE.MeshStandardMaterial({ map: walnut, roughness: 0.6, color: "#a88f7e" }),
    brass: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.32 }),
    walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    walnutDark: new THREE.MeshStandardMaterial({ map: walnut, color: "#6d5848", roughness: 0.55 }),
    ceiling: new THREE.MeshStandardMaterial({ color: "#101012", roughness: 1 }),
    beam: new THREE.MeshStandardMaterial({ map: walnut, color: "#4a3a30", roughness: 0.8 }),
    leather: new THREE.MeshPhysicalMaterial({ color: "#A02A1C", roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.5, sheen: 0.2 }),
    leatherDark: new THREE.MeshStandardMaterial({ color: "#2A0F0C", roughness: 0.6 }),
    fabric: new THREE.MeshStandardMaterial({ color: "#2E2E33", roughness: 0.95 }),
    rug: new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }),
    ivory: new THREE.MeshStandardMaterial({ color: "#F3EEE2", roughness: 0.4 }),
    blackMetal: new THREE.MeshStandardMaterial({ color: "#16181c", metalness: 0.7, roughness: 0.45 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#d8dde3", metalness: 1, roughness: 0.12 }),
    mirror: new THREE.MeshStandardMaterial({ color: "#5a6670", metalness: 1, roughness: 0.06 }),
    terracotta: new THREE.MeshStandardMaterial({ color: "#8E4B2E", roughness: 0.85 }),
    soil: new THREE.MeshStandardMaterial({ color: "#1d140d", roughness: 1 }),
    leaf: new THREE.MeshStandardMaterial({ color: "#2F6B3F", roughness: 0.6, side: THREE.DoubleSide }),
    glassAmber: glass("#B8742C"),
    glassGreen: glass("#3f7a43"),
    glassClear: glass("#c9d8de", 0.35),
    glassBlue: glass("#2f6fb0"),
    label: new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.7 }),
    posters: new THREE.MeshStandardMaterial({ map: posterTexture(), roughness: 0.8 }),
    neon: new THREE.MeshBasicMaterial({ map: neonTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    warmGlow: new THREE.MeshStandardMaterial({ color: "#FFE2B0", emissive: "#FFB866", emissiveIntensity: 3 }),
    shadeFabric: new THREE.MeshStandardMaterial({ color: "#e9dcc0", emissive: "#ffb866", emissiveIntensity: 0.55, roughness: 0.9, side: THREE.DoubleSide }),
    dartboard: new THREE.MeshStandardMaterial({ map: dartboardTexture(), roughness: 0.85 }),
    binMetal: new THREE.MeshStandardMaterial({ color: "#23272d", metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide }),
    paper: new THREE.MeshStandardMaterial({ color: "#ECE6D6", roughness: 0.95, flatShading: true }),
    chalk: new THREE.MeshStandardMaterial({ color: "#5c93d6", roughness: 0.9 }),
    rubber: new THREE.MeshStandardMaterial({ color: "#E2B33C", roughness: 0.55 }),
    eightball: new THREE.MeshPhysicalMaterial({ color: "#0b0b0d", roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }),
    cushion: new THREE.MeshStandardMaterial({ color: "#E9E6E0", roughness: 0.9 }),
    jukeGlow: new THREE.MeshStandardMaterial({ color: "#ffd9a0", emissive: "#ff9a3c", emissiveIntensity: 0.35, roughness: 0.3 }),
    jukeGrille: new THREE.MeshStandardMaterial({ color: "#0c0a08", roughness: 0.9 }),
  };
  return cached;
}

