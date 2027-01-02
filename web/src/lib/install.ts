'use client';

import { create } from 'zustand';

/** Chrome, Edge and Samsung Internet offer the install through this event. It isn't in TypeScript's DOM types. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    /** The browser's offer, saved by INSTALL_SCRIPT. */
    chInstall?: InstallPromptEvent | null;
  }
}

/** How this browser installs the site. Safari has no event: the player does it from a menu. Null: it can't, or it's done. */
export type InstallWay = 'prompt' | 'ios' | 'mac' | null;

const DISMISSED_KEY = 'ch-install-dismissed';

interface InstallState {
  way: InstallWay;
  /** The player said "Not now" on the home page. */
  dismissed: boolean;
  dismiss: () => void;
  install: () => Promise<void>;
}

export const useInstall = create<InstallState>((set) => ({
  way: null,
  dismissed: false,
  dismiss: () => {
    set({ dismissed: true });
    try {
      window.localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Storage blocked: it's back on the next visit.
    }
  },
  install: async () => {
    const offer = window.chInstall;
    if (!offer) return;
    // An offer works once. After a "no" the browser makes a new one when it wants to.
    window.chInstall = null;
    try {
      await offer.prompt();
    } finally {
      set({ way: detect() });
    }
  },
}));

/** This is the installed app, not a browser tab. */
export const isInstalled = (): boolean =>
  !!(navigator as Navigator & { standalone?: boolean }).standalone || window.matchMedia('(display-mode: standalone)').matches;

function detect(): InstallWay {
  if (isInstalled()) return null;
  if (window.chInstall) return 'prompt';
  const ua = navigator.userAgent;
  // An iPad says it's a Mac, but no Mac has a touch screen.
  const mac = /Macintosh/.test(ua);
  if (/iPhone|iPad|iPod/.test(ua) || (mac && navigator.maxTouchPoints > 1)) return 'ios';
  // Add to Dock came with Safari 17.
  const safari = /Version\/(\d+).*Safari/.exec(ua);
  return mac && safari && Number(safari[1]) >= 17 ? 'mac' : null;
}

/** Keeps `way` up to date. Returns the cleanup. */
export function watchInstall(): () => void {
  const update = () => useInstall.setState({ way: detect() });
  const installed = () => {
    window.chInstall = null;
    update();
  };
  try {
    if (window.localStorage.getItem(DISMISSED_KEY)) useInstall.setState({ dismissed: true });
  } catch {
    // Storage blocked: nothing was saved.
  }
  update();
  // INSTALL_SCRIPT (installScript.ts) was first to listen, so the offer is already saved here.
  window.addEventListener('beforeinstallprompt', update);
  window.addEventListener('appinstalled', installed);
  return () => {
    window.removeEventListener('beforeinstallprompt', update);
    window.removeEventListener('appinstalled', installed);
  };
}
