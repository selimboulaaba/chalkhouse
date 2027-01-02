// Typed REST client for the Chalkhouse server (PLAN.md §6).
// Base is '' because next.config.ts rewrites /api/* to the Rust server.

import type { CosmeticKind, Profile, RewardGrant, SabotageId } from './economy';
import type {
  Avatar,
  CreateRoomResponse,
  FriendsResponse,
  Invite,
  MatchSummary,
  PublicUser,
  RoomSummary,
  User,
  VerifyResponse,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
  get isUnauthorized() {
    return this.status === 401;
  }
  /** Network failure or server down (no HTTP response). */
  get isNetwork() {
    return this.status === 0;
  }
}

const BASE = '';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }

  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : defaultMessage(res.status);
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

function defaultMessage(status: number): string {
  if (status === 401) return 'Sign in to continue.';
  if (status === 403) return "You don't have access to that.";
  if (status === 404) return "That doesn't exist anymore.";
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  if (status >= 500) return 'The server hit a problem. Try again in a moment.';
  return 'Something went wrong. Try again.';
}

/** Turn any thrown value into a sentence to show in the UI. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Try again.';
}

const enc = encodeURIComponent;

export const api = {
  auth: {
    requestCode: (email: string) => request<void>('POST', '/api/auth/request-code', { email }),
    verify: (email: string, code: string) => request<VerifyResponse>('POST', '/api/auth/verify', { email, code }),
    logout: () => request<void>('POST', '/api/auth/logout'),
  },
  me: {
    get: () => request<User>('GET', '/api/me'),
    update: (patch: { username?: string; avatar?: Avatar }) => request<User>('PATCH', '/api/me', patch),
  },
  friends: {
    list: () => request<FriendsResponse>('GET', '/api/friends'),
    request: (username: string) => request<void>('POST', '/api/friends/request', { username }),
    accept: (userId: string) => request<void>('POST', `/api/friends/${enc(userId)}/accept`),
    decline: (userId: string) => request<void>('POST', `/api/friends/${enc(userId)}/decline`),
    remove: (userId: string) => request<void>('DELETE', `/api/friends/${enc(userId)}`),
  },
  users: {
    search: (q: string) => request<PublicUser[] | { users: PublicUser[] }>('GET', `/api/users/search?q=${enc(q)}`).then(
      (r) => (Array.isArray(r) ? r : r?.users ?? []),
    ),
  },
  rooms: {
    /** Three tables. Private unless `public`; without a name it is called after you. */
    create: (opts: { name?: string; public?: boolean } = {}) => request<CreateRoomResponse>('POST', '/api/rooms', opts),
    join: (code: string) => request<{ room_id: string }>('POST', `/api/rooms/join/${enc(code)}`),
    /** The public ones. */
    list: () => request<{ rooms: RoomSummary[] }>('GET', '/api/rooms').then((r) => r?.rooms ?? []),
  },
  matches: {
    history: () =>
      request<MatchSummary[] | { matches: MatchSummary[] }>('GET', '/api/matches/history').then((r) =>
        Array.isArray(r) ? r : r?.matches ?? [],
      ),
  },
  profile: {
    get: () => request<Profile>('GET', '/api/profile'),
    loadout: (loadout: SabotageId[]) => request<Profile>('POST', '/api/profile/loadout', { loadout }),
    consume: (item: SabotageId) => request<Profile>('POST', '/api/profile/consume', { item }),
  },
  shop: {
    buy: (kind: 'item' | CosmeticKind, id: string, qty = 1) => request<Profile>('POST', '/api/shop/buy', { kind, id, qty }),
  },
  voice: {
    /** Servers for a voice connection. `relay`: one that works where direct connections don't is included. */
    ice: (roomId: string) => request<{ iceServers: RTCIceServer[]; relay: boolean }>('POST', '/api/voice/ice', { room_id: roomId }),
  },
  rewards: {
    solo: (level: 'easy' | 'medium' | 'hard', game: unknown) => request<RewardGrant>('POST', '/api/rewards/solo', { level, game }),
  },
  invites: {
    list: () =>
      request<Invite[] | { invites: Invite[] }>('GET', '/api/invites').then((r) => (Array.isArray(r) ? r : r?.invites ?? [])),
    send: (friendId: string, roomId: string) =>
      request<{ invite: Invite; delivered: boolean }>('POST', '/api/invites', { friend_id: friendId, room_id: roomId }),
    accept: (inviteId: string) =>
      request<{ room_id: string }>('POST', `/api/invites/${enc(inviteId)}/accept`),
    decline: (inviteId: string) => request<void>('POST', `/api/invites/${enc(inviteId)}/decline`),
  },
} as const;

export type Api = typeof api;
