'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Theme } from './theme';

export type Quality = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type AimGuide = 'full' | 'ghost' | 'off';

/** Rebindable actions. Esc (menu / stand up) and the mouse buttons stay fixed. */
export type KeyAction =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jog'
  | 'stepUp'
  | 'moveTip'
  | 'spinUp'
  | 'spinDown'
  | 'spinLeft'
  | 'spinRight'
  | 'spinReset'
  | 'interact'
  | 'drop'
  | 'chalk'
  | 'item1'
  | 'item2'
  | 'item3'
  | 'item4'
  | 'item5';

/** Two slots per action, as KeyboardEvent.code values (layout-independent). */
export type KeyBindings = Record<KeyAction, [string | null, string | null]>;

export const DEFAULT_KEYS: KeyBindings = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jog: ['ShiftLeft', 'ShiftRight'],
  stepUp: ['KeyE', 'Enter'],
  moveTip: ['ShiftLeft', 'ShiftRight'],
  spinUp: ['ArrowUp', null],
  spinDown: ['ArrowDown', null],
  spinLeft: ['ArrowLeft', null],
  spinRight: ['ArrowRight', null],
  spinReset: ['KeyC', null],
  interact: ['KeyF', null],
  drop: ['KeyG', null],
  chalk: ['KeyR', null],
  item1: ['Digit1', null],
  item2: ['Digit2', null],
  item3: ['Digit3', null],
  item4: ['Digit4', null],
  item5: ['Digit5', null],
};

/** Actions used while walking and while aiming can share keys (e.g. arrows walk and spin). */
export const KEY_CONTEXT: Record<KeyAction, 'walk' | 'aim' | 'both'> = {
  forward: 'walk',
  back: 'walk',
  left: 'walk',
  right: 'walk',
  jog: 'walk',
  stepUp: 'both', // while aiming it picks the cue ball up again
  moveTip: 'aim',
  spinUp: 'aim',
  spinDown: 'aim',
  spinLeft: 'aim',
  spinRight: 'aim',
  spinReset: 'aim',
  interact: 'walk',
  drop: 'walk',
  chalk: 'walk',
  item1: 'walk',
  item2: 'walk',
  item3: 'walk',
  item4: 'walk',
  item5: 'walk',
};

/** Hotbar slots in order. */
export const ITEM_ACTIONS = ['item1', 'item2', 'item3', 'item4', 'item5'] as const satisfies readonly KeyAction[];

export interface SettingsValues {
  // ---- Appearance ----
  /** Site colors. The game itself is always dark. */
  theme: Theme;

  // ---- Sound ----
  /** Master volume, 0..1 */
  volume: number;
  /** Ball-on-ball clicks, 0..1 */
  ballVolume: number;
  /** Cushions, pockets and the cue strike, 0..1 */
  tableVolume: number;
  /** Jukebox music, 0..1 */
  musicVolume: number;
  muted: boolean;
  /** Silence the game while its tab is in the background. */
  muteInBackground: boolean;

  // ---- Controls ----
  /** Look speed while walking, 0.2..3 (1 = default) */
  cameraSensitivity: number;
  /** Cue aiming speed, 0.2..3 (1 = default) */
  aimSensitivity: number;
  /** Fine aim (hold the right button) as a fraction of normal aim, 0.05..0.5 */
  fineAimFactor: number;
  /** Mouse travel in px to draw the cue back to full power, 120..500 */
  strokeLength: number;
  invertY: boolean;
  aimGuide: AimGuide;
  showHints: boolean;
  keys: KeyBindings;

  // ---- Graphics ----
  quality: Quality;
  /** Render resolution as a fraction of the screen's pixel density, 0.5..1 */
  resolutionScale: number;
  shadows: ShadowQuality;
  antialias: boolean;
  /** Vertical field of view in degrees, 40..80 */
  fov: number;
  /** The room around the table: bar, rack, stools, wall lights. */
  roomDetail: boolean;

  // ---- Performance ----
  /** Lower the resolution automatically when the frame rate drops. */
  adaptiveResolution: boolean;
  /** Cap on device pixel ratio for high-DPI screens, 1..2 */
  maxPixelRatio: number;
  showFps: boolean;
}

type GraphicsPreset = Pick<SettingsValues, 'resolutionScale' | 'shadows' | 'antialias' | 'roomDetail' | 'maxPixelRatio'>;

export const GRAPHICS_PRESETS: Record<Exclude<Quality, 'custom'>, GraphicsPreset> = {
  low: { resolutionScale: 0.6, shadows: 'off', antialias: false, roomDetail: false, maxPixelRatio: 1 },
  medium: { resolutionScale: 0.8, shadows: 'low', antialias: true, roomDetail: true, maxPixelRatio: 1.25 },
  high: { resolutionScale: 1, shadows: 'medium', antialias: true, roomDetail: true, maxPixelRatio: 1.5 },
  ultra: { resolutionScale: 1, shadows: 'high', antialias: true, roomDetail: true, maxPixelRatio: 2 },
};

const GRAPHICS_KEYS = Object.keys(GRAPHICS_PRESETS.high) as (keyof GraphicsPreset)[];

export const DEFAULT_SETTINGS: SettingsValues = {
  theme: 'system',
  volume: 0.7,
  ballVolume: 1,
  tableVolume: 1,
  musicVolume: 0.5,
  muted: false,
  muteInBackground: true,
  cameraSensitivity: 1,
  aimSensitivity: 1,
  fineAimFactor: 0.2,
  strokeLength: 260,
  invertY: false,
  aimGuide: 'full',
  showHints: true,
  keys: DEFAULT_KEYS,
  quality: 'high',
  ...GRAPHICS_PRESETS.high,
  fov: 62,
  adaptiveResolution: true,
  showFps: false,
};

export type SettingsSection = 'sound' | 'controls' | 'graphics' | 'performance';

const SECTION_KEYS: Record<SettingsSection, (keyof SettingsValues)[]> = {
  sound: ['volume', 'ballVolume', 'tableVolume', 'musicVolume', 'muted', 'muteInBackground'],
  controls: ['cameraSensitivity', 'aimSensitivity', 'fineAimFactor', 'strokeLength', 'invertY', 'aimGuide', 'showHints', 'keys'],
  graphics: ['quality', 'resolutionScale', 'shadows', 'antialias', 'fov', 'roomDetail'],
  performance: ['adaptiveResolution', 'maxPixelRatio', 'showFps'],
};

export interface SettingsState extends SettingsValues {
  /** Change any settings. Touching a graphics value switches the preset to "custom". */
  update: (patch: Partial<SettingsValues>) => void;
  applyPreset: (q: Exclude<Quality, 'custom'>) => void;
  /**
   * Binds a key to one slot of an action. A key already used by an action in an
   * overlapping context is removed there; returns the actions it was taken from.
   */
  bindKey: (action: KeyAction, slot: 0 | 1, code: string | null) => KeyAction[];
  resetKeys: () => void;
  resetSection: (section: SettingsSection) => void;
  reset: () => void;
  // Kept for existing callers.
  setVolume: (v: number) => void;
  setCameraSensitivity: (v: number) => void;
  setInvertY: (v: boolean) => void;
  setQuality: (q: Quality) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function sanitize(p: Partial<SettingsValues>): Partial<SettingsValues> {
  const out = { ...p };
  const num = (k: keyof SettingsValues, lo: number, hi: number) => {
    if (typeof out[k] === 'number') (out as Record<string, unknown>)[k] = clamp(out[k] as number, lo, hi);
  };
  num('volume', 0, 1);
  num('ballVolume', 0, 1);
  num('tableVolume', 0, 1);
  num('musicVolume', 0, 1);
  num('cameraSensitivity', 0.2, 3);
  num('aimSensitivity', 0.2, 3);
  num('fineAimFactor', 0.05, 0.5);
  num('strokeLength', 120, 500);
  num('resolutionScale', 0.5, 1);
  num('fov', 40, 80);
  num('maxPixelRatio', 1, 2);
  return out;
}

const pickValues = (s: SettingsValues): SettingsValues =>
  Object.fromEntries((Object.keys(DEFAULT_SETTINGS) as (keyof SettingsValues)[]).map((k) => [k, s[k]])) as unknown as SettingsValues;

export const useSettings = create<SettingsState>()(
  persist<SettingsState, [], [], SettingsValues>(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) =>
        set((s) => {
          const clean = sanitize(patch);
          const touchesGraphics = GRAPHICS_KEYS.some((k) => k in clean && clean[k] !== s[k]);
          return touchesGraphics && !('quality' in clean) ? { ...clean, quality: 'custom' } : clean;
        }),
      applyPreset: (q) => set({ quality: q, ...GRAPHICS_PRESETS[q] }),
      bindKey: (action, slot, code) => {
        const keys = Object.fromEntries(
          Object.entries(useSettings.getState().keys).map(([a, v]) => [a, [...v]]),
        ) as KeyBindings;
        const taken: KeyAction[] = [];
        if (code) {
          for (const a of Object.keys(keys) as KeyAction[]) {
            if (a === action || !contextsOverlap(a, action)) continue;
            keys[a] = keys[a].map((c) => (c === code ? null : c)) as [string | null, string | null];
            if (useSettings.getState().keys[a].includes(code)) taken.push(a);
          }
          // The same key twice on one action is pointless.
          if (keys[action][1 - slot] === code) keys[action][1 - slot] = null;
        }
        keys[action][slot] = code;
        set({ keys });
        return taken;
      },
      resetKeys: () => set({ keys: DEFAULT_KEYS }),
      resetSection: (section) =>
        set(Object.fromEntries(SECTION_KEYS[section].map((k) => [k, DEFAULT_SETTINGS[k]])) as Partial<SettingsValues>),
      reset: () => set({ ...DEFAULT_SETTINGS }),
      setVolume: (v) => set({ volume: clamp(v, 0, 1) }),
      setCameraSensitivity: (v) => set({ cameraSensitivity: clamp(v, 0.2, 3) }),
      setInvertY: (invertY) => set({ invertY }),
      setQuality: (quality) => set(quality === 'custom' ? { quality } : { quality, ...GRAPHICS_PRESETS[quality] }),
    }),
    {
      name: 'ch-settings',
      version: 8,
      storage: createJSONStorage(() => localStorage),
      // Rehydrated on the client by <Providers> (avoids SSR/hydration mismatches).
      skipHydration: true,
      // Version 1 stored only four values; anything missing falls back to the defaults.
      migrate: (persisted) => {
        const p = persisted as Partial<SettingsValues>;
        return { ...DEFAULT_SETTINGS, ...p, keys: mergeKeys(p.keys) };
      },
      partialize: pickValues,
    },
  ),
);

/** Read settings outside React (e.g. in the game loop). */
export const getSettings = (): SettingsValues => useSettings.getState();

/** Load saved settings from localStorage. Safe to call more than once. */
export function hydrateSettings(): void {
  if (typeof window === 'undefined') return;
  if (!useSettings.persist.hasHydrated()) void useSettings.persist.rehydrate();
}

function contextsOverlap(a: KeyAction, b: KeyAction): boolean {
  const ca = KEY_CONTEXT[a];
  const cb = KEY_CONTEXT[b];
  return ca === 'both' || cb === 'both' || ca === cb;
}

/** Saved bindings plus defaults for newer actions, unless the player already uses that key. */
function mergeKeys(stored: (Partial<KeyBindings> & { fineAim?: KeyBindings['moveTip'] }) | undefined): KeyBindings {
  if (!stored) return DEFAULT_KEYS;
  // Up to version 5 this key was fine aim, which now lives on the right mouse button only.
  const { fineAim, ...saved } = stored;
  if (fineAim && !saved.moveTip) saved.moveTip = fineAim;
  // Actions that no longer exist (the third-person and top views, up to version 6) are dropped.
  for (const a of Object.keys(saved)) if (!(a in DEFAULT_KEYS)) delete saved[a as KeyAction];
  const keys = { ...DEFAULT_KEYS, ...saved };
  for (const a of Object.keys(DEFAULT_KEYS) as KeyAction[]) {
    if (saved[a]) continue;
    const taken = (code: string | null) =>
      code !== null && (Object.keys(saved) as KeyAction[]).some((b) => KEY_CONTEXT[b] && contextsOverlap(a, b) && saved[b]?.includes(code));
    keys[a] = DEFAULT_KEYS[a].map((c) => (taken(c) ? null : c)) as [string | null, string | null];
  }
  return keys;
}

/** True if `code` is bound to `action`. */
export function isBound(keys: KeyBindings, action: KeyAction, code: string): boolean {
  return keys[action]?.includes(code) ?? false;
}
