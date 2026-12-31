// Orchestrator (game-architecture): owns game flow for solo, practice and online play.
// Systems and React components read state; only the director advances it.

import { HEAD_SPOT_X, SHOT } from "./constants";
import { bus } from "./events";
import { standPoint, wrapAngle } from "./geometry";
import { PoolEngine, type BotLevel, type GameState, type Shot, type ShotOutcome, type ShotResult } from "./pool";
import { resetRuntime, rt } from "./runtime";
import { isMyTurn, resetGameStore, showBanner, useGame, type AvatarLook, type Mode, type SeatInfo } from "./store";

/** Minimal realtime surface the director needs (lib/realtime.ts provides it). */
export type Net = {
  send(msg: Record<string, unknown> & { t: string }): void;
  on(type: string, handler: (msg: any) => void): () => void; // eslint-disable-line @typescript-eslint/no-explicit-any
};

type ServerPlayer = { seat: number; user: { id: string; username: string | null; avatar: AvatarLook }; connected: boolean };

const sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));

class Director {
  private engine: PoolEngine | null = null;
  private alive = 0;
  private net: Net | null = null;
  private unsubs: (() => void)[] = [];
  private pendingResult: { state: GameState; outcome: ShotOutcome } | null = null;
  private playingSeq = -1;
  private matchId: string | null = null;
  private lastSent = 0;

  get currentMatchId(): string | null {
    return this.matchId;
  }

  async startSolo(mode: Exclude<Mode, "online">, level: BotLevel, me: SeatInfo): Promise<void> {
    const token = this.begin();
    resetGameStore();
    useGame.setState({ mode, botLevel: level, control: "loading" });
    const engine = await PoolEngine.create();
    if (token !== this.alive) return engine.dispose();
    this.engine = engine;
    rt.engine = engine;
    const bot: SeatInfo = { name: `House bot (${level})`, avatar: { color: "#8A8F98", hat: "cap", cue: "ebony" }, isBot: true };
    useGame.setState({
      mySeat: 0,
      seats: [me, mode === "bot" ? bot : null],
      game: engine.state(),
      control: "walk",
    });
    rt.other.visible = mode === "bot";
    showBanner("Walk to the table and press E to break", "info");
  }

  async startOnline(matchId: string, net: Net): Promise<void> {
    const token = this.begin();
    resetGameStore();
    useGame.setState({ mode: "online", control: "loading" });
    const engine = await PoolEngine.create();
    if (token !== this.alive) return engine.dispose();
    this.engine = engine;
    rt.engine = engine;
    this.net = net;
    this.matchId = matchId;
    this.unsubs.push(
      net.on("room_state", (m) => this.onRoomState(m)),
      net.on("avatar", (m) => {
        rt.other.target = rt.other.target ?? rt.other.pos.clone();
        rt.other.target.set(m.x, 0, m.z);
        rt.other.targetYaw = m.yaw;
        rt.other.anim = m.anim;
      }),
      net.on("aim", (m) => {
        if (useGame.getState().control === "shooting") return;
        rt.cue.owner = "other";
        rt.cue.visible = true;
        rt.cue.angle = m.angle;
        rt.cue.pull = m.power;
      }),
      net.on("cue_placed", (m) => {
        engine.placeCue({ x: m.x, z: m.z });
        useGame.setState({ game: engine.state() });
        if (isMyTurn()) this.enterAim();
      }),
      net.on("shot", (m) => this.onRemoteShot(m)),
      net.on("shot_result", (m) => {
        this.pendingResult = { state: m.state, outcome: m.outcome };
        if (this.playingSeq !== m.seq) this.flushResult();
      }),
      net.on("game_over", () => useGame.setState({ rematchRequested: false })),
      net.on("rematch_requested", (m) => {
        if (m.seat !== useGame.getState().mySeat) showBanner("Your friend wants a rematch", "info");
      }),
      net.on("error", (m) => showBanner(m.msg ?? "Something went wrong", "foul")),
    );
    net.send({ t: "join_room", match_id: matchId });
  }

  stop(): void {
    this.begin();
    resetGameStore();
  }

  private begin(): number {
    this.alive += 1;
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (this.net && this.matchId) this.net.send({ t: "leave_room" });
    this.net = null;
    this.matchId = null;
    this.pendingResult = null;
    this.engine?.dispose();
    this.engine = null;
    rt.engine = null;
    resetRuntime();
    return this.alive;
  }

  // ---- Player actions -------------------------------------------------------

  stepUp(): void {
    const s = useGame.getState();
    if (!this.engine || !s.game || s.control !== "walk" || !isMyTurn() || s.game.phase === "over") return;
    if (s.game.ball_in_hand) {
      const cue = s.game.balls[0];
      rt.placing.x = cue.on_table ? cue.pos.x : HEAD_SPOT_X;
      rt.placing.z = cue.on_table ? cue.pos.z : 0;
      rt.placing.active = true;
      useGame.setState({ control: "placing", overview: true });
      showBanner(s.game.kitchen_only ? "Place the cue ball behind the head string" : "Ball in hand: place the cue ball anywhere", "info");
      return;
    }
    this.enterAim();
  }

  private enterAim(): void {
    const s = useGame.getState();
    if (!s.game) return;
    const cue = s.game.balls[0].pos;
    rt.placing.active = false;
    rt.cue.angle = Math.atan2(cue.z - rt.me.pos.z, cue.x - rt.me.pos.x);
    rt.cue.pull = 0;
    rt.cue.visible = true;
    rt.cue.owner = "me";
    rt.cam.aimPitch = 0.22;
    useGame.setState({ control: "aim", overview: false, power: 0 });
  }

  standUp(): void {
    const s = useGame.getState();
    if (s.control !== "aim" && s.control !== "placing") return;
    rt.cue.visible = false;
    rt.placing.active = false;
    useGame.setState({ control: "walk", overview: false, power: 0 });
  }

  placeCue(x: number, z: number): void {
    const engine = this.engine;
    if (!engine || useGame.getState().control !== "placing") return;
    if (!engine.canPlaceCue({ x, z })) {
      showBanner("The cue ball can't go there", "foul");
      return;
    }
    if (this.net) {
      this.net.send({ t: "place_cue", x, z });
      return;
    }
    engine.placeCue({ x, z });
    useGame.setState({ game: engine.state() });
    this.enterAim();
  }

  setSpin(x: number, y: number): void {
    const m = Math.hypot(x, y);
    const k = m > 1 ? 1 / m : 1;
    useGame.setState({ spinX: x * k, spinY: y * k });
  }

  shoot(power: number): void {
    const s = useGame.getState();
    if (!this.engine || s.control !== "aim" || power < 0.02) return;
    const shot: Shot = { angle: wrapAngle(rt.cue.angle), power: Math.min(power, 1), spin_x: s.spinX, spin_y: s.spinY };
    useGame.setState({ control: "shooting", power: 0 });
    if (this.net) {
      rt.cue.pull = shot.power;
      this.net.send({ t: "shoot", shot });
      return;
    }
    const result = this.engine.applyShot(shot);
    this.play(shot, result, () => this.settleSolo(result.outcome));
  }

  /** Throttled aim/avatar broadcast for online play (called from the render loop). */
  broadcast(now: number): void {
    if (!this.net || now - this.lastSent < 80) return;
    this.lastSent = now;
    const c = useGame.getState().control;
    this.net.send({ t: "avatar", x: +rt.me.pos.x.toFixed(3), z: +rt.me.pos.z.toFixed(3), yaw: +rt.me.yaw.toFixed(3), anim: rt.me.anim });
    if (c === "aim") {
      const { spinX, spinY } = useGame.getState();
      this.net.send({ t: "aim", angle: rt.cue.angle, power: rt.cue.pull, spin_x: spinX, spin_y: spinY });
    }
  }

  rematch(): void {
    const s = useGame.getState();
    if (this.net) {
      this.net.send({ t: "rematch" });
      useGame.setState({ rematchRequested: true });
      return;
    }
    if (!this.engine) return;
    this.engine.reset();
    rt.ballDrop.fill(-1);
    useGame.setState({ game: this.engine.state(), control: "walk", banner: null });
    showBanner(s.mode === "bot" ? "New rack. Your break." : "New rack.", "info");
  }

  // ---- Playback and settling ------------------------------------------------

  private play(shot: Shot, result: ShotResult, onDone: () => void): void {
    rt.cue.angle = shot.angle;
    rt.cue.visible = true;
    rt.cue.strike = 0;
    rt.ballDrop.fill(-1);
    bus.emit("shot:strike", { power: shot.power });
    const token = this.alive;
    setTimeout(() => {
      if (token !== this.alive) return;
      rt.playback = {
        frames: result.frames,
        events: result.events,
        duration: result.duration,
        t: 0,
        nextEvent: 0,
        onDone: () => {
          rt.playback = null;
          if (token === this.alive) onDone();
        },
      };
    }, SHOT.strikeTime * 1000);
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
    if (s.mode === "bot" && game.phase !== "over" && game.turn === 1) void this.botTurn();
  }

  private announce(outcome: ShotOutcome, game: GameState): void {
    const mySeat = useGame.getState().mySeat;
    if (game.phase === "over" && game.winner !== null) {
      const won = game.winner === mySeat || useGame.getState().mode === "practice";
      showBanner(outcome.message || (won ? "You win" : "You lose"), won ? "win" : "lose");
      bus.emit("game:over", { winnerSeat: game.winner });
      return;
    }
    const tone = outcome.foul ? "foul" : outcome.continues ? "good" : "info";
    let text = outcome.message;
    if (!text) text = game.turn === mySeat ? "Your shot" : "Opponent's shot";
    else if (!outcome.continues && useGame.getState().mode !== "practice") text += game.turn === mySeat ? " Your shot." : " Opponent's shot.";
    showBanner(text, tone);
    bus.emit("turn:changed", { seat: game.turn });
  }

  private async botTurn(): Promise<void> {
    const token = this.alive;
    const engine = this.engine;
    if (!engine) return;
    useGame.setState({ opponentThinking: true });
    await sleep(SHOT.bot.thinkMin);
    if (token !== this.alive) return;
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
    await sleep(SHOT.bot.walkTime);
    if (token !== this.alive) return;

    // Line up: sweep the cue toward the chosen angle, then pull back.
    rt.cue.owner = "other";
    rt.cue.visible = true;
    const from = move.shot.angle + (Math.random() - 0.5) * 0.5;
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const e = 1 - (1 - k) * (1 - k);
      rt.cue.angle = from + wrapAngle(move.shot.angle - from) * e;
      rt.cue.pull = k > 0.6 ? ((k - 0.6) / 0.4) * move.shot.power : 0;
      rt.other.anim = "aim";
      await sleep(SHOT.bot.aimTime / steps);
      if (token !== this.alive) return;
    }
    useGame.setState({ opponentThinking: false, control: "shooting" });
    const result = engine.applyShot(move.shot);
    this.play(move.shot, result, () => {
      rt.other.anim = "idle";
      this.settleSolo(result.outcome);
    });
  }

  // ---- Online ---------------------------------------------------------------

  private onRoomState(m: {
    match_id: string;
    code: string;
    players: ServerPlayer[];
    game: GameState | null;
    your_seat: number | null;
    status: "waiting" | "playing" | "finished";
  }): void {
    const engine = this.engine;
    if (!engine || m.your_seat === null) return;
    // A rematch is a new match row: follow it so reconnects rejoin the right room.
    if (this.net && m.match_id && m.match_id !== this.matchId) {
      this.matchId = m.match_id;
      this.net.send({ t: "join_room", match_id: m.match_id });
      window.history.replaceState(null, "", `/play/online/${m.match_id}`);
      useGame.setState({ rematchRequested: false });
    }
    const seats: [SeatInfo | null, SeatInfo | null] = [null, null];
    for (const p of m.players) {
      seats[p.seat] = { userId: p.user.id, name: p.user.username ?? "Player", avatar: p.user.avatar, connected: p.connected };
    }
    const mySeat = m.your_seat;
    rt.other.visible = !!seats[1 - mySeat]?.connected;
    const patch: Partial<ReturnType<typeof useGame.getState>> = { seats, mySeat, matchCode: m.code };
    const s = useGame.getState();
    if (m.game && s.control !== "shooting") {
      engine.loadState(m.game);
      patch.game = engine.state();
      patch.control = patch.game.phase === "over" ? "over" : s.control === "loading" || s.control === "lobby" || s.control === "over" ? "walk" : s.control;
      if (s.control === "over" && patch.control === "walk") {
        rt.ballDrop.fill(-1);
        showBanner(patch.game.turn === mySeat ? "New rack. Your break." : "New rack. Opponent breaks.", "info");
      }
      if (s.control === "loading") showBanner(patch.game.turn === mySeat ? "You break. Press E at the table." : "Your friend breaks first.", "info");
    } else if (!m.game) {
      patch.control = "lobby";
    }
    useGame.setState(patch);
  }

  private onRemoteShot(m: { shot: Shot; seq: number; shooter: number; state_before: GameState }): void {
    const engine = this.engine;
    if (!engine) return;
    this.pendingResult = null;
    engine.loadState(m.state_before);
    const result = engine.applyShot(m.shot);
    this.playingSeq = m.seq;
    useGame.setState({ control: "shooting" });
    rt.cue.owner = m.shooter === useGame.getState().mySeat ? "me" : "other";
    this.play(m.shot, result, () => {
      this.playingSeq = -1;
      if (!this.pendingResult) this.pendingResult = { state: engine.state(), outcome: result.outcome };
      this.flushResult();
    });
  }

  private flushResult(): void {
    const engine = this.engine;
    const r = this.pendingResult;
    if (!engine || !r) return;
    this.pendingResult = null;
    engine.loadState(r.state); // authoritative snap
    const game = engine.state();
    rt.cue.visible = false;
    this.announce(r.outcome, game);
    useGame.setState({ game, control: game.phase === "over" ? "over" : "walk" });
  }
}

export const director = new Director();
