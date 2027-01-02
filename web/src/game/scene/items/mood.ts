// Scene-wide effect levels shared by the lights, the avatars and the item effects.
// Written and read inside the render loop, so never React state.

import { keep } from "../../core/keep";
import type { AvatarRuntime } from "../../core/runtime";
import { standOf } from "../../core/sides";
import type { SabotageId } from "@/lib/economy";

export const mood = keep("item-mood", () => ({
  /** 0 = room lights on, 1 = blackout as its victim sees it. */
  dark: 0,
  /** Short glow of a camera flash on the room, 0..1. */
  flash: 0,
}));

export const STARTLE_TIME = 0.6;

/** Is `kind` waiting for the next shot of this player? */
export function cursed(kind: SabotageId, body: AvatarRuntime): boolean {
  if (!body.up) return false;
  const curses = standOf(body)?.game.curses;
  return !!curses && curses.some((c) => c.kind === kind && c.seat === body.side);
}

let motionQuery: MediaQueryList | null = null;
export function reducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  motionQuery ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return motionQuery.matches;
}

