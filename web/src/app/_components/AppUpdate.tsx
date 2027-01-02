'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { IconRefresh, useToast } from '@/ui';
import { updateOnNavigation, watchForUpdate } from '@/lib/update';

/** Keeps an app that stays open on the deployed version. The rules are in lib/update.ts. */
export function AppUpdate() {
  const toast = useToast();
  const pathname = usePathname();
  const last = useRef(pathname);

  useEffect(() => {
    // The first page came from the server a moment ago.
    if (last.current === pathname) return;
    last.current = pathname;
    toast.dismiss('update');
    void updateOnNavigation();
  }, [pathname, toast]);

  useEffect(
    () =>
      watchForUpdate((version) =>
        toast.show({
          id: 'update',
          icon: <IconRefresh size={18} />,
          title: `Version ${version} is ready`,
          description: 'It takes a second.',
          duration: Infinity,
          actions: [{ label: 'Update', onClick: () => window.location.reload() }],
        }),
      ),
    [toast],
  );

  return null;
}
