// Shared types for the Chalkhouse web client. Mirrors PLAN.md §6.

import type { Rules } from './games';
import type { Profile, RewardGrant, SabotageId } from './economy';

export type Hat = 'none' | 'cap' | 'fedora' | 'beanie' | 'crown' | 'party' | 'cowboy' | 'propeller' | 'tophat' | 'viking' | 'halo';
export type Cue = 'walnut' | 'ebony' | 'maple' | 'bamboo' | 'cherry' | 'carbon' | 'ice' | 'neon' | 'gold';
export type Cloth = 'blue' | 'green' | 'burgundy' | 'charcoal' | 'purple' | 'gold';

/** Shown to the other player, for looks only. `Emote` in server/src/ws/protocol.rs has the same names. */
export type EmoteName = 'finger' | 'clap' | 'beckon' | 'thumbs_up' | 'facepalm' | 'throat' | 'cigarette' | 'cigarette_out' | 'puff' | 'drink';

export interface Avatar {
  /** Hex color, e.g. "#C9A04E": the player's ball, and the parts of clothes that have no color of their own. */
  color: string;
  hat: Hat;
  cue: Cue;
  /** Table cloth you see at your own table. Missing on old accounts: blue. */
  cloth?: Cloth;
  /** 3D character model id (lib/characters.ts). Missing or empty: a free one. */
  character?: string;
  /** Clothes, named after the character they come from. Missing or empty: the character's own. */
  top?: string;
  bottom?: string;
  shoes?: string;
  glasses?: string;
  /** What each piece is dyed, as a hex color. Missing or empty: the color it comes in (lib/dyes.ts). */
  top_color?: string;
  bottom_color?: string;
  shoes_color?: string;
  hat_color?: string;
}

export interface User {
  id: string;
  email: string;
  username: string | null;
  avatar: Avatar;
}

/** Another player as the server shows them (no email). */
export interface PublicUser {
  id: string;
  username: string | null;
  avatar: Avatar;
}

export interface Friend {
  user: PublicUser;
  online: boolean;
}

export interface FriendRequest {
  user: PublicUser;
  created_at?: string;
}

export interface FriendsResponse {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface Invite {
  id: string;
  from: PublicUser;
  match_id: string;
  /** Match code, for display. */
  code?: string;
  /** Missing on older servers: 8-ball. */
  rules?: Rules;
  status?: InviteStatus;
  created_at: string;
}

export type MatchStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

export interface MatchSummary {
  match_id: string;
  code: string;
  rules?: Rules;
  /** The other player, when there was one. */
  opponent: PublicUser | null;
  result: 'win' | 'loss';
  created_at: string;
  ended_at: string | null;
}

export interface VerifyResponse {
  user: User;
  needs_username: boolean;
}

export interface CreateMatchResponse {
  match_id: string;
  code: string;
}

export interface JoinMatchResponse {
  match_id: string;
}

export interface ApiErrorBody {
  error: string;
}

// ---------- Game payloads (pool-core JSON) ----------

export interface Shot {
  angle: number;
  /** 0..1 */
  power: number;
  /** -1..1 */
  spin_x: number;
  /** -1..1 */
  spin_y: number;
}

/** A thrown object hitting a rolling ball. */
export interface Knock {
  /** Simulation step (1/1200 s) since the strike. */
  step: number;
  ball: number;
  /** Change in velocity, m/s. */
  dv: { x: number; z: number };
}

/** pool-core `Game` serialized as JSON. Owned and refined by the game module. */
export type GameStateJson = Record<string, unknown>;
/** pool-core `ShotOutcome` serialized as JSON. */
export type ShotOutcomeJson = Record<string, unknown>;

export interface RoomPlayer {
  user: PublicUser;
  seat: 0 | 1;
  connected?: boolean;
}

export type AvatarAnim = 'idle' | 'walk' | 'jog' | 'crouch' | 'aim' | 'shoot' | (string & {});

// ---------- WebSocket messages ----------

/** Something happened to a thing in the room. Mirrors server/src/ws/props.rs. */
export type PropEvent = {
  /** The sender's clock (seconds). */
  t: number;
  id: string;
  /** Counts how often it changed hands. */
  rev: number;
  /** The first four are arm moves of whoever touches it; the rest say where it is. */
  st: 'grab' | 'wind' | 'slack' | 'throw' | 'held' | 'move' | 'rest' | 'mount' | 'home' | 'gone';
  p?: [number, number, number];
  q?: [number, number, number, number];
  /** What it just hit. */
  on?: string;
  /** How fast it hit (m/s), how far the arm already is, or how long it's gone (seconds). */
  v?: number;
};

/** WebRTC setup between two browsers. The server passes it on without looking. */
export type VoiceSignal =
  | { sdp: { type: 'offer' | 'answer'; sdp: string } }
  | { ice: RTCIceCandidateInit }
  /** The side that can't make offers asks for a new attempt. */
  | { restart: true };

export type ClientMessage =
  | { t: 'join_room'; match_id: string }
  | { t: 'leave_room' }
  | { t: 'avatar'; x: number; z: number; yaw: number; anim: AvatarAnim; item?: SabotageId }
  | { t: 'aim'; angle: number; power: number; spin_x: number; spin_y: number }
  | { t: 'shoot'; shot: Shot }
  | { t: 'place_cue'; x: number; z: number }
  | { t: 'use_item'; item: SabotageId; x: number; z: number }
  | { t: 'knock'; seq: number; knock: Knock; prop: string }
  | { t: 'props'; ev: PropEvent[] }
  | { t: 'jukebox'; on: boolean }
  | { t: 'chalk' }
  | { t: 'emote'; name: EmoteName }
  | { t: 'chat'; text: string }
  | { t: 'voice_state'; on: boolean; id: string; muted?: boolean; claim?: boolean }
  | { t: 'voice_signal'; from: string; to: string; data: VoiceSignal }
  | { t: 'ping' };

export type ServerMessage =
  | { t: 'presence'; user_id: string; online: boolean }
  | { t: 'invite'; invite: Invite }
  | { t: 'friend_request'; from: PublicUser }
  | { t: 'friend_accepted'; user: PublicUser }
  | { t: 'rematch_requested'; seat: number }
  | {
      t: 'room_state';
      match_id: string;
      code: string;
      players: RoomPlayer[];
      game: GameStateJson | null;
      rules?: Rules;
      your_seat: 0 | 1 | null;
      status: 'waiting' | 'playing' | 'finished';
      seq: number;
      rematch: [boolean, boolean];
      /** The server relays voice messages. Missing on older ones. */
      voice?: boolean;
    }
  | { t: 'cue_placed'; x: number; z: number }
  | { t: 'avatar'; user_id: string; x: number; z: number; yaw: number; anim: AvatarAnim; item?: SabotageId }
  | { t: 'aim'; user_id?: string; angle: number; power: number; spin_x: number; spin_y: number }
  | { t: 'chalk'; user_id: string }
  | { t: 'emote'; user_id: string; name: EmoteName }
  | { t: 'shot'; shot: Shot; seq: number; shooter: number; state_before: GameStateJson }
  | { t: 'shot_result'; state: GameStateJson; outcome: ShotOutcomeJson; seq: number }
  | { t: 'knocked'; seq: number; seat: number; prop: string; knocks: Knock[]; state: GameStateJson; outcome: ShotOutcomeJson }
  | { t: 'props'; seat: number; sync: boolean; ev: PropEvent[] }
  | { t: 'jukebox'; on: boolean; seed: number; at: number }
  | {
      t: 'item_used';
      seq: number;
      use: { item: SabotageId; seat: number; x: number; z: number; seed: number };
      state_before: GameStateJson;
      state: GameStateJson;
      outcome: { item: SabotageId; seat: number; pos: { x: number; z: number }; blocked: boolean; respotted: number[] };
    }
  | { t: 'profile'; profile: Profile }
  | { t: 'rewards'; grant: RewardGrant }
  | { t: 'game_over'; winner_seat: number; winner_user_id: string }
  | { t: 'chat'; user_id: string; text: string; at?: string }
  | { t: 'voice_state'; seat: number; on: boolean; id: string; muted: boolean }
  | { t: 'voice_signal'; from: string; to: string; data: VoiceSignal }
  | { t: 'error'; msg: string }
  | { t: 'pong' };

export type ServerMessageType = ServerMessage['t'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { t: T }>;
export type ClientMessageType = ClientMessage['t'];
