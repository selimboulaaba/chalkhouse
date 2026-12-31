'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  Button,
  IconCamera,
  IconLogOut,
  IconVolume,
  Kbd,
  Panel,
  PanelHeader,
  Select,
  Slider,
  TextField,
  Toggle,
  useToast,
} from '@/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useSettings, type Quality } from '@/lib/settings';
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
        <div className={styles.side}>
          <GameSection />
          <AccountSection user={user} />
        </div>
      </div>
    </main>
  );
}

function sameAvatar(a: AvatarData, b: AvatarData) {
  return a.color.toLowerCase() === b.color.toLowerCase() && a.hat === b.hat && a.cue === b.cue;
}

function ProfileSection({ user }: { user: User }) {
  const toast = useToast();
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState(user.username ?? '');
  const [avatar, setAvatar] = useState<AvatarData>(user.avatar);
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
    <Panel aria-labelledby="profile-title">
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
          <div className={styles.actions}>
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

const QUALITY: Array<{ value: Quality; label: string; description: string }> = [
  { value: 'low', label: 'Low', description: 'Best for older laptops and phones.' },
  { value: 'medium', label: 'Medium', description: 'A balance of looks and speed.' },
  { value: 'high', label: 'High', description: 'Best looking. Needs a capable graphics card.' },
];

function GameSection() {
  const s = useSettings();
  return (
    <Panel aria-labelledby="game-title">
      <PanelHeader id="game-title" title="Game" subtitle="Saved on this device." />
      <div className={styles.stack}>
        <div className={styles.sliderRow}>
          <IconVolume size={20} className={styles.sliderIcon} />
          <Slider
            label="Sound volume"
            min={0}
            max={1}
            step={0.05}
            value={s.volume}
            onChange={s.setVolume}
            showValue
            formatValue={(v) => (v === 0 ? 'Muted' : `${Math.round(v * 100)}%`)}
          />
        </div>
        <div className={styles.sliderRow}>
          <IconCamera size={20} className={styles.sliderIcon} />
          <Slider
            label="Camera sensitivity"
            min={0.2}
            max={3}
            step={0.1}
            value={s.cameraSensitivity}
            onChange={s.setCameraSensitivity}
            showValue
            formatValue={(v) => `${v.toFixed(1)}×`}
          />
        </div>
        <Toggle
          label="Invert vertical look"
          description="Moving the mouse up looks down."
          checked={s.invertY}
          onChange={s.setInvertY}
          alignEnd
        />
        <Select<Quality> label="Graphics quality" options={QUALITY} value={s.quality} onChange={s.setQuality} />
        <p className={styles.note}>
          In a game, press <Kbd>Esc</Kbd> to stand up from the table.
        </p>
        <div>
          <Button variant="ghost" size="sm" onClick={s.reset}>
            Reset game settings
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function AccountSection({ user }: { user: User }) {
  const router = useRouter();
  const logout = useSession((s) => s.logout);
  const [busy, setBusy] = useState(false);
  return (
    <Panel aria-labelledby="account-title">
      <PanelHeader id="account-title" title="Account" />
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
