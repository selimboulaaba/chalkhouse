// The room you share with others, as the server tells it: who is there, what happens at each of the
// three tables, chat and music. Keeps the log of every table, lets the director play the one you are
// at and the side tables play the rest.

import type { RewardGrant } from "@/lib/economy";
import { parseRules } from "@/lib/games";
import { useProfile } from "@/lib/profile";
import { useSession } from "@/lib/session";
import { PROTOCOL, type BotLevel, type ClientMessage, type MoveJson, type RoomPerson, type ServerMessageOf, type ServerMessageType, type TableMode } from "@/lib/types";
import { handModel } from "../scene/items/ItemModel";
import { PROP_DELAY, propSync } from "../scene/room/propSync";
import { roomToast, useRoom } from "../scene/room/store";
import { WALK } from "./constants";
import { bus } from "./events";
import { director, type Net } from "./director";
import { performOther } from "./emotes";
import { nearestTable } from "./geometry";
import { startGesture } from "./gestures";
import { sentence } from "./items";
import { addChat, displayName, inMs, isHuman, nameById, personById, players, resetHall, seatOf, setTableInfo, useHall } from "./hallStore";
import { keep } from "./keep";
import type { GameState, ItemUse, ItemOutcome, ShotOutcome } from "./pool";
import type { Rules } from "@/lib/games";
import { newBody, rt, type AvatarRuntime } from "./runtime";
import { bodyOfSlot, bodyOfUser } from "./sides";
import { closeSideTables, openSideTables, sideTables, type SideTable } from "./sideTable";
import { isMyTurn, useGame } from "./store";

/** Further than this (m) from where they were drawn isn't a walk: put them there. */
const TELEPORT = 3;

const game = (g: unknown) => g as GameState;
const sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));

class Hall {
  private net: Net | null = null;
  private roomId: string | null = null;
  private offs: (() => void)[] = [];
  private session = 0;

  async enter(roomId: string, net: Net): Promise<void> {
    this.leave();
    const session = this.session;
    resetHall();
    if (!(await director.startOnline(net)) || session !== this.session) return;
    await openSideTables(() => session !== this.session);
    if (session !== this.session) return;
    this.net = net;
    this.roomId = roomId;
    sideTables[0].sleep();
    useHall.setState({ roomId, myId: useSession.getState().user?.id ?? null });
    rt.me.userId = useHall.getState().myId;
    propSync.start(net);
    void useProfile.getState().refresh().catch(() => {});
    const on = <T extends ServerMessageType>(type: T, f: (m: ServerMessageOf<T>) => void) => this.offs.push(net.on(type, f));
    // The players decide what comes next as soon as the last ball has dropped.
    this.offs.push(
      bus.on("game:over", () => {
        const { tables, myId } = useHall.getState();
        const { table } = useGame.getState();
        if (seatOf([tables[table]], myId)) useHall.setState({ panel: table });
      }),
    );
    on("room_state", (m) => this.onRoom(m));
    on("table_state", (m) => this.onTable(m));
    on("moves", (m) => m.m.forEach((v) => this.onMove(v)));
    on("shot", (m) => this.onShot(m));
    on("shot_result", (m) => this.onResult(m));
    on("knocked", (m) => this.onKnocked(m));
    on("item_used", (m) => this.onItem(m));
    on("cue_placed", (m) => {
      this.table(m.table)?.placed(m.x, m.z);
      if (this.isFocus(m.table)) director.onCuePlaced(m);
    });
    on("chalk", (m) => {
      const who = this.other(m.user_id);
      // Picking the chalk up may still be playing here; an item being used goes first.
      if (who && !who.gesture?.item) startGesture(who, "chalk");
    });
    on("emote", (m) => {
      // No sooner than the things they pick up: the bottle has to be in the hand that drinks.
      void sleep(PROP_DELAY).then(() => {
        const who = session === this.session ? this.other(m.user_id) : null;
        if (who) performOther(who, m.name);
      });
    });
    on("props", (m) => propSync.receive(m));
    on("jukebox", (m) => useRoom.setState({ song: m.on ? { seed: m.seed, began: performance.now() / 1000 - m.at } : null }));
    on("profile", (m) => useProfile.getState().setProfile(m.profile));
    on("rewards", ({ grant }: { grant: RewardGrant }) => {
      useProfile.getState().setProfile(grant.profile);
      useGame.setState({ reward: grant, rewardStatus: "idle" });
    });
    on("chat", (m) => addChat(m.user_id, m.text));
    on("kicked", (m) => this.sendOut(m.ban ? "You were banned" : "You were sent out", m.ban ? "The host banned you from this room." : "The host sent you out of this room. You can come back with the code."));
    on("error", (m) => {
      // Before the first room_state the only thing we asked for was to come in.
      if (useHall.getState().people.length === 0) this.sendOut("You can't come in", sentence(m.msg));
      else director.onError(m.msg ?? "Something went wrong");
    });
    this.send({ t: "join_room", room_id: roomId, v: PROTOCOL });
  }

  leave(): void {
    this.session += 1;
    this.offs.forEach((off) => off());
    this.offs = [];
    if (this.net) this.send({ t: "leave_room" });
    this.net = null;
    this.roomId = null;
    director.stop();
    closeSideTables();
    resetHall();
  }

  private sendOut(title: string, text: string): void {
    this.send({ t: "leave_room" }); // so a new connection doesn't try to come back in
    useHall.setState({ gone: { title, text }, panel: null, typing: false });
  }

  private send(m: ClientMessage): void {
    this.net?.send(m);
  }

  // ---- What you ask for -------------------------------------------------------

  /** `bots` of this level take every place that's left. */
  open(table: number, rules: Rules, mode: TableMode, sabotage: boolean, bots?: BotLevel): void {
    this.send({ t: "table_open", table, rules, mode, sabotage, ...(bots && { bots }) });
  }
  addBot(side: number, level: BotLevel): void {
    this.send({ t: "bot_add", side, level });
  }
  removeBot(userId: string): void {
    this.send({ t: "bot_remove", user_id: userId });
  }
  sit(table: number, side?: number): void {
    this.send({ t: "table_sit", table, ...(side !== undefined && { side }) });
  }
  queue(table: number, on: boolean): void {
    this.send({ t: "table_queue", table, on });
  }
  answer(userId: string, yes: boolean): void {
    this.send({ t: "table_answer", user_id: userId, yes });
  }
  ready(): void {
    this.send({ t: "table_ready" });
  }
  leaveTable(): void {
    this.send({ t: "table_leave" });
  }
  kick(userId: string, ban: boolean): void {
    this.send({ t: "kick", user_id: userId, ban });
  }
  setPublic(on: boolean): void {
    this.send({ t: "room_public", on });
  }
  say(text: string): void {
    if (text.trim()) this.send({ t: "chat", text: text.trim() });
  }

  // ---- People -------------------------------------------------------------------

  private other(userId: string): AvatarRuntime | null {
    const b = bodyOfUser(userId);
    return b === rt.me ? null : b;
  }

  private onRoom(m: ServerMessageOf<"room_state">): void {
    if (m.room_id !== this.roomId) return;
    const before = useHall.getState().people;
    const me = m.people.find((p) => p.slot === m.you);
    rt.me.slot = m.you;
    rt.me.userId = me?.user.id ?? null;
    const old = rt.people;
    rt.people = m.people.flatMap((p): AvatarRuntime[] => {
      if (p.slot === m.you) return [];
      const body = old.find((b) => b.slot === p.slot && b.userId === p.user.id) ?? Object.assign(newBody(p.slot), { userId: p.user.id, visible: false });
      // They show up again with their next move.
      if (!p.connected) body.visible = false;
      return [body];
    });
    useHall.setState({ code: m.code, name: m.name, public: m.public, host: m.host, myId: rt.me.userId, you: m.you, people: m.people, voice: m.voice });
    this.news(before, m.people);
    // A cue that somebody was aiming with goes with them.
    for (const cue of [rt.cue, ...sideTables.map((t) => t.cue)])
      if (cue.owner && cue.strike < 0 && cue.owner !== rt.me && !rt.people.includes(cue.owner)) Object.assign(cue, { owner: null, visible: false });
    propSync.people(m.people, m.you);
    for (const t of sideTables) t.show();
    // Names, and who is here at the table in front of you.
    if (director.still) director.syncSeats();
  }

  /** Somebody came or left. Bots come with their game, which is news enough. */
  private news(before: RoomPerson[], now: RoomPerson[]): void {
    if (before.length === 0) return;
    for (const p of now.filter(isHuman)) {
      const was = before.find((b) => b.user.id === p.user.id);
      const { tables } = useHall.getState();
      const seat = seatOf(tables, p.user.id);
      if (!was) roomToast(`${displayName(p.user)} came in.`);
      else if (was.connected && !p.connected && seat && tables[seat.table].stage === "playing" && seat.table === useGame.getState().table)
        roomToast(`${displayName(p.user)} lost the connection. They have 2 minutes to come back.`);
    }
    for (const b of before.filter(isHuman)) if (!now.some((p) => p.user.id === b.user.id)) roomToast(`${displayName(b.user)} left.`);
  }

  private onMove(v: MoveJson): void {
    const body = bodyOfSlot(v.s);
    if (!body || body === rt.me) return;
    if (!personById(body.userId)?.connected) return;
    if (!body.visible || Math.hypot(body.pos.x - v.x, body.pos.z - v.z) > TELEPORT) {
      body.pos.set(v.x, 0, v.z);
      body.yaw = v.y;
      body.visible = true;
    }
    body.target = body.target ?? body.pos.clone();
    body.target.set(v.x, 0, v.z);
    body.targetYaw = v.y;
    // Whether they move shows in where they are.
    body.crouching = v.a === "crouch";
    body.anim = v.a === "aim" ? "aim" : body.anim === "walk" || body.anim === "jog" ? body.anim : "idle";
    body.wants = v.i && handModel(v.i) ? v.i : null;
    this.onAim(body, v.c);
  }

  private onAim(body: AvatarRuntime, c: MoveJson["c"]): void {
    if (body.table < 0) return;
    const s = useGame.getState();
    const focus = body.table === s.table;
    const side = sideTables[body.table];
    const cue = focus ? rt.cue : side?.cue;
    const busy = focus ? s.control === "shooting" || s.itemPhase === "shock" : side?.balls.playback !== null;
    if (!cue || busy || cue.strike >= 0) return;
    if (!c) {
      // They stood up from the shot, maybe to throw something: the cue goes with them.
      if (cue.owner === body) cue.visible = false;
      return;
    }
    const g = focus ? s.game : side.game;
    if (!g || g.phase === "over" || !body.up || g.turn !== body.side || (focus && isMyTurn())) return;
    Object.assign(cue, { owner: body, visible: true, angle: c[0], pull: c[1] });
  }

  // ---- Tables -------------------------------------------------------------------

  private table(n: number): SideTable | undefined {
    return sideTables[n];
  }
  private isFocus(n: number): boolean {
    return useGame.getState().table === n;
  }

  private onTable(m: ServerMessageOf<"table_state">): void {
    const side = this.table(m.table);
    if (!side) return;
    const before = useHall.getState().tables[m.table];
    const { myId } = useHall.getState();
    setTableInfo(m.table, {
      stage: m.stage,
      rules: parseRules(m.rules),
      mode: m.mode,
      sabotage: m.sabotage,
      places: m.places,
      up: m.up,
      queue: m.queue,
      asks: m.asks,
      nextAt: inMs(m.next_in),
      clockAt: inMs(m.clock),
    });
    const { log } = side;
    log.game = m.game && game(m.game);
    // After a hiccup in the connection it may be on screen already.
    const coming = m.rolling && log.rolling?.seq !== m.seq ? m.rolling : null;
    if (coming) {
      const { shot, knocks, before: state, at } = coming;
      const turn = game(state).turn;
      log.rolling = { shot, knocks, before: game(state), seq: m.seq, by: null, side: turn, began: performance.now() - at * 1000, result: { state: game(m.game), outcome: null } };
    } else if (!log.game || log.game.phase === "break") log.rolling = null;

    const now = useHall.getState().tables[m.table];
    const mine = seatOf([now], myId);
    if (mine && !seatOf([before], myId)) {
      useHall.setState({ panel: null });
      const joined = before.stage === "playing" && now.stage === "playing" && now.mode !== "alone";
      roomToast(joined ? "You play on in place of the bot." : now.mode === "alone" ? "The table is yours. Have fun." : "You have a place at this table.");
    } else if (mine && before.stage === "playing" && now.stage === "playing") {
      // Nobody else can come in during a rack.
      const old = players(before);
      for (const id of players(now)) if (!old.includes(id)) roomToast(`${nameById(id)} takes the place of a bot.`);
    }
    // The next rack is on.
    if (mine && now.stage === "playing" && before.stage !== "playing" && useHall.getState().panel === m.table) useHall.setState({ panel: null });
    if (mine && !this.isFocus(m.table)) return this.focus(m.table);
    if (!this.isFocus(m.table)) return coming ? side.shot() : side.show();
    const { rolling } = log;
    if (coming && rolling) director.onShot(rolling);
    else director.onTable(log.game);
  }

  private onShot(m: ServerMessageOf<"shot">): void {
    const side = this.table(m.table);
    if (!side) return;
    side.log.rolling = { shot: m.shot, knocks: [], before: game(m.state_before), seq: m.seq, by: m.by, side: m.shooter, began: performance.now(), result: null };
    setTableInfo(m.table, { clockAt: null });
    if (this.isFocus(m.table)) director.onShot(side.log.rolling);
    else side.shot();
  }

  private onResult(m: Pick<ServerMessageOf<"shot_result">, "table" | "seq" | "state" | "outcome" | "up" | "clock">): void {
    const side = this.table(m.table);
    if (!side) return;
    const result = { state: game(m.state), outcome: m.outcome as ShotOutcome };
    side.log.game = result.state;
    if (side.log.rolling?.seq === m.seq) side.log.rolling.result = result;
    setTableInfo(m.table, { up: m.up, clockAt: inMs(m.clock) });
    if (this.isFocus(m.table)) director.onShotResult(m.seq, result);
    else side.show();
  }

  private onKnocked(m: ServerMessageOf<"knocked">): void {
    const side = this.table(m.table);
    if (!side) return;
    const r = side.log.rolling;
    if (r?.seq === m.seq) r.knocks = m.knocks;
    const result = { state: game(m.state), outcome: m.outcome as ShotOutcome };
    side.log.game = result.state;
    if (r?.seq === m.seq) r.result = result;
    setTableInfo(m.table, { up: m.up, clockAt: inMs(m.clock) });
    if (this.isFocus(m.table)) director.onKnocked({ ...m, state: result.state, outcome: result.outcome });
    else side.knocked();
  }

  private onItem(m: ServerMessageOf<"item_used">): void {
    const side = this.table(m.table);
    if (!side) return;
    const use = { ...m, use: m.use as ItemUse, outcome: m.outcome as ItemOutcome, state: game(m.state), state_before: game(m.state_before) };
    side.log.game = use.state;
    side.log.rolling = null;
    if (this.isFocus(m.table)) director.onItemUsed(use);
    else side.item(use);
  }

  // ---- Where you are --------------------------------------------------------------

  private focus(n: number): void {
    const old = sideTables[useGame.getState().table];
    sideTables[n].sleep();
    useHall.setState({ focus: n });
    director.showTable(n, sideTables[n].log);
    old?.wake();
  }

  /** Every frame. */
  update(dt: number): void {
    if (!this.net) return;
    for (const t of sideTables) t.update(dt);
    const s = useHall.getState();
    const mine = seatOf(s.tables, s.myId);
    const at = nearestTable(rt.me.pos.x, rt.me.pos.z, useGame.getState().table);
    const focus = mine ? mine.table : at.table;
    if (focus !== useGame.getState().table) this.focus(focus);
    // The panel is about a table you can touch, your own or another one.
    const near = at.distance < WALK.reach;
    const spot = near ? at.table : null;
    if (spot !== s.near) useHall.setState({ near: spot });
  }

  /** E or a tap at a table: get down on your shot, or see what can be done here. */
  touchTable(): void {
    const g = useGame.getState();
    const { near, tables, myId, panel } = useHall.getState();
    if (panel !== null) return useHall.setState({ panel: null });
    const own = seatOf(tables, myId);
    if (isMyTurn() && g.game?.phase !== "over" && near === g.table && own) return director.stepUp();
    // Between racks you can decide from anywhere.
    if (own && near === null && tables[own.table].stage !== "playing") useHall.setState({ panel: own.table });
    if (near !== null) useHall.setState({ panel: near });
  }
}

export const hall = keep("hall", () => new Hall());
