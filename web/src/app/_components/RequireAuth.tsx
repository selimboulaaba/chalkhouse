'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button, IconRefresh, Panel, Spinner } from '@/ui';
import { useSession } from '@/lib/session';
import type { User } from '@/lib/types';
import { PlayBotLink } from './SabotageSwitch';
import styles from './site.module.css';

interface RequireAuthProps {
  children: (user: User) => ReactNode;
  /** Allow accounts that haven't picked a username yet (onboarding). */
  allowNoUsername?: boolean;
}

function currentPath() {
  return window.location.pathname + window.location.search;
}

/** Client gate: sends signed-out visitors to /login?next=… and new accounts to /onboarding. */
export function RequireAuth({ children, allowNoUsername }: RequireAuthProps) {
  const router = useRouter();
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const offline = useSession((s) => s.offline);
  const refresh = useSession((s) => s.refresh);

  const needsLogin = !loading && !user && !offline;
  const needsUsername = !loading && !!user && !user.username && !allowNoUsername;

  useEffect(() => {
    if (needsLogin) router.replace(`/login?next=${encodeURIComponent(currentPath())}`);
    else if (needsUsername) router.replace(`/onboarding?next=${encodeURIComponent(currentPath())}`);
  }, [needsLogin, needsUsername, router]);

  if (offline && !user) {
    return (
      <div className={styles.gate}>
        <Panel padding="lg" className={styles.gatePanel}>
          <h1 className={styles.gateTitle}>The hall is closed right now</h1>
          <p className={styles.gateText}>We can&rsquo;t reach the Chalkhouse server. Check your connection, then try again.</p>
          <div className={styles.gateActions}>
            <Button icon={<IconRefresh size={18} />} onClick={() => void refresh()}>
              Try again
            </Button>
            {/* The bot runs on the player's device. */}
            <PlayBotLink variant="secondary" size="md">
              Play the bot
            </PlayBotLink>
          </div>
        </Panel>
      </div>
    );
  }

  if (loading || !user || needsLogin || needsUsername) {
    return (
      <div className={styles.gate} aria-busy="true">
        <Spinner size={28} label="Loading your table" />
      </div>
    );
  }

  return <>{children(user)}</>;
}
