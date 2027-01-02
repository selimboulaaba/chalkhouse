// Typed wrapper around the Rust pool-core engine compiled to WASM.

import type { Rules } from "@/lib/games";
import type { Knock } from "@/lib/types";
import type { Rewards, SabotageId } from "@/lib/economy";
import init, { PoolGame } from "../wasm/pool_core";

export type V2 = { x: number; z: number };
export type Group = "solids" | "stripes";
export type Phase = "break" | "play" | "over";
export type Foul = "scratch" | "no_contact" | "wrong_ball_first" | "no_rail" | "wrong_ball_potted";

export type BallState = { pos: V2; vel: V2; w: [number, number, number]; q: [number, number, number, number]; on_table: boolean };

export type GameState = {
  balls: BallState[];
  turn: number;
  groups: [Group, Group] | null;
  phase: Phase;
  ball_in_hand: boolean;
  kitchen_only: boolean;
  winner: number | null;
  shot_number: number;
  /** Sabotage items are allowed in this rack. */
  sabotage: boolean;
  hazards: Hazard[];
  curses: Curse[];
  items: [SeatItems, SeatItems];
  potted: [number, number];
  rules: Rules;
  /** Seat that broke this rack. Missing on older servers. */
  breaker?: number;
  /** Only in snooker. */
  snooker?: Snooker;
};

export type Snooker = {
  scores: [number, number];
  /** What has to be hit first. `only`: a ball id, once the reds are gone. */
  on: "red" | "colour" | { only: number };
  free_ball: boolean;
  /** Points made in this visit. */
  run: number;
};

/** Something on the cloth; affects every ball until `shots_left` runs out. */
export type Hazard = { kind: SabotageId; pos: V2; r: number; swirl: number; shots_left: number; by: number };
/** Spoils `seat`'s next shot. */
export type Curse = { kind: SabotageId; seat: number; pos: V2; angle_error: number };
export type SeatItems = {
  attacks: number;
  used: Partial<Record<SabotageId, number>>;
  shield: boolean;
  paid_off: number;
  /** An attack landed and the opponent hasn't shot since. */
  pending: boolean;
};

export const MAX_ATTACKS_PER_RACK = 4;

/** `seat` has this curse on until its next shot. */
export function isCursed(game: GameState | null, seat: number, kind: SabotageId): boolean {
  return !!game?.curses.some((c) => c.seat === seat && c.kind === kind);
}

export type ItemUse = { item: SabotageId; seat: number; x: number; z: number; seed: number };
export type ItemOutcome = { item: SabotageId; seat: number; pos: V2; blocked: boolean; respotted: number[] };
/** `frames` is empty (duration 0) for everything except table shocks. */
export type ItemResult = { outcome: ItemOutcome; events: SimEvent[]; duration: number; frames: Float32Array };

export type Shot = { angle: number; power: number; spin_x: number; spin_y: number };

export type ShotOutcome = {
  shooter: number;
  pocketed: number[];
  first_contact: number | null;
  foul: Foul | null;
  continues: boolean;
  groups_assigned: boolean;
  winner: number | null;
  /** Seat whose sabotage came before this missed or fouled shot. */
  sabotaged_by: number | null;
  message: string;
};

export type SimEvent =
  | { kind: "ball_ball"; t: number; a: number; b: number; speed: number }
  | { kind: "cushion"; t: number; ball: number; speed: number }
  | { kind: "pocket"; t: number; ball: number; pocket: number };

export type AimPrediction = {
  ghost: V2;
  hit_ball: number | null;
  object_dir: V2 | null;
  cue_dir: V2 | null;
  rail_dir: V2 | null;
};

export type TableGeometry = {
  /** Nose line of each of the six cushions, with the jaws at both ends. */
  rails: V2[][];
  /** `mouth` is the point to aim at. */
  pockets: { center: V2; radius: number; mouth: V2 }[];
};

export type ShotResult = {
  outcome: ShotOutcome;
  events: SimEvent[];
  duration: number;
  frames: Float32Array;
};

export type BotLevel = "easy" | "medium" | "hard";
export type BotMove = { place: V2 | null; shot: Shot };

let ready: Promise<unknown> | null = null;

export function loadEngine(): Promise<unknown> {
  // Without a path it takes the file next to pool_core.js, which the build gives a name of its own per version.
  // That way this code never gets the engine of another one.
  ready ??= init();
  return ready;
}

export class PoolEngine {
  private g: PoolGame;
  private tables = new Map<Rules, TableGeometry>();

  private constructor() {
    this.g = new PoolGame();
  }

  static async create(): Promise<PoolEngine> {
    await loadEngine();
    return new PoolEngine();
  }

  /** The table a game is played on. Always the same object for the same game. */
  table(rules: Rules): TableGeometry {
    let t = this.tables.get(rules);
    if (!t) this.tables.set(rules, (t = JSON.parse(this.g.tableJson(rules)) as TableGeometry));
    return t;
  }

  /** Fresh rack, with or without sabotage, for seat `breaker` to break. */
  reset(sabotage = false, rules: Rules = "eight_ball", breaker = 0): void {
    this.g.resetRack(sabotage, rules, breaker);
  }

  /** Throws with a readable message when the use is not allowed; the game is then unchanged. */
  useItem(use: ItemUse): ItemResult {
    const raw = JSON.parse(this.g.useItem(JSON.stringify(use))) as Omit<ItemResult, "frames">;
    return { ...raw, frames: this.g.frames() };
  }

  /** Why `seat` can't use `item` right now, or null if it can (ignores inventory). */
  itemProblem(seat: number, item: SabotageId): string | null {
    return this.g.itemProblem(seat, item) ?? null;
  }

  /** What the bot wants to pull on the current shooter, or null. */
  botItem(level: BotLevel, seed: number): ItemUse | null {
    const json = this.g.botItem(level, seed >>> 0);
    return json ? (JSON.parse(json) as ItemUse) : null;
  }

  /** What `seat` earns for the finished rack, scaled by `percent`. */
  rewards(seat: number, percent: number): Rewards {
    return JSON.parse(this.g.rewardsJson(seat, percent)) as Rewards;
  }

  state(): GameState {
    return JSON.parse(this.g.stateJson()) as GameState;
  }

  /** Raw JSON keeps f64 values bit-exact for online replay. */
  loadState(state: GameState | string): void {
    this.g.loadState(typeof state === "string" ? state : JSON.stringify(state));
  }

  canPlaceCue(p: V2): boolean {
    return this.g.canPlaceCue(p.x, p.z);
  }

  placeCue(p: V2): void {
    this.g.placeCue(p.x, p.z);
  }

  /** `knocks`: things thrown at the rolling balls, in order of `step`. */
  applyShot(s: Shot, knocks: Knock[] = []): ShotResult {
    const raw = JSON.parse(this.g.applyShot(s.angle, s.power, s.spin_x, s.spin_y, JSON.stringify(knocks))) as Omit<ShotResult, "frames">;
    return { ...raw, frames: this.g.frames() };
  }

  predict(angle: number): AimPrediction {
    return JSON.parse(this.g.predictAim(angle)) as AimPrediction;
  }

  botMove(level: BotLevel, seed: number): BotMove {
    return JSON.parse(this.g.botMove(level, seed >>> 0)) as BotMove;
  }

  dispose(): void {
    this.g.free();
  }
}

