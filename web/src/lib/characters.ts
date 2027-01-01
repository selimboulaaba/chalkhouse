// The 3D characters players can pick. Ids match public/models/characters/<id>.glb and the
// catalog, and are saved in the avatar's `character` field.

import { COSMETICS } from './economy';

export type CharacterSet = "m" | "w";
export type CharacterInfo = { id: string; label: string; set: CharacterSet };

/** Which pack a character, or something it wears, belongs to. Clothes only fit their own pack. */
export const setOf = (id: string): CharacterSet => (id.endsWith("-w") ? "w" : "m");

export const CHARACTERS: CharacterInfo[] = COSMETICS.character.map((c) => ({ id: c.id, label: c.name, set: setOf(c.id) }));

/** Free everyday looks, handed out to players who haven't picked yet. */
const STARTERS = ["casual-m", "casual-w", "hoodie-m", "dress-w", "farmer-m", "worker-w"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The character to show: the picked one, or a starter that stays the same for a given name. */
export function resolveCharacter(id: string | undefined, name: string): CharacterInfo {
  const pick = CHARACTERS.find((c) => c.id === id);
  if (pick) return pick;
  const starter = STARTERS[hash(name) % STARTERS.length];
  return CHARACTERS.find((c) => c.id === starter) ?? CHARACTERS[0];
}

/** Whose top and bottom to show. Clothes from the other pack don't fit, so the character keeps its own. */
export function resolveClothes(avatar: { top?: string; bottom?: string }, character: CharacterInfo): { top: string; bottom: string } {
  const fit = (kind: "top" | "bottom") => {
    const id = avatar[kind];
    return id && setOf(id) === character.set && COSMETICS[kind].some((c) => c.id === id) ? id : character.id;
  };
  return { top: fit("top"), bottom: fit("bottom") };
}

export const characterUrl = (id: string) => `/models/characters/${id}.glb`;
export const animationsUrl = (set: CharacterSet) => `/models/characters/anims-${set}.glb`;
/** Small picture for the character picker. */
export const characterPortrait = (id: string) => `/models/characters/${id}.webp`;
/** A random everyday look, for new players. */
export const randomStarter = () => STARTERS[Math.floor(Math.random() * STARTERS.length)];
/** Small picture of a top, bottom or pair of glasses. */
export const wardrobePicture = (kind: "top" | "bottom" | "glasses", id: string) => `/models/characters/wardrobe/${kind}-${id}.webp`;
