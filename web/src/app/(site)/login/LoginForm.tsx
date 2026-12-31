'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, IconMail, Logo, OtpInput, Panel, TextField, useToast } from '@/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import styles from '../../_components/auth.module.css';
import { safeNext } from '../../_components/nav';

const RESEND_AFTER_S = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm() {
  const router = useRouter();
  const toast = useToast();
  const setUser = useSession((s) => s.setUser);
  const sessionUser = useSession((s) => s.user);

  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const verifying = useRef(false);

  // Already signed in? Go on.
  useEffect(() => {
    if (sessionUser) router.replace(sessionUser.username ? safeNext() : `/onboarding?next=${encodeURIComponent(safeNext())}`);
  }, [sessionUser, router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const requestCode = async () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setEmailError('Enter an email address like name@example.com.');
      return false;
    }
    setBusy(true);
    setEmailError(null);
    try {
      await api.auth.requestCode(trimmed);
      setEmail(trimmed);
      setCooldown(RESEND_AFTER_S);
      return true;
    } catch (err) {
      setEmailError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onSubmitEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (await requestCode()) {
      setCode('');
      setCodeError(null);
      setStep('code');
    }
  };

  const verify = async (value: string) => {
    if (verifying.current) return;
    if (value.length !== 6) {
      setCodeError('Enter all 6 digits.');
      return;
    }
    verifying.current = true;
    setBusy(true);
    setCodeError(null);
    try {
      const { user, needs_username } = await api.auth.verify(email, value);
      setUser(user);
      const next = safeNext();
      router.replace(needs_username || !user.username ? `/onboarding?next=${encodeURIComponent(next)}` : next);
    } catch (err) {
      setCodeError(
        err instanceof ApiError && (err.status === 400 || err.status === 401)
          ? err.message || "That code didn't work. Check it, or send a new one."
          : errorMessage(err),
      );
      setCode('');
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  };

  const resend = async () => {
    if (await requestCode()) toast.success('New code sent', `Check ${email}.`);
  };

  return (
    <main className={styles.split} data-ground="red">
      <div className={styles.art} aria-hidden="true">
        <Logo variant="mark" height={760} className={styles.door} />
      </div>
      <Panel padding="lg" className={styles.card}>
        {step === 'email' ? (
          <>
            <div>
              <h1 className={styles.title}>Sign in</h1>
              <p className={styles.lede}>We&rsquo;ll email you a 6-digit code. No password needed, and new emails get a new account.</p>
            </div>
            <form className={styles.form} onSubmit={onSubmitEmail} noValidate>
              <TextField
                label="Email"
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError(null);
                }}
                error={emailError}
                prefix={<IconMail size={18} />}
                autoFocus
                required
              />
              <Button type="submit" size="lg" fullWidth loading={busy}>
                Send code
              </Button>
            </form>
          </>
        ) : (
          <>
            <div>
              <h1 className={styles.title}>Check your email</h1>
              <p className={styles.lede}>
                Enter the code we sent to <strong>{email}</strong>.
              </p>
            </div>
            <form
              className={styles.form}
              onSubmit={(e) => {
                e.preventDefault();
                void verify(code);
              }}
              noValidate
            >
              <OtpInput
                label="6-digit code"
                value={code}
                onChange={(v) => {
                  setCode(v);
                  if (codeError) setCodeError(null);
                }}
                onComplete={(v) => void verify(v)}
                error={codeError}
                disabled={busy}
                autoFocus
              />
              <Button type="submit" size="lg" fullWidth loading={busy}>
                Sign in
              </Button>
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => {
                    setStep('email');
                    setCodeError(null);
                  }}
                >
                  Use a different email
                </button>
                <button type="button" className={styles.linkButton} onClick={resend} disabled={cooldown > 0 || busy}>
                  {cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'}
                </button>
              </div>
            </form>
          </>
        )}
      </Panel>
    </main>
  );
}
