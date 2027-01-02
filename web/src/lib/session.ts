'use client';

import { create } from 'zustand';
import { api, ApiError } from './api';
import type { Avatar, User } from './types';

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

const ACCOUNT_KEY = 'ch-has-account';

const PLAYER_KEY = 'ch-player';

/** Remembers who is signed in on this browser, for when the server can't be asked. */
function rememberAccount(user: User | null) {
  try {
    if (user) {
      window.localStorage.setItem(ACCOUNT_KEY, '1');
      window.localStorage.setItem(PLAYER_KEY, JSON.stringify({ username: user.username, avatar: user.avatar }));
    } else {
      window.localStorage.removeItem(ACCOUNT_KEY);
      window.localStorage.removeItem(PLAYER_KEY);
    }
  } catch {
    // Storage blocked: an unreachable server then looks like being signed out.
  }
}

/** The server is unreachable, but the player was signed in: they are not a guest. */
export function accountUnreachable(): boolean {
  const s = useSession.getState();
  if (s.user || !s.offline) return false;
  try {
    return window.localStorage.getItem(ACCOUNT_KEY) === '1';
  } catch {
    return false;
  }
}

/** The signed-in player's name and look while the server is unreachable, for playing the bot offline. */
export function offlinePlayer(): { username: string | null; avatar: Avatar } | null {
  if (!accountUnreachable()) return null;
  try {
    return JSON.parse(window.localStorage.getItem(PLAYER_KEY) ?? 'null');
  } catch {
    return null;
  }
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
        rememberAccount(user);
        set({ user, loading: false, offline: false });
        return user;
      })
      .catch((err: unknown) => {
        const offline = err instanceof ApiError && (err.isNetwork || err.status >= 500);
        if (!offline) rememberAccount(null);
        set({ user: null, loading: false, offline });
        return null;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
  setUser: (user) => {
    rememberAccount(user);
    set({ user, loading: false, offline: false });
  },
  logout: async () => {
    try {
      await api.auth.logout();
    } catch {
      // The cookie may already be gone; the local state still resets.
    }
    rememberAccount(null);
    set({ user: null, loading: false, offline: false });
  },
}));

/** Display name with a fallback for accounts that haven't picked one yet. */
export function displayName(u: { username: string | null } | null | undefined): string {
  return u?.username ?? 'New player';
}
