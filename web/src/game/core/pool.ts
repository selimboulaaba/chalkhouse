// Typed wrapper around the Rust pool-core engine compiled to WASM.

import init, { PoolGame } from "../wasm/pool_core";

export type V2 = { x: number; z: number };
export type Group = "solids" | "stripes";
export type Phase = "break" | "play" | "over";
export type Foul = "scratch" | "no_contact" | "wrong_ball_first" | "no_rail";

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
};

export type Shot = { angle: number; power: number; spin_x: number; spin_y: number };

export type ShotOutcome = {
  shooter: number;
  pocketed: number[];
  first_contact: number | null;
  foul: Foul | null;
  continues: boolean;
  groups_assigned: boolean;
  winner: number | null;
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
  cushions: { a: V2; b: V2 }[];
  pockets: { center: V2; radius: number }[];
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
  ready ??= init({ module_or_path: "/wasm/pool_core_bg.wasm" });
  return ready;
}

export class PoolEngine {
  private g: PoolGame;
  readonly table: TableGeometry;

  private constructor() {
    this.g = new PoolGame();
    this.table = JSON.parse(this.g.tableJson()) as TableGeometry;
  }

  static async create(): Promise<PoolEngine> {
    await loadEngine();
    return new PoolEngine();
  }

  reset(): void {
    this.g.reset();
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

  applyShot(s: Shot): ShotResult {
    const raw = JSON.parse(this.g.applyShot(s.angle, s.power, s.spin_x, s.spin_y)) as Omit<ShotResult, "frames">;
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

export function groupOf(ball: number): Group | null {
  if (ball >= 1 && ball <= 7) return "solids";
  if (ball >= 9 && ball <= 15) return "stripes";
  return null;
}
