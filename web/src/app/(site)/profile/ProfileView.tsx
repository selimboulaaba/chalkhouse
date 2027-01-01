'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Avatar, Button, Panel, TextField, useToast } from '@/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Avatar as AvatarData, User } from '@/lib/types';
import { AvatarFields, usernameProblem } from '../../_components/AvatarEditor';
import { LookPreview } from '../../_components/LookPreview';
import { RequireAuth } from '../../_components/RequireAuth';
import site from '../../_components/site.module.css';
import styles from './profile.module.css';

export function ProfileView() {
  return <RequireAuth>{(user) => <ProfileContent user={user} />}</RequireAuth>;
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

function ProfileContent({ user }: { user: User }) {
  const form = useRef<HTMLFormElement>(null);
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

  // Saving is always in reach, so the name may be out of view when it turns out to be wrong.
  const rejectName = (problem: string) => {
    setNameError(problem);
    form.current?.querySelector<HTMLInputElement>('input[name="username"]')?.focus();
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = usernameProblem(name);
    if (problem) {
      rejectName(problem);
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
      if (err instanceof ApiError && (err.status === 409 || err.status === 400 || err.status === 422)) rejectName(err.message);
      else toast.error("Couldn't save your profile", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={site.main}>
      <div className={site.pageHead}>
        <div>
          <h1 className={site.pageTitle}>Profile</h1>
          <p className={site.pageLede}>How other players see you in the hall.</p>
        </div>
      </div>
      <Panel as="div" padding="lg">
        <form ref={form} className={styles.profile} onSubmit={onSubmit} noValidate>
          <div className={styles.player}>
            <div className={styles.stage}>
              <LookPreview avatar={avatar} name={name.trim() || 'You'} />
            </div>
            <div className={styles.name}>
              <Avatar avatar={avatar} name={name.trim() || '?'} size={52} decorative className={styles.ball} />
              <TextField
                label="Username"
                name="username"
                autoComplete="username"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={20}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                error={nameError}
              />
            </div>
          </div>
          <div className={styles.fields}>
            <AvatarFields value={avatar} onChange={setAvatar} tabbed />
            {dirty ? (
              <div className={styles.actions}>
                <span className={styles.unsaved} role="status">
                  Unsaved changes
                </span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setName(user.username ?? '');
                    setAvatar(user.avatar);
                    setNameError(null);
                  }}
                >
                  Undo
                </Button>
                <Button type="submit" loading={busy}>
                  Save
                </Button>
              </div>
            ) : null}
          </div>
        </form>
      </Panel>
    </main>
  );
}
