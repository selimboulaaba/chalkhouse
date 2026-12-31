// Scene-wide effect levels shared by the lights, the avatars and the item effects.
// Written and read inside the render loop, so never React state.

import { keep } from "../../core/keep";
import { rt, type AvatarRuntime } from "../../core/runtime";
import { useGame } from "../../core/store";
import type { SabotageId } from "@/lib/economy";

export type Side = "me" | "other";

export const mood = keep("item-mood", () => ({
  /** 0 = room lights on, 1 = blackout as its victim sees it. */
  dark: 0,
  /** Short glow of a camera flash on the room, 0..1. */
  flash: 0,
  /** Seconds left of an avatar's jump scare. */
  startle: { me: 0, other: 0 },
}));

export const STARTLE_TIME = 0.6;

export const sideOf = (body: AvatarRuntime): Side => (body === rt.me ? "me" : "other");
export const bodyOf = (side: Side): AvatarRuntime => (side === "me" ? rt.me : rt.other);
export const sideOfSeat = (seat: number): Side => (seat === useGame.getState().mySeat ? "me" : "other");

/** Is `kind` waiting for the next shot of this player? */
export function cursed(kind: SabotageId, side: Side): boolean {
  const s = useGame.getState();
  const curses = s.game?.curses;
  if (!curses) return false;
  for (const c of curses) if (c.kind === kind && (c.seat === s.mySeat) === (side === "me")) return true;
  return false;
}

let motionQuery: MediaQueryList | null = null;
export function reducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  motionQuery ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return motionQuery.matches;
}

