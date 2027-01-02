'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { realtime } from '@/lib/realtime';
import type { FriendsResponse, Invite, MatchSummary, RoomSummary } from '@/lib/types';

interface Loadable<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

function useLoad<T>(fn: () => Promise<T>): Loadable<T> & { setData: (u: (d: T | null) => T | null) => void } {
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fn();
      setDataState(d);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [fn]);

  useEffect(() => {
    let live = true;
    fn()
      .then((d) => {
        if (!live) return;
        setDataState(d);
        setError(null);
      })
      .catch((err) => live && setError(errorMessage(err)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [fn]);

  return { data, error, loading, reload, setData: setDataState };
}

const loadFriends = () => api.friends.list();
const loadInvites = () => api.invites.list();
const loadHistory = () => api.matches.history();

/** Friends + requests, kept live with presence events. */
export function useFriends() {
  const state = useLoad<FriendsResponse>(loadFriends);
  const { setData, reload } = state;

  useEffect(() => {
    const off = realtime.on('presence', ({ user_id, online }) => {
      setData((d) =>
        d ? { ...d, friends: d.friends.map((f) => (f.user.id === user_id ? { ...f, online } : f)) } : d,
      );
    });
    const onChanged = () => void reload();
    window.addEventListener('ch:friends-changed', onChanged);
    return () => {
      off();
      window.removeEventListener('ch:friends-changed', onChanged);
    };
  }, [setData, reload]);

  return state;
}

/** Pending invites to me, with live additions from the socket. */
export function useInvites() {
  const state = useLoad<Invite[]>(loadInvites);
  const { setData } = state;

  useEffect(() => {
    const onInvite = (e: Event) => {
      const invite = (e as CustomEvent<Invite>).detail;
      setData((list) => [invite, ...(list ?? []).filter((i) => i.id !== invite.id)]);
    };
    window.addEventListener('ch:invite', onInvite);
    return () => window.removeEventListener('ch:invite', onInvite);
  }, [setData]);

  const remove = useCallback((id: string) => setData((list) => (list ?? []).filter((i) => i.id !== id)), [setData]);
  const pending = (state.data ?? []).filter((i) => !i.status || i.status === 'pending');
  return { ...state, pending, remove };
}

export function useHistory() {
  return useLoad<MatchSummary[]>(loadHistory);
}

/** Open a private room and invite a friend to it. Returns the room id. */
export async function inviteFriendToNewRoom(friendId: string): Promise<string> {
  const { room_id } = await api.rooms.create();
  await api.invites.send(friendId, room_id);
  return room_id;
}

const ROOMS_EVERY_MS = 10_000;
const loadRooms = () => api.rooms.list();

/** The public rooms, fresh while you look at them. */
export function useRooms() {
  const state = useLoad<RoomSummary[]>(loadRooms);
  const { reload } = state;
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && void reload();
    const t = setInterval(again, ROOMS_EVERY_MS);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', again);
    };
  }, [reload]);
  return state;
}

const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat('en', { numeric: 'auto' }) : null;

/** "2 hours ago", "yesterday", or a date. */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = (t - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (!rtf) return new Date(iso).toLocaleDateString();
  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
