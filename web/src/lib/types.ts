// Shared types for the Chalkhouse web client. Mirrors PLAN.md §6.

import type { Rules } from './games';
import type { Profile, RewardGrant, SabotageId } from './economy';

export type Hat = 'none' | 'cap' | 'fedora' | 'beanie' | 'crown' | 'party' | 'cowboy' | 'propeller' | 'tophat' | 'viking' | 'halo';
export type Cue = 'walnut' | 'ebony' | 'maple' | 'bamboo' | 'cherry' | 'carbon' | 'ice' | 'neon' | 'gold';
export type Cloth = 'blue' | 'green' | 'burgundy' | 'charcoal' | 'purple' | 'gold';

/** Shown to the others, for looks only. `Emote` in server/src/ws/protocol.rs has the same names. */
export type EmoteName = 'finger' | 'clap' | 'beckon' | 'thumbs_up' | 'facepalm' | 'throat' | 'cigarette' | 'cigarette_out' | 'puff' | 'drink';

export interface Avatar {
  /** Hex color, e.g. "#C9A04E": the player's ball, and the parts of clothes that have no color of their own. */
  color: string;
  hat: Hat;
  cue: Cue;
  /** Table cloth you see on every table. Missing on old accounts: blue. */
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
  room_id: string;
  /** Room code, for display. */
  code?: string;
  /** The room's name. */
  room: string;
  status?: InviteStatus;
  created_at: string;
}

export interface MatchSummary {
  match_id: string;
  rules?: Rules;
  /** Whoever played on the other side: one, or two in doubles. */
  opponents: PublicUser[];
  partner: PublicUser | null;
  result: 'win' | 'loss';
  created_at: string;
  ended_at: string | null;
}

/** How well the house bot plays. */
export type BotLevel = 'easy' | 'medium' | 'hard';

/** "alone" is practice: one player takes every shot. */
export type TableMode = 'alone' | 'singles' | 'doubles';
/** "between": the rack is over and the players decide about the next one. */
export type TableStage = 'free' | 'waiting' | 'playing' | 'between';

/** A public room on the home page. */
export interface RoomSummary {
  room_id: string;
  name: string;
  host: PublicUser | null;
  people: number;
  max: number;
  tables: { stage: TableStage; rules: Rules; mode: TableMode; sabotage: boolean; players: number }[];
}

export interface VerifyResponse {
  user: User;
  needs_username: boolean;
}

export interface CreateRoomResponse {
  room_id: string;
  code: string;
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

/** Somebody in the room. Their slot names them in messages that come often. */
export interface RoomPerson {
  slot: number;
  user: PublicUser;
  connected: boolean;
  /** A house bot, not a person. */
  bot?: BotLevel;
}

export interface TablePlace {
  user_id: string;
  ready: boolean;
}
type Pair<T> = [T, T];

/** One table of the room, as the server sends it. Times are seconds from now. */
export interface TableState {
  table: number;
  stage: TableStage;
  rules: Rules;
  mode: TableMode;
  sabotage: boolean;
  /** By side, then place. */
  places: Pair<Pair<TablePlace | null>>;
  /** Who shoots next on each side. */
  up: Pair<string | null>;
  /** Waiting for a place in the next rack. */
  queue: string[];
  /** Asking to join somebody who practices alone. */
  asks: string[];
  seq: number;
  game: GameStateJson | null;
  next_in?: number;
  clock?: number;
  /** A shot that is still rolling. Only when you come in. `at`: seconds since it was struck. */
  rolling?: { shot: Shot; knocks: Knock[]; before: GameStateJson; at: number };
}

/** Where somebody is, and how they hold their cue: angle, pull, spin x and y. */
export interface MoveJson {
  s: number;
  x: number;
  z: number;
  /** Which way they face. */
  y: number;
  a: AvatarAnim;
  i?: SabotageId;
  c?: [number, number, number, number];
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

/** Goes up when older pages can't follow anymore; the server then asks them to reload. Same as `PROTOCOL` in server/src/ws/protocol.rs. */
export const PROTOCOL = 2;

export type ClientMessage =
  | { t: 'join_room'; room_id: string; v: number }
  | { t: 'leave_room' }
  | { t: 'table_open'; table: number; rules: Rules; mode: TableMode; sabotage: boolean; /** Take the places that are left. */ bots?: BotLevel }
  | { t: 'bot_add'; side: number; level: BotLevel }
  | { t: 'bot_remove'; user_id: string }
  | { t: 'table_sit'; table: number; side?: number }
  | { t: 'table_queue'; table: number; on: boolean }
  | { t: 'table_answer'; user_id: string; yes: boolean }
  | { t: 'table_ready' }
  | { t: 'table_leave' }
  | { t: 'kick'; user_id: string; ban: boolean }
  | { t: 'room_public'; on: boolean }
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

type Up = { up: Pair<string | null>; clock?: number };

export type ServerMessage =
  | { t: 'presence'; user_id: string; online: boolean }
  | { t: 'invite'; invite: Invite }
  | { t: 'friend_request'; from: PublicUser }
  | { t: 'friend_accepted'; user: PublicUser }
  | {
      t: 'room_state';
      v: number;
      room_id: string;
      code: string;
      name: string;
      public: boolean;
      host: string | null;
      people: RoomPerson[];
      /** Your slot. */
      you: number;
      /** Players at the same table can talk. */
      voice: boolean;
    }
  | ({ t: 'table_state' } & TableState)
  | { t: 'moves'; m: MoveJson[] }
  | { t: 'kicked'; ban: boolean }
  | { t: 'cue_placed'; table: number; x: number; z: number }
  | { t: 'chalk'; user_id: string }
  | { t: 'emote'; user_id: string; name: EmoteName }
  | { t: 'shot'; table: number; shot: Shot; seq: number; shooter: number; by: string; state_before: GameStateJson }
  | ({ t: 'shot_result'; table: number; state: GameStateJson; outcome: ShotOutcomeJson; seq: number } & Up)
  | ({ t: 'knocked'; table: number; seq: number; by: string; prop: string; knocks: Knock[]; state: GameStateJson; outcome: ShotOutcomeJson } & Up)
  | { t: 'props'; slot: number; sync: boolean; ev: PropEvent[] }
  | { t: 'jukebox'; on: boolean; seed: number; at: number }
  | {
      t: 'item_used';
      table: number;
      by: string;
      seq: number;
      use: { item: SabotageId; seat: number; x: number; z: number; seed: number };
      state_before: GameStateJson;
      state: GameStateJson;
      outcome: { item: SabotageId; seat: number; pos: { x: number; z: number }; blocked: boolean; respotted: number[] };
    }
  | { t: 'profile'; profile: Profile }
  | { t: 'rewards'; grant: RewardGrant }
  | { t: 'game_over'; table: number; winner_side: number }
  | { t: 'chat'; user_id: string; text: string }
  | { t: 'voice_state'; slot: number; on: boolean; id: string; muted: boolean }
  | { t: 'voice_signal'; from: string; to: string; data: VoiceSignal }
  | { t: 'error'; msg: string }
  | { t: 'pong' };

export type ServerMessageType = ServerMessage['t'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { t: T }>;
export type ClientMessageType = ClientMessage['t'];
