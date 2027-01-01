// Chips, XP, inventory: shared types plus the catalog. The catalog JSON is also compiled
// into the server, so prices and levels have a single source.

import catalog from './catalog.json';

export type SabotageId =
  | 'tv' | 'chicken'
  | 'spit' | 'gum' | 'beer' | 'soap' | 'magnet'
  | 'smoke' | 'airhorn' | 'flash' | 'blackout' | 'butter'
  | 'towel' | 'bouncer';

/** Clothes that come with a character. */
export type Garment = 'top' | 'bottom' | 'shoes';
export type CosmeticKind = 'hat' | 'cue' | 'cloth' | 'character' | Garment | 'glasses';
/** What is sold and picked as clothes, in the order of the tabs. */
export const CLOTHES = ['top', 'bottom', 'shoes', 'hat', 'glasses'] as const satisfies readonly CosmeticKind[];
export type ClothesKind = (typeof CLOTHES)[number];
export const CLOTHES_LABEL: Record<ClothesKind, string> = { top: 'Tops', bottom: 'Bottoms', shoes: 'Shoes', hat: 'Hats', glasses: 'Glasses' };
export const isGarment = (kind: CosmeticKind): kind is Garment => kind === 'top' || kind === 'bottom' || kind === 'shoes';

export type CatalogItem = {
  id: SabotageId;
  name: string;
  /** Chips per single use. */
  price: number;
  level: number;
  per_rack: number;
  group: 'attack' | 'defense';
  /** "room": the TV on its stand. "throw": aim at the table. "instant": press the key. */
  use: 'room' | 'throw' | 'instant';
  /** Everyone has it, no purchase or loadout slot needed. */
  free: boolean;
  desc: string;
};

export type Cosmetic = { id: string; name: string; price: number; level: number; color?: string };

export const ITEMS = catalog.items as CatalogItem[];
export const COSMETICS: Record<CosmeticKind, Cosmetic[]> = {
  hat: catalog.hats,
  cue: catalog.cues,
  cloth: catalog.cloths,
  character: catalog.characters,
  // Named after the character they come from, and included with it.
  top: catalog.tops,
  bottom: catalog.bottoms,
  shoes: catalog.shoes,
  glasses: catalog.glasses,
};
export const LOADOUT_SLOTS = catalog.loadout_slots;
export const MAX_OWNED = catalog.max_owned;
export const STARTING_CHIPS = catalog.starting_chips;

export const itemById = (id: SabotageId): CatalogItem => ITEMS.find((i) => i.id === id)!;

export type RewardLine = { label: string; chips: number; xp: number };
export type Rewards = { chips: number; xp: number; lines: RewardLine[] };

/** A player's progress, as the server returns it (guests keep the same shape locally). */
export type Profile = {
  chips: number;
  xp: number;
  level: number;
  /** Consumables owned, by item id. */
  inventory: Partial<Record<SabotageId, number>>;
  /** Up to LOADOUT_SLOTS items brought to the table. Free items are never in it. */
  loadout: SabotageId[];
  /** Bought cosmetics as "hat:tophat", "cue:gold", "cloth:green". Free ones are not listed. */
  cosmetics: string[];
};

/** Result of finishing a rack. */
export type RewardGrant = Rewards & {
  /** Levels gained with this rack, and the chips they paid (not part of `chips`). */
  levels_gained: number;
  level_chips: number;
  profile: Profile;
};

/** Total XP needed to reach `level`. Mirrors pool-core `economy.rs`. */
export function xpForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return 100 * n + 25 * n * Math.max(0, n - 1);
}

export function levelForXp(xp: number): number {
  let level = 1;
  while (level < 100 && xpForLevel(level + 1) <= xp) level++;
  return level;
}

export const levelUpChips = (level: number): number => 40 + 10 * level;

/** Where a player stands inside their level. */
export function levelProgress(xp: number): { level: number; into: number; span: number } {
  const level = levelForXp(xp);
  const from = xpForLevel(level);
  return { level, into: xp - from, span: xpForLevel(level + 1) - from };
}

export const cosmeticById = (kind: CosmeticKind, id: string): Cosmetic | undefined => COSMETICS[kind].find((c) => c.id === id);

/** Free cosmetics belong to everyone; the rest must be bought. A character brings its clothes. */
export function ownsCosmetic(profile: Pick<Profile, 'cosmetics'> | null, kind: CosmeticKind, id: string): boolean {
  const c = cosmeticById(kind, id);
  if (!c) return false;
  const has = (key: string) => !!profile?.cosmetics.includes(key);
  return c.price === 0 || has(`${kind}:${id}`) || (isGarment(kind) && has(`character:${id}`));
}
