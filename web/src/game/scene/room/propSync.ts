// The things in the room, online. Whoever touched one last owns it: their browser simulates it
// and streams where it is, the others play that back a moment later. `rev` goes up each time
// a thing changes hands, so late news about its previous owner is recognized and dropped.

import * as THREE from "three";
import type { PropEvent } from "@/lib/types";
import { keep } from "../../core/keep";
import { shakeBall } from "../../core/eightball";
import { GESTURES, startGesture, throwOf } from "../../core/gestures";
import { twoHanded } from "../../core/hands";
import { rt } from "../../core/runtime";
import { bodyOfSlot } from "../../core/sides";
import { mayTouch, nameById } from "../../core/hallStore";
import { heardAt } from "../../systems/ear";
import { impactSound, isSurface, sound } from "../../systems/impacts";
import { ringBell } from "../../systems/itemSfx";
import { STARTLE_TIME } from "../items/mood";
import { dartScore } from "./darts";
import { BELL, BIN } from "./layout";
import { layProp, mountProp, removeProp, respawnProp, roomProps, roomToast, unmountProp, useRoom, type PropEntry } from "./store";

type Net = { send(msg: { t: "props"; ev: PropEvent[] }): void };
type PropsMsg = { slot: number; sync: boolean; ev: PropEvent[] };
type Placing = Exclude<PropEvent["st"], "grab" | "wind" | "slack" | "throw">;

/** Seconds between two places of something that moves, and between two messages. */
const SAMPLE = 0.05;
const FLUSH = 0.08;
/** How far behind the others' actions are shown: a message's worth, plus an uneven connection. */
const DELAY = 0.16;
export const PROP_DELAY = DELAY;
/** The other clock jumped (seconds): a reloaded page, or a connection that hung. */
const JUMP = 2;
/** Two places further apart than this (seconds) have a rest between them. */
const PAUSE = 0.3;
/** Sounds later than this (seconds) are left out: the tab was in the background. */
const STALE = 0.5;
const MAX_MESSAGE = 100;
/** Smaller moves than these don't count (meters, and 1 - cos of half the angle). */
const STILL = 0.004;
const STILL_TURN = 4e-5;
/** Something at rest that strayed this far (meters) for this long (seconds) is put back. */
const DRIFT = 0.05;
const DRIFT_TIME = 0.7;
/** Getting hit harder than this (m/s) makes you jump. */
const FLINCH = 1.5;
/** Seconds of a full wind-up, as in Interact.tsx. */
const WIND_UP = 0.8;
const TV_WAIT = 0.8;

type Track = {
  rev: number;
  /** Slot of whoever touched it last. */
  by: number;
  mine: boolean;
  /** Newest event sent or received. */
  last: PropEvent | null;
  /** Newest event of another player that is on screen. */
  shown: PropEvent | null;
  /** Following their stream, from `shown` to the next place. */
  moving: boolean;
  sentAt: number;
  still: number;
  drift: number;
  /** The prop was (re)created or its place came with the room: put it there. */
  fresh: boolean;
};

/** What one of the others sends. */
type Sender = {
  queue: PropEvent[];
  /** Our clock minus theirs, including the quickest trip a message made lately. */
  offset: number | null;
  /** They draw back their arm since then, or -1. */
  windingSince: number;
};

/** `on` of a prop that hit this person. */
export const hitOn = (slot: number): string => `${HIT}${slot}`;
const HIT = "you-";

const BELL_TOP = { x: BELL.x, y: BELL.y + 0.07, z: BELL.z };

const clock = () => performance.now() / 1000;
const round = (x: number, k: number) => Math.round(x * k) / k;
const isTv = (id: string) => id.startsWith("tv");

const pos = new THREE.Vector3();
const rot = new THREE.Quaternion();
const nextPos = new THREE.Vector3();
const nextRot = new THREE.Quaternion();

function load(e: PropEvent, p: PropEntry, outPos: THREE.Vector3, outRot: THREE.Quaternion): void {
  if (e.p) outPos.fromArray(e.p);
  else outPos.copy(p.body.translation());
  if (e.q) outRot.fromArray(e.q).normalize();
  else outRot.copy(p.body.rotation());
}

class PropSync {
  private net: Net | null = null;
  /** This server relays props, and has told us where they are. */
  private ready = false;
  private tracks = new Map<string, Track>();
  private out: PropEvent[] = [];
  private flushedAt = 0;
  private senders = new Map<number, Sender>();
  /** Slots of everybody who is connected, and of those who may touch things. */
  private here = new Set<number>();

  get online(): boolean {
    return this.net !== null;
  }

  start(net: Net): void {
    this.stop();
    this.net = net;
  }

  stop(): void {
    if (!this.net) return;
    this.net = null;
    this.ready = false;
    this.tracks.clear();
    this.out = [];
    this.senders.clear();
    this.here.clear();
    useRoom.setState({ othersHold: {}, touched: {} });
  }

  private sender(slot: number): Sender {
    let s = this.senders.get(slot);
    if (!s) this.senders.set(slot, (s = { queue: [], offset: null, windingSince: -1 }));
    return s;
  }

  /** What someone holds, as others see it. */
  private hold(slot: number, id: string | null): void {
    useRoom.setState((s) => {
      // In one hand at a time.
      const rest = Object.entries(s.othersHold).filter(([who, what]) => Number(who) !== slot && what !== id);
      return { othersHold: Object.fromEntries(id ? [...rest, [slot, id]] : rest) };
    });
  }

  private letGo(id: string): void {
    const held = Object.entries(useRoom.getState().othersHold).find(([, what]) => what === id);
    if (held) this.hold(Number(held[0]), null);
  }

  private track(id: string): Track {
    let t = this.tracks.get(id);
    if (!t) {
      t = { rev: 0, by: -1, mine: false, last: null, shown: null, moving: false, sentAt: 0, still: 0, drift: 0, fresh: false };
      this.tracks.set(id, t);
      useRoom.setState((s) => ({ touched: { ...s.touched, [id]: true } }));
    }
    return t;
  }

  // ---- What you do ----------------------------------------------------------

  /** You touched it last. */
  owns(id: string): boolean {
    return this.tracks.get(id)?.mine ?? false;
  }

  /** Somebody else touched it last, so their browser says where it is. */
  follows(id: string): boolean {
    const t = this.tracks.get(id);
    return !!t && !t.mine;
  }

  /** In somebody else's hand, even if you don't see it there yet. */
  inOtherHand(id: string): boolean {
    return this.follows(id) && this.tracks.get(id)?.last?.st === "held";
  }

  /** You touched `p`: from now on it is simulated here. */
  claim(p: PropEntry): void {
    if (!this.net || this.owns(p.id) || !mayTouch()) return;
    const t = this.track(p.id);
    this.letGo(p.id);
    Object.assign(t, { rev: t.rev + 1, by: rt.me.slot, mine: true, last: null, shown: null, moving: false, sentAt: 0, still: 0, fresh: false });
  }

  /** Tells the others where `p` is, if it's yours. */
  note(p: PropEntry, st: Placing, extra: { on?: string; v?: number } = {}): void {
    const track = this.tracks.get(p.id);
    if (!track?.mine) return;
    const at = p.body.translation();
    const r = p.body.rotation();
    const e: PropEvent = {
      t: clock(),
      id: p.id,
      rev: track.rev,
      st,
      p: [round(at.x, 1e3), round(at.y, 1e3), round(at.z, 1e3)],
      q: [round(r.x, 1e4), round(r.y, 1e4), round(r.z, 1e4), round(r.w, 1e4)],
    };
    if (extra.on !== undefined) e.on = extra.on;
    if (extra.v !== undefined) e.v = round(extra.v, 1e2);
    track.last = e;
    track.sentAt = e.t;
    track.still = 0;
    this.push(e);
  }

  /** Shows the others what your arm does with the prop `id`. */
  arm(st: "grab" | "wind" | "slack" | "throw", id: string, { at, v }: { at?: { x: number; y: number; z: number }; v?: number } = {}): void {
    if (!this.net) return;
    const e: PropEvent = { t: clock(), id, rev: 0, st };
    if (at) e.p = [at.x, at.y, at.z];
    if (v !== undefined) e.v = v;
    this.push(e);
  }

  private push(e: PropEvent): void {
    if (this.ready) this.out.push(e); // else everything is sent when the server says hello
  }

  // ---- What the others do -------------------------------------------

  receive(m: PropsMsg): void {
    if (!this.net) return;
    const own = m.slot === rt.me.slot;
    const from = this.sender(m.slot);
    if (m.sync) {
      if (!own) this.playAll(m.slot);
      for (const e of m.ev) {
        if (!this.accept(e, m.slot, own)) continue;
        const t = this.track(e.id);
        t.shown = own ? null : e;
        t.fresh = true;
      }
      // Yours comes last.
      if (!own) return;
      this.ready = true;
      // The server may have missed some of it, or restarted.
      this.announce();
      this.adoptLost();
      return;
    }
    if (own || m.ev.length === 0) return;
    const off = clock() - m.ev[m.ev.length - 1].t;
    if (from.offset !== null && Math.abs(off - from.offset) > JUMP) {
      this.playAll(m.slot);
      from.offset = null;
    }
    // Follows a slower connection bit by bit, a faster one at once.
    from.offset = from.offset === null ? off : Math.min(from.offset + 0.01, off);
    for (const e of m.ev) if (e.rev === 0 || this.accept(e, m.slot, false)) from.queue.push(e);
    if (from.queue.length > 1000) this.playAll(m.slot); // nobody is watching
  }

  /** Is this news? The same rule as in server/src/ws/props.rs. */
  private accept(e: PropEvent, slot: number, own: boolean): boolean {
    const t = this.track(e.id);
    if (e.rev < t.rev) return false;
    if (e.rev === t.rev) {
      if (slot === t.by) {
        if (own || (t.last && e.t <= t.last.t)) return false;
      } else if (t.by >= 0 && slot > t.by) return false;
    }
    const lost = t.mine && !own;
    Object.assign(t, { rev: e.rev, by: slot, mine: own, last: e });
    if (lost) {
      t.shown = null;
      if (rt.held === e.id) {
        // You both reached for it, and they were first.
        rt.held = null;
        useRoom.setState({ heldId: null, holding: null, charge: 0 });
        this.show(e, true);
      }
    }
    return true;
  }

  private announce(): void {
    const t = clock();
    for (const [id, track] of this.tracks) {
      if (!track.mine || !track.last) continue;
      const e: PropEvent = { ...track.last, t };
      delete e.on;
      delete e.v;
      if (e.st === "gone") e.v = Math.max(0, roomProps.get(id)?.respawnIn ?? 0);
      this.out.push(e);
    }
  }

  /** Who is in the room now. */
  people(people: readonly { slot: number; connected: boolean }[], you: number): void {
    this.here = new Set(people.filter((p) => p.connected && p.slot !== you).map((p) => p.slot));
    for (const slot of [...this.senders.keys()]) if (slot !== you && !this.here.has(slot)) this.playAll(slot);
    if (this.ready) this.adoptLost();
  }

  /** Somebody left: what they held goes back, and what they threw is for one of you to finish. */
  private adoptLost(): void {
    const first = ![...this.here].some((slot) => slot < rt.me.slot);
    for (const [id, t] of this.tracks) {
      const st = t.last?.st;
      if (t.mine || this.here.has(t.by) || (st !== "held" && st !== "move" && st !== "gone")) continue;
      this.letGo(id);
      const p = roomProps.get(id);
      if (!p || p.held && rt.held === id) continue;
      if (!first || !mayTouch()) {
        // Somebody else says where it goes. Until then it isn't in the hand of a ghost.
        if (st === "held" && p.held) {
          this.bringBack(p);
          respawnProp(p);
        }
        continue;
      }
      this.claim(p);
      if (st === "held") {
        this.bringBack(p);
        respawnProp(p);
        this.note(p, "home");
      } else if (st === "move") {
        unmountProp(p);
        p.body.wakeUp();
        this.note(p, "move");
      } else this.note(p, "gone", { v: Math.max(0, p.respawnIn) });
    }
  }

  /** Somebody threw the room's TV, and it's on its way or just came down. */
  tvThrown(): boolean {
    for (const [id, t] of this.tracks) if (isTv(id) && !t.mine && (t.last?.st === "move" || t.last?.st === "gone")) return true;
    return false;
  }

  /** Resolves when you have seen that TV come down. */
  async tvDown(): Promise<void> {
    const end = clock() + TV_WAIT;
    const down = () => [...this.tracks].some(([id, t]) => isTv(id) && t.shown?.st === "gone");
    while (this.net && !down() && clock() < end) await new Promise((r) => setTimeout(r, 15));
  }

  // ---- Showing it -----------------------------------------------------------

  /** The prop `id` was just created, in its usual place. */
  mounted(id: string): void {
    const t = this.tracks.get(id);
    if (t) t.fresh = true;
  }

  /** Per frame: plays what the others did, and sends what you did. */
  frame(dt: number): void {
    if (!this.net) return;
    const now = clock();
    for (const [id, t] of this.tracks) if (t.fresh) this.restore(id, t);

    for (const [slot, from] of this.senders) {
      if (from.offset === null) continue;
      const head = now - from.offset - DELAY;
      while (from.queue.length > 0 && from.queue[0].t <= head) this.play(from.queue.shift()!, head, slot);
      for (const [id, t] of this.tracks) if (t.moving && t.by === slot) this.glide(id, t, head);
    }

    const { othersHold } = useRoom.getState();
    for (const b of rt.people) {
      const since = this.senders.get(b.slot)?.windingSince ?? -1;
      b.charge = since >= 0 && othersHold[b.slot] ? Math.min(1, (now - since) / WIND_UP) : Math.max(0, b.charge - 0.08);
    }

    for (const [id, t] of this.tracks) {
      const p = roomProps.get(id);
      if (!p || p.held || p.mount || p.gone) continue;
      if (t.mine) this.sample(p, t, now, dt);
      else this.keepInPlace(p, t, dt);
    }

    if (this.out.length > 0 && now - this.flushedAt >= FLUSH) {
      this.flushedAt = now;
      this.net.send({ t: "props", ev: this.out.splice(0, MAX_MESSAGE) });
    }
  }

  private sample(p: PropEntry, t: Track, now: number, dt: number): void {
    if (t.last) {
      load(t.last, p, pos, rot);
      const still = pos.distanceTo(p.body.translation() as THREE.Vector3) < STILL && 1 - Math.abs(rot.dot(nextRot.copy(p.body.rotation()))) < STILL_TURN;
      if (still) {
        t.still += dt;
        if (t.still > PAUSE && t.last.st !== "rest") this.note(p, "rest");
        return;
      }
    }
    if (now - t.sentAt >= SAMPLE) this.note(p, "move");
  }

  /** Only its owner moves it for real. Here it may still get pushed by what is drawn a bit differently. */
  private keepInPlace(p: PropEntry, t: Track, dt: number): void {
    if (t.shown?.st !== "rest" || t.moving) return;
    load(t.shown, p, pos, rot);
    t.drift = pos.distanceTo(p.body.translation() as THREE.Vector3) > DRIFT ? t.drift + dt : 0;
    if (t.drift < DRIFT_TIME) return;
    t.drift = 0;
    layProp(p, pos, rot);
  }

  private play(e: PropEvent, head: number, slot: number): void {
    const from = this.sender(slot);
    switch (e.st) {
      case "wind":
        from.windingSince = clock();
        return;
      case "slack":
        from.windingSince = -1;
        return;
      case "grab":
      case "throw": {
        from.windingSince = -1;
        const who = bodyOfSlot(slot);
        if (!who || who.gesture?.item || head - e.t > STALE) return;
        who.charge = 0;
        const what = roomProps.get(e.id)?.kind ?? null;
        // "grab" of something already in the hand: using it.
        if (e.st === "grab" && what === "eightball" && useRoom.getState().othersHold[slot] === e.id) return shakeBall(who, e.v ?? -1, nameById(who.userId));
        if (e.id === "bell") return startGesture(who, "grab", { at: BELL_TOP, onRelease: () => ringBell(heardAt(BELL.x, BELL.y, BELL.z)) });
        if (e.st === "grab") startGesture(who, twoHanded(what) ? "lift" : "grab", { at: e.p ? { x: e.p[0], y: e.p[1], z: e.p[2] } : null });
        else {
          const kind = throwOf(what);
          startGesture(who, kind, { t: THREE.MathUtils.clamp(e.v ?? 0, 0, GESTURES[kind].cocked) });
        }
        return;
      }
    }
    const t = this.track(e.id);
    if (!t.mine && e.rev === t.rev && t.by === slot) this.show(e, head - e.t > STALE);
  }

  /** Catches up with everything received from this player, without a sound. */
  private playAll(slot: number): void {
    const from = this.sender(slot);
    for (const e of from.queue.splice(0)) this.play(e, Infinity, slot);
    from.windingSince = -1;
  }

  /** Visible, solid and in nobody's hand. */
  private bringBack(p: PropEntry): void {
    if (p.held || p.gone) p.body.setEnabled(true);
    p.held = p.gone = p.armed = p.flying = false;
    p.respawnIn = -1;
    p.tableTime = p.strandedTime = 0;
  }

  private show(e: PropEvent, silent: boolean): void {
    const t = this.track(e.id);
    const p = roomProps.get(e.id);
    t.shown = e;
    t.moving = e.st === "move";
    t.drift = 0;
    const { othersHold } = useRoom.getState();
    if (e.st === "held") {
      if (othersHold[t.by] !== e.id) this.hold(t.by, e.id);
      if (!p) return;
      this.bringBack(p);
      unmountProp(p);
      p.held = true;
      p.body.setEnabled(false);
      return;
    }
    this.letGo(e.id);
    if (!p) return;
    this.bringBack(p);
    load(e, p, pos, rot);
    if (e.st === "move") this.place(p);
    else if (e.st === "rest") layProp(p, pos, rot);
    else if (e.st === "mount") mountProp(p, pos, rot);
    else if (e.st === "home") respawnProp(p);
    else removeProp(p, e.v ?? 0);
    if (!silent && e.on) this.hear(p, e.on, e.v ?? 0, t.by);
  }

  private hear(p: PropEntry, on: string, speed: number, slot: number): void {
    const at = heardAt(pos.x, pos.y, pos.z);
    const who = nameById(bodyOfSlot(slot)?.userId);
    if (on === "score") {
      roomToast(`${who} hit the bin!`);
      return sound("bin", 0.6, heardAt(BIN.x, BIN.h, BIN.z));
    }
    if (on === "rolled") return roomToast(`${who} rolled a ${speed}`);
    if (on === "dartboard" && p.mount && p.kind === "dart") {
      roomToast(`${who}: ${dartScore(pos.x, pos.y)}`);
      return sound("board", 0.9, at);
    }
    if (on.startsWith(HIT)) {
      const victim = bodyOfSlot(Number(on.slice(HIT.length)));
      if (victim && speed > FLINCH) victim.startle = Math.max(victim.startle, STARTLE_TIME * 0.7);
      impactSound(p.kind, "body", speed, at);
    } else if (isSurface(on)) impactSound(p.kind, on, speed, at);
  }

  /** At `pos` and `rot`, out of the simulation: things only bounce off it once it lies still. */
  private place(p: PropEntry): void {
    if (!p.mount) return mountProp(p, pos, rot);
    p.mount.pos.copy(pos);
    p.mount.rot.copy(rot);
    p.body.setTranslation(pos, false);
    p.body.setRotation(rot, false);
  }

  /** Between the last place shown and the next one known. */
  private glide(id: string, t: Track, head: number): void {
    const p = roomProps.get(id);
    const a = t.shown;
    const b = this.sender(t.by).queue.find((e) => e.id === id && e.rev === t.rev && e.p && e.st !== "home" && e.st !== "gone");
    if (!p || !a || !b) return;
    load(a, p, pos, rot);
    load(b, p, nextPos, nextRot);
    const from = b.t - a.t > PAUSE ? b.t - SAMPLE : a.t;
    const k = b.t > from ? THREE.MathUtils.clamp((head - from) / (b.t - from), 0, 1) : 1;
    pos.lerp(nextPos, k);
    rot.slerp(nextRot, k);
    this.place(p);
  }

  /** Puts a prop that was just created where it belongs. */
  private restore(id: string, t: Track): void {
    const p = roomProps.get(id);
    const e = t.mine ? t.last : t.shown;
    if (!p) {
      if (!t.mine && e?.st === "held") this.show(e, true);
      if (!t.mine) t.fresh = e !== null;
      return;
    }
    t.fresh = false;
    if (!e || (t.mine && rt.held === id)) return;
    if (!t.mine) return this.show(e, true);
    // Yours, from before this page or canvas was loaded.
    if (e.st === "held") {
      respawnProp(p);
      this.note(p, "home");
    } else if (e.st === "move") {
      this.show({ ...e, st: "rest" }, true);
      p.body.wakeUp();
    } else this.show(e, true);
  }
}

export const propSync = keep("prop-sync", () => new PropSync());
