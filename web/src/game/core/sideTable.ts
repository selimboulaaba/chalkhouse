// The tables you aren't at. Each replays its shots with an engine of its own, without the items,
// banners and physics of the table you are at. The log is kept for every table, so walking to
// another one (or coming into the room) picks a shot up where it is.

import type { Knock } from "@/lib/types";
import { itemById } from "@/lib/economy";
import { BALL_COUNT, SHOT } from "./constants";
import { ITEM_GESTURE, startGesture } from "./gestures";
import { useHall } from "./hallStore";
import { PoolEngine, type GameState, type ItemOutcome, type ItemUse, type Shot, type ShotOutcome } from "./pool";
import { POOL_RULES, SNOOKER_RULES, TABLE_SPOTS } from "./rooms";
import { newCue, type Playback } from "./runtime";
import { bodyOfUser, racks, seatBodies, sideViews, type BallRun, type SideView } from "./sides";

export type Result = { state: GameState; outcome: ShotOutcome | null };
/** A shot the server has told us of. `began`: when it was struck, on the performance.now() clock. */
export type Rolling = { shot: Shot; knocks: Knock[]; before: GameState; seq: number; by: string | null; side: number; began: number; result: Result | null };
/** The newest the server said about a table. */
export type TableLog = { game: GameState | null; rolling: Rolling | null };

export type ItemMsg = { table: number; by: string; seq: number; use: ItemUse; state_before: GameState; state: GameState; outcome: ItemOutcome };

/** Seconds from picking an item to it landing. */
const ITEM_LANDS = 0.9;
/** A shot this old (seconds) is over in any case. */
const OLD = 40;

/** Seconds since it was struck. */
export const since = (r: Rolling): number => (performance.now() - r.began) / 1000;

const emptyRun = (): BallRun => ({
  playback: null,
  ballDrop: new Float32Array(BALL_COUNT).fill(-1),
  ballPos: new Float32Array(BALL_COUNT * 2),
  ballVel: new Float32Array(BALL_COUNT * 2),
  ballUp: new Uint8Array(BALL_COUNT),
  ballMoving: new Uint8Array(BALL_COUNT),
});

/** `from`: seconds into the shot. */
export function newPlayback(sim: Pick<Playback, "frames" | "events" | "duration">, from: number, onDone: () => void): Playback {
  const next = sim.events.findIndex((e) => e.t > from);
  return { ...sim, t: from, nextEvent: next < 0 ? sim.events.length : next, shift: new Float32Array(BALL_COUNT * 2), onDone };
}

export class SideTable implements SideView {
  readonly z: number;
  readonly log: TableLog = { game: null, rolling: null };
  game: GameState | null = null;
  cue = newCue();
  balls = emptyRun();
  /** You are at this table: the director shows it. */
  private asleep = false;
  /** What happens next, and in how many seconds. */
  private next: { in: number; run: () => void } | null = null;

  constructor(
    readonly table: number,
    readonly engine: PoolEngine,
  ) {
    this.z = TABLE_SPOTS[table];
  }

  private get busy(): boolean {
    return this.next !== null || this.balls.playback !== null;
  }

  sleep(): void {
    this.asleep = true;
    this.halt();
  }

  /** You walked away: carry on from the log. */
  wake(): void {
    this.asleep = false;
    const r = this.log.rolling;
    if (r && since(r) < OLD) this.shot();
    else this.show();
  }

  private halt(): void {
    this.next = null;
    this.balls.playback = null;
    this.balls.ballDrop.fill(-1);
    Object.assign(this.cue, newCue());
  }

  /** The newest state, once nothing plays anymore. */
  show(): void {
    if (this.asleep || this.busy) return;
    this.game = this.log.game;
    seatBodies(this.table, useHall.getState().tables[this.table]);
  }

  /** Plays the shot in the log, from where it is by now. */
  shot(): void {
    const r = this.log.rolling;
    if (this.asleep || !r) return;
    this.halt();
    const sim = this.run(r);
    const gone = since(r) - SHOT.strikeTime;
    if (gone > sim.duration) return this.show();
    this.game = r.before;
    const owner = bodyOfUser(r.by);
    Object.assign(this.cue, { owner, angle: r.shot.angle, pull: r.shot.power });
    const roll = () => {
      // Hit by something on the way: run it again with that.
      const now = r.knocks.length ? this.run(r) : sim;
      this.balls.playback = newPlayback(now, Math.max(0, gone), () => {
        this.balls.playback = null;
        this.show();
      });
    };
    if (gone > 0.05) return roll();
    if (owner) Object.assign(this.cue, { visible: true, strike: 0 });
    this.next = { in: SHOT.strikeTime, run: roll };
  }

  private run(r: Rolling) {
    this.engine.loadState(r.before);
    return this.engine.applyShot(r.shot, r.knocks);
  }

  /** Something thrown changed the shot that is rolling here. */
  knocked(): void {
    const r = this.log.rolling;
    const pb = this.balls.playback;
    if (this.asleep || !r || !pb) return;
    Object.assign(pb, { ...newPlayback(this.run(r), pb.t, pb.onDone) });
  }

  item({ by, use, state_before }: ItemMsg): void {
    if (this.asleep) return;
    this.halt();
    this.game = state_before;
    const body = bodyOfUser(by);
    if (body && !body.gesture) {
      startGesture(body, ITEM_GESTURE[use.item], { item: use.item });
      body.item = null;
    }
    let sim: Pick<Playback, "frames" | "events" | "duration"> | null = null;
    if (itemById(use.item).group === "attack") {
      this.engine.loadState(state_before);
      try {
        sim = this.engine.useItem(use);
      } catch {
        // The server has the last word anyway.
      }
    }
    this.next = {
      in: ITEM_LANDS,
      run: () => {
        if (!sim || sim.frames.length === 0) return this.show();
        this.balls.playback = newPlayback(sim, 0, () => {
          this.balls.playback = null;
          this.show();
        });
      },
    };
  }

  /** The cue ball was put somewhere. */
  placed(x: number, z: number): void {
    if (!this.log.game) return;
    this.engine.loadState(this.log.game);
    this.engine.placeCue({ x, z });
    this.log.game = this.engine.state();
    this.show();
  }

  update(dt: number): void {
    if (!this.next || (this.next.in -= dt) > 0) return;
    const { run } = this.next;
    this.next = null;
    run();
  }
}

export const sideTables = sideViews as SideTable[];

/** One per table of the hall. `cancelled` is asked when the engine has loaded. */
export async function openSideTables(cancelled: () => boolean): Promise<void> {
  const engines = await Promise.all(TABLE_SPOTS.map(() => PoolEngine.create()));
  if (cancelled()) return engines.forEach((e) => e.dispose());
  closeSideTables();
  engines.forEach((e, i) => sideTables.push(new SideTable(i, e)));
  for (const rules of [...POOL_RULES, ...SNOOKER_RULES]) {
    engines[0].reset(false, rules);
    racks.set(rules, engines[0].state());
  }
}

export function closeSideTables(): void {
  for (const t of sideTables.splice(0)) t.engine.dispose();
}
