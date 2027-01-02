'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  Avatar,
  Badge,
  Button,
  IconPlay,
  IconRefresh,
  IconShop,
  IconUserPlus,
  LinkButton,
  Panel,
  PanelHeader,
  SegmentedControl,
  TextField,
  useToast,
} from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { GAMES, gameName, isSnooker } from '@/lib/games';
import { useProfile } from '@/lib/profile';
import { displayName } from '@/lib/session';
import type { Friend, Invite, MatchSummary, User } from '@/lib/types';
import { RequireAuth } from '../../_components/RequireAuth';
import { inviteFriendToNewMatch, relativeTime, useFriends, useHistory, useInvites } from '../../_components/data';
import { SabotageSwitch } from '../../_components/SabotageSwitch';
import { LevelMeter } from '../../_components/Wallet';
import { GamePicker } from '../../_components/GamePicker';
import { HeroTable } from '../../_components/HeroTable';
import { InstallCard } from '../../_components/InstallCard';
import { botHref, practiceHref, useRulesPref, useSabotagePref } from '../../_components/sabotagePref';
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
        <h1 className={site.pageTitle}>Welcome back, {displayName(user)}</h1>
        <Progress />
      </div>
      <Invites />
      <PlayBoard />
      <InstallCard dismissable className={styles.install} />
      <div className={styles.lower}>
        <FriendsPanel />
        <HistoryPanel />
      </div>
    </main>
  );
}

/* ---------------- Play ---------------- */

function PlayBoard() {
  const router = useRouter();
  const toast = useToast();
  const [level, setLevel] = useState<Level>('medium');
  const [sabotage] = useSabotagePref();
  const [rules] = useRulesPref();
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const startOnline = async () => {
    setCreating(true);
    try {
      const { match_id } = await api.matches.create({ sabotage, rules });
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
    <div className={styles.board}>
      <section className={styles.game} aria-labelledby="game-title">
        <div>
          <h2 id="game-title" className={styles.gameTitle}>
            Tonight&rsquo;s game
          </h2>
          <p className={styles.gameText}>{GAMES.find((g) => g.id === rules)?.blurb}</p>
        </div>
        <GamePicker className={styles.games} />
      </section>

      <HeroTable labelledBy="bot-title" rules={rules} compact>
        <div className={styles.bot}>
          <h2 id="bot-title" className={styles.botTitle} data-cushion>
            Play the house bot
          </h2>
          <p className={styles.botText} data-cushion>
            {isSnooker(rules) ? 'A full frame' : 'A full rack'} of {gameName(rules)} against the computer. Pick how hard it hits back.
          </p>
          <div className={styles.levels} data-cushion>
            <SegmentedControl<Level>
              aria-label="Bot level"
              options={[
                { value: 'easy', label: 'Easy' },
                { value: 'medium', label: 'Medium' },
                { value: 'hard', label: 'Hard' },
              ]}
              value={level}
              onChange={setLevel}
            />
          </div>
          <div className={styles.botActions} data-cushion>
            <LinkButton href={botHref(level, sabotage, rules)} size="lg" icon={<IconPlay size={20} />}>
              Play the bot
            </LinkButton>
            <LinkButton href={practiceHref(rules)} size="lg" variant="secondary">
              Practice alone
            </LinkButton>
          </div>
        </div>
      </HeroTable>

      <Panel tone="red" padding="lg" className={styles.friend} aria-labelledby="friend-title">
        <h2 id="friend-title" className={styles.friendTitle}>
          Play a friend
        </h2>
        <p className={styles.friendText}>Open a table and send them the link.</p>
        <Button size="lg" onClick={startOnline} loading={creating} fullWidth>
          Open a table
        </Button>
        <form className={styles.join} onSubmit={join} noValidate>
          <TextField
            label="Or join theirs"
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
            className={styles.joinField}
          />
          <Button type="submit" variant="secondary" loading={joining} className={styles.joinBtn}>
            Join
          </Button>
        </form>
      </Panel>

      <div className={styles.sabotage}>
        <SabotageSwitch />
        <LinkButton href="/shop" variant="secondary" icon={<IconShop size={18} />}>
          Fill your pockets
        </LinkButton>
      </div>
    </div>
  );
}

/* ---------------- Progress ---------------- */

function Progress() {
  const profile = useProfile((s) => s.profile);
  const error = useProfile((s) => s.error);
  const refresh = useProfile((s) => s.refresh);

  if (profile) return <LevelMeter xp={profile.xp} className={styles.progress} />;
  if (error)
    return (
      <div className={site.errorLine}>
        <span>Couldn&rsquo;t load your level. {error}</span>
        <Button size="sm" variant="ghost" icon={<IconRefresh size={16} />} onClick={() => void refresh()}>
          Retry
        </Button>
      </div>
    );
  return <div className={styles.progress} aria-busy="true" />;
}

/* ---------------- Invites ---------------- */

function Invites() {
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
    <section aria-label="Invites" className={styles.invites}>
      {pending.map((inv) => (
        <Panel key={inv.id} as="div" padding="none" className={styles.invite}>
          <Avatar avatar={inv.from.avatar} name={inv.from.username} size={64} decorative />
          <div className={styles.inviteMain}>
            <p className={styles.inviteTitle}>{displayName(inv.from)} wants to play {gameName(inv.rules)}</p>
            <p className={site.rowMeta}>{relativeTime(inv.created_at)}</p>
          </div>
          <div className={site.rowActions}>
            <Button onClick={() => accept(inv)} loading={busy === inv.id} disabled={busy !== null && busy !== inv.id}>
              Accept
            </Button>
            <Button variant="ghost" onClick={() => decline(inv)} disabled={busy !== null}>
              Decline
            </Button>
          </div>
        </Panel>
      ))}
    </section>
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
          <LinkButton href="/friends" size="sm" variant="secondary" icon={<IconUserPlus size={16} />}>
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
        <ul className={styles.crowd}>
          {friends.slice(0, 12).map((f) => (
            <li key={f.user.id} className={styles.mate} data-off={!f.online || undefined}>
              <Avatar avatar={f.user.avatar} name={f.user.username} size={84} online={f.online} decorative />
              <span className={styles.mateName}>{displayName(f.user)}</span>
              {f.online ? (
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
              ) : (
                <span className={styles.mateOff}>Offline</span>
              )}
            </li>
          ))}
        </ul>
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
              <Avatar avatar={m.opponent?.avatar} name={m.opponent?.username ?? '?'} size={44} decorative />
              <div className={site.rowMain}>
                <span className={site.rowTitle}>{m.opponent ? `vs ${displayName(m.opponent)}` : 'Nobody joined'}</span>
                <span className={site.rowMeta}>{relativeTime(m.ended_at ?? m.created_at)}, {gameName(m.rules)}</span>
              </div>
              {resultBadge(m)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
