'use client';

import { useCallback } from 'react';
import { DEFAULT_AVATAR } from '@/ui';
import { api } from '@/lib/api';
import type { CosmeticKind } from '@/lib/economy';
import { guestAvatar, useGuestAvatar } from '@/lib/profile';
import { useSession } from '@/lib/session';
import type { Avatar } from '@/lib/types';

/** What the player wears, and a way to change it: on the account, or on this device for guests. */
export function useWardrobe() {
  const user = useSession((s) => s.user);
  const setUser = useSession((s) => s.setUser);
  const guest = useGuestAvatar((s) => s.avatar);
  const avatar: Avatar = { cloth: 'blue', ...(user ? (user.avatar ?? DEFAULT_AVATAR) : guest) };

  const equip = useCallback(
    async (kind: CosmeticKind, id: string) => {
      const current = useSession.getState().user;
      if (!current) {
        guestAvatar.set({ ...guestAvatar.get(), [kind]: id } as Avatar);
        return;
      }
      setUser(await api.me.update({ avatar: { ...(current.avatar ?? DEFAULT_AVATAR), [kind]: id } as Avatar }));
    },
    [setUser],
  );

  return { avatar, equip, name: user?.username ?? null };
}
