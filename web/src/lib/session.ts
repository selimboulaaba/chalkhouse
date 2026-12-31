'use client';

import { create } from 'zustand';
import { api, ApiError } from './api';
import type { User } from './types';

interface SessionState {
  user: User | null;
  /** True until the first /api/me finishes. */
  loading: boolean;
  /** Set when the server could not be reached (not when logged out). */
  offline: boolean;
  refresh: () => Promise<User | null>;
  setUser: (user: User | null) => void;
  logout: () => Promise<void>;
}

let inflight: Promise<User | null> | null = null;

export const useSession = create<SessionState>((set) => ({
  user: null,
  loading: true,
  offline: false,
  refresh: () => {
    if (inflight) return inflight;
    inflight = api.me
      .get()
      .then((user) => {
        set({ user, loading: false, offline: false });
        return user;
      })
      .catch((err: unknown) => {
        const offline = err instanceof ApiError && (err.isNetwork || err.status >= 500);
        set({ user: null, loading: false, offline });
        return null;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
  setUser: (user) => set({ user, loading: false, offline: false }),
  logout: async () => {
    try {
      await api.auth.logout();
    } catch {
      // The cookie may already be gone; the local state still resets.
    }
    set({ user: null, loading: false });
  },
}));

/** Display name with a fallback for accounts that haven't picked one yet. */
export function displayName(u: { username: string | null } | null | undefined): string {
  return u?.username ?? 'New player';
}
