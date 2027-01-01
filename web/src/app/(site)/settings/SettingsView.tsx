'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  Button,
  IconLogOut,
  Panel,
  PanelHeader,
  TextField,
  useToast,
} from '@/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { SettingsPanel } from '../../_components/settings/SettingsPanel';
import type { Avatar as AvatarData, User } from '@/lib/types';
import { AvatarFields, AvatarPreview, usernameProblem } from '../../_components/AvatarEditor';
import { RequireAuth } from '../../_components/RequireAuth';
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
          <p className={site.pageLede}>Your profile is saved to your account. Game settings are saved on this device.</p>
        </div>
      </div>
      <div className={styles.layout}>
        <ProfileSection user={user} />
        <GameSection />
        <AccountSection user={user} />
      </div>
    </main>
  );
}

function sameAvatar(a: AvatarData, b: AvatarData) {
  return (
    a.color.toLowerCase() === b.color.toLowerCase() &&
    a.hat === b.hat &&
    a.cue === b.cue &&
    (a.cloth ?? 'blue') === (b.cloth ?? 'blue') &&
    (a.character ?? '') === (b.character ?? '') &&
    (a.top ?? '') === (b.top ?? '') &&
    (a.bottom ?? '') === (b.bottom ?? '') &&
    (a.shoes ?? '') === (b.shoes ?? '') &&
    (a.glasses ?? 'none') === (b.glasses ?? 'none') &&
    (['top_color', 'bottom_color', 'shoes_color', 'hat_color'] as const).every((k) => (a[k] ?? '').toLowerCase() === (b[k] ?? '').toLowerCase())
  );
}

function ProfileSection({ user }: { user: User }) {
  const toast = useToast();
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState(user.username ?? '');
  const [avatar, setAvatar] = useState<AvatarData>(user.avatar);
  // The page stays mounted while hidden; start over when the shop changed the saved look.
  const [saved, setSaved] = useState<AvatarData>(user.avatar);
  if (saved !== user.avatar) {
    setSaved(user.avatar);
    if (!sameAvatar(saved, user.avatar)) setAvatar(user.avatar);
  }
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = name.trim() !== (user.username ?? '') || !sameAvatar(avatar, user.avatar);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = usernameProblem(name);
    if (problem) {
      setNameError(problem);
      return;
    }
    setBusy(true);
    try {
      const patch: { username?: string; avatar?: AvatarData } = {};
      if (name.trim() !== user.username) patch.username = name.trim();
      if (!sameAvatar(avatar, user.avatar)) patch.avatar = avatar;
      const updated = await api.me.update(patch);
      setUser(updated);
      toast.success('Profile saved');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 400 || err.status === 422)) setNameError(err.message);
      else toast.error("Couldn't save your profile", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel padding="lg" aria-labelledby="profile-title">
      <PanelHeader id="profile-title" title="Profile" subtitle="How friends see you in the hall." />
      <form className={styles.profile} onSubmit={onSubmit} noValidate>
        <AvatarPreview avatar={avatar} name={name.trim()} />
        <div className={styles.fields}>
          <TextField
            label="Username"
            autoComplete="username"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={20}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            hint="3 to 20 letters, numbers or underscores."
            error={nameError}
          />
          <AvatarFields value={avatar} onChange={setAvatar} />
          <div className={styles.actions} data-dirty={dirty || undefined}>
            {dirty ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setName(user.username ?? '');
                  setAvatar(user.avatar);
                  setNameError(null);
                }}
              >
                Undo changes
              </Button>
            ) : null}
            <Button type="submit" loading={busy} disabled={!dirty}>
              Save profile
            </Button>
          </div>
        </div>
      </form>
    </Panel>
  );
}

function GameSection() {
  return (
    <Panel padding="lg" aria-labelledby="game-title">
      <PanelHeader id="game-title" title="Game settings" subtitle="Saved on this device. You can also change them in a game from the menu." />
      <SettingsPanel />
    </Panel>
  );
}

function AccountSection({ user }: { user: User }) {
  const router = useRouter();
  const logout = useSession((s) => s.logout);
  const [busy, setBusy] = useState(false);
  return (
    <Panel tone="page" aria-labelledby="account-title" className={styles.accountPanel}>
      <h2 id="account-title" className="sr-only">
        Account
      </h2>
      <div className={styles.account}>
        <div>
          <p className={styles.accountLabel}>Signed in as</p>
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
