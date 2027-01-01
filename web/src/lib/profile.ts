'use client';

// The player's progress: chips, XP, inventory, loadout. Signed-in players live on the
// server; guests get the same thing in localStorage. The two are never merged.

import { create } from 'zustand';
import { api, ApiError } from './api';
import {
  COSMETICS,
  ITEMS,
  LOADOUT_SLOTS,
  MAX_OWNED,
  STARTING_CHIPS,
  cosmeticById,
  levelForXp,
  levelUpChips,
  ownsCosmetic,
} from './economy';
import type { CatalogItem, CosmeticKind, Profile, RewardGrant, Rewards, SabotageId } from './economy';
import { accountUnreachable, useSession } from './session';
import type { Avatar, Cloth, Cue, Hat } from './types';

export type BuyKind = 'item' | CosmeticKind;

interface ProfileState {
  /** null until loaded. */
  profile: Profile | null;
  guest: boolean;
  /** Why the last load failed. Cleared by the next one that works. */
  error: string | null;
  /** Loads from the server when signed in, else from localStorage. Safe to call again. */
  refresh: () => Promise<void>;
  /** Accepts a profile pushed by the server. */
  setProfile: (p: Profile) => void;
  /** Rejects with a readable error (not enough chips, level too low, ...). */
  buy: (kind: BuyKind, id: string, qty?: number) => Promise<void>;
  setLoadout: (loadout: SabotageId[]) => Promise<void>;
  /** Spends one consumable in a solo game. Free items must not be passed. */
  consume: (item: SabotageId) => Promise<void>;
  /** Claims a finished solo rack. null when nothing was paid (daily cap, offline). */
  claimSolo: (rack: { level: 'easy' | 'medium' | 'hard'; game: unknown; rewards: Rewards }) => Promise<RewardGrant | null>;
}

/* ---------------- Rules shared by both sources ---------------- */

const consumable = (id: unknown): CatalogItem | undefined => ITEMS.find((i) => i.id === id && !i.free);

/** Drops unknown, free, repeated and surplus entries. */
function cleanLoadout(list: unknown): SabotageId[] {
  if (!Array.isArray(list)) return [];
  const ids = list.filter((id): id is SabotageId => !!consumable(id));
  return [...new Set(ids)].slice(0, LOADOUT_SLOTS);
}

const outOf = (id: SabotageId) => new Error(`You're out of ${(consumable(id)?.name ?? 'that item').toLowerCase()}.`);

/* ---------------- Guest storage ---------------- */

const GUEST_KEY = 'chalkhouse-guest';
const DAY = 24 * 60 * 60 * 1000;
const SOLO_PER_DAY = 10;
const SOLO_GAP = 60 * 1000;

type GuestSave = Profile & {
  /** When recent solo racks were paid (ms). */
  claims: number[];
  avatar: Avatar;
};

const DEFAULT_GUEST_AVATAR: Avatar = { color: '#C9A04E', hat: 'none', cue: 'walnut', cloth: 'blue' };

const whole = (v: unknown, max = 1e9): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function cleanAvatar(raw: unknown, profile: Pick<Profile, 'cosmetics'>): Avatar {
  const a = record(raw);
  const pick = <T extends string>(kind: CosmeticKind, fallback: T): T =>
    typeof a[kind] === 'string' && ownsCosmetic(profile, kind, a[kind]) ? (a[kind] as T) : fallback;
  const dye = (key: string): string => {
    const v = a[key];
    return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '';
  };
  return {
    color: typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : DEFAULT_GUEST_AVATAR.color,
    hat: pick<Hat>('hat', 'none'),
    cue: pick<Cue>('cue', 'walnut'),
    cloth: pick<Cloth>('cloth', 'blue'),
    character: pick('character', ''),
    top: pick('top', ''),
    bottom: pick('bottom', ''),
    shoes: pick('shoes', ''),
    glasses: pick('glasses', 'none'),
    top_color: dye('top_color'),
    bottom_color: dye('bottom_color'),
    shoes_color: dye('shoes_color'),
    hat_color: dye('hat_color'),
  };
}

/** Builds a valid save from anything: missing, corrupt, hand-edited or from an older version. */
function cleanGuest(raw: unknown): GuestSave {
  const r = record(raw);
  const known = typeof r.chips === 'number' && Number.isFinite(r.chips);
  const xp = whole(r.xp);
  const inventory: Profile['inventory'] = {};
  for (const [id, n] of Object.entries(record(r.inventory))) {
    const owned = whole(n, MAX_OWNED);
    if (consumable(id) && owned > 0) inventory[id as SabotageId] = owned;
  }
  const cosmetics = (Object.keys(COSMETICS) as CosmeticKind[]).flatMap((kind) =>
    COSMETICS[kind].filter((c) => c.price > 0).map((c) => `${kind}:${c.id}`),
  );
  const saved: unknown[] = Array.isArray(r.cosmetics) ? r.cosmetics : [];
  // Shoes used to be part of the bottoms: who has those keeps both.
  const look = record(r.avatar);
  const old = r.avatar !== undefined && look.shoes === undefined;
  const bought = cosmetics.filter((c) => saved.includes(c) || (old && c.startsWith('shoes:') && saved.includes(c.replace('shoes:', 'bottom:'))));
  const now = Date.now();
  return {
    chips: known ? whole(r.chips) : STARTING_CHIPS,
    xp,
    level: levelForXp(xp),
    inventory,
    loadout: cleanLoadout(r.loadout),
    cosmetics: bought,
    // A claim "in the future" means the clock was moved; it would block rewards for good.
    claims: Array.isArray(r.claims)
      ? r.claims.filter((t): t is number => typeof t === 'number' && t <= now && now - t < DAY)
      : [],
    avatar: cleanAvatar(old ? { ...look, shoes: look.bottom } : look, { cosmetics: bought }),
  };
}

// Only used when the browser refuses localStorage (private mode, blocked, full).
let memory: string | null = null;

function readGuest(): GuestSave {
  let text = memory;
  if (typeof window !== 'undefined' && memory === null) {
    try {
      text = window.localStorage.getItem(GUEST_KEY);
    } catch {
      text = null;
    }
  }
  try {
    return cleanGuest(text ? JSON.parse(text) : null);
  } catch {
    return cleanGuest(null);
  }
}

function writeGuest(save: GuestSave) {
  const text = JSON.stringify(save);
  try {
    window.localStorage.setItem(GUEST_KEY, text);
    memory = null;
  } catch {
    memory = text;
  }
  useGuestAvatar.setState({ avatar: save.avatar });
}

const toProfile = ({ chips, xp, level, inventory, loadout, cosmetics }: GuestSave): Profile => ({
  chips,
  xp,
  level,
  inventory,
  loadout,
  cosmetics,
});

/** The guest's look, for components. `guestAvatar` is the same thing outside React. */
export const useGuestAvatar = create<{ avatar: Avatar }>(() => ({ avatar: DEFAULT_GUEST_AVATAR }));

export const guestAvatar = {
  get: (): Avatar => readGuest().avatar,
  /** Cosmetics the guest doesn't own fall back to the free ones. */
  set: (avatar: Avatar): void => {
    const save = readGuest();
    writeGuest({ ...save, avatar: cleanAvatar(avatar, save) });
  },
};

function guestBuy(save: GuestSave, kind: BuyKind, id: string, qty: number): GuestSave {
  const item = kind === 'item' ? consumable(id) : cosmeticById(kind, id);
  if (!item || !Number.isInteger(qty) || qty < 1 || (kind !== 'item' && (qty !== 1 || item.price === 0))) {
    throw new Error("That's not for sale.");
  }
  if (save.level < item.level) throw new Error(`${item.name} unlocks at level ${item.level}.`);
  const cost = item.price * qty;
  if (kind !== 'item') {
    if (ownsCosmetic(save, kind, id)) throw new Error('You already own that.');
  } else if ((save.inventory[id as SabotageId] ?? 0) + qty > MAX_OWNED) {
    throw new Error(`You can hold ${MAX_OWNED} of each item.`);
  }
  if (save.chips < cost) throw new Error(`You need ${cost - save.chips} more chips.`);
  const chips = save.chips - cost;
  if (kind !== 'item') return { ...save, chips, cosmetics: [...save.cosmetics, `${kind}:${id}`] };
  const sid = id as SabotageId;
  return { ...save, chips, inventory: { ...save.inventory, [sid]: (save.inventory[sid] ?? 0) + qty } };
}

function guestClaim(save: GuestSave, rewards: Rewards): { save: GuestSave; grant: RewardGrant } | null {
  const now = Date.now();
  const last = Math.max(0, ...save.claims);
  if (save.claims.length >= SOLO_PER_DAY || now - last < SOLO_GAP) return null;
  const xp = save.xp + whole(rewards.xp);
  const level = levelForXp(xp);
  let levelChips = 0;
  for (let l = save.level + 1; l <= level; l++) levelChips += levelUpChips(l);
  const next: GuestSave = {
    ...save,
    xp,
    level,
    chips: save.chips + whole(rewards.chips) + levelChips,
    claims: [...save.claims, now],
  };
  return {
    save: next,
    grant: { ...rewards, levels_gained: level - save.level, level_chips: levelChips, profile: toProfile(next) },
  };
}

/* ---------------- Store ---------------- */

/** Changes when the player signs in or out, so late answers for the previous one are dropped. */
let epoch = 0;
/** The last profile from the server, before the spends it hasn't confirmed yet. */
let confirmed: Profile | null = null;
let spending: SabotageId[] = [];
/** Requests run one at a time, so an older answer can't overwrite a newer one. */
let queue: Promise<unknown> = Promise.resolve();
let loading: { epoch: number; promise: Promise<void> } | null = null;

const signedIn = () => !!useSession.getState().user;

function afterSpends(p: Profile): Profile {
  if (!spending.length) return p;
  const inventory = { ...p.inventory };
  for (const id of spending) inventory[id] = Math.max(0, (inventory[id] ?? 0) - 1);
  return { ...p, inventory };
}

function show(p: Profile) {
  confirmed = p;
  useProfile.setState({ profile: afterSpends(p), error: null });
}

class PlayerChanged extends Error {}

function send<T>(run: () => Promise<T>): Promise<T> {
  const mine = epoch;
  const check = () => {
    if (mine !== epoch) throw new PlayerChanged('You signed in or out before that finished.');
  };
  const task = queue.then(async () => {
    check();
    const result = await run();
    check();
    return result;
  });
  queue = task.catch(() => undefined);
  return task;
}

function saveGuest(save: GuestSave) {
  writeGuest(save);
  useProfile.setState({ profile: toProfile(save), error: null });
}

/** Resolves once we know who is playing: the session answers a moment after the page loads. */
function sessionReady(): Promise<void> {
  if (!useSession.getState().loading) return Promise.resolve();
  return new Promise((resolve) => {
    const off = useSession.subscribe((s) => {
      if (s.loading) return;
      off();
      resolve();
    });
  });
}

const UNREACHABLE = "Can't reach your account right now. Try again in a minute.";

/** Like sessionReady, but refuses to treat a signed-in player as a guest during an outage. */
async function playerKnown(): Promise<void> {
  await sessionReady();
  if (accountUnreachable()) throw new Error(UNREACHABLE);
}

/** An item bought for the first time goes straight into an empty slot. */
const withNewItem = (p: Pick<Profile, 'loadout'>, id: SabotageId): SabotageId[] | null =>
  p.loadout.length < LOADOUT_SLOTS && !p.loadout.includes(id) ? [...p.loadout, id] : null;

export const useProfile = create<ProfileState>((set, get) => ({
  profile: null,
  guest: true,
  error: null,

  refresh: () => {
    if (loading?.epoch === epoch) return loading.promise;
    const mine = epoch;
    const promise = sessionReady()
      .then(async () => {
        if (mine !== epoch) return;
        if (accountUnreachable()) {
          await useSession.getState().refresh();
          // Back online: the session listener below has started a fresh load.
          if (mine !== epoch) return;
          if (accountUnreachable()) {
            set({ profile: null, guest: false });
            throw new Error(UNREACHABLE);
          }
        }
        if (!signedIn()) {
          const save = readGuest();
          useGuestAvatar.setState({ avatar: save.avatar });
          set({ profile: toProfile(save), guest: true, error: null });
          return;
        }
        set({ guest: false });
        show(await send(api.profile.get));
      })
      .catch((err: unknown) => {
        if (!(err instanceof PlayerChanged)) set({ error: err instanceof Error ? err.message : 'Something went wrong. Try again.' });
      })
      .finally(() => {
        if (loading?.promise === promise) loading = null;
      });
    loading = { epoch: mine, promise };
    return promise;
  },

  setProfile: (p) => {
    if (signedIn()) show(p);
  },

  buy: async (kind, id, qty = 1) => {
    await playerKnown();
    if (!signedIn()) {
      let save = guestBuy(readGuest(), kind, id, qty);
      const loadout = kind === 'item' ? withNewItem(save, id as SabotageId) : null;
      if (loadout) save = { ...save, loadout };
      saveGuest(save);
      return;
    }
    const bought = await send(() => api.shop.buy(kind, id, qty));
    show(bought);
    const loadout = kind === 'item' ? withNewItem(bought, id as SabotageId) : null;
    // The purchase went through; a failed slot change is not worth an error.
    if (loadout) await get().setLoadout(loadout).catch(() => undefined);
  },

  setLoadout: async (list) => {
    await playerKnown();
    const loadout = cleanLoadout(list);
    if (!signedIn()) {
      saveGuest({ ...readGuest(), loadout });
      return;
    }
    show(await send(() => api.profile.loadout(loadout)));
  },

  consume: async (item) => {
    await playerKnown();
    if (!consumable(item)) return;
    if (!signedIn()) {
      const save = readGuest();
      const owned = save.inventory[item] ?? 0;
      if (owned < 1) throw outOf(item);
      const inventory = { ...save.inventory };
      if (owned > 1) inventory[item] = owned - 1;
      else delete inventory[item];
      saveGuest({ ...save, inventory });
      return;
    }
    if (!get().profile) await get().refresh();
    if ((get().profile?.inventory[item] ?? 0) < 1) throw outOf(item);
    const mine = epoch;
    spending.push(item);
    if (confirmed) set({ profile: afterSpends(confirmed) });
    const settle = (p: Profile | null) => {
      if (mine !== epoch) return;
      const at = spending.indexOf(item);
      if (at >= 0) spending.splice(at, 1);
      if (p) show(p);
      else if (confirmed) set({ profile: afterSpends(confirmed) });
    };
    try {
      settle(await send(() => api.profile.consume(item)));
    } catch (err) {
      settle(null);
      throw err;
    }
  },

  claimSolo: async ({ level, game, rewards }) => {
    await sessionReady();
    if (accountUnreachable()) return null;
    if (!signedIn()) {
      const paid = guestClaim(readGuest(), rewards);
      if (!paid) return null;
      saveGuest(paid.save);
      return paid.grant;
    }
    try {
      const grant = await send(() => api.rewards.solo(level, game));
      show(grant.profile);
      return grant;
    } catch (err) {
      if (!(err instanceof ApiError) && !(err instanceof PlayerChanged)) console.error(err);
      return null;
    }
  },
}));

/* ---------------- Follow the session and other tabs ---------------- */

if (typeof window !== 'undefined') {
  let who: string | null = useSession.getState().user?.id ?? null;
  useSession.subscribe((s) => {
    const next = s.user?.id ?? null;
    if (s.loading || next === who) return;
    who = next;
    epoch++;
    confirmed = null;
    spending = [];
    queue = Promise.resolve();
    useProfile.setState({ profile: null, guest: next === null, error: null });
    void useProfile.getState().refresh();
  });
  window.addEventListener('storage', (e) => {
    if ((e.key === GUEST_KEY || e.key === null) && !signedIn()) void useProfile.getState().refresh();
  });
}
