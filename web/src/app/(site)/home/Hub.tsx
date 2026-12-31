'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  Avatar,
  Badge,
  Button,
  IconBot,
  IconCue,
  IconHash,
  IconRack,
  IconRefresh,
  IconUserPlus,
  LinkButton,
  Panel,
  PanelHeader,
  ScrollArea,
  SegmentedControl,
  TextField,
  useToast,
} from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { displayName } from '@/lib/session';
import type { Friend, Invite, MatchSummary, User } from '@/lib/types';
import { RequireAuth } from '../../_components/RequireAuth';
import { inviteFriendToNewMatch, relativeTime, useFriends, useHistory, useInvites } from '../../_components/data';
import site from '../../_components/site.module.css';
import styles from './hub.module.css';

type Level = 'easy' | 'medium' | 'hard';

export function Hub() {
  return <RequireAuth>{(user) => <HubContent user={user} />}</RequireAuth>;
}

function HubContent({ user }: { user: User }) {
  return (
    <main className={site.main}>
      <div className={site.pageHead}>
        <div>
          <h1 className={site.pageTitle}>Welcome back, {displayName(user)}</h1>
          <p className={site.pageLede}>Rack up against the bot, or get a friend to the table.</p>
        </div>
      </div>
      <div className={styles.grid}>
        <div className={styles.mainCol}>
          <PlayPanel />
          <HistoryPanel />
        </div>
        <div className={styles.sideCol}>
          <InvitesPanel />
          <FriendsPanel />
        </div>
      </div>
    </main>
  );
}

/* ---------------- Play ---------------- */

function PlayPanel() {
  const router = useRouter();
  const toast = useToast();
  const [level, setLevel] = useState<Level>('medium');
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const startOnline = async () => {
    setCreating(true);
    try {
      const { match_id } = await api.matches.create();
      router.push(`/play/online/${match_id}`);
    } catch (err) {
      toast.error("Couldn't open a table", errorMessage(err));
      setCreating(false);
    }
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().replace(/^.*\/join\//, '');
    if (!c) {
      setCodeError('Enter the code your friend sent you.');
      return;
    }
    setJoining(true);
    setCodeError(null);
    try {
      const { match_id } = await api.matches.join(c);
      router.push(`/play/online/${match_id}`);
    } catch (err) {
      setCodeError(errorMessage(err));
      setJoining(false);
    }
  };

  return (
    <Panel tone="cloth" padding="none" className={styles.play} aria-labelledby="play-title">
      <h2 id="play-title" className="sr-only">
        Play
      </h2>
      <div className={styles.playHalf}>
        <div className={styles.playHead}>
          <IconBot size={26} className={styles.playIcon} />
          <div>
            <h3 className={styles.playTitle}>Play the house bot</h3>
            <p className={styles.playText}>A full rack of 8-ball against the computer.</p>
          </div>
        </div>
        <SegmentedControl<Level>
          aria-label="Bot level"
          options={[
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
          ]}
          value={level}
          onChange={setLevel}
          fullWidth
        />
        <div className={styles.playActions}>
          <LinkButton href={`/play/solo?mode=bot&level=${level}`} size="lg">
            Play the bot
          </LinkButton>
          <LinkButton href="/play/solo?mode=practice" variant="ghost" icon={<IconCue size={18} />}>
            Practice alone
          </LinkButton>
        </div>
      </div>

      <div className={styles.playHalf}>
        <div className={styles.playHead}>
          <IconRack size={26} className={styles.playIcon} />
          <div>
            <h3 className={styles.playTitle}>Play a friend</h3>
            <p className={styles.playText}>Open a table and share the link, or join with their code.</p>
          </div>
        </div>
        <Button size="lg" onClick={startOnline} loading={creating} className={styles.openTable}>
          Open a table
        </Button>
        <form className={styles.join} onSubmit={join} noValidate>
          <TextField
            label="Join with a code"
            placeholder="Code or link"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (codeError) setCodeError(null);
            }}
            error={codeError}
            prefix={<IconHash size={18} />}
            className={styles.joinField}
          />
          <Button type="submit" variant="secondary" loading={joining} className={styles.joinBtn}>
            Join
          </Button>
        </form>
      </div>
    </Panel>
  );
}

/* ---------------- Invites ---------------- */

function InvitesPanel() {
  const router = useRouter();
  const toast = useToast();
  const { pending, remove, error } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);

  if (error || pending.length === 0) return null;

  const accept = async (inv: Invite) => {
    setBusy(inv.id);
    try {
      const res = await api.invites.accept(inv.id);
      toast.dismiss(`invite-${inv.id}`);
      const matchId = (res && 'match_id' in res && res.match_id) || inv.match_id;
      router.push(`/play/online/${matchId}`);
    } catch (err) {
      toast.error("Couldn't join that game", errorMessage(err));
      setBusy(null);
    }
  };

  const decline = async (inv: Invite) => {
    setBusy(inv.id);
    try {
      await api.invites.decline(inv.id);
      toast.dismiss(`invite-${inv.id}`);
      remove(inv.id);
    } catch (err) {
      toast.error("Couldn't decline the invite", errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel aria-labelledby="invites-title" className={styles.invites}>
      <PanelHeader id="invites-title" title="Invites" actions={<Badge tone="brass">{pending.length}</Badge>} />
      <ul className={site.list}>
        {pending.map((inv) => (
          <li key={inv.id} className={site.row}>
            <Avatar avatar={inv.from.avatar} name={inv.from.username} size={40} decorative />
            <div className={site.rowMain}>
              <span className={site.rowTitle}>{displayName(inv.from)}</span>
              <span className={site.rowMeta}>{relativeTime(inv.created_at)}</span>
            </div>
            <div className={site.rowActions}>
              <Button size="sm" onClick={() => accept(inv)} loading={busy === inv.id} disabled={busy !== null && busy !== inv.id}>
                Accept
              </Button>
              <Button size="sm" variant="ghost" onClick={() => decline(inv)} disabled={busy !== null}>
                Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---------------- Friends ---------------- */

function FriendsPanel() {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useFriends();
  const [inviting, setInviting] = useState<string | null>(null);

  const friends = [...(data?.friends ?? [])].sort(
    (a, b) => Number(b.online) - Number(a.online) || displayName(a.user).localeCompare(displayName(b.user)),
  );
  const onlineCount = friends.filter((f) => f.online).length;
  const incoming = data?.incoming.length ?? 0;

  const invite = async (f: Friend) => {
    setInviting(f.user.id);
    try {
      const matchId = await inviteFriendToNewMatch(f.user.id);
      toast.success(`Invite sent to ${displayName(f.user)}`, 'Waiting for them at your table.');
      router.push(`/play/online/${matchId}`);
    } catch (err) {
      toast.error("Couldn't send the invite", errorMessage(err));
      setInviting(null);
    }
  };

  return (
    <Panel aria-labelledby="friends-title" className={styles.friends}>
      <PanelHeader
        id="friends-title"
        title="Friends"
        subtitle={data ? (friends.length ? `${onlineCount} of ${friends.length} online` : undefined) : undefined}
        actions={
          <LinkButton href="/friends" size="sm" variant="ghost" icon={<IconUserPlus size={16} />}>
            Add
          </LinkButton>
        }
      />
      {incoming > 0 ? (
        <Link href="/friends" className={styles.requestsLink}>
          <Badge tone="brass">{incoming}</Badge>
          <span>{incoming === 1 ? 'Friend request waiting' : 'Friend requests waiting'}</span>
        </Link>
      ) : null}
      {loading && !data ? (
        <div aria-busy="true">
          <div className={site.skeleton} />
          <div className={site.skeleton} />
        </div>
      ) : error && !data ? (
        <div className={site.errorLine}>
          <span>{error}</span>
          <Button size="sm" variant="ghost" icon={<IconRefresh size={16} />} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      ) : friends.length === 0 ? (
        <div className={site.empty}>
          <p>No friends here yet. Add someone by their username and they&rsquo;ll show up with an Invite button.</p>
          <LinkButton href="/friends" size="sm" variant="secondary" icon={<IconUserPlus size={16} />}>
            Find friends
          </LinkButton>
        </div>
      ) : (
        <ScrollArea maxHeight="420px" aria-label="Friends list">
          <ul className={site.list}>
            {friends.map((f) => (
              <li key={f.user.id} className={site.row}>
                <Avatar avatar={f.user.avatar} name={f.user.username} size={40} online={f.online} decorative />
                <div className={site.rowMain}>
                  <span className={site.rowTitle}>{displayName(f.user)}</span>
                  <span className={site.rowMeta}>{f.online ? 'Online' : 'Offline'}</span>
                </div>
                {f.online ? (
                  <div className={site.rowActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => invite(f)}
                      loading={inviting === f.user.id}
                      disabled={inviting !== null && inviting !== f.user.id}
                      aria-label={`Invite ${displayName(f.user)} to play`}
                    >
                      Invite
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </Panel>
  );
}

/* ---------------- History ---------------- */

function resultBadge(m: MatchSummary) {
  if (m.result === 'win') return <Badge tone="online">Won</Badge>;
  if (m.result === 'loss') return <Badge tone="danger">Lost</Badge>;
  return <Badge tone="chalk">Unfinished</Badge>;
}

function HistoryPanel() {
  const { data, error, loading, reload } = useHistory();
  const matches = (data ?? []).slice(0, 8);

  return (
    <Panel aria-labelledby="history-title" className={styles.history}>
      <PanelHeader id="history-title" title="Recent games" />
      {loading && !data ? (
        <div aria-busy="true">
          <div className={site.skeleton} />
          <div className={site.skeleton} />
        </div>
      ) : error && !data ? (
        <div className={site.errorLine}>
          <span>{error}</span>
          <Button size="sm" variant="ghost" icon={<IconRefresh size={16} />} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      ) : matches.length === 0 ? (
        <p className={site.empty}>No games yet. Your online results show up here after your first match.</p>
      ) : (
        <ul className={site.list}>
          {matches.map((m) => (
            <li key={m.match_id} className={site.row}>
              <Avatar avatar={m.opponent?.avatar} name={m.opponent?.username ?? '?'} size={36} decorative />
              <div className={site.rowMain}>
                <span className={site.rowTitle}>{m.opponent ? `vs ${displayName(m.opponent)}` : 'Nobody joined'}</span>
                <span className={site.rowMeta}>{relativeTime(m.ended_at ?? m.created_at)}</span>
              </div>
              {resultBadge(m)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
