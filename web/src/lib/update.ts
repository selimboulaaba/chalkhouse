'use client';

// Moves players who keep the app open to a new version after a deploy. Loading a page always gets the
// deployed version, so an update is a reload. Never in the middle of a game.

// next.config.ts writes both in at build time.

/** The version players see, like 1.4.0. */
export const VERSION = process.env.APP_VERSION ?? '';
/** Different for every deploy, also when the same version is deployed again. */
export const BUILD_ID = process.env.BUILD_ID ?? '';

interface Deployed {
  build: string;
  version: string;
}

const CHECK_EVERY_MS = 5 * 60_000;
/** Away this long, nobody is in the middle of anything (a login code takes less). */
const LONG_AWAY_MS = 30 * 60_000;
/** An answer later than this is too late to reload: the player has started doing something. */
const PROMPT_ANSWER_MS = 5_000;
const RELOADED_KEY = 'ch-reloaded-for';

const playing = () => window.location.pathname.startsWith('/play/');

/** The deployed version if it isn't this one. */
async function newVersion(): Promise<Deployed | null> {
  if (process.env.NODE_ENV !== 'production') return null;
  try {
    const res = await fetch('/version', { cache: 'no-store' });
    if (!res.ok) return null;
    const live = (await res.json()) as Deployed;
    return live.build && live.build !== BUILD_ID ? live : null;
  } catch {
    // Offline: the next check asks again.
    return null;
  }
}

/** Once per deploy: if the reload still brings the old page, trying again and again wouldn't help. */
function reloadFor({ build }: Deployed) {
  try {
    if (window.sessionStorage.getItem(RELOADED_KEY) === build) return;
    window.sessionStorage.setItem(RELOADED_KEY, build);
  } catch {
    // Without storage a loop can't be ruled out. The player can still reload from the message.
    return;
  }
  window.location.reload();
}

/** The player just opened another page, games included: nothing on it is lost yet, so update right away. */
export async function updateOnNavigation(): Promise<void> {
  const path = window.location.pathname;
  const asked = Date.now();
  const found = await newVersion();
  if (found && window.location.pathname === path && Date.now() - asked < PROMPT_ANSWER_MS) reloadFor(found);
}

/** Looks for a new version while a page stays open. `onFound` offers it to the player. Returns the cleanup. */
export function watchForUpdate(onFound: (version: string) => void): () => void {
  let hiddenAt: number | null = null;

  const check = async (away = 0) => {
    if (document.hidden || playing()) return;
    const found = await newVersion();
    if (!found || playing()) return;
    if (away >= LONG_AWAY_MS) reloadFor(found);
    onFound(found.version);
  };
  const onVisibility = () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    void check(away);
  };
  const onOnline = () => void check();

  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
  };
}
