// Cross-module messaging (game-architecture: modules never call each other directly).

import type { Beat } from "./gestures";
import type { KeyAction } from "@/lib/settings";
import type { ItemOutcome, ItemUse } from "./pool";
import type { AvatarRuntime } from "./runtime";

/** Where and when an impact is heard: seconds from now, -1..1 left to right, and loudness by distance. */
export type SoundSpot = { delay: number; pan: number; gain: number };

export type GameEvents = {
  /** A button of the touch controls: does what the key for this action does. */
  press: { action: KeyAction; down: boolean };
  "shot:strike": { power: number };
  "ball:hit": SoundSpot & { speed: number };
  "ball:cushion": SoundSpot & { speed: number };
  "ball:pocket": SoundSpot & { ball: number; pocket: number; table: number };
  /** Every playback frame: summed speed of the rolling balls (m/s). */
  "balls:roll": { speed: number };
  "shot:settled": { message: string };
  "turn:changed": { seat: number };
  "game:over": { winnerSeat: number };
  /** Something thrown sent a rolling ball another way. `mine`: this player threw it. */
  "ball:knocked": { ball: number; prop: string; mine: boolean };
  /** A turn of the chalk on a cue tip at this point of the room. */
  "cue:chalk": { x: number; y: number; z: number };
  /** Something to hear or see in the middle of a move: a clap, a gulp. */
  "gesture:beat": { who: AvatarRuntime; what: Beat };
  /** The end of a drag: out comes the smoke. */
  "cigarette:exhale": { who: AvatarRuntime; deep: boolean };
  /** Their cigarette is done. `flicked`: thrown from the hand, or it just fell from the lips. */
  "cigarette:out": { who: AvatarRuntime; flicked: boolean };
  /** An item left the hand or mouth of `by` (or was triggered), after the wind-up. */
  "item:used": ItemEvent;
  /** It landed or took effect, ITEM.flightTime after item:used for thrown ones. */
  "item:impact": ItemEvent;
};

/** `at`: who it is meant for, the one who shoots next on the other side. */
export type ItemEvent = { use: ItemUse; outcome: ItemOutcome; by: AvatarRuntime; at: AvatarRuntime };

type Handler<T> = (payload: T) => void;

class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<GameEvents[K]>)(payload));
  }

  clear(): void {
    this.handlers.clear();
  }
}

export const bus = new EventBus();
