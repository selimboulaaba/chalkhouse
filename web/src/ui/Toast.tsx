'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import styles from './Toast.module.css';
import { cx } from './cx';
import { IconAlert, IconCheck, IconClose, IconInfo } from './icons';
import { Portal } from './internal';
import { Button, type ButtonVariant } from './Button';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  /** Return a promise to show a loading state; the toast closes when it resolves (unless `keepOpen`). */
  onClick: () => void | Promise<unknown>;
  variant?: ButtonVariant;
  keepOpen?: boolean;
}

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Replaces the tone icon, e.g. an Avatar. */
  icon?: ReactNode;
  actions?: ToastAction[];
  /** ms; `Infinity` keeps it until dismissed. Defaults: 5s, or 15s when there are actions. */
  duration?: number;
  /** Reuse an id to replace an existing toast instead of stacking a new one. */
  id?: string;
  onDismiss?: () => void;
}

interface ToastRecord extends ToastOptions {
  id: string;
  createdAt: number;
}

export interface ToastApi {
  show: (opts: ToastOptions) => string;
  info: (title: ReactNode, description?: ReactNode) => string;
  success: (title: ReactNode, description?: ReactNode) => string;
  error: (title: ReactNode, description?: ReactNode) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

let seq = 0;
const MAX_VISIBLE = 4;

/** Imperative handle for code outside React (set by the provider). */
let globalApi: ToastApi | null = null;
export const toast: ToastApi = {
  show: (o) => globalApi?.show(o) ?? '',
  info: (t, d) => globalApi?.info(t, d) ?? '',
  success: (t, d) => globalApi?.success(t, d) ?? '',
  error: (t, d) => globalApi?.error(t, d) ?? '',
  dismiss: (id) => globalApi?.dismiss(id),
  dismissAll: () => globalApi?.dismissAll(),
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((list) => {
      const t = list.find((x) => x.id === id);
      t?.onDismiss?.();
      return list.filter((x) => x.id !== id);
    });
  }, []);

  const show = useCallback((opts: ToastOptions) => {
    const id = opts.id ?? `t${++seq}`;
    setToasts((list) => {
      const rec: ToastRecord = { ...opts, id, createdAt: Date.now() };
      const existing = list.findIndex((x) => x.id === id);
      if (existing >= 0) {
        const copy = list.slice();
        copy[existing] = rec;
        return copy;
      }
      return [...list, rec].slice(-MAX_VISIBLE);
    });
    return id;
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      dismissAll: () => setToasts([]),
      info: (title, description) => show({ title, description, tone: 'info' }),
      success: (title, description) => show({ title, description, tone: 'success' }),
      error: (title, description) => show({ title, description, tone: 'error' }),
    }),
    [show, dismiss],
  );

  useEffect(() => {
    globalApi = api;
    return () => {
      if (globalApi === api) globalApi = null;
    };
  }, [api]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Portal>
        <section className={styles.region} aria-label="Notifications" aria-live="polite">
          <ol className={styles.list}>
            {toasts.map((t) => (
              <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
            ))}
          </ol>
        </section>
      </Portal>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

function ToastItem({ toast: t, onDismiss }: { toast: ToastRecord; onDismiss: () => void }) {
  const tone = t.tone ?? 'info';
  const duration = t.duration ?? (t.actions?.length ? 15000 : 5000);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const remaining = useRef(duration);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!Number.isFinite(duration) || paused || busy !== null) return;
    startedAt.current = Date.now();
    const timer = setTimeout(onDismiss, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [duration, paused, busy, onDismiss]);

  const run = async (a: ToastAction, i: number) => {
    try {
      const r = a.onClick();
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        setBusy(i);
        await r;
      }
      if (!a.keepOpen) onDismiss();
    } catch {
      // The action reports its own error; keep the toast so it can be retried.
    } finally {
      setBusy(null);
    }
  };

  const icon =
    t.icon ??
    (tone === 'success' ? <IconCheck size={18} /> : tone === 'error' ? <IconAlert size={18} /> : <IconInfo size={18} />);

  return (
    <li
      className={cx(styles.toast, 'on-card', styles[tone])}
      role={tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onDismiss();
      }}
    >
      <span className={cx(styles.icon, t.icon ? styles.customIcon : null)} aria-hidden={t.icon ? undefined : true}>
        {icon}
      </span>
      <div className={styles.body}>
        <p className={styles.title}>{t.title}</p>
        {t.description ? <p className={styles.description}>{t.description}</p> : null}
        {t.actions?.length ? (
          <div className={styles.actions}>
            {t.actions.map((a, i) => (
              <Button
                key={a.label}
                size="sm"
                variant={a.variant ?? (i === 0 ? 'primary' : 'ghost')}
                loading={busy === i}
                disabled={busy !== null && busy !== i}
                onClick={() => run(a, i)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      <button type="button" className={styles.close} aria-label="Dismiss" onClick={onDismiss}>
        <IconClose size={16} />
      </button>
    </li>
  );
}
