'use client';

import { useEffect, type ReactNode } from 'react';
import { ToastProvider } from '@/ui';
import { watchInstall } from '@/lib/install';
import { useProfile } from '@/lib/profile';
import { useSession } from '@/lib/session';
import { hydrateSettings, useSettings } from '@/lib/settings';
import { applyTheme } from '@/lib/theme';
import { realtime } from '@/lib/realtime';
import { RealtimeBridge } from './RealtimeBridge';

/** Global client providers: toasts, session bootstrap, realtime connection, saved settings. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SessionBootstrap />
      <ThemeSync />
      <AppInstall />
      <RealtimeBridge />
      {children}
    </ToastProvider>
  );
}

/** Follows the theme setting, and the device while it is on "system". */
function ThemeSync() {
  useEffect(() => {
    const apply = () => {
      // Until the saved settings are in, the script in <head> has already picked the right one.
      if (useSettings.persist.hasHydrated()) applyTheme(useSettings.getState().theme);
    };
    const device = window.matchMedia('(prefers-color-scheme: light)');
    const offHydrate = useSettings.persist.onFinishHydration(apply);
    const offChange = useSettings.subscribe((s, prev) => {
      if (s.theme !== prev.theme) apply();
    });
    device.addEventListener('change', apply);
    apply();
    return () => {
      offHydrate();
      offChange();
      device.removeEventListener('change', apply);
    };
  }, []);
  return null;
}

/** Makes the site installable, and registers the worker behind the offline page. */
function AppInstall() {
  useEffect(() => {
    // Not in development: a worker stays in the browser and would sit in front of whatever runs on this port next.
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Only the offline page is missing then.
      });
    }
    return watchInstall();
  }, []);
  return null;
}

function SessionBootstrap() {
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);

  useEffect(() => {
    hydrateSettings();
    void useSession.getState().refresh();
    void useProfile.getState().refresh();
  }, []);

  // Keep the socket open while signed in (with a username); close it when signed out.
  const signedIn = !!user?.username;
  useEffect(() => {
    if (loading) return;
    if (signedIn) realtime.connect();
    else realtime.disconnect();
  }, [signedIn, loading]);

  return null;
}
