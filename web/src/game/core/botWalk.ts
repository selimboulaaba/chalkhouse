// The bot on its feet: finds a way around the table, the furniture and you, walks it at a human
// pace, and is solid, so you can't walk through it.

import { PLAYER_BOUNDS, resolveRoomCollision, ROOM_BLOCKERS } from "../scene/room/layout";
import { WALK } from "./constants";
import { resolveTableCollision, wrapAngle } from "./geometry";
import { rt } from "./runtime";
import { useGame } from "./store";
import { BLOCK_X, BLOCK_Z, TABLE_Z } from "./tables";

export type Spot = { x: number; z: number };

const SPEED = 1.7;
const ACCEL = 5;
/** Arrived when this close (m) and facing within this angle (radians). */
const ARRIVED = { distance: 0.02, angle: 0.12 };
/** For the last bit it steps sideways or backwards instead of turning (m). */
const SHUFFLE = 0.5;
/** Two bodies touch at this distance (m). */
const CONTACT = WALK.bodyRadius * 2;
/** It plans to pass you with this much room, along a ring of points around you (m). */
const PASSING = { clear: CONTACT + 0.05, ring: 0.75, points: 8 };
/** Plans again when you moved this far (m). */
const REPLAN = 0.12;
/** Seconds it waits for you to step aside before it pushes past; walking around you counts a little too. */
const PATIENCE = 1.2;
const WALKING_COUNTS = 0.12;
/** Brushing past furniture by this much is fine: shooting spots touch the table's edge. */
const SLACK = 0.06;
/** How fast overlapping bodies come apart (m/s). More than SPEED, so it can push you along. */
const PUSH_OUT = 2.5;

const dist = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Room for somebody to stand here, give or take `slack`. */
export function isFree(x: number, z: number, slack = SLACK): boolean {
  const p = { x, z };
  resolveTableCollision(p);
  resolveRoomCollision(p, WALK.bodyRadius);
  return Math.hypot(p.x - x, p.z - z) < slack;
}

const inBounds = (p: Spot): boolean =>
  p.x >= PLAYER_BOUNDS.minX && p.x <= PLAYER_BOUNDS.maxX && p.z >= PLAYER_BOUNDS.minZ && p.z <= PLAYER_BOUNDS.maxZ;

// ---------------------------------------------------------------- the way there

type Box = Spot & { hx: number; hz: number };

/** Everything that stands in the room, grown by the radius of a body, and the corners to walk around. */
function mapRoom() {
  const boxes: Box[] = [
    { x: 0, z: TABLE_Z, hx: BLOCK_X, hz: BLOCK_Z },
    ...ROOM_BLOCKERS.map((b) => ({ x: b.x, z: b.z, hx: b.hx + WALK.bodyRadius, hz: b.hz + WALK.bodyRadius })),
  ];
  const corners: Spot[] = boxes
    .flatMap((b) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: b.x + sx * (b.hx + SLACK), z: b.z + sz * (b.hz + SLACK) }))))
    .filter((p) => inBounds(p) && isFree(p.x, p.z));
  return { table: BLOCK_X, boxes, corners };
}
let map: ReturnType<typeof mapRoom> | null = null;
/** Drawn again when another table is in the room. */
const room = () => (map?.table === BLOCK_X ? map : (map = mapRoom()));

/** Does the line from `a` to `b` cross the box? */
function crosses(a: Spot, b: Spot, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [p, d, c, h] of [
    [a.x, b.x - a.x, box.x, box.hx - SLACK],
    [a.z, b.z - a.z, box.z, box.hz - SLACK],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p - c) >= h) return false;
      continue;
    }
    const t1 = (c - h - p) / d;
    const t2 = (c + h - p) / d;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from < to;
}

/** Can it go straight from `a` to `b`? From next to `avoid` it may leave, but not come closer. */
function open(a: Spot, b: Spot, avoid: Spot | null): boolean {
  if (room().boxes.some((box) => crosses(a, b, box))) return false;
  if (!avoid) return true;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((avoid.x - a.x) * dx + (avoid.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  const nearest = Math.hypot(a.x + dx * t - avoid.x, a.z + dz * t - avoid.z);
  return nearest >= Math.min(PASSING.clear, dist(a, avoid)) - 1e-3;
}

/** Shortest way on foot, without the starting point. Null if there is none. */
export function findRoute(from: Spot, to: Spot, avoid: Spot | null): Spot[] | null {
  if (open(from, to, avoid)) return [to];
  const ring = avoid
    ? Array.from({ length: PASSING.points }, (_, i) => {
        const a = (i / PASSING.points) * Math.PI * 2;
        return { x: avoid.x + Math.sin(a) * PASSING.ring, z: avoid.z + Math.cos(a) * PASSING.ring };
      }).filter((p) => inBounds(p) && isFree(p.x, p.z))
    : [];
  // Dijkstra over the corners of everything.
  const nodes = [from, to, ...room().corners, ...ring];
  const cost = nodes.map((_, i) => (i === 0 ? 0 : Infinity));
  const prev = nodes.map(() => -1);
  const done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < (at < 0 ? Infinity : cost[at])) at = i;
    if (at < 0) return null;
    if (at === 1) break;
    done[at] = true;
    for (let i = 0; i < nodes.length; i++) {
      if (done[i]) continue;
      const c = cost[at] + dist(nodes[at], nodes[i]);
      if (c < cost[i] && open(nodes[at], nodes[i], avoid)) {
        cost[i] = c;
        prev[i] = at;
      }
    }
  }
  const route: Spot[] = [];
  for (let i = 1; i > 0; i = prev[i]) route.unshift(nodes[i]);
  return route;
}

// ---------------------------------------------------------------- walking

/** The walk in progress. `to` is the target it was planned for, `me` where you were then. */
const walk = { to: null as Spot | null, route: [] as Spot[], me: { x: 0, z: 0 }, waited: 0, pushing: false };

function plan(to: Spot): void {
  const { pos } = rt.other;
  const me = rt.me.pos;
  walk.to = to;
  walk.me = { x: me.x, z: me.z };
  // You stand where it has to go: walk up to you, and wait.
  const avoid = walk.pushing || dist(me, to) < PASSING.clear ? null : walk.me;
  walk.route = (avoid && findRoute(pos, to, avoid)) ?? findRoute(pos, to, null) ?? [to];
}

/** Every frame, in games against the bot: walks towards `rt.other.target`. */
export function walkBot(delta: number): void {
  const bot = rt.other;
  if (useGame.getState().mode !== "bot" || delta <= 0) return;
  const turn = (yaw: number | null, rate: number) => {
    if (yaw !== null) bot.yaw = wrapAngle(bot.yaw + wrapAngle(yaw - bot.yaw) * (1 - Math.exp(-rate * delta)));
  };
  const stand = () => {
    bot.speed = 0;
    bot.stride *= Math.exp(-10 * delta);
    bot.backwards = false;
    if (bot.anim === "walk") bot.anim = "idle";
  };

  const to = bot.target;
  if (!to || bot.gesture || dist(bot.pos, to) <= ARRIVED.distance) {
    stand();
    return turn(bot.targetYaw, 8);
  }
  const me = rt.me.pos;
  if (walk.to !== to) {
    walk.waited = 0;
    walk.pushing = false;
    plan(to);
  } else if (!walk.pushing && dist(me, walk.me) > REPLAN) plan(to);

  while (walk.route.length > 1 && dist(bot.pos, walk.route[0]) < 0.03) walk.route.shift();
  const next = walk.route[0] ?? to;
  let left = dist(bot.pos, next);
  for (let i = 1; i < walk.route.length; i++) left += dist(walk.route[i - 1], walk.route[i]);

  const dx = next.x - bot.pos.x;
  const dz = next.z - bot.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const heading = Math.atan2(dx, dz);
  const shuffling = left < SHUFFLE && bot.targetYaw !== null;
  // Slows down to arrive, and to turn around before setting off.
  let top = Math.min(SPEED, Math.sqrt(ACCEL * left) + 0.1);
  if (shuffling) top = Math.min(top, 0.9);
  else top *= Math.max(0.15, Math.cos(wrapAngle(heading - bot.yaw)));
  const speed = Math.min(top, bot.speed + ACCEL * delta);
  const step = Math.min(d, speed * delta);
  const x = bot.pos.x + (dx / d) * step;
  const z = bot.pos.z + (dz / d) * step;

  const gap = Math.hypot(x - me.x, z - me.z);
  const blocked = gap < CONTACT && gap < dist(bot.pos, me);
  walk.waited += blocked ? delta : delta * WALKING_COUNTS;
  if (!walk.pushing && walk.waited > PATIENCE) {
    walk.pushing = true;
    plan(to);
  }
  if (blocked && !walk.pushing) {
    stand();
    return turn(heading, 8);
  }

  bot.pos.x = x;
  bot.pos.z = z;
  bot.speed = speed;
  bot.anim = "walk";
  turn(shuffling ? bot.targetYaw : heading, 9);
  // The legs go where it's heading, like yours (Rig.tsx).
  let stride = wrapAngle(heading - bot.yaw);
  bot.backwards = Math.abs(stride) > 1.75;
  if (bot.backwards) stride = wrapAngle(stride + Math.PI);
  bot.stride += (stride - bot.stride) * (1 - Math.exp(-10 * delta));
}

/** The bot stands at its target and faces the right way. */
export function botArrived(): boolean {
  const { pos, target, yaw, targetYaw } = rt.other;
  if (target && dist(pos, target) > ARRIVED.distance) return false;
  return targetYaw === null || Math.abs(wrapAngle(targetYaw - yaw)) < ARRIVED.angle;
}

// ---------------------------------------------------------------- bumping into it

/** Keeps `p`, where you are about to stand, out of the bot. `from` is where you stood. */
export function resolveBotCollision(p: Spot, from: Spot, delta: number): void {
  const bot = rt.other;
  if (useGame.getState().mode !== "bot" || !bot.visible) return;
  keepOut(p, from, bot.pos, delta);
  // Bent over the table, its hips stick out behind its feet.
  if (bot.rigged) keepOut(p, from, bot.joints.at.Hips, delta);
}

function keepOut(p: Spot, from: Spot, body: Spot, delta: number): void {
  // Already inside (it walked into you, or you just stood up there): come apart smoothly.
  const min = Math.min(CONTACT, dist(from, body) + PUSH_OUT * delta);
  if (dist(p, body) >= min) return;
  const a = Math.atan2(p.x - body.x, p.z - body.z);
  // Straight back, or around it to the nearest side if something is behind you.
  for (let turn = 0; turn < Math.PI; turn += 0.03) {
    for (const side of turn ? [1, -1] : [1]) {
      const x = body.x + Math.sin(a + side * turn) * min;
      const z = body.z + Math.cos(a + side * turn) * min;
      if (!inBounds({ x, z }) || !isFree(x, z, 1e-3)) continue;
      p.x = x;
      p.z = z;
      return;
    }
  }
}
