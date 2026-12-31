'use client';

import { useEffect, type ReactNode } from 'react';
import { ToastProvider } from '@/ui';
import { useSession } from '@/lib/session';
import { hydrateSettings } from '@/lib/settings';
import { realtime } from '@/lib/realtime';
import { RealtimeBridge } from './RealtimeBridge';

/** Global client providers: toasts, session bootstrap, realtime connection, saved settings. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SessionBootstrap />
      <RealtimeBridge />
      {children}
    </ToastProvider>
  );
}

function SessionBootstrap() {
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);

  useEffect(() => {
    hydrateSettings();
    void useSession.getState().refresh();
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
