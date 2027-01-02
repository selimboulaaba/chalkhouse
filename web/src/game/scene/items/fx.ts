// What you see when an item goes off: the TV smash, splashes, the air horn, a flash, a block.
// Everything is pooled and advanced by ItemFx.tsx; nothing here touches React.

import * as THREE from "three";
import type { SabotageId } from "@/lib/economy";
import { CROUCH } from "../../core/crouch";
import { LAMP_X, LAMP_Y, RAIL_Y, TABLE_H, TABLE_Z } from "../../core/tables";
import { rt, type AvatarRuntime } from "../../core/runtime";
import type { GameEvents } from "../../core/events";
import { tvCrash } from "../../systems/itemSfx";
import { hasModel, type ItemModelKind } from "./ItemModel";
import { returnItem, takeItem } from "./itemPool";
import { cursed, mood, reducedMotion, STARTLE_TIME } from "./mood";
import { PuffBurst, SolidPool } from "./particles";

const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

const RINGS = 6;
const WORD_TIME = 1.15;
const DIZZY = 2;

const from = new THREE.Vector3();
const to = new THREE.Vector3();
const FLAT = new THREE.Vector3(0, 1, 0);

type Ring = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; life: number; r0: number; r1: number; alpha: number; vel: THREE.Vector3 };
/** An item that already did its job: bounces off (or wipes the cloth), then shrinks away. */
type Leftover = { kind: ItemModelKind; obj: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Vector3; age: number; life: number; wipe: boolean; half: number };

function canvasSprite(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, additive: boolean): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }),
  );
  s.visible = false;
  s.renderOrder = 8;
  return s;
}

function word(text: string, fill: string, edge: string): THREE.Sprite {
  return canvasSprite(
    512,
    200,
    (g) => {
      const font = getComputedStyle(document.body).getPropertyValue("--font-display").trim() || "'Arial Narrow', Impact, sans-serif";
      g.font = `800 150px ${font}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      g.lineWidth = 26;
      g.strokeStyle = edge;
      g.strokeText(text, 256, 106, 470);
      g.fillStyle = fill;
      g.fillText(text, 256, 106, 470);
    },
    false,
  );
}

function starburst(): THREE.Sprite {
  return canvasSprite(
    256,
    256,
    (g) => {
      const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      r.addColorStop(0, "rgba(255,255,255,1)");
      r.addColorStop(0.16, "rgba(235,244,255,0.85)");
      r.addColorStop(0.45, "rgba(170,205,255,0.22)");
      r.addColorStop(1, "rgba(120,170,255,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, 256, 256);
      g.translate(128, 128);
      g.fillStyle = "rgba(255,255,255,0.75)";
      for (let i = 0; i < 8; i++) {
        g.rotate(Math.PI / 4);
        const len = i % 2 ? 70 : 122;
        g.beginPath();
        g.moveTo(-4, 0);
        g.lineTo(0, -len);
        g.lineTo(4, 0);
        g.fill();
      }
    },
    true,
  );
}

function starGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.013 : 0.03;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}

export class ItemEffects {
  readonly group = new THREE.Group();
  private shards: SolidPool;
  private chunks: SolidPool;
  private drops: SolidPool;
  private sparks: SolidPool;
  private puffs: PuffBurst;
  private rings: Ring[];
  private leftovers: Leftover[] = [];
  private honk = word("HONK!", "#FFD23A", "#8E1F14");
  private denied = word("DENIED", "#F3EEE2", "#1D4E8F");
  private words = [
    { sprite: this.honk, age: 9, scale: 0.6 },
    { sprite: this.denied, age: 9, scale: 0.55 },
  ];
  private star = starburst();
  private starAge = 9;
  private starPeak = 1;
  private starSize = 1;
  /** Stars around the heads of players who see spots, as many as can at once: one a side and table. */
  private dizzy: THREE.Group[];
  private dizzyGeo = starGeometry();
  private dizzyMat = new THREE.MeshBasicMaterial({ color: "#FFD23A", side: THREE.DoubleSide, toneMapped: false });
  private lastSmash = -9;
  private time = 0;
  /** Particle budget: fewer on low graphics settings. */
  private budget: number;

  constructor(private fancy: boolean) {
    this.budget = fancy ? 1 : 0.5;
    const n = (count: number) => Math.ceil(count * this.budget);
    this.shards = new SolidPool(
      new THREE.TetrahedronGeometry(0.6).scale(1, 0.18, 1.4),
      new THREE.MeshPhysicalMaterial({ roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.8, envMapIntensity: 2 }),
      n(60),
      { bounce: 0.35 },
    );
    this.chunks = new SolidPool(new THREE.BoxGeometry(1, 0.4, 0.7), new THREE.MeshStandardMaterial({ roughness: 0.5 }), n(44), { bounce: 0.4 });
    this.drops = new SolidPool(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshPhysicalMaterial({ roughness: 0.08, clearcoat: 1 }), n(90), { bounce: 0 });
    this.sparks = new SolidPool(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      n(70),
      { bounce: 0.45, streak: true },
    );
    if (fancy) this.chunks.mesh.castShadow = true;
    this.puffs = new PuffBurst(n(40));

    const ringGeo = new THREE.RingGeometry(0.88, 1, 64);
    this.rings = Array.from({ length: RINGS }, () => {
      const mesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }),
      );
      mesh.visible = false;
      mesh.renderOrder = 5;
      return { mesh, age: 9, life: 0, r0: 0, r1: 0, alpha: 0, vel: new THREE.Vector3() };
    });

    const orbit = () => {
      const g = new THREE.Group();
      for (let i = 0; i < 4; i++) g.add(new THREE.Mesh(this.dizzyGeo, this.dizzyMat));
      g.visible = false;
      return g;
    };
    this.dizzy = Array.from({ length: DIZZY }, orbit);
    this.group.add(
      this.shards.mesh,
      this.chunks.mesh,
      this.drops.mesh,
      this.sparks.mesh,
      this.puffs.cloud.mesh,
      ...this.rings.map((r) => r.mesh),
      this.honk,
      this.denied,
      this.star,
      ...this.dizzy,
    );
  }

  // ---------------------------------------------------------------- events

  impact(e: GameEvents["item:impact"]): void {
    const { item } = e.use;
    const { x } = e.outcome.pos;
    const z = TABLE_Z + e.outcome.pos.z;
    const { by: attacker, at: victim } = e;
    if (e.outcome.blocked) {
      this.block(item, x, z, attacker, victim);
      return;
    }
    switch (item) {
      case "tv":
        this.smashTv(x, z);
        break;
      case "chicken":
        this.bounceOff("chicken", x, z, 2.6);
        this.ring(x, TABLE_H + 0.004, z, FLAT, 0.05, 0.4, 0.4, "#F2C21B", 0.5);
        this.puff(x, z, 5, 0.07, 0.5, "#D8CDB4");
        break;
      case "spit":
        this.splash(x, z, 12, ["#E4F3F5", "#C9E2E6"], 0.006, 0.7);
        break;
      case "gum":
        this.splash(x, z, 6, ["#F07FA8"], 0.005, 0.45);
        break;
      case "beer":
        this.splash(x, z, 44, ["#E09A2A", "#F0B548", "#FFF3D6"], 0.0095, 1.25);
        break;
      case "soap":
        this.splash(x, z, 26, ["#8FE3CB", "#F4FFFC", "#BFF1E4"], 0.008, 0.95);
        break;
      case "magnet":
        for (let i = 0; i < 3; i++) this.ring(x, TABLE_H + 0.004, z, FLAT, 0.42, 0.03, 0.45, i % 2 ? "#FF5A48" : "#9CC3EE", 0.6, i * 0.12);
        this.sparkle(x, TABLE_H + 0.02, z, 8, 1, ["#FFD9A0", "#FFFFFF"]);
        break;
      case "smoke":
        for (let i = 0; i < 16 * this.budget; i++) {
          const a = Math.random() * Math.PI * 2;
          this.puffs.spawn(x, TABLE_H + 0.06, z, Math.cos(a) * rnd(0.4, 1.1), rnd(0.1, 0.7), Math.sin(a) * rnd(0.4, 1.1), rnd(0.07, 0.13), rnd(0.6, 1.1), 0.5, pick(["#A9AEB8", "#8E94A0"]));
        }
        this.sparkle(x, TABLE_H + 0.04, z, 10, 1.6, ["#FFB057", "#FFE2A0"]);
        break;
      case "towel":
        this.wipe(x, z);
        break;
      case "airhorn":
        this.blast(attacker, victim);
        break;
      case "flash":
        this.flash(attacker);
        break;
      case "blackout":
        for (const lx of [-LAMP_X, 0, LAMP_X]) this.sparkle(lx, LAMP_Y - 0.06, TABLE_Z, 9, 1.3, ["#FFE6B8", "#FFB057", "#FFFFFF"]);
        break;
      case "butter":
        this.grease(victim);
        break;
      case "bouncer": {
        const b = attacker.pos;
        for (let i = 0; i < 3; i++) this.ring(b.x, 0.03 + i * 0.6, b.z, FLAT, 0.75, 0.5, 0.7, "#6FA8F0", 0.8, i * 0.09);
        break;
      }
    }
  }

  /** The big one. Safe to call twice for the same throw (the prop's contact and the bus event). */
  /** A little cloud and a few crumbs off the chalk. */
  chalkDust(x: number, y: number, z: number): void {
    for (let i = 0; i < 3; i++) this.puffs.spawn(x, y, z, rnd(-0.06, 0.06), rnd(-0.05, 0.03), rnd(-0.06, 0.06), rnd(0.012, 0.022), rnd(0.5, 0.9), 0.3, "#8FBDEB");
    for (let i = 0; i < 4; i++) this.drops.spawn(x, y, z, rnd(-0.12, 0.12), rnd(-0.1, 0.1), rnd(-0.12, 0.12), rnd(0.0012, 0.0022), 0.6, "#6FA5E0");
  }

  /** Smoke blown out of the mouth at `p`, along `dir`: more of it after a deep drag. Thin in front of your own eyes. */
  exhale(p: THREE.Vector3, dir: THREE.Vector3, mine: boolean, deep: boolean): void {
    for (let i = 0; i < (deep ? 15 : 9) * this.budget; i++) {
      const v = rnd(0.35, 0.95);
      const s = 0.09;
      this.puffs.spawn(p.x, p.y, p.z, dir.x * v + rnd(-s, s), dir.y * v + rnd(-s, s), dir.z * v + rnd(-s, s), rnd(0.03, 0.06), rnd(1, 1.9), mine ? 0.1 : 0.26, "#C9CCD2");
    }
  }

  /** A thread of smoke off the tip. */
  wisp(p: THREE.Vector3, mine: boolean): void {
    this.puffs.spawn(p.x, p.y, p.z, rnd(-0.03, 0.03), rnd(0.18, 0.26), rnd(-0.03, 0.03), rnd(0.008, 0.014), rnd(0.9, 1.5), mine ? 0.1 : 0.2, "#D3D6DB");
  }

  /** What's left of it, still glowing. */
  butt(p: THREE.Vector3, vel: THREE.Vector3): void {
    this.drops.spawn(p.x, p.y, p.z, vel.x, vel.y, vel.z, 0.011, 1.6, "#E9E2D4");
    for (let i = 0; i < 5; i++) this.sparks.spawn(p.x, p.y, p.z, vel.x * rnd(0.6, 1) + rnd(-0.2, 0.2), vel.y + rnd(-0.2, 0.3), vel.z * rnd(0.6, 1) + rnd(-0.2, 0.2), rnd(0.003, 0.006), rnd(0.3, 0.7), "#FF8A3C");
  }

  /** A brass cap jumps off a bottle. */
  cap(p: THREE.Vector3, up: THREE.Vector3): void {
    this.chunks.spawn(p.x, p.y, p.z, up.x + rnd(-0.5, 0.5), up.y + rnd(1, 1.5), up.z + rnd(-0.5, 0.5), 0.022, 1.6, "#C9A04E");
    for (let i = 0; i < 6 * this.budget; i++) this.drops.spawn(p.x, p.y, p.z, rnd(-0.25, 0.25), rnd(0.2, 0.7), rnd(-0.25, 0.25), rnd(0.002, 0.005), 0.5, "#FFF3D6");
  }

  smashTv(x: number, z: number): void {
    if (this.time - this.lastSmash < 2) return;
    this.lastSmash = this.time;
    tvCrash(x, z);
    const y = TABLE_H + 0.12;
    const fly = (pool: SolidPool, count: number, speed: number, size: [number, number], colors: string[]) => {
      for (let i = 0; i < count * this.budget; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = rnd(0.25, 1) * speed;
        pool.spawn(x + rnd(-0.14, 0.14), y + rnd(-0.06, 0.14), z + rnd(-0.1, 0.1), Math.cos(a) * v, rnd(0.6, 1.5) * speed * 0.75, Math.sin(a) * v, rnd(...size), rnd(1.3, 2.3), pick(colors));
      }
    };
    fly(this.shards, 60, 2, [0.014, 0.042], ["#CFE6F0", "#9FC4D6", "#5E7F92"]);
    fly(this.chunks, 44, 1.7, [0.018, 0.07], ["#6A3F22", "#7D4C2B", "#CFC2A2", "#1C1A19", "#1C1A19"]);
    this.sparkle(x, y, z, 70, 3, ["#FFF2C4", "#FFC04A", "#9FD4FF"]);
    this.puff(x, z, 14, 0.15, 1.5, "#6E6A66");
    this.ring(x, TABLE_H + 0.005, z, FLAT, 0.1, 0.85, 0.5, "#BFE0FF", 0.75);
    this.glow(x, y + 0.05, z, 1.3, reducedMotion() ? 0.35 : 1);
  }

  private block(item: SabotageId, x: number, z: number, attacker: AvatarRuntime, victim: AvatarRuntime): void {
    const v = victim.pos;
    const instant = !hasModel(item);
    const px = instant ? v.x : x;
    const pz = instant ? v.z : z;
    this.say(1, px, instant ? 2.35 : TABLE_H + 0.5, pz);
    if (instant) this.ring(px, 1.2, pz, FLAT, 0.3, 0.9, 0.45, "#6FA8F0", 0.8);
    else {
      this.ring(px, TABLE_H + 0.005, pz, FLAT, 0.05, 0.45, 0.45, "#6FA8F0", 0.8);
      // Straight back to whoever threw it.
      if (item !== "tv" && item !== "spit") {
        const b = attacker.pos;
        const d = Math.hypot(b.x - px, b.z - pz) || 1;
        this.throwLeftover(item, px, TABLE_H + 0.15, pz, ((b.x - px) / d) * 2.2, 2.7, ((b.z - pz) / d) * 2.2);
      }
    }
  }

  private blast(attacker: AvatarRuntime, victim: AvatarRuntime): void {
    const a = attacker;
    const b = victim;
    if (a.rigged) from.set(0, 0.09, 0.15).applyQuaternion(a.hand.quat).add(a.hand.pos); // the trumpet
    else from.set(a.pos.x + Math.sin(a.yaw) * 0.45, 1.45, a.pos.z + Math.cos(a.yaw) * 0.45);
    to.set(b.pos.x, 1.5, b.pos.z).sub(from).normalize();
    for (let i = 0; i < 5; i++) {
      const r = this.ring(from.x, from.y, from.z, to, 0.06, 0.75, 0.7, i % 2 ? "#FFD23A" : "#FF7A4A", 0.8, i * 0.13);
      r.vel.copy(to).multiplyScalar(3.4);
    }
    this.say(0, a.pos.x, attacker === rt.me ? 2.1 : 2.42, a.pos.z); // clears the name tag
    victim.startle = STARTLE_TIME;
  }

  private flash(b: AvatarRuntime): void {
    const calm = reducedMotion();
    // Smaller when it's in your own hands, so it doesn't blind the attacker too.
    if (b.rigged) from.set(0.045, 0.095, 0.06).applyQuaternion(b.hand.quat).add(b.hand.pos); // the flash unit
    else from.set(b.pos.x + Math.sin(b.yaw) * 0.5, 1.5, b.pos.z + Math.cos(b.yaw) * 0.5);
    this.glow(from.x, from.y, from.z, b === rt.me ? 0.9 : 1.9, calm ? 0.35 : 1);
    if (!calm) mood.flash = 1;
  }

  private grease(b: AvatarRuntime): void {
    const hx = b.pos.x + Math.sin(b.yaw) * 0.4;
    const hz = b.pos.z + Math.cos(b.yaw) * 0.4;
    for (let i = 0; i < 26 * this.budget; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.2, 1);
      this.drops.spawn(hx, 1.05 + rnd(-0.1, 0.1), hz, Math.cos(a) * v, rnd(0.4, 1.8), Math.sin(a) * v, rnd(0.008, 0.022), rnd(0.8, 1.4), pick(["#FFE27A", "#FFD24A", "#FFF0B0"]));
    }
  }

  // ---------------------------------------------------------------- building blocks

  private splash(x: number, z: number, count: number, colors: string[], size: number, speed: number): void {
    for (let i = 0; i < count * this.budget; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.2, 1) * speed;
      this.drops.spawn(x, TABLE_H + 0.02, z, Math.cos(a) * v, rnd(0.6, 1.7) * speed, Math.sin(a) * v, size * rnd(0.6, 1.7), rnd(0.5, 1), pick(colors));
    }
  }

  private sparkle(x: number, y: number, z: number, count: number, speed: number, colors: string[]): void {
    for (let i = 0; i < count * this.budget; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.3, 1) * speed;
      this.sparks.spawn(x, y, z, Math.cos(a) * v, rnd(-0.1, 1) * speed, Math.sin(a) * v, rnd(0.01, 0.02), rnd(0.3, 0.9), pick(colors));
    }
  }

  private puff(x: number, z: number, count: number, size: number, speed: number, color: string): void {
    for (let i = 0; i < count * this.budget; i++) {
      const a = Math.random() * Math.PI * 2;
      this.puffs.spawn(x, TABLE_H + 0.05, z, Math.cos(a) * rnd(0.2, 1) * speed, rnd(0.2, 0.9) * speed, Math.sin(a) * rnd(0.2, 1) * speed, size * rnd(0.7, 1.4), rnd(0.5, 1.1), 0.5, color);
    }
  }

  private ring(x: number, y: number, z: number, normal: THREE.Vector3, r0: number, r1: number, life: number, color: string, alpha: number, delay = 0): Ring {
    let r = this.rings[0];
    for (const c of this.rings) if (c.age - c.life > r.age - r.life) r = c;
    r.age = -delay;
    r.life = life;
    r.r0 = r0;
    r.r1 = r1;
    r.alpha = alpha;
    r.vel.set(0, 0, 0);
    r.mesh.position.set(x, y, z);
    r.mesh.lookAt(x + normal.x, y + normal.y, z + normal.z);
    r.mesh.material.color.set(color);
    return r;
  }

  private glow(x: number, y: number, z: number, size: number, peak: number): void {
    this.star.position.set(x, y, z);
    this.starAge = 0;
    this.starSize = size;
    this.starPeak = peak;
  }

  private say(which: 0 | 1, x: number, y: number, z: number): void {
    this.words[which].age = 0;
    this.words[which].sprite.position.set(x, y, z);
  }

  private throwLeftover(kind: SabotageId, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    if (!hasModel(kind)) return;
    const obj = takeItem(kind, this.fancy);
    this.group.add(obj);
    this.leftovers.push({
      kind,
      obj,
      pos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3(vx, vy, vz),
      spin: new THREE.Vector3(rnd(-9, 9), rnd(-4, 4), rnd(-9, 9)),
      age: 0,
      life: 1.9,
      wipe: false,
      half: 0.05,
    });
  }

  /** Hops off toward the nearest long rail, away from the balls. */
  private bounceOff(kind: SabotageId, x: number, z: number, up: number): void {
    this.throwLeftover(kind, x, RAIL_Y, z, rnd(-0.5, 0.5), up, (z >= TABLE_Z ? 1 : -1) * rnd(1.2, 1.6));
  }

  private wipe(x: number, z: number): void {
    const obj = takeItem("towel", this.fancy);
    this.group.add(obj);
    this.leftovers.push({ kind: "towel", obj, pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(), spin: new THREE.Vector3(), age: 0, life: 1.15, wipe: true, half: 0 });
    this.splash(x, z, 8, ["#E4F3F5", "#FFFFFF"], 0.005, 0.7);
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    const light = 1 - mood.dark * 0.8;
    this.shards.update(dt);
    this.chunks.update(dt);
    this.drops.update(dt);
    this.sparks.update(dt);
    this.puffs.update(dt, light);
    this.orbitHeads(camera);
    mood.flash = Math.max(0, mood.flash - dt * 4);

    for (const r of this.rings) {
      const on = r.age < r.life;
      r.age += dt;
      r.mesh.visible = on && r.age >= 0;
      if (!r.mesh.visible) continue;
      const k = Math.min(1, r.age / r.life);
      const ease = 1 - (1 - k) * (1 - k);
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * ease);
      r.mesh.material.opacity = r.alpha * (1 - k);
    }

    this.starAge += dt;
    const flare = this.starAge / 0.38;
    this.star.visible = flare < 1;
    if (this.star.visible) {
      this.star.scale.setScalar(this.starSize * (0.7 + 0.5 * flare));
      this.star.material.opacity = this.starPeak * (1 - flare) ** 1.6;
    }

    for (const w of this.words) {
      w.age += dt;
      const k = w.age / WORD_TIME;
      w.sprite.visible = k < 1;
      if (k >= 1) continue;
      const pop = Math.min(1, w.age / 0.14);
      const s = w.scale * (pop < 1 ? pop * 1.15 : 1 + 0.15 * Math.exp(-(w.age - 0.14) * 16));
      w.sprite.scale.set(s, s * 0.39, 1);
      w.sprite.position.y += dt * 0.1;
      w.sprite.material.opacity = k > 0.7 ? (1 - k) / 0.3 : 1;
      if (w === this.words[0] && !reducedMotion()) w.sprite.material.rotation = Math.sin(this.time * 46) * 0.05 * (1 - k);
    }

    for (let i = this.leftovers.length - 1; i >= 0; i--) {
      const l = this.leftovers[i];
      l.age += dt;
      if (l.age >= l.life) {
        returnItem(l.kind, l.obj);
        this.leftovers.splice(i, 1);
        continue;
      }
      const end = Math.max(0, (l.age - l.life + 0.3) / 0.3);
      l.obj.scale.setScalar(1 - end * 0.98);
      if (l.wipe) {
        const s = l.age;
        l.obj.position.set(l.pos.x + Math.sin(s * 15) * 0.09, TABLE_H + 0.02 + end * 0.25, l.pos.z + Math.sin(s * 7.5) * 0.05);
        l.obj.rotation.set(0, Math.sin(s * 15) * 0.35, 0);
        continue;
      }
      l.vel.y -= 8.5 * dt;
      l.pos.addScaledVector(l.vel, dt);
      if (l.pos.y < l.half) {
        l.pos.y = l.half;
        l.vel.multiplyScalar(0.45);
        l.vel.y = Math.abs(l.vel.y);
        l.spin.multiplyScalar(0.4);
      }
      l.obj.position.copy(l.pos);
      l.obj.rotation.x += l.spin.x * dt;
      l.obj.rotation.y += l.spin.y * dt;
      l.obj.rotation.z += l.spin.z * dt;
    }
  }

  /** The stars circling the heads of players who are still seeing spots. */
  private orbitHeads(camera: THREE.Camera): void {
    let used = 0;
    if (rt.me.visible && cursed("flash", rt.me)) this.orbit(this.dizzy[used++], rt.me, camera);
    for (const body of rt.people) if (used < DIZZY && body.visible && cursed("flash", body)) this.orbit(this.dizzy[used++], body, camera);
    for (; used < DIZZY; used++) this.dizzy[used].visible = false;
  }

  private orbit(g: THREE.Group, body: AvatarRuntime, camera: THREE.Camera): void {
    g.visible = true;
    // Aiming players lean over the shot: follow the head down.
    const lean = body.anim === "aim" ? 1 : 0;
    const ahead = 0.5 * lean + body.crouch * CROUCH.head.forward;
    g.position.set(body.pos.x + Math.sin(body.yaw) * ahead, 1.92 - lean * 0.5 - body.crouch * CROUCH.head.down, body.pos.z + Math.cos(body.yaw) * ahead);
    const t = reducedMotion() ? 0 : this.time * 2.6;
    for (let i = 0; i < g.children.length; i++) {
      const a = t + (i / g.children.length) * Math.PI * 2;
      g.children[i].position.set(Math.cos(a) * 0.17, Math.sin(a * 2) * 0.018, Math.sin(a) * 0.17);
      g.children[i].quaternion.copy(camera.quaternion);
    }
  }

  dispose(): void {
    for (const p of [this.shards, this.chunks, this.drops, this.sparks]) p.dispose();
    this.puffs.cloud.dispose();
    this.rings[0].mesh.geometry.dispose();
    for (const r of this.rings) r.mesh.material.dispose();
    for (const s of [this.honk, this.denied, this.star]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.dizzyGeo.dispose();
    this.dizzyMat.dispose();
    for (const l of this.leftovers) returnItem(l.kind, l.obj);
    this.leftovers.length = 0;
  }
}

let active: ItemEffects | null = null;
export function setActiveEffects(fx: ItemEffects): void {
  active = fx;
}
/** Only if `fx` is still the active one: a new canvas may have taken over already. */
export function clearActiveEffects(fx: ItemEffects): void {
  if (active === fx) active = null;
}

/** The effects on screen now, if any. */
export const effects = (): ItemEffects | null => active;

/** Called by RoomPhysics the moment the thrown TV touches the cloth. */
export function smashTv(x: number, z: number): void {
  active?.smashTv(x, z);
}
