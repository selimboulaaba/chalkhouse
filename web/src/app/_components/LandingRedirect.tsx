'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSession } from '@/lib/session';

/** Signed-in players skip the landing page and go to their hub. */
export function LandingRedirect() {
  const router = useRouter();
  const user = useSession((s) => s.user);
  useEffect(() => {
    if (!user) return;
    router.replace(user.username ? '/home' : '/onboarding');
  }, [user, router]);
  return null;
}
