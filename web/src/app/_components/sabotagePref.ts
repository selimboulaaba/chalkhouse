'use client';

import { useSyncExternalStore } from 'react';

// Whether new games allow sabotage. On unless the player turned it off on this device.
const KEY = 'chalkhouse-sabotage';
const listeners = new Set<() => void>();
let unsaved: boolean | null = null;

export function sabotageOn(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSabotage(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
    unsaved = null;
  } catch {
    unsaved = on;
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useSabotagePref(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, sabotageOn, () => true), setSabotage];
}

/** Solo URL against the bot, honoring the switch. */
export const botHref = (level: string, sabotage: boolean) =>
  `/play/solo?mode=bot&level=${level}${sabotage ? '' : '&sabotage=0'}`;
