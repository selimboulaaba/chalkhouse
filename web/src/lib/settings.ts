'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type Quality = 'low' | 'medium' | 'high';

export interface SettingsValues {
  /** 0..1 */
  volume: number;
  /** 0.2..3, 1 = default */
  cameraSensitivity: number;
  invertY: boolean;
  quality: Quality;
}

export interface SettingsState extends SettingsValues {
  setVolume: (v: number) => void;
  setCameraSensitivity: (v: number) => void;
  setInvertY: (v: boolean) => void;
  setQuality: (q: Quality) => void;
  reset: () => void;
}

export const DEFAULT_SETTINGS: SettingsValues = {
  volume: 0.7,
  cameraSensitivity: 1,
  invertY: false,
  quality: 'high',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setVolume: (v) => set({ volume: clamp(v, 0, 1) }),
      setCameraSensitivity: (v) => set({ cameraSensitivity: clamp(v, 0.2, 3) }),
      setInvertY: (invertY) => set({ invertY }),
      setQuality: (quality) => set({ quality }),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'ch-settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Rehydrated on the client by <Providers> (avoids SSR/hydration mismatches).
      skipHydration: true,
      partialize: (s): SettingsValues => ({
        volume: s.volume,
        cameraSensitivity: s.cameraSensitivity,
        invertY: s.invertY,
        quality: s.quality,
      }),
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
