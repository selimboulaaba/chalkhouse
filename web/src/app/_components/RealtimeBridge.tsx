'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Avatar, useToast } from '@/ui';
import { gameName } from '@/lib/games';
import { api, errorMessage } from '@/lib/api';
import { realtime } from '@/lib/realtime';
import { displayName } from '@/lib/session';

/** App-wide listener: invites and friend requests arrive as toasts with actions. */
export function RealtimeBridge() {
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    const offInvite = realtime.on('invite', ({ invite }) => {
      const name = displayName(invite.from);
      toast.show({
        id: `invite-${invite.id}`,
        icon: <Avatar avatar={invite.from.avatar} name={invite.from.username} size={36} decorative />,
        title: `${name} invited you to ${gameName(invite.rules)}`,
        description: 'Join their table now, or decline.',
        duration: 30000,
        actions: [
          {
            label: 'Accept',
            onClick: async () => {
              try {
                const res = await api.invites.accept(invite.id);
                const matchId = (res && 'match_id' in res && res.match_id) || invite.match_id;
                router.push(`/play/online/${matchId}`);
              } catch (err) {
                toast.error("Couldn't join that game", errorMessage(err));
                throw err;
              }
            },
          },
          {
            label: 'Decline',
            variant: 'ghost',
            onClick: () => api.invites.decline(invite.id).catch(() => undefined),
          },
        ],
      });
      window.dispatchEvent(new CustomEvent('ch:invite', { detail: invite }));
    });

    const offFriend = realtime.on('friend_request', ({ from: from_user }) => {
      const name = displayName(from_user);
      toast.show({
        id: `friend-${from_user.id}`,
        icon: <Avatar avatar={from_user.avatar} name={from_user.username} size={36} decorative />,
        title: `${name} wants to be friends`,
        actions: [
          {
            label: 'Accept',
            onClick: async () => {
              try {
                await api.friends.accept(from_user.id);
                toast.success(`You and ${name} are friends now`);
                window.dispatchEvent(new CustomEvent('ch:friends-changed'));
              } catch (err) {
                toast.error("Couldn't accept the request", errorMessage(err));
                throw err;
              }
            },
          },
          { label: 'View', variant: 'ghost', onClick: () => router.push('/friends') },
        ],
      });
      window.dispatchEvent(new CustomEvent('ch:friends-changed'));
    });

    const offError = realtime.on('error', ({ msg }) => {
      // Room-level errors are shown by the game; only surface ones that happen elsewhere.
      if (!realtime.currentRoom) toast.error(msg);
    });

    return () => {
      offInvite();
      offFriend();
      offError();
    };
  }, [toast, router]);

  return null;
}
