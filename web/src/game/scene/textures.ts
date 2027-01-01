// Procedural canvas textures: ball faces, cloth, walnut, floor planks, plaster.
// Cached so remounting the scene doesn't regenerate them.

import * as THREE from "three";
import { isSnooker, type Rules } from "@/lib/games";
import { ballColor, isStripe } from "../core/ballset";

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}

function finish(key: string, c: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: [number, number] } = {}): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  cache.set(key, t);
  return t;
}

/** Seeded noise so textures look the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Equirectangular ball face: base color, stripe band, number discs front and back. Plain in snooker. */
export function ballTexture(id: number, rules: Rules): THREE.Texture {
  const plain = isSnooker(rules) && id !== 0;
  const color = ballColor(id, rules);
  const key = plain ? `plain-${color}` : `ball-${id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = plain ? canvas(8, 8) : canvas(1024, 512);
  const ivory = "#F4EFE4";
  const stripe = isStripe(id, rules);
  g.fillStyle = stripe || id === 0 ? ivory : color;
  g.fillRect(0, 0, 1024, 512);
  if (stripe) {
    g.fillStyle = color;
    g.fillRect(0, 512 * 0.29, 1024, 512 * 0.42);
  }
  if (id === 0) {
    // A small maker's dot so spin is visible.
    g.fillStyle = "#B8322B";
    for (const u of [0.25, 0.75]) {
      g.beginPath();
      g.arc(1024 * u, 256, 14, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.arc(512, 20, 14, 0, Math.PI * 2);
    g.fill();
  } else if (!plain) {
    for (const u of [0.25, 0.75]) {
      const x = 1024 * u;
      g.fillStyle = ivory;
      g.beginPath();
      g.arc(x, 256, 62, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#14110E";
      g.font = `700 ${id >= 10 ? 70 : 80}px "Instrument Sans", "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(id), x, 262);
      if (id === 6 || id === 9) g.fillRect(x - 22, 300, 44, 6);
    }
  }
  return finish(key, c);
}

export const CLOTH_BLUE = "#1D4E8F";

/** Worsted cloth: fine directional fibers on the chosen color. */
export function clothTexture(color = CLOTH_BLUE): THREE.Texture {
  const key = `cloth-${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = canvas(512, 512);
  g.fillStyle = color;
  g.fillRect(0, 0, 512, 512);
  // Fibers a shade lighter and darker than the cloth. The blue ones are hand picked.
  const rgb = (c: THREE.Color) => c.getStyle().replace(/^rgb\(|\)$/g, "");
  const blue = color === CLOTH_BLUE;
  const light = blue ? "160,200,255" : rgb(new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.45));
  const dark = blue ? "5,20,45" : rgb(new THREE.Color(color).multiplyScalar(0.12));
  const r = rng(7);
  for (let i = 0; i < 26000; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const v = r();
    // Low contrast: strong single-pixel fibers shimmer at grazing camera angles.
    g.fillStyle = v > 0.5 ? `rgba(${light},${0.015 + r() * 0.02})` : `rgba(${dark},${0.02 + r() * 0.025})`;
    g.fillRect(x, y, 1 + r() * 2.5, 1);
  }
  return finish(key, c, { repeat: [4, 4] });
}

/** Walnut with long grain lines and a few darker streaks. */
export function walnutTexture(): THREE.Texture {
  const key = "walnut";
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = canvas(1024, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#4F311E");
  grad.addColorStop(0.5, "#5A3A24");
  grad.addColorStop(1, "#45291A");
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 256);
  const r = rng(21);
  for (let i = 0; i < 140; i++) {
    const y0 = r() * 256;
    const amp = 2 + r() * 8;
    const freq = 0.004 + r() * 0.01;
    const phase = r() * 10;
    g.strokeStyle = r() > 0.7 ? `rgba(25,12,5,${0.25 + r() * 0.3})` : `rgba(120,80,48,${0.08 + r() * 0.12})`;
    g.lineWidth = 0.6 + r() * 1.8;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 8) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1) * amp * 0.25;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  return finish(key, c, { repeat: [1, 1] });
}

/** Dark oak floor planks with staggered joints. */
export function floorTexture(): THREE.Texture {
  const key = "floor";
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = canvas(1024, 1024);
  const r = rng(99);
  const rows = 8;
  const h = 1024 / rows;
  for (let row = 0; row < rows; row++) {
    let x = -r() * 400;
    while (x < 1024) {
      const len = 260 + r() * 360;
      const tone = 34 + r() * 16;
      g.fillStyle = `rgb(${tone + 22},${tone + 10},${tone})`;
      g.fillRect(x, row * h, len, h);
      for (let k = 0; k < 18; k++) {
        g.strokeStyle = `rgba(15,8,3,${0.1 + r() * 0.15})`;
        g.lineWidth = 1;
        const yy = row * h + r() * h;
        g.beginPath();
        g.moveTo(x, yy);
        g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 6, x + len * 0.6, yy + (r() - 0.5) * 6, x + len, yy);
        g.stroke();
      }
      g.fillStyle = "rgba(8,4,2,0.85)";
      g.fillRect(x, row * h, 2, h);
      x += len;
    }
    g.fillStyle = "rgba(8,4,2,0.9)";
    g.fillRect(0, row * h, 1024, 2);
  }
  return finish(key, c, { repeat: [3, 3] });
}

/** Plaster wall: low-contrast mottling. */
export function plasterTexture(): THREE.Texture {
  const key = "plaster";
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#6A6A70";
  g.fillRect(0, 0, 512, 512);
  const r = rng(3);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.012)" : "rgba(0,0,0,0.014)";
    const s = 10 + r() * 50;
    g.beginPath();
    g.arc(r() * 512, r() * 512, s, 0, Math.PI * 2);
    g.fill();
  }
  return finish(key, c, { repeat: [4, 2] });
}
