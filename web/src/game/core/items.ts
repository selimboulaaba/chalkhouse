// Sabotage wording and hotbar slots. The rules themselves are in the engine (sabotage.rs).

import { itemById, type SabotageId } from "@/lib/economy";
import { useProfile } from "@/lib/profile";
import { MAX_ATTACKS_PER_RACK, type GameState } from "./pool";

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "it's your own shot" -> "It's your own shot." for toasts. */
export const sentence = (s: string): string => {
  const t = capital(s.trim());
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** Item in hotbar slot 0-4: spit first, then the loadout. */
export function slotItem(slot: number, loadout: SabotageId[] | undefined): SabotageId | null {
  return slot === 0 ? "spit" : (loadout?.[slot - 1] ?? null);
}

/** Why the player can't use an item they'd have to own, or null. */
export function stockProblem(item: SabotageId): string | null {
  if (itemById(item).free) return null;
  const p = useProfile.getState().profile;
  if (!p?.loadout.includes(item)) return "that isn't in your pockets";
  return (p.inventory[item] ?? 0) > 0 ? null : "you're out of those, buy more in the shop";
}

/** Why the limits per rack rule an item out, going by the game on screen, or null. */
export function limitProblem(game: GameState, seat: number, item: SabotageId): string | null {
  const me = game.items[seat];
  const { per_rack, group } = itemById(item);
  if ((me.used[item] ?? 0) >= per_rack) return "you can't use that again this rack";
  return group === "attack" && me.attacks >= MAX_ATTACKS_PER_RACK ? "you've used all your sabotage for this rack" : null;
}

/** Past tense, after "You" or the opponent's name. */
const DID: Record<Exclude<SabotageId, "butter">, string> = {
  tv: "threw the TV at the table",
  chicken: "threw a rubber chicken at the table",
  spit: "spat on the cloth",
  gum: "stuck chewing gum on the cloth",
  beer: "spilled beer on the cloth",
  soap: "squirted dish soap on the cloth",
  magnet: "hid a magnet under the cloth",
  smoke: "threw a smoke bomb",
  airhorn: "blew an air horn",
  flash: "fired a camera flash",
  blackout: "cut the table lamp",
  towel: "wiped a mess off the cloth",
  bouncer: "hired a bouncer",
};

/** After "Click the table to". */
export const AIM_VERB: Partial<Record<SabotageId, string>> = {
  chicken: "throw the rubber chicken",
  spit: "spit there",
  gum: "stick the gum there",
  beer: "spill the beer there",
  soap: "squirt the soap there",
  magnet: "hide the magnet there",
  smoke: "throw the smoke bomb",
  towel: "wipe the nearest mess",
};

/** After "Your bouncer stopped Maya's". */
const NOUN: Partial<Record<SabotageId, string>> = { tv: "TV", gum: "chewing gum", beer: "beer", soap: "dish soap" };

/** What it means for the player who is about to shoot. */
const EFFECT_ON_ME: Partial<Record<SabotageId, string>> = {
  airhorn: "Your hands are shaking.",
  flash: "No aim line for your next shot.",
  butter: "No spin, and the cue slips.",
};

/** `by` used it against `at`. Null stands for you. */
export function describeUse(item: SabotageId, blocked: boolean, by: string | null, at: string | null): string {
  const whose = (name: string | null) => (name === null ? "your" : `${name}'s`);
  if (blocked) return capital(`${whose(at)} bouncer stopped ${whose(by)} ${NOUN[item] ?? itemById(item).name.toLowerCase()}`);
  const text = `${by ?? "you"} ${item === "butter" ? `buttered ${whose(at)} cue` : DID[item]}`;
  const effect = at === null ? EFFECT_ON_ME[item] : undefined;
  return capital(effect ? `${text}. ${effect}` : text);
}
