'use client';

import { useSyncExternalStore } from 'react';
import { parseRules, type Rules } from '@/lib/games';
import type { BotLevel } from '@/lib/types';

// What new games are like: which game, how good the bot is, and whether sabotage is allowed. Kept on this device.

function devicePref<T>(key: string, fallback: T, read: (saved: string | null) => T, write: (value: T) => string) {
  const listeners = new Set<() => void>();
  let unsaved: { value: T } | null = null;
  const get = (): T => {
    if (unsaved) return unsaved.value;
    try {
      return read(window.localStorage.getItem(key));
    } catch {
      return fallback;
    }
  };
  const set = (value: T) => {
    try {
      window.localStorage.setItem(key, write(value));
      unsaved = null;
    } catch {
      unsaved = { value };
    }
    listeners.forEach((l) => l());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', listener);
    };
  };
  const use = (): [T, (value: T) => void] => [useSyncExternalStore(subscribe, get, () => fallback), set];
  return { get, use };
}

// On unless the player turned it off.
const sabotage = devicePref('chalkhouse-sabotage', true, (s) => s !== 'off', (on) => (on ? 'on' : 'off'));
const rules = devicePref<Rules>('chalkhouse-game', 'eight_ball', parseRules, (r) => r);

const LEVELS: readonly BotLevel[] = ['easy', 'medium', 'hard'];
const level = devicePref<BotLevel>('chalkhouse-bot-level', 'medium', (s) => LEVELS.find((l) => l === s) ?? 'medium', (l) => l);

export const sabotageOn = sabotage.get;
export const useSabotagePref = sabotage.use;
export const chosenRules = rules.get;
export const useRulesPref = rules.use;
export const useLevelPref = level.use;

export const LEVEL_OPTIONS: { value: BotLevel; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

/** Solo URL against the bot, honoring the switch. */
export const botHref = (level: BotLevel, sabotage: boolean, rules: Rules) =>
  `/play/solo?mode=bot&level=${level}&game=${rules}${sabotage ? '' : '&sabotage=0'}`;

export const practiceHref = (rules: Rules) => `/play/solo?mode=practice&game=${rules}`;
