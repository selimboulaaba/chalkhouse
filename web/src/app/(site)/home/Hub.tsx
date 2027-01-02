'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar, Badge, Button, IconRefresh, Panel, PanelHeader, SegmentedControl, useToast } from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { gameName } from '@/lib/games';
import { useProfile } from '@/lib/profile';
import { displayName } from '@/lib/session';
import { SNOOKER_TABLE } from '@/game/core/rooms';
import type { Invite, MatchSummary, RoomSummary, User } from '@/lib/types';
import { RequireAuth } from '../../_components/RequireAuth';
import { relativeTime, useFriends, useHistory, useInvites, useRooms } from '../../_components/data';
import { LevelMeter } from '../../_components/Wallet';
import { InstallCard } from '../../_components/InstallCard';
import { BotPanel } from './BotPanel';
import { PeoplePanel, ROOM_NAME_ID } from './PeoplePanel';
import site from '../../_components/site.module.css';
import styles from './hub.module.css';

export function Hub() {
  return <RequireAuth>{(user) => <HubContent user={user} />}</RequireAuth>;
}

type Who = 'bot' | 'people';

/** Who to play first, and below it what is going on: rooms to walk into and how the last games went. */
function HubContent({ user }: { user: User }) {
  const friends = useFriends();
  const [who, setWho] = useState<Who>('bot');
  const [open, setOpen] = useState(false);
  const online = friends.data?.friends.filter((f) => f.online).length ?? 0;

  const openPublicRoom = () => {
    setOpen(true);
    setWho('people');
    // Once the panel is on the page again: a phone shows one of the two.
    requestAnimationFrame(() => {
      const field = document.getElementById(ROOM_NAME_ID);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
    });
  };

  return (
    <main className={site.main}>
      <div className={styles.head}>
        <h1 className={site.pageTitle}>You&rsquo;re up, {displayName(user)}</h1>
        <Progress />
      </div>
      <Invites />
      <SegmentedControl<Who>
        aria-label="Who to play"
        fullWidth
        className={styles.who}
        options={[
          { value: 'bot', label: 'House bot' },
          { value: 'people', label: online ? `People, ${online} online` : 'People' },
        ]}
        value={who}
        onChange={setWho}
      />
      <div className={styles.board} data-who={who}>
        <BotPanel className={styles.bot} />
        <PeoplePanel className={styles.people} friends={friends} open={open} setOpen={setOpen} />
      </div>
      <div className={styles.lower}>
        <RoomsPanel onOpen={openPublicRoom} />
        <HistoryPanel />
      </div>
      <InstallCard dismissable className={styles.install} />
    </main>
  );
}

/* ---------------- Public rooms ---------------- */

const tableText = (t: RoomSummary['tables'][number], i: number): string => {
  if (t.stage === 'free') return i === SNOOKER_TABLE ? 'snooker free' : 'pool free';
  const game = gameName(t.rules);
  const places = t.mode === 'alone' ? 1 : t.mode === 'singles' ? 2 : 4;
  return t.stage === 'waiting' && t.players < places ? `${game} needs ${places - t.players}` : game;
};

/** "Snooker free, 8-ball, 9-ball needs 1": what is on at the three tables. */
const roomText = (r: RoomSummary): string => {
  const parts = r.tables.map(tableText);
  const pools = parts.filter((p) => p === 'pool free').length;
  const said = pools > 1 ? [...parts.filter((p) => p !== 'pool free'), 'both pool tables free'] : parts;
  return said.join(', ').replace(/^./, (c) => c.toUpperCase());
};

/** Rooms listed before "Show all". */
const ROOMS_SHOWN = 4;

function RoomsPanel({ onOpen }: { onOpen: () => void }) {
  const router = useRouter();
  const { data, error, reload } = useRooms();
  const [all, setAll] = useState(false);
  const rooms = data ?? [];
  return (
    <Panel className={styles.rooms} aria-labelledby="rooms-title">
      <PanelHeader id="rooms-title" title="Public rooms" subtitle="Walk in, watch, or take a table." />
      {!data && !error ? (
        <div aria-busy="true">
          <div className={site.skeleton} />
        </div>
      ) : error && !data ? (
        <div className={site.errorLine}>
          <span>{error}</span>
          <Button size="sm" variant="ghost" icon={<IconRefresh size={16} />} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      ) : rooms.length === 0 ? (
        <p className={site.empty}>None open right now. Open one, and anybody here can come and play you.</p>
      ) : (
        <ul className={site.list}>
          {(all ? rooms : rooms.slice(0, ROOMS_SHOWN)).map((r) => (
            <li key={r.room_id} className={`${site.row} ${styles.room}`}>
              <Avatar avatar={r.host?.avatar} name={r.host?.username ?? r.name} size={44} decorative />
              <div className={site.rowMain}>
                <span className={site.rowTitle}>{r.name}</span>
                <span className={site.rowMeta}>{roomText(r)}</span>
              </div>
              <span className={styles.roomCount}>
                {r.people} of {r.max}
              </span>
              <Button size="sm" variant="secondary" disabled={r.people >= r.max} aria-label={`Enter ${r.name}`} onClick={() => router.push(`/play/online/${r.room_id}`)}>
                {r.people >= r.max ? 'Full' : 'Enter'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.roomActions}>
        <Button size="sm" variant="secondary" onClick={onOpen}>
          Open a public room
        </Button>
        {!all && rooms.length > ROOMS_SHOWN ? (
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            Show all {rooms.length}
          </Button>
        ) : null}
      </div>
    </Panel>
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
      const { room_id } = await api.invites.accept(inv.id);
      toast.dismiss(`invite-${inv.id}`);
      router.push(`/play/online/${room_id}`);
    } catch (err) {
      toast.error("Couldn't enter that room", errorMessage(err));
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
        <Panel key={inv.id} as="div" tone="feature" padding="none" className={styles.invite}>
          <Avatar avatar={inv.from.avatar} name={inv.from.username} size={64} decorative />
          <div className={styles.inviteMain}>
            <p className={styles.inviteTitle}>{displayName(inv.from)} invited you to {inv.room}</p>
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

/* ---------------- History ---------------- */

function resultBadge(m: MatchSummary) {
  if (m.result === 'win') return <Badge tone="online">Won</Badge>;
  if (m.result === 'loss') return <Badge tone="danger">Lost</Badge>;
  return <Badge tone="chalk">Unfinished</Badge>;
}

function HistoryPanel() {
  const { data, error, loading, reload } = useHistory();
  const matches = (data ?? []).slice(0, 4);
  const finished = matches.filter((m) => m.result === 'win' || m.result === 'loss');
  const won = finished.filter((m) => m.result === 'win').length;

  return (
    <Panel aria-labelledby="history-title">
      <PanelHeader id="history-title" title="Recent games" subtitle={finished.length > 1 ? `Won ${won} of the last ${finished.length}.` : undefined} />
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
              <Avatar avatar={m.opponents[0]?.avatar} name={m.opponents[0]?.username ?? '?'} size={44} decorative />
              <div className={site.rowMain}>
                <span className={site.rowTitle}>{m.opponents.length ? `vs ${m.opponents.map(displayName).join(' & ')}` : 'Nobody joined'}</span>
                <span className={site.rowMeta}>{relativeTime(m.ended_at ?? m.created_at)}, {gameName(m.rules)}{m.partner ? `, with ${displayName(m.partner)}` : ''}</span>
              </div>
              {resultBadge(m)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
