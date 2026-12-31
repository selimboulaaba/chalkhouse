'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Panel, TextField } from '@/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Avatar as AvatarData, User } from '@/lib/types';
import { AvatarFields, AvatarPreview, usernameProblem } from '../../_components/AvatarEditor';
import { RequireAuth } from '../../_components/RequireAuth';
import { safeNext } from '../../_components/nav';
import styles from '../../_components/auth.module.css';

export function Onboarding() {
  return <RequireAuth allowNoUsername>{(user) => <OnboardingForm user={user} />}</RequireAuth>;
}

const START_AVATAR: AvatarData = { color: '#FF5A43', hat: 'none', cue: 'walnut' };

function OnboardingForm({ user }: { user: User }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState(user.username ?? '');
  const [avatar, setAvatar] = useState<AvatarData>(user.avatar?.color ? user.avatar : START_AVATAR);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = usernameProblem(name);
    if (problem) {
      setNameError(problem);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const updated = await api.me.update({ username: name.trim(), avatar });
      setUser(updated);
      router.replace(safeNext());
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 400 || err.status === 422)) setNameError(err.message);
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.wrap} data-ground="red">
      <Panel padding="lg" className={`${styles.card} ${styles.wide}`}>
        <div>
          <h1 className={styles.title}>Pick your name</h1>
          <p className={styles.lede}>This is how friends find you and what shows above your player at the table.</p>
        </div>
        <form className={styles.editor} onSubmit={onSubmit} noValidate>
          <AvatarPreview avatar={avatar} name={name.trim()} />
          <div className={styles.fields}>
            <TextField
              label="Username"
              name="username"
              autoComplete="username"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="e.g. corner_pocket"
              value={name}
              maxLength={20}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              hint="3 to 20 letters, numbers or underscores."
              error={nameError}
              autoFocus
            />
            <AvatarFields value={avatar} onChange={setAvatar} freeOnly />
            {formError ? (
              <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-0)' }}>
                {formError}
              </p>
            ) : null}
            <div className={styles.actions}>
              <Button type="submit" size="lg" loading={busy}>
                Save and continue
              </Button>
            </div>
          </div>
        </form>
      </Panel>
    </main>
  );
}
