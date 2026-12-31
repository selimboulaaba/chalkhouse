'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  Dialog,
  IconButton,
  IconMore,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUserPlus,
  Menu,
  Panel,
  Spinner,
  Tabs,
  TextField,
  useToast,
} from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { displayName } from '@/lib/session';
import type { Friend, FriendRequest, FriendsResponse, PublicUser, User } from '@/lib/types';
import { RequireAuth } from '../../_components/RequireAuth';
import { inviteFriendToNewMatch, useFriends } from '../../_components/data';
import site from '../../_components/site.module.css';
import styles from './friends.module.css';

export function FriendsView() {
  return <RequireAuth>{(user) => <FriendsContent me={user} />}</RequireAuth>;
}

function FriendsContent({ me }: { me: User }) {
  const { data, error, loading, reload } = useFriends();
  const [tab, setTab] = useState<'friends' | 'requests'>('friends');
  const incoming = data?.incoming.length ?? 0;

  return (
    <main className={site.main}>
      <div className={site.pageHead}>
        <div>
          <h1 className={site.pageTitle}>Friends</h1>
          <p className={site.pageLede}>Add people by username. When they&rsquo;re online you can invite them straight to a table.</p>
        </div>
      </div>
      <div className={styles.layout}>
        <AddFriend me={me} friends={data} onSent={() => void reload()} />
        <Panel padding="lg" className={styles.listPanel}>
          {loading && !data ? (
            <div className={styles.loading}>
              <Spinner size={24} label="Loading friends" />
            </div>
          ) : error && !data ? (
            <div className={site.errorLine}>
              <span>{error}</span>
              <Button size="sm" variant="ghost" icon={<IconRefresh size={16} />} onClick={() => void reload()}>
                Retry
              </Button>
            </div>
          ) : (
            <Tabs
              aria-label="Friends and requests"
              value={tab}
              onChange={setTab}
              items={[
                {
                  value: 'friends',
                  label: 'Your friends',
                  badge: data?.friends.length ?? 0,
                  content: <FriendList friends={data?.friends ?? []} onChanged={() => void reload()} />,
                },
                {
                  value: 'requests',
                  label: 'Requests',
                  badge: incoming || undefined,
                  content: (
                    <Requests incoming={data?.incoming ?? []} outgoing={data?.outgoing ?? []} onChanged={() => void reload()} />
                  ),
                },
              ]}
            />
          )}
        </Panel>
      </div>
    </main>
  );
}

/* ---------------- Add ---------------- */

function AddFriend({ me, friends, onSent }: { me: User; friends: FriendsResponse | null; onSent: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PublicUser[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const term = q.trim();
    const id = ++reqId.current;
    if (term.length < 2) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api.users.search(term);
        if (id === reqId.current) {
          setResults(r.filter((u) => u.id !== me.id));
          setSearchError(null);
        }
      } catch (err) {
        if (id === reqId.current) setSearchError(errorMessage(err));
      } finally {
        if (id === reqId.current) setSearching(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [q, me.id]);

  // Results only apply to a search term of 2+ characters.
  const active = q.trim().length >= 2;
  const shown = active ? results : null;
  const shownError = active ? searchError : null;

  const relation = (u: PublicUser): 'friend' | 'outgoing' | 'incoming' | null => {
    if (!friends) return null;
    if (friends.friends.some((f) => f.user.id === u.id)) return 'friend';
    if (friends.outgoing.some((f) => f.user.id === u.id)) return 'outgoing';
    if (friends.incoming.some((f) => f.user.id === u.id)) return 'incoming';
    return null;
  };

  const send = async (username: string, key: string) => {
    setSending(key);
    try {
      await api.friends.request(username);
      toast.success(`Friend request sent to ${username}`);
      onSent();
    } catch (err) {
      toast.error("Couldn't send the request", errorMessage(err));
    } finally {
      setSending(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (term) void send(term, '__exact');
  };

  return (
    <Panel tone="feature" padding="lg" className={styles.addPanel} aria-labelledby="add-title">
      <h2 id="add-title" className={styles.addTitle}>
        Add a friend
      </h2>
      <form onSubmit={onSubmit} className={styles.searchForm} noValidate>
        <TextField
          label="Username"
          hideLabel
          type="search"
          placeholder="Search by username"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          prefix={<IconSearch size={18} />}
          suffix={searching && active ? <Spinner size={16} label={null} /> : null}
          hint="Type at least 2 characters. Press Enter to send a request to that exact username."
          error={shownError}
        />
      </form>
      {shown !== null ? (
        shown.length === 0 && !searching ? (
          <p className={site.empty}>Nobody goes by &ldquo;{q.trim()}&rdquo; yet. Check the spelling with your friend.</p>
        ) : (
          <ul className={site.list} aria-label="Search results">
            {shown.map((u) => {
              const rel = relation(u);
              return (
                <li key={u.id} className={site.row}>
                  <Avatar avatar={u.avatar} name={u.username} size={48} decorative />
                  <div className={site.rowMain}>
                    <span className={site.rowTitle}>{displayName(u)}</span>
                    {rel ? (
                      <span className={site.rowMeta}>
                        {rel === 'friend' ? 'Already friends' : rel === 'outgoing' ? 'Request sent' : 'Wants to be your friend'}
                      </span>
                    ) : null}
                  </div>
                  {!rel ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<IconUserPlus size={16} />}
                      loading={sending === u.id}
                      onClick={() => u.username && send(u.username, u.id)}
                    >
                      Add
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </Panel>
  );
}

/* ---------------- Friend list ---------------- */

function FriendList({ friends, onChanged }: { friends: Friend[]; onChanged: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [confirm, setConfirm] = useState<Friend | null>(null);
  const [removing, setRemoving] = useState(false);
  const [inviting, setInviting] = useState<string | null>(null);

  const sorted = [...friends].sort(
    (a, b) => Number(b.online) - Number(a.online) || displayName(a.user).localeCompare(displayName(b.user)),
  );

  const invite = async (f: Friend) => {
    setInviting(f.user.id);
    try {
      const matchId = await inviteFriendToNewMatch(f.user.id);
      toast.success(`Invite sent to ${displayName(f.user)}`);
      router.push(`/play/online/${matchId}`);
    } catch (err) {
      toast.error("Couldn't send the invite", errorMessage(err));
      setInviting(null);
    }
  };

  const remove = async () => {
    if (!confirm) return;
    setRemoving(true);
    try {
      await api.friends.remove(confirm.user.id);
      toast.success(`Removed ${displayName(confirm.user)}`);
      setConfirm(null);
      onChanged();
    } catch (err) {
      toast.error("Couldn't remove that friend", errorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  if (sorted.length === 0) {
    return <p className={site.empty}>No friends yet. Search for a username to send your first request.</p>;
  }

  return (
    <>
      <ul className={site.list}>
        {sorted.map((f) => (
          <li key={f.user.id} className={site.row}>
            <Avatar avatar={f.user.avatar} name={f.user.username} size={52} online={f.online} decorative />
            <div className={site.rowMain}>
              <span className={site.rowTitle}>{displayName(f.user)}</span>
              <span className={site.rowMeta}>{f.online ? 'Online' : 'Offline'}</span>
            </div>
            <div className={site.rowActions}>
              {f.online ? (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={inviting === f.user.id}
                  disabled={inviting !== null && inviting !== f.user.id}
                  onClick={() => invite(f)}
                  aria-label={`Invite ${displayName(f.user)} to play`}
                >
                  Invite
                </Button>
              ) : null}
              <Menu
                aria-label={`Options for ${displayName(f.user)}`}
                items={[
                  ...(f.online
                    ? [{ label: 'Invite to play', icon: <IconPlay size={16} />, onSelect: () => void invite(f) }]
                    : []),
                  { label: 'Remove friend', icon: <IconTrash size={16} />, tone: 'danger' as const, onSelect: () => setConfirm(f) },
                ]}
                trigger={(p) => (
                  <IconButton {...p} label={`More options for ${displayName(f.user)}`} icon={<IconMore size={18} />} size="sm" />
                )}
              />
            </div>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        role="alertdialog"
        size="sm"
        title={`Remove ${confirm ? displayName(confirm.user) : ''}?`}
        description="You can send them a new request later."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep friend
            </Button>
            <Button variant="danger" loading={removing} onClick={remove}>
              Remove
            </Button>
          </>
        }
      />
    </>
  );
}

/* ---------------- Requests ---------------- */

function Requests({
  incoming,
  outgoing,
  onChanged,
}: {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  onChanged: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (id: string, fn: () => Promise<void>, done: string, fail: string) => {
    setBusy(id);
    try {
      await fn();
      toast.success(done);
      onChanged();
    } catch (err) {
      toast.error(fail, errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (incoming.length === 0 && outgoing.length === 0) {
    return <p className={site.empty}>No open requests. New ones also pop up as a notification.</p>;
  }

  return (
    <div className={styles.requests}>
      {incoming.length ? (
        <section aria-labelledby="incoming-title">
          <h3 id="incoming-title" className={styles.subhead}>
            Waiting for you
          </h3>
          <ul className={site.list}>
            {incoming.map((r) => (
              <li key={r.user.id} className={site.row}>
                <Avatar avatar={r.user.avatar} name={r.user.username} size={52} decorative />
                <div className={site.rowMain}>
                  <span className={site.rowTitle}>{displayName(r.user)}</span>
                  <span className={site.rowMeta}>Wants to be your friend</span>
                </div>
                <div className={site.rowActions}>
                  <Button
                    size="sm"
                    loading={busy === `a${r.user.id}`}
                    disabled={busy !== null}
                    onClick={() =>
                      act(`a${r.user.id}`, () => api.friends.accept(r.user.id), `You and ${displayName(r.user)} are friends now`, "Couldn't accept the request")
                    }
                  >
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === `d${r.user.id}`}
                    disabled={busy !== null}
                    onClick={() =>
                      act(`d${r.user.id}`, () => api.friends.decline(r.user.id), 'Request declined', "Couldn't decline the request")
                    }
                  >
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {outgoing.length ? (
        <section aria-labelledby="outgoing-title">
          <h3 id="outgoing-title" className={styles.subhead}>
            Sent by you
          </h3>
          <ul className={site.list}>
            {outgoing.map((r) => (
              <li key={r.user.id} className={site.row}>
                <Avatar avatar={r.user.avatar} name={r.user.username} size={52} decorative />
                <div className={site.rowMain}>
                  <span className={site.rowTitle}>{displayName(r.user)}</span>
                  <span className={site.rowMeta}>Request sent</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy === `c${r.user.id}`}
                  disabled={busy !== null}
                  onClick={() =>
                    act(`c${r.user.id}`, () => api.friends.remove(r.user.id), 'Request canceled', "Couldn't cancel the request")
                  }
                >
                  Cancel request
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
