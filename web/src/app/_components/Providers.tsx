'use client';

import { Suspense, useEffect, type ReactNode } from 'react';
import { ToastProvider } from '@/ui';
import { watchInstall } from '@/lib/install';
import { startOffline } from '@/lib/offline';
import { useProfile } from '@/lib/profile';
import { useSession } from '@/lib/session';
import { hydrateSettings, useSettings } from '@/lib/settings';
import { applyTextSize, applyTheme } from '@/lib/theme';
import { realtime } from '@/lib/realtime';
import { AppUpdate } from './AppUpdate';
import { RealtimeBridge } from './RealtimeBridge';

/** Global client providers: toasts, session bootstrap, realtime connection, saved settings. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SessionBootstrap />
      <ThemeSync />
      <AppInstall />
      {/* It reads the URL, so it waits for the browser on pages with an id in theirs. */}
      <Suspense fallback={null}>
        <AppUpdate />
      </Suspense>
      <RealtimeBridge />
      {children}
    </ToastProvider>
  );
}

/** Follows the theme and text size settings, and the device while the theme is on "system". */
function ThemeSync() {
  useEffect(() => {
    const apply = () => {
      // Until the saved settings are in, the script in <head> has already picked the right one.
      if (!useSettings.persist.hasHydrated()) return;
      applyTheme(useSettings.getState().theme);
      applyTextSize(useSettings.getState().textSize);
    };
    const device = window.matchMedia('(prefers-color-scheme: light)');
    const offHydrate = useSettings.persist.onFinishHydration(apply);
    const offChange = useSettings.subscribe((s, prev) => {
      if (s.theme !== prev.theme || s.textSize !== prev.textSize) apply();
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

/** Offers to install the site as an app, and keeps the bot playable offline. */
function AppInstall() {
  useEffect(() => {
    const stopInstall = watchInstall();
    const stopOffline = startOffline();
    return () => {
      stopInstall();
      stopOffline();
    };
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
