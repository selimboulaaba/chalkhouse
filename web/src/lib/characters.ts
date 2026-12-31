// The 3D characters players can pick. Ids match public/models/characters/<id>.glb and are
// saved in the avatar's `character` field (letters, digits and dashes, 24 at most).

export type CharacterSet = "m" | "w";
export type CharacterInfo = { id: string; label: string; set: CharacterSet };

export const CHARACTERS: CharacterInfo[] = [
  { id: "suit-m", label: "Sharp suit", set: "m" },
  { id: "casual-m", label: "Regular", set: "m" },
  { id: "hoodie-m", label: "Hoodie", set: "m" },
  { id: "punk-m", label: "Punk", set: "m" },
  { id: "beach-m", label: "Beach bum", set: "m" },
  { id: "farmer-m", label: "Farmer", set: "m" },
  { id: "worker-m", label: "Builder", set: "m" },
  { id: "explorer-m", label: "Explorer", set: "m" },
  { id: "king-m", label: "King", set: "m" },
  { id: "dress-w", label: "Night out", set: "w" },
  { id: "casual-w", label: "Local", set: "w" },
  { id: "suit-w", label: "Black suit", set: "w" },
  { id: "punk-w", label: "Rocker", set: "w" },
  { id: "explorer-w", label: "Trekker", set: "w" },
  { id: "worker-w", label: "Site boss", set: "w" },
  { id: "witch-w", label: "Witch", set: "w" },
  { id: "scifi-w", label: "Pilot", set: "w" },
];

/** Everyday looks, handed out to players who haven't picked yet. */
const STARTERS = ["casual-m", "casual-w", "hoodie-m", "dress-w", "suit-m", "suit-w"];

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

export const characterUrl = (id: string) => `/models/characters/${id}.glb`;
export const animationsUrl = (set: CharacterSet) => `/models/characters/anims-${set}.glb`;
/** Small picture for the character picker. */
export const characterPortrait = (id: string) => `/models/characters/${id}.webp`;
/** A random everyday look, for new players. */
export const randomStarter = () => STARTERS[Math.floor(Math.random() * STARTERS.length)];
