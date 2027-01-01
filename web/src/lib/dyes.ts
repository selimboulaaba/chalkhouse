// What a color changes on each piece of clothing. Every piece has one main fabric, and that is what
// gets dyed; buttons, soles, straps and bare skin stay. Fabrics are named by the color they have in
// the model files (linear RGB). 'tint' marks the parts that have no color of their own: they take the
// player's color until they are dyed.

import type { Garment } from './economy';
import type { Avatar, Hat } from './types';

export type Fabric = 'tint' | readonly [number, number, number];
type Dyed = Record<string, readonly Fabric[]>;

const DENIM = [[0.03, 0.04, 0.05]] as const;
const KHAKI = [[0.14, 0.1, 0.04], [0.09, 0.06, 0.03]] as const;
const SAND = [[0.18, 0.13, 0.05], [0.11, 0.07, 0.03]] as const;
const COAL = [[0.03, 0.03, 0.02]] as const;
const NAVY = [[0.01, 0.02, 0.02]] as const;
const SOOT = [[0.04, 0.04, 0.04]] as const;
const TAR = [[0.02, 0.02, 0.02]] as const;
const STEEL = [[0.1, 0.1, 0.1]] as const;
const TINT = ['tint'] as const;

/** The main fabric first, then its darker shades. */
export const FABRIC: Record<Garment, Dyed> = {
  top: {
    'casual-m': TINT, 'hoodie-m': TINT, 'beach-m': [[0.24, 0.22, 0.18]], 'farmer-m': TINT, 'worker-m': [[0.39, 0.1, 0.02]],
    'casual-w': TINT, 'dress-w': TINT, 'worker-w': [[0.49, 0.13, 0.02]], 'explorer-m': [[0.05, 0.04, 0.02]], 'explorer-w': TINT,
    'punk-m': TAR, 'punk-w': TINT, 'suit-m': NAVY, 'suit-w': COAL, 'scifi-w': [[0, 0.07, 0.15]], 'witch-w': TINT, 'king-m': STEEL,
  },
  bottom: {
    'casual-m': DENIM, 'hoodie-m': DENIM, 'beach-m': TINT, 'farmer-m': DENIM, 'worker-m': KHAKI,
    'casual-w': [[0.34, 0.12, 0.04]], 'dress-w': TINT, 'worker-w': SAND, 'explorer-m': KHAKI, 'explorer-w': SAND,
    'punk-m': DENIM, 'punk-w': COAL, 'suit-m': NAVY, 'suit-w': COAL, 'scifi-w': COAL, 'witch-w': TINT, 'king-m': STEEL,
  },
  shoes: {
    'casual-m': [[0.16, 0.02, 0.03]], 'hoodie-m': TINT, 'beach-m': [[0.16, 0.02, 0.03]], 'farmer-m': KHAKI, 'worker-m': SOOT,
    'casual-w': [[0.05, 0.05, 0.05]], 'dress-w': [[0.14, 0.02, 0]], 'worker-w': COAL, 'explorer-m': SOOT, 'explorer-w': SAND,
    'punk-m': TAR, 'punk-w': COAL, 'suit-m': TAR, 'suit-w': COAL, 'scifi-w': [[0.17, 0.17, 0.17]], 'witch-w': [[0.11, 0.07, 0.03]], 'king-m': STEEL,
  },
};

/** The baked colors are shown this much brighter (characters/model.ts). */
export const BAKED_GAIN = 1.4;

/** Hats made of cloth, and the color they come in. Crowns, helmets and party hats can't be dyed. */
export const HAT_COLOR: Partial<Record<Hat, string>> = {
  cap: '#9CC3EE',
  fedora: '#9C7A55',
  beanie: '#B8322B',
  cowboy: '#B98350',
  tophat: '#2B2F3A',
};
export const hatColor = (hat: string, picked?: string): string => picked || HAT_COLOR[hat as Hat] || '#9CC3EE';

export type Dyeable = Garment | 'hat';
export const isDyeable = (kind: string): kind is Dyeable => kind === 'top' || kind === 'bottom' || kind === 'shoes' || kind === 'hat';

/** The color a piece has before it is dyed, or null when it can't be. */
export function originalColor(kind: Dyeable, id: string, playerColor: string): string | null {
  if (kind === 'hat') return HAT_COLOR[id as Hat] ?? null;
  const fabric = FABRIC[kind][id]?.[0];
  if (!fabric) return null;
  if (fabric === 'tint') return playerColor;
  const hex = fabric.map((c) => {
    const v = Math.min(1, c * BAKED_GAIN);
    const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(s * 255).toString(16).padStart(2, '0');
  });
  return `#${hex.join('')}`;
}

/** Puts something else on. A new piece of clothing comes in its own color. */
export function putOn(avatar: Avatar, kind: string, id: string): Partial<Avatar> {
  const change: Partial<Avatar> = { [kind]: id };
  if (isDyeable(kind) && avatar[kind] !== id) change[`${kind}_color`] = '';
  // A character brings its own clothes wherever none are picked.
  if (kind === 'character' && avatar.character !== id) {
    for (const part of ['top', 'bottom', 'shoes'] as const) if (!avatar[part]) change[`${part}_color`] = '';
  }
  return change;
}

export const DYES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '#ECEBE6', label: 'White' },
  { value: '#8E939C', label: 'Gray' },
  { value: '#26272C', label: 'Black' },
  { value: '#24365C', label: 'Navy' },
  { value: '#2F6FC4', label: 'Blue' },
  { value: '#9CC3EE', label: 'Chalk' },
  { value: '#1F8A84', label: 'Teal' },
  { value: '#2F7D4F', label: 'Green' },
  { value: '#6F7440', label: 'Olive' },
  { value: '#E2B33C', label: 'Yellow' },
  { value: '#D9682B', label: 'Orange' },
  { value: '#C4302B', label: 'Red' },
  { value: '#7A2630', label: 'Maroon' },
  { value: '#FF9CC2', label: 'Pink' },
  { value: '#6D4AA8', label: 'Purple' },
  { value: '#7A5233', label: 'Brown' },
  { value: '#C8AD82', label: 'Camel' },
];
