// The bot gets out of the way when it stands where you want to shoot from.

import { PLAYER_BOUNDS, resolveRoomCollision } from "../scene/room/layout";
import { WALK } from "./constants";
import { resolveTableCollision, wrapAngle, yawFacing } from "./geometry";
import { rt } from "./runtime";
import { isMyTurn, useGame } from "./store";

type Spot = { x: number; z: number };

/** Closer to you than this (m) is in the way. */
const TOO_CLOSE = 1.05;
/** How far from you it goes and stands. */
const RINGS = [1.45, 1.9, 2.4];
const DIRECTIONS = 24;
/** Never in front of you: smallest angle from where you look (radians). */
const VIEW = 0.95;
/** Brushing past furniture by this much is fine: shooting spots touch the table's edge. */
const SLACK = 0.06;

function isFree(x: number, z: number): boolean {
  const p = { x, z };
  resolveTableCollision(p);
  resolveRoomCollision(p, WALK.bodyRadius);
  return Math.hypot(p.x - x, p.z - z) < SLACK;
}

/** Length of the straight walk, plus a detour's worth if it goes through you. Infinity if something is in between. */
function walkCost(from: Spot, to: Spot, me: Spot): number {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  const start = Math.hypot(from.x - me.x, from.z - me.z);
  const steps = Math.ceil(d / 0.1);
  let nearest = Infinity;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const z = from.z + ((to.z - from.z) * i) / steps;
    if (!isFree(x, z)) return Infinity;
    nearest = Math.min(nearest, Math.hypot(x - me.x, z - me.z));
  }
  return d + (nearest < Math.min(start, 0.6) - 0.05 ? 2 : 0);
}

/** Nearest place beside or behind you that can be reached in a straight line, or null. */
export function clearSpot(from: Spot, me: Spot, myYaw: number): Spot | null {
  let best: Spot | null = null;
  let bestCost = Infinity;
  for (const r of RINGS) {
    for (let i = 0; i < DIRECTIONS; i++) {
      const a = (i / DIRECTIONS) * Math.PI * 2;
      if (Math.abs(wrapAngle(a - myYaw)) < VIEW) continue;
      const to = { x: me.x + Math.sin(a) * r, z: me.z + Math.cos(a) * r };
      if (to.x < PLAYER_BOUNDS.minX || to.x > PLAYER_BOUNDS.maxX || to.z < PLAYER_BOUNDS.minZ || to.z > PLAYER_BOUNDS.maxZ) continue;
      const cost = walkCost(from, to, me);
      if (cost < bestCost) {
        bestCost = cost;
        best = to;
      }
    }
  }
  return best;
}

/** Every frame: on your turn, sends the bot aside when you come to where it stands (or is going). */
export function makeWay(): void {
  const s = useGame.getState();
  const bot = rt.other;
  if (s.mode !== "bot" || !isMyTurn() || s.game?.phase === "over" || s.itemPhase || bot.gesture) return;
  if (s.control !== "walk" && s.control !== "placing" && s.control !== "aim") return;
  const me = rt.me.pos;
  const at = bot.target ?? bot.pos;
  if (Math.hypot(at.x - me.x, at.z - me.z) > TOO_CLOSE) return;
  const spot = clearSpot(bot.pos, me, rt.me.yaw);
  if (!spot) return;
  bot.anim = "idle";
  bot.target = bot.pos.clone().set(spot.x, 0, spot.z);
  const cue = s.game?.balls[0].pos ?? { x: 0, z: 0 };
  bot.targetYaw = yawFacing(cue.x - spot.x, cue.z - spot.z); // watches the shot
}
