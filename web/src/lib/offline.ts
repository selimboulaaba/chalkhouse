'use client';

// Registers the service worker (public/sw.js) and has it save the bot game for when there's no connection.

import { animationsUrl, characterUrl, CHARACTERS } from './characters';
import { isInstalled } from './install';
import { useSession } from './session';
import { BUILD_ID } from './update';

/** After the page has loaded what it needs itself. */
const FIRST_TRY_MS = 5_000;
const NEXT_TRY_MS = 5_000;
const GAME = '/play/solo';

/** What the game loads that isn't part of the build. Anyone can wear anyone's clothes, so every character. */
const FILES = [...CHARACTERS.map((c) => characterUrl(c.id)), animationsUrl('m'), animationsUrl('w'), '/sounds/room.pack'];

/** About 10 MB: only for people who came to stay or play the bot, and not when they asked to save data. */
async function wanted(): Promise<boolean> {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return false;
  const { pathname } = window.location;
  if (pathname === GAME) return true;
  // An online game needs the connection for itself.
  if (pathname.startsWith('/play/')) return false;
  if (isInstalled() || useSession.getState().user) return true;
  // They played the bot before: an earlier build is saved (public/sw.js), and this one replaces it.
  return (await caches.keys()).some((key) => key.startsWith('game-'));
}

/** Returns the cleanup. */
export function startOffline(): () => void {
  // Not in development: a worker stays in the browser and would sit in front of whatever runs on this port next.
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return () => {};
  const script = `/sw.js?v=${BUILD_ID}`;
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;

  const save = async (registration: ServiceWorkerRegistration) => {
    const want = await wanted().catch(() => false);
    if (stopped) return;
    const worker = registration.active;
    // Not the last build's worker.
    if (want && worker?.scriptURL.endsWith(script)) {
      worker.postMessage({ type: 'save-game', files: FILES });
      return;
    }
    timer = setTimeout(() => void save(registration), NEXT_TRY_MS);
  };
  navigator.serviceWorker
    .register(script)
    .then((registration) => {
      if (!stopped) timer = setTimeout(() => void save(registration), FIRST_TRY_MS);
    })
    .catch(() => {
      // Only playing offline is missing then.
    });
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
