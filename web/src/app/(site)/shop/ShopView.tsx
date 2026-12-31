'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import {
  Avatar,
  Badge,
  Button,
  ChipIcon,
  ClothArt,
  CueArt,
  IconCheck,
  IconLock,
  IconRefresh,
  ItemIcon,
  Panel,
  Tabs,
  cx,
} from '@/ui';
import { errorMessage } from '@/lib/api';
import {
  COSMETICS,
  ITEMS,
  LOADOUT_SLOTS,
  MAX_OWNED,
  ownsCosmetic,
  type CatalogItem,
  type Cosmetic,
  type CosmeticKind,
  type Profile,
  type SabotageId,
} from '@/lib/economy';
import { useProfile, guestAvatar } from '@/lib/profile';
import { resolveCharacter } from '@/lib/characters';
import { useSession } from '@/lib/session';
import type { Avatar as AvatarData, Cue } from '@/lib/types';
import { LevelMeter, formatChips } from '../../_components/Wallet';
import { CharacterPicker } from '../../_components/CharacterPicker';
import { useWardrobe } from '../../_components/wardrobe';
import site from '../../_components/site.module.css';
import { Pockets } from './Pockets';
import styles from './shop.module.css';

type Tab = 'sabotage' | 'defense' | 'hats' | 'cues' | 'cloths';
const TABS: Tab[] = ['sabotage', 'defense', 'hats', 'cues', 'cloths'];

export function ShopView() {
  const profile = useProfile((s) => s.profile);
  const guest = useProfile((s) => s.guest);
  const error = useProfile((s) => s.error);
  const refresh = useProfile((s) => s.refresh);
  const asked = useSearchParams().get('tab') as Tab | null;
  const tab = asked && TABS.includes(asked) ? asked : 'sabotage';

  return (
    <main className={site.main}>
      <div className={site.pageHead}>
        <div className={styles.intro}>
          <h1 className={site.pageTitle}>Shop</h1>
          <p className={site.pageLede}>
            Finish racks to earn chips. Winning pays more, and so does every sabotage that makes your opponent miss.
          </p>
        </div>
        {profile ? (
          <div className={styles.purse}>
            <p className={styles.chips}>
              <ChipIcon size={40} />
              <span>
                {formatChips(profile.chips)} <span className={styles.chipsUnit}>chips</span>
              </span>
            </p>
            <LevelMeter xp={profile.xp} className={styles.meter} />
          </div>
        ) : null}
      </div>

      {profile ? (
        <>
          {guest ? (
            <p className={styles.guest}>
              You&rsquo;re playing as a guest, so chips, items and levels stay on this device. They don&rsquo;t move to an
              account if you <Link href="/login?next=/shop">sign in</Link>.
            </p>
          ) : null}
          <Pockets profile={profile} />
          <Panel padding="lg" className={styles.shelves} aria-label="For sale">
            <Tabs<Tab>
              aria-label="Shelves"
              value={tab}
              onChange={(t) => window.history.replaceState(null, '', `?tab=${t}`)}
              items={[
                {
                  value: 'sabotage',
                  label: 'Sabotage',
                  content: (
                    <Shelf note="For your opponent’s turn, any time after the break. One per shot, four per rack. Missing the table costs nothing.">
                      <Items group="attack" profile={profile} />
                    </Shelf>
                  ),
                },
                {
                  value: 'defense',
                  label: 'Defense',
                  content: (
                    <Shelf note="Use these on either turn after the break. They don’t count toward your four attacks.">
                      <Items group="defense" profile={profile} />
                    </Shelf>
                  ),
                },
                { value: 'hats', label: 'Hats', content: <><GuestCharacter /><Cosmetics kind="hat" profile={profile} /></> },
                { value: 'cues', label: 'Cues', content: <Cosmetics kind="cue" profile={profile} /> },
                { value: 'cloths', label: 'Cloths', content: <Cosmetics kind="cloth" profile={profile} /> },
              ]}
            />
          </Panel>
        </>
      ) : error ? (
        <Panel className={styles.failed}>
          <p>Couldn&rsquo;t open the shop. {error}</p>
          <Button variant="secondary" icon={<IconRefresh size={18} />} onClick={() => void refresh()}>
            Try again
          </Button>
        </Panel>
      ) : (
        <div aria-busy="true" aria-label="Loading the shop">
          <div className={cx(site.skeleton, styles.skeletonTall)} />
          <div className={cx(site.skeleton, styles.skeletonTall)} />
        </div>
      )}
    </main>
  );
}

/* ---------------- Shelves ---------------- */

function Shelf({ note, rack, children }: { note: string; rack?: boolean; children: ReactNode }) {
  return (
    <>
      <p className={styles.note}>{note}</p>
      <ul className={cx(styles.shelf, rack && styles.rack)}>{children}</ul>
    </>
  );
}

const LASTS: Record<SabotageId, string> = {
  tv: 'Instant',
  chicken: 'Instant',
  spit: '3 shots',
  gum: '3 shots',
  beer: '3 shots',
  soap: '3 shots',
  magnet: '2 shots',
  smoke: 'Their next shot',
  airhorn: 'Their next shot',
  flash: 'Their next shot',
  blackout: 'Their next shot',
  butter: 'Their next shot',
  towel: 'Instant',
  bouncer: 'Until the next attack',
};

const times = (n: number) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`);

function Items({ group, profile }: { group: CatalogItem['group']; profile: Profile }) {
  return ITEMS.filter((i) => i.group === group).map((i) => <ItemCell key={i.id} item={i} profile={profile} />);
}

interface CellProps {
  name: string;
  price: number;
  art: ReactNode;
  locked: boolean;
  corner?: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
  status: ReactNode;
  bad?: boolean;
}

function Cell({ name, price, art, locked, corner, children, actions, status, bad }: CellProps) {
  const id = useId();
  return (
    <li className={cx(styles.cell, locked && styles.locked)} aria-labelledby={id}>
      <div className={styles.stage}>
        <div className={styles.art}>{art}</div>
        {corner ? <div className={styles.corner}>{corner}</div> : null}
      </div>
      <div className={styles.info}>
        <div className={styles.nameRow}>
          <h3 className={styles.name} id={id}>
            {name}
          </h3>
          <span className={styles.price}>
            {price === 0 ? (
              'Free'
            ) : (
              <>
                <ChipIcon size={16} />
                {formatChips(price)}
                <span className="sr-only"> chips</span>
              </>
            )}
          </span>
        </div>
        {children}
        <div className={styles.actions}>{actions}</div>
        <p className={cx(styles.status, bad && styles.bad)} role="status">
          {status}
        </p>
      </div>
    </li>
  );
}

type Feedback = { text: string; bad?: boolean } | null;

/** Server errors come without a capital or a full stop. */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');

/** Runs one action at a time and keeps the line shown under the buttons. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const run = async (action: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      setFeedback({ text: await action() });
    } catch (err) {
      setFeedback({ text: sentence(errorMessage(err)), bad: true });
    } finally {
      setBusy(false);
    }
  };
  return { busy, feedback, setFeedback, run };
}

function LockedLine({ level }: { level: number }) {
  return (
    <span className={styles.unlock}>
      <IconLock size={18} />
      Unlocks at level {level}
    </span>
  );
}

function ItemCell({ item, profile }: { item: CatalogItem; profile: Profile }) {
  const buy = useProfile((s) => s.buy);
  const setLoadout = useProfile((s) => s.setLoadout);
  const { busy, feedback, setFeedback, run } = useAction();

  const owned = profile.inventory[item.id] ?? 0;
  const slot = profile.loadout.indexOf(item.id);
  const locked = profile.level < item.level;
  const short = item.price - profile.chips;
  const full = owned >= MAX_OWNED;
  const canBuy = !full && short <= 0;
  const lower = item.name.toLowerCase();

  const onBuy = () =>
    run(async () => {
      await buy('item', item.id);
      const now = useProfile.getState().profile?.loadout ?? [];
      const at = now.indexOf(item.id);
      if (at >= 0 && slot < 0) return `Bought. It’s in pocket ${at + 1}.`;
      return at >= 0 ? 'Bought.' : 'Bought. Your pockets are full, so it stays home for now.';
    });

  const onCarry = () => {
    if (slot < 0 && profile.loadout.length >= LOADOUT_SLOTS) {
      setFeedback({ text: 'Your pockets are full. Take something out first.', bad: true });
      return;
    }
    void run(async () => {
      if (slot >= 0) {
        await setLoadout(profile.loadout.filter((id) => id !== item.id));
        return 'Taken out.';
      }
      await setLoadout([...profile.loadout, item.id]);
      return `In pocket ${profile.loadout.length + 1}.`;
    });
  };

  const idle = item.free || locked ? null : full ? `You have ${MAX_OWNED}, the most you can hold.` : short > 0 ? `${formatChips(short)} chips short.` : null;

  return (
    <Cell
      name={item.name}
      price={item.price}
      art={<ItemIcon id={item.id} size={96} />}
      locked={locked}
      corner={owned > 0 ? <Badge tone="chalk">{owned} owned</Badge> : null}
      bad={feedback?.bad}
      status={feedback?.bad ? feedback.text : [feedback?.text, idle].filter(Boolean).join(' ')}
      actions={
        item.free ? (
          <span className={styles.always}>
            <IconCheck size={18} />
            Always with you
          </span>
        ) : (
          <>
            {locked ? (
              <LockedLine level={item.level} />
            ) : (
              <Button
                size="sm"
                className={styles.buy}
                aria-disabled={!canBuy || busy || undefined}
                aria-busy={busy || undefined}
                aria-label={`Buy ${lower} for ${item.price} chips`}
                onClick={canBuy ? onBuy : undefined}
              >
                Buy
              </Button>
            )}
            {owned > 0 || slot >= 0 ? (
              <Button size="sm" variant="secondary" aria-pressed={slot >= 0} aria-label={`Carry ${lower}`} onClick={onCarry}>
                {slot >= 0 ? `In pocket ${slot + 1}` : 'Carry'}
              </Button>
            ) : null}
          </>
        )
      }
    >
      {/* The duration has its own line below. */}
      <p className={styles.desc}>{item.desc.replace(/ Lasts \d+ shots?\.$/, '')}</p>
      <dl className={styles.facts}>
        <div>
          <dt>Lasts</dt>
          <dd>{LASTS[item.id]}</dd>
        </div>
        <div>
          <dt>Per rack</dt>
          <dd>{times(item.per_rack)}</dd>
        </div>
      </dl>
    </Cell>
  );
}

/* ---------------- Cosmetics ---------------- */

const COSMETIC_COPY: Record<CosmeticKind, { note: string; use: string; used: string }> = {
  hat: { note: 'Looks only. No hat has ever made a shot.', use: 'Wear', used: 'Wearing' },
  cue: { note: 'Looks only. They all hit the same, even the gold one.', use: 'Use', used: 'In use' },
  cloth: { note: 'The color of the cloth when you play. Balls roll the same on all of them.', use: 'Use', used: 'On your table' },
};

/** Guests can't open the settings page, so this is where they pick their character. */
function GuestCharacter() {
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const { avatar } = useWardrobe();
  if (user || loading) return null;
  return (
    <div className={styles.character}>
      <CharacterPicker
        value={resolveCharacter(avatar.character, 'You').id}
        onChange={(character) => guestAvatar.set({ ...guestAvatar.get(), character })}
      />
    </div>
  );
}

function Cosmetics({ kind, profile }: { kind: CosmeticKind; profile: Profile }) {
  const { avatar, equip, name } = useWardrobe();
  return (
    <Shelf note={COSMETIC_COPY[kind].note} rack={kind === 'cue'}>
      {COSMETICS[kind].map((c) => (
        <CosmeticCell key={c.id} kind={kind} cosmetic={c} profile={profile} avatar={avatar} playerName={name} equip={equip} />
      ))}
    </Shelf>
  );
}

function CosmeticCell({
  kind,
  cosmetic: c,
  profile,
  avatar,
  playerName,
  equip,
}: {
  kind: CosmeticKind;
  cosmetic: Cosmetic;
  profile: Profile;
  avatar: AvatarData;
  playerName: string | null;
  equip: (kind: CosmeticKind, id: string) => Promise<void>;
}) {
  const buy = useProfile((s) => s.buy);
  const { busy, feedback, run } = useAction();
  const copy = COSMETIC_COPY[kind];
  const owned = ownsCosmetic(profile, kind, c.id);
  const locked = !owned && profile.level < c.level;
  const short = c.price - profile.chips;
  const wearing = owned && avatar[kind] === c.id;

  const art =
    kind === 'hat' ? (
      <Avatar avatar={{ ...avatar, hat: c.id as AvatarData['hat'] }} name={playerName ?? 'You'} size={104} decorative />
    ) : kind === 'cue' ? (
      <CueArt cue={c.id as Cue} className={styles.cueArt} />
    ) : (
      <ClothArt color={c.color ?? '#1D4E8F'} className={styles.clothArt} />
    );

  const act = () => {
    if (wearing) return;
    if (owned) {
      void run(async () => {
        await equip(kind, c.id);
        return '';
      });
    } else if (short <= 0) {
      void run(async () => {
        await buy(kind, c.id);
        return 'Bought. It’s yours for good.';
      });
    }
  };

  return (
    <Cell
      name={c.name}
      price={c.price}
      art={art}
      locked={locked}
      bad={feedback?.bad}
      corner={owned && c.price > 0 ? <Badge tone="chalk">Owned</Badge> : null}
      status={feedback?.text || (!owned && !locked && short > 0 ? `${formatChips(short)} chips short.` : null)}
      actions={
        locked ? (
          <LockedLine level={c.level} />
        ) : (
          <Button
            size="sm"
            className={styles.buy}
            variant={owned ? 'secondary' : 'primary'}
            icon={wearing ? <IconCheck size={16} /> : undefined}
            aria-pressed={owned ? wearing : undefined}
            aria-disabled={busy || (!owned && short > 0) || undefined}
            aria-busy={busy || undefined}
            aria-label={owned ? `${copy.use} ${c.name.toLowerCase()}` : `Buy ${c.name.toLowerCase()} for ${c.price} chips`}
            onClick={act}
          >
            {!owned ? 'Buy' : wearing ? copy.used : copy.use}
          </Button>
        )
      }
    />
  );
}
