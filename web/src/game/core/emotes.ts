// Gestures, a smoke and a drink. Only for show, except that two whole bottles make you tipsy:
// then your view sways and your cue drifts for a while (Rig.tsx).

import { getSettings } from "@/lib/settings";
import type { EmoteName } from "@/lib/types";
import { roomProps, useRoom } from "../scene/room/store";
import { bus } from "./events";
import { GESTURES, isEmote, startGesture, type GestureKind } from "./gestures";
import { keep } from "./keep";
import { rt, type AvatarRuntime } from "./runtime";
import { bodies } from "./sides";
import { useGame } from "./store";

/** What the wheel offers, clockwise from the top. */
export const WHEEL = ["finger", "clap", "beckon", "thumbs_up", "facepalm", "throat", "cigarette"] as const satisfies readonly EmoteName[];
export type EmoteId = (typeof WHEEL)[number];

const MOVES: Record<Exclude<EmoteName, "puff">, GestureKind> = {
  finger: "finger",
  clap: "clap",
  beckon: "beckon",
  thumbs_up: "thumbsUp",
  facepalm: "facepalm",
  throat: "throat",
  cigarette: "light",
  cigarette_out: "discard",
  drink: "drink",
};

/** Drinks in a bottle. */
export const SIPS = 3;
/** Seconds a cigarette lasts if you let it. */
export const BURNS = 90;
/**
 * A drag (seconds): how long the tip glows, when the smoke comes out, and how often one comes by
 * itself. The first comes with the lighter. One you take on purpose burns `deep` seconds off.
 */
export const DRAG = { glow: 1.4, out: 1.8, every: 9, deep: 11 } as const;
/** Whole bottles until you're tipsy, how long that lasts, and how it comes and goes (seconds). */
const TIPSY = { bottles: 2, time: 60, in: 3, out: 8 };

export const tipsy = keep("tipsy", () => ({
  /** Bottles you have finished since the last time. */
  bottles: 0,
  left: 0,
  /** 0..1, how much you sway right now. */
  level: 0,
}));

/** True while the player is on foot (not aiming, placing or in a menu). */
export function onFoot(): boolean {
  const s = useGame.getState();
  if (s.paused) return false;
  return s.control === "walk" || s.control === "over" || (s.control === "shooting" && (rt.cue.owner !== rt.me || !rt.cue.visible)); // yours too, once you've stood up
}

/** Drinks left in this prop: 0 for an empty bottle and for everything that isn't one. */
export function drinksLeft(id: string | null): number {
  return id && roomProps.get(id)?.kind === "bottle" ? SIPS - (useRoom.getState().sips[id] ?? 0) : 0;
}

const heldBy = (who: AvatarRuntime): string | null => (who === rt.me ? rt.held : (useRoom.getState().othersHold[who.slot] ?? null));

/** Why you can't do a gesture now, or null. An empty string: no need to explain. */
export function emoteProblem(): string | null {
  if (!onFoot() || rt.me.gesture) return "";
  if (rt.held) return `Put the ${roomProps.get(rt.held)?.label ?? "thing"} down first.`;
  if (useGame.getState().selectedItem || rt.me.item) return "Put the item away first.";
  return null;
}

function setSips(id: string, n: number): void {
  useRoom.setState((s) => ({ sips: { ...s.sips, [id]: n } }));
}

function swallow(who: AvatarRuntime): void {
  const id = heldBy(who);
  if (!id || drinksLeft(id) <= 0) return;
  const n = (useRoom.getState().sips[id] ?? 0) + 1;
  setSips(id, n);
  if (who !== rt.me || n < SIPS) return;
  tipsy.bottles += 1;
  if (tipsy.bottles < TIPSY.bottles) return;
  tipsy.bottles = 0;
  tipsy.left = TIPSY.time;
  useRoom.setState({ tipsy: true });
}

/** Starts the move for either player. Cut short, it leaves nothing behind. */
export function perform(who: AvatarRuntime, name: EmoteName): void {
  if (name === "puff") return puff(who);
  const kind = MOVES[name];
  const id = heldBy(who);
  if (name === "drink" && drinksLeft(id) <= 0) return;
  const open = id !== null && useRoom.getState().sips[id] !== undefined;
  startGesture(who, kind, { skip: name === "drink" && open ? "cap" : null });
  const g = who.gesture!;
  // A move that replaces this one calls onRelease early: that doesn't count.
  const whenDone = (f: () => void) => (g.onRelease = () => void (g.t >= GESTURES[kind].release && f()));
  if (name === "drink") whenDone(() => swallow(who));
  else if (name === "cigarette") {
    const c = { lit: false, left: BURNS, drag: 0.4, next: DRAG.every, deep: false };
    who.cigarette = c;
    whenDone(() => void (c.lit = true));
  } else if (name === "cigarette_out") whenDone(() => putOut(who, true));
}

/** You could take a drag now: it's lit, and neither your hand nor your mouth is busy. */
export function canPuff(): boolean {
  const c = rt.me.cigarette;
  return !!c?.lit && c.left > 0 && !(c.deep && c.drag >= 0) && !rt.me.gesture && onFoot();
}

function puff(who: AvatarRuntime): void {
  const c = who.cigarette;
  if (c?.lit) Object.assign(c, { drag: 0, next: DRAG.every, deep: true });
}

function putOut(who: AvatarRuntime, flicked: boolean): void {
  if (!who.cigarette) return;
  bus.emit("cigarette:out", { who, flicked });
  who.cigarette = null;
}

/** Another player (or the bot) does something. Drinks always show: the bottle is in the game. */
export function performOther(who: AvatarRuntime, name: EmoteName): void {
  if (name === "puff") return puff(who); // no hands needed
  if (!(name in MOVES) || (name !== "drink" && !getSettings().showGestures)) return;
  const { gesture, anim } = who;
  // An item being used goes first, and nobody waves from over the cue.
  if (gesture?.item || anim === "aim") return;
  perform(who, name);
}

/** Per frame, after the moves have advanced. */
export function updateEmotes(dt: number): void {
  const { control } = useGame.getState();
  if ((control === "aim" || control === "placing") && isEmote(rt.me.gesture?.kind) && !rt.held) rt.me.gesture = null;
  for (const who of bodies()) {
    const g = who.gesture;
    const id = heldBy(who);
    if (g?.kind === "drink" && id && g.t >= GESTURES.drink.beats![0].t && useRoom.getState().sips[id] === undefined) setSips(id, 0);
    const c = who.cigarette;
    if (!c) continue;
    if (!c.lit) {
      if (g?.kind !== "light") who.cigarette = null;
      continue;
    }
    c.next -= dt;
    if (c.drag < 0 && c.next <= 0) Object.assign(c, { drag: 0, next: DRAG.every, deep: false });
    c.left -= c.deep && c.drag >= 0 && c.drag < DRAG.glow ? dt * (1 + DRAG.deep / DRAG.glow) : dt;
    if (c.drag >= 0) {
      c.drag += dt;
      if (c.drag >= DRAG.out) {
        bus.emit("cigarette:exhale", { who, deep: c.deep });
        c.drag = -1;
      }
    }
    // The last of it is breathed out first.
    if (c.left <= 0 && c.drag < 0) putOut(who, false);
  }
  const smoking = rt.me.cigarette?.lit ?? false;
  if (smoking !== useRoom.getState().smoking) useRoom.setState({ smoking });
  if (tipsy.left > 0) {
    tipsy.left -= dt;
    if (tipsy.left <= 0) useRoom.setState({ tipsy: false });
  }
  const want = Math.min(1, Math.max(0, tipsy.left) / TIPSY.out);
  tipsy.level += Math.max(-dt / TIPSY.out, Math.min(dt / TIPSY.in, want - tipsy.level));
}

/** Sober, with fresh bottles. */
export function resetEmotes(): void {
  Object.assign(tipsy, { bottles: 0, left: 0, level: 0 });
  useRoom.setState({ sips: {}, tipsy: false, smoking: false });
}
