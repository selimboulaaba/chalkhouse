'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar, Button, IconLogOut, Panel } from '@/ui';
import { displayName, useSession } from '@/lib/session';
import type { User } from '@/lib/types';
import { InstallCard } from '../../_components/InstallCard';
import { RequireAuth } from '../../_components/RequireAuth';
import { VersionInfo } from '../../_components/VersionInfo';
import { SettingsPanel } from '../../_components/settings/SettingsPanel';
import site from '../../_components/site.module.css';
import styles from './settings.module.css';

export function SettingsView() {
  return <RequireAuth>{(user) => <SettingsContent user={user} />}</RequireAuth>;
}

function SettingsContent({ user }: { user: User }) {
  return (
    <main className={site.main}>
      <div className={site.pageHead}>
        <div>
          <h1 className={site.pageTitle}>Settings</h1>
          <p className={site.pageLede}>Saved on this device. You can also change them during a game, from the menu.</p>
        </div>
      </div>
      <div className={styles.layout}>
        <Panel padding="lg" aria-label="Game settings" className={styles.game}>
          <SettingsPanel initial="look" />
        </Panel>
        <InstallCard />
        <AccountSection user={user} />
        <VersionInfo />
      </div>
    </main>
  );
}

function AccountSection({ user }: { user: User }) {
  const router = useRouter();
  const logout = useSession((s) => s.logout);
  const [busy, setBusy] = useState(false);
  return (
    <Panel aria-labelledby="account-title">
      <h2 id="account-title" className="sr-only">
        Account
      </h2>
      <div className={styles.account}>
        <Avatar avatar={user.avatar} name={user.username} size={56} decorative />
        <div className={styles.accountText}>
          <p className={styles.accountName}>{displayName(user)}</p>
          <p className={styles.accountEmail}>{user.email}</p>
        </div>
        <Button
          variant="secondary"
          icon={<IconLogOut size={18} />}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            await logout();
            router.replace('/');
          }}
        >
          Sign out
        </Button>
      </div>
    </Panel>
  );
}
