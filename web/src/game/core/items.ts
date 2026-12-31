// Sabotage wording and hotbar slots. The rules themselves are in the engine (sabotage.rs).

import { itemById, type SabotageId } from "@/lib/economy";
import { useProfile } from "@/lib/profile";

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
  flash: "No aim line this shot.",
  butter: "No spin, and the cue slips.",
};

export function describeUse(item: SabotageId, mine: boolean, blocked: boolean, opponent: string): string {
  return capital(describe(item, mine, blocked, opponent));
}

function describe(item: SabotageId, mine: boolean, blocked: boolean, opponent: string): string {
  if (blocked) {
    const noun = NOUN[item] ?? itemById(item).name.toLowerCase();
    return mine ? `${opponent}'s bouncer stopped your ${noun}` : `Your bouncer stopped ${opponent}'s ${noun}`;
  }
  if (item === "butter") {
    return mine ? `You buttered ${opponent}'s cue` : `${opponent} buttered your cue. ${EFFECT_ON_ME.butter}`;
  }
  const text = `${mine ? "You" : opponent} ${DID[item]}`;
  const effect = mine ? undefined : EFFECT_ON_ME[item];
  return effect ? `${text}. ${effect}` : text;
}
