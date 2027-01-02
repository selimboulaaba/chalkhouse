'use client';

// Registers the service worker (public/sw.js) and has it save the bot game for when there's no connection.

import { animationsUrl, characterUrl, CHARACTERS } from './characters';
import { isInstalled } from './install';
import { useSession } from './session';
import { BUILD_ID } from './update';

/** After the page has loaded what it needs itself. */
const FIRST_TRY_MS = 5_000;
const NEXT_TRY_MS = 30_000;

/** What the game loads that isn't part of the build. Anyone can wear anyone's clothes, so every character. */
const FILES = [...CHARACTERS.map((c) => characterUrl(c.id)), animationsUrl('m'), animationsUrl('w'), '/sounds/room.pack'];

/** About 10 MB: only for people who came to stay, and not when they asked to save data. */
function wanted(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !connection?.saveData && (isInstalled() || !!useSession.getState().user);
}

/** Returns the cleanup. */
export function startOffline(): () => void {
  // Not in development: a worker stays in the browser and would sit in front of whatever runs on this port next.
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return () => {};
  const script = `/sw.js?v=${BUILD_ID}`;
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;

  const save = (registration: ServiceWorkerRegistration) => {
    const worker = registration.active;
    // Not the last build's worker, and not while an online game needs the connection.
    if (worker?.scriptURL.endsWith(script) && wanted() && !window.location.pathname.startsWith('/play/')) {
      worker.postMessage({ type: 'save-game', files: FILES });
      return;
    }
    timer = setTimeout(() => save(registration), NEXT_TRY_MS);
  };
  navigator.serviceWorker
    .register(script)
    .then((registration) => {
      if (!stopped) timer = setTimeout(() => save(registration), FIRST_TRY_MS);
    })
    .catch(() => {
      // Only playing offline is missing then.
    });
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
