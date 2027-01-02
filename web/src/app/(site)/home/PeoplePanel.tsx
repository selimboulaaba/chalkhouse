'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Avatar, Badge, Button, IconRefresh, IconUserPlus, LinkButton, Panel, SegmentedControl, Spinner, TextField, useToast } from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { displayName } from '@/lib/session';
import type { Friend } from '@/lib/types';
import { inviteFriendToNewRoom, type useFriends } from '../../_components/data';
import styles from './people.module.css';

export const ROOM_NAME_ID = 'room-name';

interface PeoplePanelProps {
  friends: ReturnType<typeof useFriends>;
  /** The new room is one everybody can walk into. */
  open: boolean;
  setOpen: (open: boolean) => void;
  className?: string;
}

/** Everything about playing with somebody: a friend who is here now, a room of your own, or theirs with a code. */
export function PeoplePanel({ friends, open, setOpen, className }: PeoplePanelProps) {
  return (
    <Panel tone="red" padding="none" className={`${styles.panel} ${className ?? ''}`} aria-labelledby="people-title">
      <div className={styles.inner}>
        <div className={styles.head}>
          <h2 id="people-title" className={styles.title}>
            Play with people
          </h2>
          <p>One snooker table, two pool tables, room for 16.</p>
        </div>
        <Mates {...friends} />
        <CreateRoom open={open} setOpen={setOpen} />
        <JoinRoom />
      </div>
    </Panel>
  );
}

/** Online first, in rows of four with the button to add somebody always last. */
function Mates({ data, error, reload }: ReturnType<typeof useFriends>) {
  const router = useRouter();
  const toast = useToast();
  const [inviting, setInviting] = useState<string | null>(null);

  const all = [...(data?.friends ?? [])].sort(
    (a, b) => Number(b.online) - Number(a.online) || displayName(a.user).localeCompare(displayName(b.user)),
  );
  const online = all.filter((f) => f.online).length;
  const shown = all.slice(0, online > 3 ? 7 : 3);
  const requests = data?.incoming.length ?? 0;

  const invite = async (f: Friend) => {
    setInviting(f.user.id);
    try {
      const roomId = await inviteFriendToNewRoom(f.user.id);
      toast.success(`Invite sent to ${displayName(f.user)}`, 'Waiting for them in your room.');
      router.push(`/play/online/${roomId}`);
    } catch (err) {
      toast.error("Couldn't send the invite", errorMessage(err));
      setInviting(null);
    }
  };

  return (
    <section className={styles.friends} aria-labelledby="friends-title">
      <div className={styles.friendsHead}>
        <h3 id="friends-title" className={styles.label}>
          {!data ? 'Friends' : all.length === 0 ? 'Friends' : online ? `${online} of ${all.length} friends online` : 'No friends online'}
        </h3>
        {requests > 0 ? (
          <Link href="/friends" className={styles.more}>
            <Badge>
              {requests} {requests === 1 ? 'request' : 'requests'}
            </Badge>
          </Link>
        ) : all.length > shown.length ? (
          <Link href="/friends" className={styles.more}>
            See all
          </Link>
        ) : null}
      </div>
      {error && !data ? (
        <div className={styles.error}>
          <span>{error}</span>
          <Button size="sm" variant="secondary" icon={<IconRefresh size={16} />} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      ) : data && all.length === 0 ? (
        <div className={styles.noMates}>
          <p>Add somebody by their username, then invite them from here in one tap.</p>
          <LinkButton href="/friends" variant="secondary" icon={<IconUserPlus size={18} />}>
            Add a friend
          </LinkButton>
        </div>
      ) : (
        <ul className={styles.mates} aria-busy={!data || undefined}>
          {shown.map((f) => (
            <li key={f.user.id}>
              {f.online ? (
                <button
                  type="button"
                  className={styles.mate}
                  onClick={() => invite(f)}
                  disabled={inviting !== null}
                  aria-label={`Invite ${displayName(f.user)} to play`}
                >
                  <Avatar avatar={f.user.avatar} name={f.user.username} size={60} decorative />
                  <span className={styles.mateName}>{displayName(f.user)}</span>
                  <span className={styles.mateDo}>{inviting === f.user.id ? <Spinner size={16} label="Sending the invite" /> : 'Invite'}</span>
                </button>
              ) : (
                <div className={styles.mate} data-off>
                  <Avatar avatar={f.user.avatar} name={f.user.username} size={60} decorative />
                  <span className={styles.mateName}>{displayName(f.user)}</span>
                  <span className={styles.mateNote}>Offline</span>
                </div>
              )}
            </li>
          ))}
          {data ? (
            <li>
              <Link href="/friends" className={styles.mate} aria-label="Add a friend">
                <span className={styles.add}>
                  <IconUserPlus size={24} />
                </span>
                <span className={styles.mateName}>Add</span>
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

function CreateRoom({ open, setOpen }: Pick<PeoplePanelProps, 'open' | 'setOpen'>) {
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const { room_id } = await api.rooms.create({ name: name.trim() || undefined, public: open });
      router.push(`/play/online/${room_id}`);
    } catch (err) {
      toast.error("Couldn't create the room", errorMessage(err));
      setCreating(false);
    }
  };

  return (
    <form className={styles.create} onSubmit={create}>
      <TextField
        id={ROOM_NAME_ID}
        label="Your own room"
        placeholder="Name it, or leave it empty"
        maxLength={40}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <SegmentedControl<'private' | 'public'>
        aria-label="Who can come in"
        fullWidth
        options={[
          { value: 'private', label: 'Private' },
          { value: 'public', label: 'Public' },
        ]}
        value={open ? 'public' : 'private'}
        onChange={(v) => setOpen(v === 'public')}
      />
      <p className={styles.note}>{open ? 'Everyone can see it and walk in.' : 'Only with your code or an invite.'}</p>
      <Button type="submit" size="lg" loading={creating} fullWidth>
        Create a room
      </Button>
    </form>
  );
}

function JoinRoom() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const join = async (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().replace(/^.*\/join\//, '');
    if (!c) {
      setError('Enter the code your friend sent you.');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const { room_id } = await api.rooms.join(c);
      router.push(`/play/online/${room_id}`);
    } catch (err) {
      setError(errorMessage(err));
      setJoining(false);
    }
  };

  return (
    <form className={styles.join} onSubmit={join} noValidate>
      <TextField
        label="A friend’s room"
        placeholder="Code or link"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          if (error) setError(null);
        }}
        error={error}
      />
      <Button type="submit" variant="secondary" loading={joining} className={styles.joinBtn}>
        Join
      </Button>
    </form>
  );
}
