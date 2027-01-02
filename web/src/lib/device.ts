import { useSyncExternalStore } from 'react';

const COARSE = '(pointer: coarse)';
/** Nothing but fingers: no mouse, so most likely no keyboard either. */
const FINGERS_ONLY = '(pointer: coarse) and (not (any-pointer: fine))';

const matches = (query: string): boolean => typeof window !== 'undefined' && window.matchMedia(query).matches;

/** The main way to point on this device is a finger: a phone or a tablet. */
export const hasTouchScreen = (): boolean => matches(COARSE);

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => matches(query),
    () => false,
  );
}

export const useTouchScreen = (): boolean => useMedia(COARSE);
export const useFingersOnly = (): boolean => useMedia(FINGERS_ONLY);

/** iPhones and iPads don't have it. */
export const canVibrate = (): boolean => typeof navigator !== 'undefined' && 'vibrate' in navigator;

/** iPhones only do this for videos. An installed app has no browser around it already. */
export const canFullscreen = (): boolean => typeof document !== 'undefined' && !!document.fullscreenEnabled && !matches('(display-mode: standalone)');

export function useFullscreen(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (changed) => {
      document.addEventListener('fullscreenchange', changed);
      return () => document.removeEventListener('fullscreenchange', changed);
    },
    () => document.fullscreenElement !== null,
    () => false,
  );
  const set = (next: boolean) => {
    // The browser may say no, and then the switch stays where it was.
    const done = next ? document.documentElement.requestFullscreen({ navigationUI: 'hide' }) : document.exitFullscreen();
    done.catch(() => {});
  };
  return [on, set];
}
