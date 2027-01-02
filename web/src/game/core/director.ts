// Orchestrator (game-architecture): owns game flow for solo, practice and online play.
// Systems and React components read state; only the director advances it.

import * as THREE from "three";
import type { Rules } from "@/lib/games";
import type { EmoteName, Knock } from "@/lib/types";
import { itemById, type SabotageId } from "@/lib/economy";
import { useProfile } from "@/lib/profile";
import { propSync } from "../scene/room/propSync";
import { setRoom } from "../scene/room/layout";
import { roomProps, roomToast, useRoom } from "../scene/room/store";
import { BALL_COUNT, BOT_REWARD, FRAME_STRIDE, ITEM, KNOCK, SHOT } from "./constants";
import { HEAD_SPOT_X, placeTables, setTable, TABLE_H, TABLE_Z } from "./tables";
import { nameById, seatOf, sideUsers, personById, useHall, type TableInfo } from "./hallStore";
import { TABLE_SPOTS, type RoomKind } from "./rooms";
import { bodies, bodyOfUser, seatBodies, shooterBody } from "./sides";
import { newPlayback, since, type ItemMsg, type Result, type Rolling, type TableLog } from "./sideTable";
import { botArrived } from "./botWalk";
import { canPuff, emoteProblem, perform, performOther, resetEmotes, updateEmotes, type EmoteId } from "./emotes";
import { bus } from "./events";
import { advanceGesture, ITEM_GESTURE, startGesture } from "./gestures";
import { updateHands } from "./hands";
import { handPoint, standPoint, wrapAngle, yawFacing } from "./geometry";
import { describeUse, limitProblem, sentence, stockProblem } from "./items";
import { isCursed, PoolEngine, type BotLevel, type GameState, type ItemOutcome, type ItemUse, type Shot, type ShotOutcome, type SimEvent } from "./pool";
import { keep } from "./keep";
import { resetRuntime, rt, type AvatarRuntime, type Projectile } from "./runtime";
import { isMyTurn, myTurn, resetGameStore, resetStats, showBanner, useGame, teamName, type Mode, type SeatInfo } from "./store";
import { isTouch } from "./touch";

/** Minimal realtime surface the director needs (lib/realtime.ts provides it). */
export type Net = {
  send(msg: Record<string, unknown> & { t: string }): void;
  on(type: string, handler: (msg: any) => void): () => void; // eslint-disable-line @typescript-eslint/no-explicit-any
};

type Sim = { frames: Float32Array; events: SimEvent[]; duration: number };
/** The shot now playing: everything needed to run it again when something hits a ball. */
type LiveShot = { shot: Shot; before: GameState; knocks: Knock[]; sim: Sim; outcome: ShotOutcome; seq: number | null };
/** An item on its way to (x, z) on the cloth. */
type QueuedItem = { item: SabotageId; x: number; z: number };
/** One thing that plays out on the table. Resolves when it's over. */
type Step = () => void | Promise<void>;

/** Seconds without an answer from the server before a shot or item counts as lost. */
const REPLY_TIMEOUT = 5;
/** The bot comments on a shot this often, and then keeps quiet for a few. */
const BOT_REACTS = { chance: 0.45, rest: 3 };
/** Chalk a shot takes off the tip (0..1). */
const CHALK_WEAR = 0.3;
/** More steps than this waiting (tab was in the background): skip their animations. */
const MAX_BACKLOG = 2;

/** A shot seen this many seconds after it was struck starts in the middle. */
const LATE = 0.6;
/** Seconds the bot holds an item before it throws it. */
const BOT_SHOWS = 1;
const kindOf = (propId: string | null) => (propId ? (roomProps.get(propId)?.kind ?? null) : null);

const sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));

class Director {
  private engine: PoolEngine | null = null;
  private alive = 0;
  private net: Net | null = null;
  private lastSent = 0;
  private sentPose = "";
  private sabotage = false;
  private steps: Step[] = [];
  /** A step is playing: the balls, or an item in the air. */
  private busy = false;
  /** Shot number from which the bot may make a gesture again. */
  private botQuietUntil = 0;
  /** Counts item uses, so the bot notices the table changed under its plan. */
  private itemCount = 0;
  private projectileId = 0;
  private flights: { p: Projectile; done: () => void }[] = [];
  /** Server results for shots that are still queued or playing, by seq. */
  private results = new Map<number, Result>();
  private waitingShots = new Set<number>();
  private live: LiveShot | null = null;
  /** Knocks on shots that haven't started playing here, by seq. */
  private earlyKnocks = new Map<number, Knock[]>();
  /** Requests the server hasn't answered yet. */
  private shotSent = false;
  /** Tells a late reply timer apart from the shot now waiting. */
  private shotId = 0;
  private itemSent: (QueuedItem & { landed: boolean }) | null = null;
  /** Used while the balls were rolling: goes off once the table is still. */
  private queued: QueuedItem | null = null;

  async startSolo(mode: Exclude<Mode, "online">, level: BotLevel, me: SeatInfo, sabotage = true, rules: Rules = "eight_ball"): Promise<void> {
    const token = this.begin("small", rules);
    useGame.setState({ mode, rules, botLevel: level, control: "loading", ready: true });
    const engine = await PoolEngine.create();
    if (token !== this.alive) return engine.dispose();
    this.engine = engine;
    rt.engine = engine;
    this.sabotage = sabotage && mode === "bot";
    engine.reset(this.sabotage, rules);
    void useProfile.getState().refresh().catch(() => {});
    const bot: SeatInfo = { name: `House bot (${level})`, avatar: { color: "#8A8F98", hat: "cap", hat_color: "#8A8F98", cue: "ebony" }, isBot: true };
    useGame.setState({
      mySeat: 0,
      seats: [me, mode === "bot" ? bot : null],
      game: engine.state(),
      control: "walk",
    });
    rt.other.visible = mode === "bot";
    if (mode === "bot") rt.people = [rt.other];
    showBanner(isTouch() ? "Walk to the table to break" : "Walk to the table and press E to break", "info");
  }

  /** Into the hall. What happens there comes in through hall.ts; false if you left in the meantime. */
  async startOnline(net: Net): Promise<boolean> {
    const token = this.begin("hall");
    useGame.setState({ mode: "online", control: "loading", ready: true, mySeat: -1, up: false });
    const engine = await PoolEngine.create();
    if (token !== this.alive) {
      engine.dispose();
      return false;
    }
    this.engine = engine;
    rt.engine = engine;
    this.net = net;
    return true;
  }

  stop(): void {
    this.begin("small");
  }

  private begin(kind: RoomKind, rules: Rules = "eight_ball"): number {
    this.alive += 1;
    this.net = null;
    propSync.stop();
    useRoom.setState({ song: null });
    this.sabotage = false;
    this.clearSteps();
    this.engine?.dispose();
    this.engine = null;
    rt.engine = null;
    resetGameStore();
    placeTables(kind, rules);
    setRoom(kind);
    setTable(rules);
    resetRuntime(kind === "hall");
    resetEmotes();
    return this.alive;
  }

  // ---- Playing things out one at a time -------------------------------------

  private enqueue(step: Step): void {
    this.steps.push(step);
    if (!this.busy) void this.runSteps();
  }

  private async runSteps(): Promise<void> {
    const token = this.alive;
    this.busy = true;
    for (let step = this.steps.shift(); step; step = this.steps.shift()) {
      try {
        await step();
      } catch (e) {
        console.error("[director] step failed", e);
        this.settle(this.engine?.state() ?? null);
      }
      // begin() or a rerack started over and already reset `busy`.
      if (token !== this.alive) return;
    }
    this.busy = false;
  }

  /** Drops whatever is playing. The caller has bumped `alive`, so waiting code gives up. */
  private clearSteps(): void {
    this.steps = [];
    this.busy = false;
    this.flights = [];
    this.results.clear();
    this.waitingShots.clear();
    this.earlyKnocks.clear();
    this.live = null;
    this.shotSent = false;
    this.itemSent = null;
    this.queue(null);
    rt.playback = null;
    rt.projectiles.length = 0;
    rt.throwAim.active = false;
    rt.cue.visible = false;
    rt.cue.strike = -1;
    rt.cue.pull = 0;
    rt.placing.active = false;
  }

  private get behind(): boolean {
    return this.steps.length > MAX_BACKLOG;
  }

  /** `from`: seconds into it. */
  private playback(sim: Sim, from = 0): Promise<void> {
    rt.ballDrop.fill(-1);
    if (this.behind || sim.frames.length === 0) return Promise.resolve();
    return new Promise((done) => {
      rt.playback = newPlayback(sim, from, () => {
        rt.playback = null;
        done();
      });
    });
  }

  /** Per-frame: plays the item moves and what they threw (called from the render loop). */
  update(delta: number): void {
    for (const b of bodies()) {
      advanceGesture(b, delta);
      b.startle = Math.max(0, b.startle - delta);
    }
    updateEmotes(delta);
    this.fireQueued();
    const { selectedItem } = useGame.getState();
    // Sent, but the server hasn't answered yet: it stays in your hand until you throw it.
    const waiting = this.itemSent && !this.itemSent.landed ? this.itemSent.item : rt.held ? undefined : this.queued?.item;
    const item = selectedItem ?? (waiting && itemById(waiting).use === "throw" ? waiting : null);
    rt.me.wants = item && item !== "spit" ? item : null;
    const { heldId, othersHold } = useRoom.getState();
    updateHands(rt.me, kindOf(heldId));
    for (const b of rt.people) updateHands(b, kindOf(othersHold[b.slot] ?? null));
    if (this.flights.length === 0) return;
    for (const f of this.flights) f.p.t = Math.min(1, f.p.t + delta / ITEM.flightTime);
    const landed = this.flights.filter((f) => f.p.t >= 1);
    if (landed.length === 0) return;
    this.flights = this.flights.filter((f) => f.p.t < 1);
    for (const f of landed) {
      const i = rt.projectiles.indexOf(f.p);
      if (i >= 0) rt.projectiles.splice(i, 1);
      f.done();
    }
  }

  /** Wind-up. Resolves the moment the item leaves the hand (or goes off in it). */
  private async windUp(item: SabotageId, who: AvatarRuntime): Promise<void> {
    if (this.behind) return;
    if (who !== rt.me && !this.net && itemById(item).use !== "instant" && item !== "spit") {
      // The bot has nothing picked yet: let it be seen with the thing first.
      const token = this.alive;
      who.wants = item;
      await sleep(BOT_SHOWS);
      if (token !== this.alive) return;
      who.wants = null;
    }
    return new Promise((onRelease) => {
      startGesture(who, ITEM_GESTURE[item], { item, onRelease });
      who.item = null; // the move has it now
    });
  }

  private fly(item: SabotageId, who: AvatarRuntime, to: THREE.Vector3): Promise<void> {
    if (this.behind) return Promise.resolve();
    const from = new THREE.Vector3();
    if (!who.rigged) handPoint(who, from);
    else if (item === "spit") from.copy(who.mouth);
    else {
      from.copy(who.hand.pos);
      // Liquids leave the top of what's in the hand.
      if (item === "beer" || item === "soap") from.add(new THREE.Vector3(0.02, 0.09, 0).applyQuaternion(who.hand.quat));
    }
    const p: Projectile = { id: ++this.projectileId, item, from, to, rot: who.hand.quat.clone(), t: 0 };
    rt.projectiles.push(p);
    return new Promise((done) => this.flights.push({ p, done }));
  }

  /** Makes `state` the truth and puts the player back in a position that fits it. */
  private settle(state: GameState | null): void {
    const engine = this.engine;
    if (!engine || !state) return;
    engine.loadState(state);
    state = engine.state(); // fills in fields an older saved game lacks
    this.syncSeats();
    const s = useGame.getState();
    const mine = myTurn({ ...s, game: state });
    let control = s.control;
    // In a room you stay on your feet after a rack: there is more to do.
    if (state.phase === "over") control = this.net ? "walk" : "over";
    else if (control === "loading" || control === "over") control = "walk";
    else if (control === "aim" && !mine) control = "walk";
    else if (control === "placing" && !(mine && state.ball_in_hand)) control = "walk";
    else if (control === "shooting" && !this.shotSent) control = "walk";
    if (control === "walk" && s.control !== "walk") {
      rt.cue.visible = false;
      rt.placing.active = false;
    }
    useGame.setState({ game: state, control, itemPhase: null, ...(control !== s.control ? { power: 0 } : null) });
  }

  // ---- Player actions -------------------------------------------------------

  stepUp(): void {
    const s = useGame.getState();
    if (!this.engine || !s.game || s.control !== "walk") return;
    if (s.game.phase === "over") return showBanner("This rack is over", "info");
    if (s.itemPhase === "shock") return showBanner("Wait for the balls to stop", "info");
    if (!isMyTurn()) return showBanner(this.net ? `It's ${this.upName(s.game.turn)}'s shot. Wait for your turn.` : "It's your opponent's shot. Wait for your turn.", "info");
    if (!s.canStepUp) return showBanner("Walk up to the table first", "info");
    if (rt.me.gesture?.item || (this.itemSent && !this.itemSent.landed)) return roomToast("Finish your throw first.");
    useGame.setState({ selectedItem: null });
    if (s.game.ball_in_hand) this.takeCueBall(s.game);
    else this.enterAim();
  }

  /** Picks the cue ball up again after placing it: ball in hand lasts until you shoot. */
  moveCueBall(): void {
    const { game, control } = useGame.getState();
    if (control !== "aim" || !game?.ball_in_hand) return;
    if (this.busy) return roomToast("Wait for it to land.");
    this.takeCueBall(game);
  }

  private takeCueBall(game: GameState): void {
    const cue = game.balls[0];
    rt.cue.visible = false;
    rt.cue.pull = 0;
    rt.mouse.down = false;
    rt.mouse.pullPx = 0;
    rt.placing.x = cue.on_table ? cue.pos.x : HEAD_SPOT_X;
    rt.placing.z = cue.on_table ? cue.pos.z : 0;
    rt.placing.active = true;
    // You tap the cloth itself, so it has to be in view.
    if (isTouch()) this.lookAtCloth(rt.placing.x, rt.placing.z);
    useGame.setState({ control: "placing", power: 0 });
    const limited = game.snooker ? "inside the D" : "behind the head string";
    const how = isTouch()
      ? { limited: `Tap ${limited} to place the cue ball`, anywhere: "Ball in hand: tap the cloth to place it" }
      : { limited: `Look ${limited} and click to place the cue ball`, anywhere: "Ball in hand: look at the cloth and click to place it" };
    showBanner(game.kitchen_only ? how.limited : how.anywhere, "info");
  }

  /** Turns your head to this spot on the table. */
  private lookAtCloth(x: number, z: number): void {
    const dx = x - rt.me.pos.x;
    const dz = TABLE_Z + z - rt.me.pos.z;
    rt.cam.yaw = Math.atan2(-dx, -dz);
    rt.cam.pitch = Math.atan2(rt.eye.height - TABLE_H, Math.max(0.6, Math.hypot(dx, dz)));
  }

  private enterAim(): void {
    const s = useGame.getState();
    if (!s.game) return;
    const cue = s.game.balls[0].pos;
    rt.placing.active = false;
    rt.cue.angle = Math.atan2(TABLE_Z + cue.z - rt.me.pos.z, cue.x - rt.me.pos.x);
    rt.cue.pull = 0;
    rt.cue.visible = true;
    rt.cue.owner = rt.me;
    rt.cam.aimPitch = 0.2;
    useGame.setState({ control: "aim", power: 0 });
  }

  standUp(): void {
    const s = useGame.getState();
    if (s.control !== "aim" && s.control !== "placing") return;
    rt.cue.visible = false;
    rt.placing.active = false;
    useGame.setState({ control: "walk", power: 0 });
  }

  /** Switches the jukebox. Online the server does it, so everyone hears the same song. */
  toggleJukebox(): void {
    const { song } = useRoom.getState();
    if (this.net) this.net.send({ t: "jukebox", on: !song });
    else useRoom.setState({ song: song ? null : { seed: (Math.random() * 0xffffffff) >>> 0, began: performance.now() / 1000 } });
  }

  /** Chalks your cue, for the other player to see too. The chalk has to be in your hand. */
  chalkCue(): void {
    startGesture(rt.me, "chalk");
    this.net?.send({ t: "chalk" });
  }

  /** A gesture from the wheel, for the other player to see too. */
  emote(id: EmoteId): void {
    const problem = emoteProblem();
    if (problem !== null) {
      if (problem) roomToast(problem);
      return;
    }
    const name: EmoteName = id === "cigarette" && rt.me.cigarette ? "cigarette_out" : id;
    perform(rt.me, name);
    this.net?.send({ t: "emote", name });
  }

  /** A long drag on your cigarette, so it's finished sooner. */
  puff(): void {
    if (!canPuff()) return;
    perform(rt.me, "puff");
    this.net?.send({ t: "emote", name: "puff" });
  }

  /** Drinks from the bottle in your hand. */
  drink(): void {
    perform(rt.me, "drink");
    this.net?.send({ t: "emote", name: "drink" });
  }

  placeCue(x: number, z: number): void {
    const engine = this.engine;
    if (!engine || useGame.getState().control !== "placing") return;
    if (!engine.canPlaceCue({ x, z })) {
      showBanner("The cue ball can't go there", "foul");
      return;
    }
    if (this.busy) return roomToast("Wait for it to land.");
    if (this.net) {
      this.net.send({ t: "place_cue", x, z });
      return;
    }
    engine.placeCue({ x, z });
    useGame.setState({ game: engine.state() });
    this.enterAim();
  }

  setSpin(x: number, y: number): void {
    const s = useGame.getState();
    if (isCursed(s.game, s.mySeat, "butter")) return;
    const m = Math.hypot(x, y);
    const k = m > 1 ? 1 / m : 1;
    useGame.setState({ spinX: x * k, spinY: y * k });
  }

  shoot(power: number): void {
    const s = useGame.getState();
    const engine = this.engine;
    if (!engine || s.control !== "aim" || power < 0.02) return;
    if (this.busy) {
      // The throw is already part of the table, but the player hasn't seen it land yet.
      rt.cue.pull = 0;
      return roomToast("Wait for it to land.");
    }
    const shot: Shot = { angle: wrapAngle(rt.cue.angle), power: Math.min(power, 1), spin_x: s.spinX, spin_y: s.spinY };
    useGame.setState({ control: "shooting", power: 0 });
    if (this.net) {
      rt.cue.pull = shot.power;
      this.shotSent = true;
      const id = ++this.shotId;
      this.net.send({ t: "shoot", shot });
      this.expectReply(() => {
        if (!this.shotSent || id !== this.shotId) return;
        this.shotSent = false;
        this.backToAim();
        showBanner("Your shot didn't reach the server. Try again.", "foul");
      });
      return;
    }
    this.enqueue(async () => {
      const outcome = await this.playShot(engine, shot);
      if (outcome) this.settleSolo(outcome);
    });
  }

  private expectReply(onTimeout: () => void): void {
    const token = this.alive;
    setTimeout(() => {
      if (token === this.alive) onTimeout();
    }, REPLY_TIMEOUT * 1000);
  }

  /** The shot never happened (rejected or lost): line it up again. */
  private backToAim(): void {
    const s = useGame.getState();
    if (this.busy || s.control !== "shooting") return; // a playing step settles this when it ends
    if (!isMyTurn()) return this.settle(s.game);
    rt.cue.owner = rt.me;
    rt.cue.visible = true;
    rt.cue.pull = 0;
    rt.cue.strike = -1;
    useGame.setState({ control: "aim", power: 0 });
  }

  onError(msg: string): void {
    if (this.itemSent) {
      const { landed, ...use } = this.itemSent;
      this.itemSent = null;
      // The other player was quicker: it goes off after what they did.
      if (!landed && this.unsettled) this.queue(use);
      else roomToast(sentence(msg));
      return;
    }
    if (this.net && !this.shotSent) return roomToast(sentence(msg));
    showBanner(sentence(msg), "foul");
    if (this.shotSent) {
      this.shotSent = false;
      this.backToAim();
    }
  }

  // ---- Items ------------------------------------------------------------------

  /** Why the player can't use `item` right now (ignores where it's thrown), or null. */
  itemProblem(item: SabotageId): string | null {
    const s = useGame.getState();
    if (!this.engine || !s.game) return "the game hasn't started";
    if (s.mode === "practice") return "no sabotage in practice";
    if (s.mySeat < 0) return "you're only watching";
    if (this.itemSent || this.queued) return "one at a time";
    // The engine may already be ahead of what's on screen, so don't ask it mid-shot.
    if (this.unsettled) return stockProblem(item) ?? limitProblem(s.game, s.mySeat, item);
    return stockProblem(item) ?? this.engine.itemProblem(s.mySeat, item);
  }

  /** Something is rolling or in the air, or a shot is on its way to the server. */
  private get unsettled(): boolean {
    return this.busy || useGame.getState().control === "shooting";
  }

  private queue(use: QueuedItem | null): void {
    this.queued = use;
    useGame.setState({ itemQueued: use !== null });
  }

  /** Per frame: uses what was waiting for the table to be still. */
  private fireQueued(): void {
    const use = this.queued;
    if (!use || this.unsettled || this.itemSent) return;
    this.queue(null);
    if (useGame.getState().game?.phase === "over") return;
    this.standUp();
    this.useItem(use.item, use.x, use.z);
  }

  /**
   * Hotbar key or click: uses an instant item, or readies a throwable (again: puts it away).
   * Works at any time; at the table you stand up from the shot first.
   */
  pickItem(item: SabotageId): void {
    if (useGame.getState().selectedItem === item) return useGame.setState({ selectedItem: null });
    const problem = this.itemProblem(item);
    if (problem) return roomToast(sentence(problem));
    this.standUp();
    if (itemById(item).use === "instant") this.useItem(item);
    else useGame.setState({ selectedItem: item });
  }

  /** Throws the selected item at rt.throwAim. */
  throwSelected(): void {
    const item = useGame.getState().selectedItem;
    if (!item || !rt.throwAim.active) return;
    if (!rt.throwAim.valid) return roomToast("That missed the table. You still have it.");
    this.useItem(item, rt.throwAim.x, rt.throwAim.z);
  }

  /**
   * Uses a sabotage or defense item at (x, z) on the cloth (ignored by untargeted items).
   * While the balls roll it waits for them to stop.
   * `landed`: it already hit the table physically (the room TV), so skip the flight.
   * Returns why it can't be used (already shown as a toast), or null when it went out.
   */
  useItem(item: SabotageId, x = 0, z = 0, landed = false): string | null {
    const s = useGame.getState();
    let problem = this.itemProblem(item);
    if (!problem && this.unsettled) {
      if (landed) problem = "wait for the balls to stop";
      else this.queue({ item, x, z });
    } else problem ??= this.sendOrPlay({ item, seat: s.mySeat, x, z, seed: 0 }, landed);
    if (problem) {
      roomToast(sentence(problem));
      return problem;
    }
    useGame.setState({ selectedItem: null });
    return null;
  }

  private sendOrPlay(use: ItemUse, landed: boolean): string | null {
    if (!this.net) return this.playSolo(use, landed);
    const sent = { item: use.item, x: use.x, z: use.z, landed };
    this.itemSent = sent;
    this.net.send({ t: "use_item", item: use.item, x: use.x, z: use.z });
    this.expectReply(() => {
      if (this.itemSent !== sent) return;
      this.itemSent = null;
      roomToast("That didn't reach the server. You still have it.");
    });
    return null;
  }

  /** Solo: the browser's engine decides. Returns the engine's objection, if any. */
  private playSolo(use: ItemUse, landed: boolean): string | null {
    const engine = this.engine;
    if (!engine) return "the game hasn't started";
    const before = engine.state();
    const full = { ...use, seed: use.seed || (Math.random() * 0xffffffff) >>> 0 };
    let result;
    try {
      result = engine.useItem(full);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    const after = engine.state();
    // Aim lines and rules follow the engine: keep it on what's visible until the item lands.
    engine.loadState(before);
    if (use.seat === useGame.getState().mySeat && !itemById(use.item).free) {
      void useProfile.getState().consume(use.item).catch(() => {});
    }
    const [by, at] = full.seat === useGame.getState().mySeat ? [rt.me, rt.other] : [rt.other, rt.me];
    this.enqueue(() => this.playItem(full, result.outcome, result, after, landed, by, at));
    return null;
  }

  onItemUsed(m: ItemMsg): void {
    const sent = this.itemSent;
    const by = bodyOfUser(m.by);
    const mine = by === rt.me;
    if (mine) this.itemSent = null;
    this.enqueue(async () => {
      // You see the TV from the room fly: wait for it to come down instead of showing a second one.
      const token = this.alive;
      const seen = !mine && m.use.item === "tv" && propSync.tvThrown();
      if (seen) {
        useGame.setState({ itemPhase: "flight" });
        await propSync.tvDown();
      }
      const engine = this.engine;
      if (!engine || token !== this.alive) return;
      let sim: Sim = { frames: new Float32Array(0), events: [], duration: 0 };
      try {
        engine.loadState(m.state_before);
        sim = engine.useItem(m.use);
      } catch (e) {
        console.error("[director] could not replay an item", e);
      }
      engine.loadState(m.state_before);
      useGame.setState({ game: engine.state() });
      const at = shooterBody(useGame.getState().table, 1 - m.use.seat);
      // Gone since: there is nobody left to show it.
      if (!by || !at) return this.settle(m.state);
      return this.playItem(m.use, m.outcome, sim, m.state, seen || (mine && sent?.item === m.use.item && sent.landed), by, at);
    });
  }

  /** Throw, impact, balls scattering, then `after` becomes the state. */
  private async playItem(use: ItemUse, outcome: ItemOutcome, sim: Sim, after: GameState, landed: boolean, by: AvatarRuntime, at: AvatarRuntime): Promise<void> {
    const token = this.alive;
    const { mySeat } = useGame.getState();
    this.itemCount += 1;
    if (by !== rt.me) {
      // Look at where it's going, or at the player it's for.
      const to = itemById(use.item).use === "instant" ? at.pos : { x: outcome.pos.x, z: TABLE_Z + outcome.pos.z };
      by.targetYaw = yawFacing(to.x - by.pos.x, to.z - by.pos.z);
    }
    if (!landed) {
      useGame.setState({ itemPhase: "flight" });
      await this.windUp(use.item, by);
      if (token !== this.alive) return;
    }
    bus.emit("item:used", { use, outcome, by, at });
    if (use.item === "butter") {
      // At the cue it's for.
      const { tip, dir } = at.cue;
      await this.fly(use.item, by, tip.clone().addScaledVector(dir, 0.8));
      if (token !== this.alive) return;
    } else if (itemById(use.item).use !== "instant" && !landed) {
      await this.fly(use.item, by, new THREE.Vector3(outcome.pos.x, TABLE_H, TABLE_Z + outcome.pos.z));
      if (token !== this.alive) return;
    }
    bus.emit("item:impact", { use, outcome, by, at });
    const good = (use.seat === mySeat) !== outcome.blocked;
    const tone = itemById(use.item).group !== "attack" || mySeat < 0 ? "info" : good ? "good" : "foul";
    showBanner(describeUse(use.item, outcome.blocked, this.nameOf(by), this.nameOf(at)), tone);

    let resume: "aim" | "placing" | null = null;
    if (sim.frames.length > 0) {
      // Whoever is at the table steps back until the balls stop.
      const now = useGame.getState();
      if (now.control === "aim" || now.control === "placing") resume = now.control;
      else if (now.control === "shooting" && rt.cue.owner === rt.me) resume = "aim"; // shot sent, about to be rejected
      rt.cue.visible = false;
      rt.cue.pull = 0;
      rt.placing.active = false;
      rt.mouse.down = false;
      rt.mouse.pullPx = 0;
      if (resume) rt.cue.owner = rt.me;
      useGame.setState({ itemPhase: "shock", power: 0, ...(resume ? { control: "shooting" } : null) });
      await this.playback(sim);
      if (token !== this.alive) return;
    } else if (useGame.getState().control === "shooting" && !this.shotSent) {
      resume = "aim"; // rejected while this was in the air
    }
    if (resume) {
      rt.cue.visible = resume === "aim";
      rt.placing.active = resume === "placing";
      useGame.setState({ control: resume });
    }
    this.settle(after);
    if (resume === "placing") rt.placing.valid = this.engine?.canPlaceCue(rt.placing) ?? false;
  }

  /** Null for you. */
  private nameOf(body: AvatarRuntime): string | null {
    if (body === rt.me) return null;
    return this.net ? nameById(body.userId) : "the bot";
  }

  /** Where you are and how you hold your cue, for everybody in the room (called from the render loop). */
  broadcast(now: number): void {
    if (!this.net || now - this.lastSent < 100) return;
    const pose = {
      x: +rt.me.pos.x.toFixed(3),
      z: +rt.me.pos.z.toFixed(3),
      yaw: +rt.me.yaw.toFixed(2),
      anim: rt.me.crouching ? "crouch" : rt.me.anim,
      ...(rt.me.wants && { item: rt.me.wants }),
    };
    const text = JSON.stringify(pose);
    // Standing still is worth saying only now and then.
    if (text !== this.sentPose || now - this.lastSent > 1500) {
      this.sentPose = text;
      this.lastSent = now;
      this.net.send({ t: "avatar", ...pose });
    }
    const { control, spinX, spinY } = useGame.getState();
    if (control !== "aim") return;
    this.lastSent = now;
    this.net.send({ t: "aim", angle: rt.cue.angle, power: rt.cue.pull, spin_x: spinX, spin_y: spinY });
  }

  /** Another rack against the bot, or in practice. */
  rematch(): void {
    const s = useGame.getState();
    if (!this.engine || this.net) return;
    this.alive += 1; // cancels the bot's turn and anything still playing
    this.clearSteps();
    // You and the bot take turns to break. Reracking an unfinished rack doesn't pass the break on.
    const last = this.engine.state();
    const broke = last.breaker ?? 0;
    this.engine.reset(this.sabotage, s.rules, s.mode === "bot" && last.phase === "over" ? 1 - broke : broke);
    this.newRack();
    const game = this.engine.state();
    useGame.setState({ game, control: "walk", banner: null, power: 0 });
    const botBreaks = s.mode === "bot" && game.turn === 1;
    showBanner(s.mode !== "bot" ? "New rack." : botBreaks ? "New rack. The bot breaks." : "New rack. Your break.", "info");
    if (botBreaks) void this.botTurn();
  }

  private newRack(): void {
    rt.ballDrop.fill(-1);
    resetStats();
    useGame.setState({ reward: null, rewardStatus: "idle", selectedItem: null, itemPhase: null, opponentThinking: false });
  }

  // ---- Playback and settling ------------------------------------------------

  /** Runs a shot and shows it. Resolves with how it really ended, thrown objects included, or
   *  null if the game was left in the meantime. `from`: seconds since it was struck. */
  private async playShot(engine: PoolEngine, shot: Shot, seq: number | null = null, from = 0): Promise<ShotOutcome | null> {
    const before = engine.state();
    const knocks = (seq !== null && this.earlyKnocks.get(seq)) || [];
    const { outcome, ...sim } = engine.applyShot(shot, knocks);
    const live: LiveShot = { shot, before, knocks, sim, outcome, seq };
    this.live = live;
    if (!(await this.strike(shot, sim, from))) return null;
    this.live = null;
    return live.outcome;
  }

  /** Runs the live shot again with `knocks` and carries on from the same moment. */
  private rerun(live: LiveShot, knocks: Knock[]): void {
    const engine = this.engine;
    if (!engine) return;
    engine.loadState(live.before);
    const { outcome, ...sim } = engine.applyShot(live.shot, knocks);
    live.knocks = knocks;
    live.outcome = outcome;
    Object.assign(live.sim, sim); // the cue may still be on its way: playback() reads this later
    const pb = rt.playback;
    if (!pb) return;
    pb.frames = sim.frames;
    pb.events = sim.events;
    pb.duration = sim.duration;
    const next = sim.events.findIndex((e) => e.t > pb.t);
    pb.nextEvent = next < 0 ? sim.events.length : next;
    // Balls ease onto their new paths from where they are drawn now.
    const frame = Math.min(pb.t * 60, sim.frames.length / FRAME_STRIDE - 1);
    const i = Math.floor(frame);
    const a = i * FRAME_STRIDE + 1;
    const c = Math.min(i + 1, sim.frames.length / FRAME_STRIDE - 1) * FRAME_STRIDE + 1;
    for (let b = 0; b < BALL_COUNT; b++) {
      const on = sim.frames[a + b * 7 + 6] > 0.5;
      if (on) rt.ballDrop[b] = -1;
      for (let k = 0; k < 2; k++) {
        const from = sim.frames[a + b * 7 + k];
        const to = sim.frames[c + b * 7 + k];
        pb.shift[b * 2 + k] = on && rt.ballUp[b] ? rt.ballPos[b * 2 + k] - (from + (to - from) * (frame - i)) : 0;
      }
    }
  }

  /** May players throw things at the balls rolling now? Mirrors `Game::can_knock`. */
  private canKnock(live: LiveShot): boolean {
    const { mode, mySeat } = useGame.getState();
    return mode === "practice" || (mySeat >= 0 && live.before.sabotage && live.before.phase !== "over");
  }

  /**
   * Something this player threw (`prop`) hit a ball: changes its velocity by (x, z) m/s if it is
   * rolling. Returns false when it stays on its course.
   */
  knockBall(ball: number, x: number, z: number, prop: string): boolean {
    const live = this.live;
    const pb = rt.playback;
    if (!live || !pb || !rt.ballMoving[ball] || live.knocks.length >= KNOCK.perShot || !this.canKnock(live)) return false;
    const speed = Math.hypot(x, z);
    if (speed < KNOCK.minSpeed) return false;
    const k = Math.min(1, KNOCK.maxSpeed / speed);
    const step = Math.max(Math.ceil(pb.t * KNOCK.stepsPerSecond), live.knocks.at(-1)?.step ?? 0);
    const knock: Knock = { step, ball, dv: { x: x * k, z: z * k } };
    this.rerun(live, [...live.knocks, knock]);
    // Shown right away; the server runs the same thing and has the last word.
    if (this.net && live.seq !== null) this.net.send({ t: "knock", seq: live.seq, knock, prop });
    bus.emit("ball:knocked", { ball, prop, mine: true });
    return true;
  }

  onKnocked(m: { seq: number; by: string; prop: string; knocks: Knock[]; state: GameState; outcome: ShotOutcome }): void {
    const mine = m.by === rt.me.userId;
    if (!this.waitingShots.has(m.seq)) {
      // Already over on this screen: only the result is news.
      this.enqueue(() => {
        this.announce(m.outcome, m.state, false);
        this.settle(m.state);
      });
      return;
    }
    this.results.set(m.seq, m);
    const live = this.live;
    if (live?.seq !== m.seq) {
      this.earlyKnocks.set(m.seq, m.knocks);
      return;
    }
    // Your own knocks are on screen already, maybe with newer ones the server hasn't seen yet.
    const known = JSON.stringify(live.knocks.slice(0, m.knocks.length)) === JSON.stringify(m.knocks);
    if (!known) this.rerun(live, m.knocks);
    const last = m.knocks.at(-1);
    if (!mine && last) bus.emit("ball:knocked", { ball: last.ball, prop: m.prop, mine: false });
  }

  /** Cue stroke, then the balls. False if the game was left in the meantime. */
  private async strike(shot: Shot, sim: Sim, from: number): Promise<boolean> {
    const token = this.alive;
    const cue = rt.cue.owner?.cue;
    if (from > SHOT.strikeTime) {
      await this.playback(sim, from - SHOT.strikeTime);
      return token === this.alive;
    }
    if (cue) cue.chalk = Math.max(0, cue.chalk - CHALK_WEAR);
    if (!this.behind) {
      rt.cue.angle = shot.angle;
      // Nobody to swing it: they left, or you came in later.
      rt.cue.visible = rt.cue.owner !== null;
      rt.cue.strike = rt.cue.owner ? 0 : -1;
      rt.ballDrop.fill(-1);
      bus.emit("shot:strike", { power: shot.power });
      await sleep(SHOT.strikeTime);
      if (token !== this.alive) return false;
      await this.playback(sim);
    }
    return token === this.alive;
  }

  private settleSolo(outcome: ShotOutcome): void {
    const engine = this.engine;
    if (!engine) return;
    const s = useGame.getState();
    let game = engine.state();
    if (s.mode === "practice" && game.phase !== "over" && game.turn !== 0) {
      game = { ...game, turn: 0 };
      engine.loadState(game);
    }
    rt.cue.visible = false;
    this.announce(outcome, game);
    useGame.setState({ game, control: game.phase === "over" ? "over" : "walk" });
    if (s.mode !== "bot") return;
    this.botReacts(outcome, game);
    if (game.phase === "over") void this.claimReward(game);
    else if (game.turn === 1) void this.botTurn();
    else void this.botMischief(game.shot_number);
  }

  /** A clap for your miss, a hand over its eyes for its own. */
  private botReacts(outcome: ShotOutcome, game: GameState): void {
    if (game.shot_number < 2) this.botQuietUntil = 0;
    const missed = !outcome.continues && game.phase !== "over";
    if (!missed || game.shot_number < this.botQuietUntil || Math.random() > BOT_REACTS.chance) return;
    this.botQuietUntil = game.shot_number + BOT_REACTS.rest;
    const { pos } = rt.me;
    if (outcome.shooter === 1) return performOther(rt.other, "facepalm");
    rt.other.targetYaw = yawFacing(pos.x - rt.other.pos.x, pos.z - rt.other.pos.z);
    performOther(rt.other, Math.random() < 0.6 ? "clap" : "beckon");
  }

  /** Runs once per rack: only the shot that ends it gets here. */
  private async claimReward(game: GameState): Promise<void> {
    const token = this.alive;
    const { mySeat, botLevel } = useGame.getState();
    const rewards = this.engine?.rewards(mySeat, BOT_REWARD[botLevel]);
    if (!rewards) return;
    useGame.setState({ rewardStatus: "pending" });
    const grant = await useProfile
      .getState()
      .claimSolo({ level: botLevel, game, rewards })
      .catch(() => null);
    if (token !== this.alive) return;
    useGame.setState({ reward: grant, rewardStatus: grant ? "idle" : "none" });
  }

  /** `count`: false when this shot is in the stats already. */
  private announce(outcome: ShotOutcome, game: GameState, count = true): void {
    const mySeat = useGame.getState().mySeat;
    const stats = useGame.getState().stats.map((s) => ({ ...s })) as ReturnType<typeof useGame.getState>["stats"];
    const st = stats[outcome.shooter];
    if (st && count) {
      st.shots += 1;
      st.potted += outcome.pocketed.filter((b) => b !== 0).length;
      if (outcome.foul) st.fouls += 1;
      useGame.setState({ stats });
    }
    if (game.phase === "over" && game.winner !== null) {
      const won = game.winner === mySeat || useGame.getState().mode === "practice";
      if (mySeat < 0) showBanner(`${outcome.message} ${this.teamText(game.winner)} won.`.trim(), "info");
      else showBanner(outcome.message || (won ? "You win" : "You lose"), won ? "win" : "lose");
      bus.emit("game:over", { winnerSeat: game.winner });
      return;
    }
    if (this.net) this.syncSeats();
    const alone = useGame.getState().mode === "practice" || this.alone;
    const tone = outcome.foul ? "foul" : outcome.continues ? "good" : "info";
    let text = outcome.message;
    const next = myTurn({ ...useGame.getState(), game }) ? "Your shot" : this.net ? `${this.upName(game.turn)}'s shot` : "Opponent's shot";
    if (!text) text = next;
    else if (!alone && (!outcome.continues || (this.net && next !== "Your shot"))) text += ` ${next}.`;
    if (outcome.sabotaged_by === mySeat) showBanner(`Your sabotage worked! ${text}`, "good");
    else showBanner(text, tone);
    bus.emit("turn:changed", { seat: game.turn });
  }

  /** Waits, but gives up (false) once an item is used: the table isn't what the bot planned for. */
  private async botWait(seconds: number, token: number, plan: number): Promise<boolean> {
    const end = performance.now() + seconds * 1000;
    for (;;) {
      if (token !== this.alive || this.itemCount !== plan) return false;
      const left = end - performance.now();
      if (left <= 0) return true;
      await sleep(Math.min(0.05, left / 1000));
    }
  }

  private async botTurn(): Promise<void> {
    const token = this.alive;
    const pace = this.sabotage && useGame.getState().game?.phase === "play" ? SHOT.botSabotage : SHOT.bot;
    useGame.setState({ opponentThinking: true });
    for (let attempt = 0; token === this.alive; attempt++) {
      // Let whatever is on the table finish before (re)planning.
      while (this.busy) {
        await sleep(0.05);
        if (token !== this.alive) return;
      }
      if (await this.botShot(token, attempt === 0 ? pace : SHOT.bot)) return;
    }
  }

  /** One plan: think, walk, line up, shoot. False if it was disturbed before the strike. */
  private async botShot(token: number, pace: { thinkMin: number; walkTime: number; aimTime: number }): Promise<boolean> {
    const engine = this.engine;
    if (!engine) return true;
    const plan = this.itemCount;
    rt.cue.visible = false;
    rt.other.anim = "idle";
    if (!(await this.botWait(pace.thinkMin, token, plan))) return false;
    while (rt.other.gesture) if (!(await this.botWait(0.05, token, plan))) return false; // still busy mocking you
    const s = useGame.getState();
    const move = engine.botMove(s.botLevel, (Date.now() & 0xffff) + (s.game?.shot_number ?? 0) * 977);
    if (move.place) {
      engine.placeCue(move.place);
      useGame.setState({ game: engine.state() });
    }
    const cue = engine.state().balls[0].pos;
    const stand = standPoint(cue.x, cue.z, move.shot.angle);
    rt.other.target = rt.other.pos.clone().set(stand.x, 0, stand.z);
    rt.other.targetYaw = stand.yaw;
    if (!(await this.botWait(pace.walkTime, token, plan))) return false;
    while (!botArrived()) if (!(await this.botWait(0.05, token, plan))) return false;

    // Line up: sweep the cue toward the chosen angle, then pull back.
    rt.cue.owner = rt.other;
    rt.cue.visible = true;
    const from = move.shot.angle + (Math.random() - 0.5) * 0.5;
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const e = 1 - (1 - k) * (1 - k);
      rt.cue.angle = from + wrapAngle(move.shot.angle - from) * e;
      rt.cue.pull = k > 0.6 ? ((k - 0.6) / 0.4) * move.shot.power : 0;
      rt.other.anim = "aim";
      if (!(await this.botWait(pace.aimTime / steps, token, plan))) return false;
    }
    useGame.setState({ opponentThinking: false, control: "shooting" });
    this.enqueue(async () => {
      const outcome = await this.playShot(engine, move.shot);
      if (!outcome) return;
      rt.other.anim = "idle";
      this.settleSolo(outcome);
    });
    return true;
  }

  /** The bot's chance to spoil the player's shot: one roll per shot, some seconds in. */
  private async botMischief(shotNumber: number): Promise<void> {
    if (!this.sabotage) return;
    const token = this.alive;
    await sleep(ITEM.botDelay.min + Math.random() * (ITEM.botDelay.max - ITEM.botDelay.min));
    for (;;) {
      const s = useGame.getState();
      if (token !== this.alive || s.game?.shot_number !== shotNumber || s.game.phase !== "play") return;
      if (s.control === "shooting" && !s.itemPhase) return; // too late, the shot is off
      const stroking = s.control === "aim" && (rt.mouse.down || rt.cue.pull > 0.01);
      if (!this.busy && !stroking && !s.paused) break;
      await sleep(0.1);
    }
    const use = this.engine?.botItem(useGame.getState().botLevel, (Math.random() * 0xffffffff) >>> 0);
    if (use) this.playSolo(use, false);
  }

  // ---- Online ---------------------------------------------------------------

  private get info(): TableInfo {
    const { table } = useGame.getState();
    return useHall.getState().tables[table];
  }

  private get alone(): boolean {
    return this.net !== null && this.info.mode === "alone";
  }

  /** Who shoots next on that side. */
  private upName(side: number): string {
    return useGame.getState().seats[side]?.name ?? "the other side";
  }

  private teamText(side: number): string {
    return teamName(useGame.getState().teams[side]) || "The other side";
  }

  /** Who plays here, for the HUD and the bodies. */
  syncSeats(): void {
    if (!this.net) return;
    const { info } = this;
    const { myId } = useHall.getState();
    const seat = (userId: string | null): SeatInfo | null => {
      const p = personById(userId);
      return p ? { userId: p.user.id, name: nameById(userId), avatar: p.user.avatar, connected: p.connected } : null;
    };
    const teams = [0, 1].map((side) => sideUsers(info, side).flatMap((id) => seat(id) ?? [])) as [SeatInfo[], SeatInfo[]];
    const mine = seatOf([info], myId);
    seatBodies(info.table, info);
    useGame.setState({
      teams,
      seats: [seat(info.up[0]) ?? teams[0][0] ?? null, seat(info.up[1]) ?? teams[1][0] ?? null],
      mySeat: mine ? mine.side : -1,
      up: !!mine && info.up[mine.side] === myId,
    });
  }

  /** Nothing plays, so news about who is here can show at once. */
  get still(): boolean {
    return !this.busy;
  }

  /** You are at this table now: everything about it comes from its log. */
  showTable(table: number, log: TableLog): void {
    this.alive += 1;
    this.clearSteps();
    const info = useHall.getState().tables[table];
    const rules = log.game?.rules ?? info.rules;
    setTable(rules, TABLE_SPOTS[table]);
    resetStats();
    useGame.setState({ table, rules, game: null, control: "walk", banner: null, power: 0, selectedItem: null, itemPhase: null, reward: null, rewardStatus: "idle", canStepUp: false });
    this.syncSeats();
    const r = log.rolling;
    if (r) this.onShot(r);
    else this.onTable(log.game);
  }

  /** The server's word on this table: a new rack, somebody came or went, or nobody plays. */
  onTable(game: GameState | null): void {
    this.enqueue(() => this.takeState(game));
  }

  private takeState(game: GameState | null): void {
    const before = useGame.getState().game;
    const rules = game?.rules ?? this.info.rules;
    if (rules !== useGame.getState().rules) {
      setTable(rules, TABLE_Z);
      useGame.setState({ rules });
    }
    if (!game) {
      this.standUp();
      useGame.setState({ game: null, control: "walk", itemPhase: null });
      return this.syncSeats();
    }
    const fresh = game.phase === "break" && (before === null || before.phase === "over");
    if (fresh) this.newRack();
    this.settle(game);
    const s = useGame.getState();
    if (fresh && (s.mySeat >= 0 || before)) {
      const mine = myTurn(s);
      showBanner(mine ? (isTouch() ? "You break. Walk to the table." : "You break. Press E at the table.") : `${this.upName(game.turn)} breaks.`, "info");
    } else if (before && before.phase !== "over" && game.phase === "over" && game.winner !== null && !this.alone) {
      // It ended without a shot being shown here: everybody on one side left, or we were cut off.
      showBanner(s.mySeat === game.winner ? "The rack is yours." : `${this.teamText(game.winner)} won the rack.`, s.mySeat === game.winner ? "win" : "info");
      bus.emit("game:over", { winnerSeat: game.winner });
    }
  }

  onCuePlaced(m: { x: number; z: number }): void {
    this.enqueue(() => {
      const engine = this.engine;
      if (!engine || !useGame.getState().game) return;
      engine.placeCue({ x: m.x, z: m.z });
      useGame.setState({ game: engine.state() });
      if (useGame.getState().control === "placing") this.enterAim();
    });
  }

  /** A shot somebody here just played, or one that was rolling when you came. */
  onShot(r: Rolling): void {
    if (r.by === rt.me.userId) this.shotSent = false;
    this.waitingShots.add(r.seq);
    if (r.knocks.length) this.earlyKnocks.set(r.seq, r.knocks);
    if (r.result) this.results.set(r.seq, r.result);
    this.enqueue(() => this.replayShot(r));
  }

  onShotResult(seq: number, result: Result): void {
    if (this.waitingShots.has(seq)) this.results.set(seq, result);
    // Its shot already played (or was never seen): only the state is news.
    else this.enqueue(() => this.settle(result.state));
  }

  private async replayShot(r: Rolling): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    engine.loadState(r.before);
    const before = engine.state();
    rt.cue.owner = bodyOfUser(r.by);
    rt.placing.active = false;
    useGame.setState({ game: before, control: "shooting", power: 0 });
    // Late by more than it takes to get here: somebody was on the way already.
    const late = since(r);
    const outcome = await this.playShot(engine, r.shot, r.seq, late > LATE ? late : 0);
    if (!outcome) return;
    const end = this.results.get(r.seq) ?? { state: engine.state(), outcome };
    this.earlyKnocks.delete(r.seq);
    this.results.delete(r.seq);
    this.waitingShots.delete(r.seq);
    rt.cue.visible = false;
    this.announce(end.outcome ?? outcome, end.state);
    this.settle(end.state); // authoritative snap
  }
}

export const director = keep("director", () => new Director());
