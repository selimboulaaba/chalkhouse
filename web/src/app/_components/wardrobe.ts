'use client';

import { useCallback } from 'react';
import { DEFAULT_AVATAR } from '@/ui';
import { api } from '@/lib/api';
import { guestAvatar, useGuestAvatar } from '@/lib/profile';
import { useSession } from '@/lib/session';
import type { Avatar } from '@/lib/types';

/** What the player wears, and a way to change it: on the account, or on this device for guests. */
export function useWardrobe() {
  const user = useSession((s) => s.user);
  const setUser = useSession((s) => s.setUser);
  const guest = useGuestAvatar((s) => s.avatar);
  const avatar: Avatar = { cloth: 'blue', ...(user ? (user.avatar ?? DEFAULT_AVATAR) : guest) };

  const wear = useCallback(
    async (change: Partial<Avatar>) => {
      const current = useSession.getState().user;
      if (!current) {
        guestAvatar.set({ ...guestAvatar.get(), ...change });
        return;
      }
      setUser(await api.me.update({ avatar: { ...(current.avatar ?? DEFAULT_AVATAR), ...change } }));
    },
    [setUser],
  );

  return { avatar, wear, name: user?.username ?? null };
}
