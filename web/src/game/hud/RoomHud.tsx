"use client";

// Everything on screen that only exists in rooms: the panel of a table, requests to join, the shot
// clock, chat, and who is here.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chosenRules, LEVEL_OPTIONS, sabotageOn, useLevelPref } from "@/app/_components/sabotagePref";
import { api, errorMessage } from "@/lib/api";
import { gameName, isSnooker, SNOOKER_REDS, type Rules } from "@/lib/games";
import { useKeyLabel } from "@/lib/keys";
import { useSettings } from "@/lib/settings";
import type { BotLevel, Friend, TableMode } from "@/lib/types";
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  IconButton,
  IconClose,
  IconCopy,
  IconHome,
  IconMore,
  IconPlay,
  IconSend,
  IconUsers,
  Kbd,
  Menu,
  SegmentedControl,
  toast,
  Toggle,
  type MenuEntry,
} from "@/ui";
import { hall } from "../core/hall";
import { canTakeOver, displayName, freePlaces, hasBot, isHuman, MODE_NAME, nameById, perSide, players, seatOf, sideUsers, toggleSilenced, useHall, type TableInfo } from "../core/hallStore";
import { atTable, rulesOf, tableName } from "../core/rooms";
import { myTurn, useGame } from "../core/store";
import { useTouch } from "../core/touch";
import hud from "./hud.module.css";
import { RewardSummary } from "./RewardSummary";
import styles from "./room.module.css";
import { Scoreboard } from "./Scoreboard";
import { VoiceBadge } from "./VoiceHud";

const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Whole seconds until `at` (performance.now() clock), or null. */
function useSecondsTo(at: number | null): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((at - performance.now()) / 1000)));
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 250);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [at]);
  return at === null ? null : left;
}

const useMySeat = () => {
  const tables = useHall((s) => s.tables);
  const myId = useHall((s) => s.myId);
  return seatOf(tables, myId);
};

// ---------------------------------------------------------------- The panel of a table

/** "bot" is 1 vs 1 with the bot on the other side. */
type Who = TableMode | "bot";

const MODES: { value: Who; label: string }[] = [
  { value: "alone", label: "Alone" },
  { value: "bot", label: "Bot" },
  { value: "singles", label: "1 vs 1" },
  { value: "doubles", label: "2 vs 2" },
];

const MODE_TEXT: Record<Who, string> = {
  bot: "1 vs 1 against the house bot. It starts right away, and somebody who joins later takes the bot's place.",
  alone: "Practice. You take every shot, and it pays no chips.",
  singles: "Starts as soon as somebody joins you.",
  doubles: "Partners take turns at the table. Bots can take the places nobody has, and people can take over from them at any time.",
};

function LevelPicker() {
  const [level, setLevel] = useLevelPref();
  return (
    <div className={styles.field}>
      <span className={styles.label}>Bot level</span>
      <SegmentedControl<BotLevel> aria-label="Bot level" fullWidth options={LEVEL_OPTIONS} value={level} onChange={setLevel} />
    </div>
  );
}

const useBots = (info: TableInfo): number => useHall((s) => players(info).filter((id) => s.people.find((p) => p.user.id === id)?.bot).length);

/** Choosing what a table plays. */
function Setup({ info, change, onDone }: { info: TableInfo; change?: boolean; onDone: () => void }) {
  const choices = rulesOf(info.table);
  // A free table starts from what you like to play.
  const liked = change ? info.rules : chosenRules();
  const [rules, setRules] = useState<Rules>(choices.includes(liked) ? liked : choices[0]);
  const bots = useBots(info);
  const company = useHall((s) => s.people.filter(isHuman).length > 1);
  const [who, setWho] = useState<Who>(change ? (bots > 0 && info.mode === "singles" ? "bot" : info.mode) : company ? "singles" : "bot");
  const mode: TableMode = who === "bot" ? "singles" : who;
  const [fill, setFill] = useState(change ? bots > 0 : !company);
  const [level] = useLevelPref();
  const withBots = who === "bot" || (who === "doubles" && fill);
  const [sabotage, setSabotage] = useState(change ? info.sabotage : sabotageOn());
  // Nobody can be left without a place.
  const people = players(info).length - bots;
  const fits = (m: Who) => !change || people <= (m === "alone" || m === "bot" ? 1 : 2 * perSide(m));
  return (
    <div className={styles.setup}>
      <div className={styles.field}>
        <span className={styles.label}>Game</span>
        <SegmentedControl<Rules>
          aria-label="Game"
          fullWidth
          options={choices.map((r) => ({ value: r, label: isSnooker(r) ? `${SNOOKER_REDS[r as keyof typeof SNOOKER_REDS]} reds` : capital(gameName(r)) }))}
          value={rules}
          onChange={setRules}
        />
      </div>
      <div className={styles.field}>
        <span className={styles.label}>Players</span>
        <SegmentedControl<Who> aria-label="Players" fullWidth options={MODES.map((m) => ({ ...m, disabled: !fits(m.value) }))} value={who} onChange={setWho} />
        <p className={styles.note}>{MODE_TEXT[who]}</p>
      </div>
      {who === "doubles" && <Toggle label="Fill up with bots" description="Off: wait for people. You can still add a bot later." checked={fill} onChange={setFill} alignEnd />}
      {withBots && <LevelPicker />}
      {mode !== "alone" && <Toggle label="Sabotage" description="Players may use items to ruin each other's shots." checked={sabotage} onChange={setSabotage} alignEnd />}
      <Button
        size="lg"
        icon={<IconPlay />}
        onClick={() => {
          hall.open(info.table, rules, mode, sabotage, withBots ? level : undefined);
          onDone();
        }}
      >
        {change ? "Play this instead" : mode === "alone" ? "Start practicing" : withBots ? "Start the game" : "Open the table"}
      </Button>
    </div>
  );
}

function Player({ id, ready, onRemove }: { id: string; ready?: boolean; onRemove?: () => void }) {
  const person = useHall((s) => s.people.find((p) => p.user.id === id));
  return (
    <div className={styles.player}>
      <Avatar avatar={person?.user.avatar} name={displayName(person?.user)} size={40} decorative />
      <span className={styles.name}>{displayName(person?.user)}</span>
      {person?.bot ? (
        <>
          <Badge>{capital(person.bot)}</Badge>
          {onRemove && <IconButton size="sm" label={`Send ${displayName(person.user)} away`} icon={<IconClose />} onClick={onRemove} />}
        </>
      ) : person && !person.connected ? <Badge tone="danger">Away</Badge> : ready ? <Badge tone="online">Ready</Badge> : null}
    </div>
  );
}

/** Who plays on which side, and the places that are left. */
function Sides({ info, canSit, canAdd }: { info: TableInfo; canSit: boolean; canAdd: boolean }) {
  useHall((s) => s.people); // who is a bot
  const [level] = useLevelPref();
  return (
    <div className={styles.sides}>
      {[0, 1].map((side) => (
        <div key={side} className={styles.side}>
          <span className={styles.label}>Side {side === 0 ? "A" : "B"}</span>
          {info.places[side].map((p) => p && <Player key={p.user_id} id={p.user_id} ready={info.stage !== "playing" && p.ready} onRemove={canAdd ? () => hall.removeBot(p.user_id) : undefined} />)}
          {canSit && (info.stage === "playing" || freePlaces(info, side) === 0) && hasBot(info, side) && (
            <Button size="sm" variant="secondary" onClick={() => hall.sit(info.table, side)}>
              Take the bot&rsquo;s place
            </Button>
          )}
          {freePlaces(info, side) > 0 &&
            (canAdd ? (
              <Button size="sm" variant="secondary" onClick={() => hall.addBot(side, level)}>
                Add a bot
              </Button>
            ) : canSit && info.stage !== "playing" ? (
              <Button size="sm" variant="secondary" onClick={() => hall.sit(info.table, side)}>
                Play here
              </Button>
            ) : (
              <span className={styles.note}>{freePlaces(info, side) === 1 ? "1 free place" : `${freePlaces(info, side)} free places`}</span>
            ))}
        </div>
      ))}
    </div>
  );
}

function Queue({ info }: { info: TableInfo }) {
  useHall((s) => s.people); // names
  if (info.queue.length === 0) return null;
  return <p className={styles.note}>Next in line: {info.queue.map(nameById).join(", ")}</p>;
}

function TablePanel({ info }: { info: TableInfo }) {
  const myId = useHall((s) => s.myId)!;
  const seat = useMySeat();
  const left = useSecondsTo(info.nextAt);
  const game = useGame((s) => (s.table === info.table ? s.game : null));
  const [changing, setChanging] = useState(false);
  const close = () => useHall.setState({ panel: null });
  const mine = seat?.table === info.table;
  const elsewhere = seat !== null && !mine;
  const bots = useBots(info);
  const place = mine ? info.places[seat.side][seat.place] : null;
  const who = players(info);
  const title = info.stage === "free" ? tableName(info.table) : `${capital(gameName(info.rules))}, ${MODE_NAME[info.mode].toLowerCase()}`;
  const queued = info.queue.includes(myId);
  const asked = info.asks.includes(myId);
  const full = freePlaces(info, 0) + freePlaces(info, 1) === 0;
  const open = info.stage === "waiting" || info.stage === "between";
  const takeOver = !mine && canTakeOver(info);
  const over = mine && game?.phase === "over" && game.winner !== null;

  let text: string;
  if (info.stage === "free") text = "This table is free. What do you want to play?";
  else if (info.stage === "waiting") text = full ? "Everybody is here. About to start." : "Waiting for players.";
  else if (info.stage === "between") text = info.mode === "alone" ? "The rack is cleared." : left !== null ? `The next rack starts in ${left} s with everybody who is ready.` : "Between racks.";
  else text = info.mode === "alone" ? `${nameById(who[0])} is practicing.` : "A rack is being played.";

  const body = () => {
    if (elsewhere) return <p className={styles.note}>You play at {atTable(seat.table)}. Finish or leave that game first.</p>;
    if (info.stage === "free" || changing) return <Setup info={info} change={info.stage !== "free"} onDone={() => setChanging(false)} />;
    return (
      <>
        {over && <Scoreboard order={info.mode === "alone" ? [0] : [seat.side, 1 - seat.side]} />}
        {over && info.mode !== "alone" && <RewardSummary />}
        {info.mode !== "alone" && <Sides info={info} canSit={takeOver || (!mine && open && !info.queue.length)} canAdd={mine && open} />}
        {mine && open && !full && info.mode !== "alone" && <LevelPicker />}
        {!mine && bots > 0 && !open && (
          <p className={styles.note}>{takeOver ? "Take a bot's place to play on from here, or wait for the next rack." : "A bot makes room for you in the next rack."}</p>
        )}
        {info.mode === "alone" && !mine && <Player id={who[0]} />}
        <Queue info={info} />
        {!mine && info.mode === "alone" && (
          <p className={styles.note}>{asked ? "You asked to join. They have to accept first." : "Watch from here, or ask to play against them. Their practice ends if they accept."}</p>
        )}
      </>
    );
  };

  const actions = () => {
    if (elsewhere || info.stage === "free" || changing) return changing ? <Button variant="ghost" onClick={() => setChanging(false)}>Back</Button> : null;
    if (mine)
      return (
        <>
          <Button
            variant="ghost"
            onClick={() => {
              hall.leaveTable();
              close();
            }}
          >
            {info.stage === "playing" && info.mode !== "alone" ? "Give up and leave" : "Leave the table"}
          </Button>
          {open && (
            <Button variant="secondary" onClick={() => setChanging(true)}>
              Change the game
            </Button>
          )}
          {open && !place?.ready && (
            <Button icon={<IconPlay />} onClick={() => hall.ready()}>
              {info.stage === "between" ? "Play again" : "I'm ready"}
            </Button>
          )}
          {open && place?.ready && <span className={styles.note}>{info.stage === "waiting" ? "Waiting for the others" : "You play the next rack"}</span>}
        </>
      );
    const waiting = info.mode === "alone" ? asked : queued;
    if (info.mode !== "alone" && open && !full && !info.queue.length) return null;
    return (
      <Button variant={waiting || takeOver ? "secondary" : "primary"} onClick={() => hall.queue(info.table, !waiting)}>
        {info.mode === "alone" ? (asked ? "Take it back" : "Ask to join") : queued ? "Leave the line" : "Play the next rack"}
      </Button>
    );
  };

  return (
    <Dialog open onClose={close} title={title} description={text} size="md" bodyClassName={styles.body} footer={actions() ?? undefined}>
      <div className={styles.stack}>{body()}</div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Around the table

/** In place of the prompts of a two-player game. */
export function OnlinePrompt() {
  const info = useHall((s) => s.tables[s.focus]);
  const near = useHall((s) => s.near);
  const tables = useHall((s) => s.tables);
  useHall((s) => s.people); // names
  const mine = useGame(myTurn);
  const sabotage = useGame((s) => s.game?.sabotage);
  const partner = useGame((s) => s.game?.phase !== "over" && s.game?.turn === s.mySeat && !s.up);
  const key = useSettings((s) => s.keys.stepUp[0] ?? s.keys.stepUp[1]);
  const label = useKeyLabel();
  const seat = useMySeat();
  const press = (text: string) => (
    <button type="button" className={`${hud.prompt} ${hud.interactive}`} onClick={() => hall.touchTable()}>
      <Kbd>{label(key)}</Kbd>
      <span>{text}</span>
    </button>
  );
  const say = (text: string) => <div className={`${hud.prompt} ${hud.promptMuted}`}>{text}</div>;

  if (seat) {
    if (info.stage === "waiting") {
      const ready = info.places[seat.side][seat.place]?.ready;
      const missing = freePlaces(info, 0) + freePlaces(info, 1);
      return press(ready || missing === 0 ? `Waiting for ${missing === 1 ? "1 player" : missing ? `${missing} players` : "the others"}` : "Waiting. Start with fewer");
    }
    if (info.stage === "between") return press(info.places[seat.side][seat.place]?.ready ? "Next rack soon" : info.mode === "alone" ? "New rack" : "Play again or leave");
    if (mine) return say("Walk up to the table to shoot");
    if (partner) return say("Your partner's shot");
    return say(sabotage ? "Their shot. Do your worst" : "Watch their shot, or walk around the table");
  }
  if (near === null) return say("Walk up to a table to play");
  const t = tables[near];
  if (t.stage === "free") return press("Play here");
  if (t.mode === "alone") return press("Ask to join");
  if (canTakeOver(t)) return press("Take a bot's place");
  return press(freePlaces(t, 0) + freePlaces(t, 1) > 0 && t.stage !== "playing" ? "Join the game" : "See who plays");
}

/** Only when it gets tight. */
const CLOCK_SHOWN = 20;

export function ClockPill() {
  const at = useHall((s) => s.tables[s.focus].clockAt);
  const left = useSecondsTo(at);
  const mine = useGame(myTurn);
  const name = useGame((s) => (s.game ? s.seats[s.game.turn]?.name : undefined));
  if (left === null || left > CLOCK_SHOWN) return null;
  return (
    <div className={styles.clock} data-mine={mine || undefined} role="timer">
      {mine ? `${left} s left to shoot` : `${name ?? "Player"}: ${left} s`}
    </div>
  );
}

/** Somebody wants to join your practice. Y and N work while the mouse looks around. */
export function AskCard() {
  const seat = useMySeat();
  const id = useHall((s) => (seat ? s.tables[seat.table].asks[0] : undefined));
  const name = useHall((s) => displayName(s.people.find((p) => p.user.id === id)?.user));
  const touch = useTouch((s) => s.on);
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.("input, textarea")) return;
      const k = e.key.toLowerCase();
      if (k === "y" || k === "n") hall.answer(id, k === "y");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);
  if (!id) return null;
  return (
    <div className={`${styles.ask} ${hud.interactive}`} role="alert">
      <span>{name} wants to play against you</span>
      <Button size="sm" onClick={() => hall.answer(id, true)}>
        {!touch && <Kbd>Y</Kbd>} Accept
      </Button>
      <Button size="sm" variant="ghost" onClick={() => hall.answer(id, false)}>
        {!touch && <Kbd>N</Kbd>} No
      </Button>
    </div>
  );
}

/** Where you are, while the table in front of you is empty. */
export function RoomBar() {
  const name = useHall((s) => s.name);
  const code = useHall((s) => s.code);
  const open = useHall((s) => s.public);
  const count = useHall((s) => s.people.filter(isHuman).length);
  if (!name) return null;
  return (
    <div className={styles.bar}>
      <span className={styles.barName}>{name}</span>
      <span className={styles.barMeta}>
        {open ? "Public room" : `Code ${code}`}, {count === 1 ? "only you" : `${count} people`}
      </span>
    </div>
  );
}

/** Next to the menu button. */
export function RoomButtons() {
  const online = useHall((s) => s.roomId !== null);
  const touch = useTouch((s) => s.on);
  if (!online) return null;
  return (
    <>
      <IconButton label="Room and people" icon={<IconUsers />} variant="solid" onClick={() => useHall.setState({ info: true })} />
      {touch && <IconButton label="Write a message" icon={<IconSend />} variant="solid" onClick={() => useHall.setState({ typing: true })} />}
    </>
  );
}

// ---------------------------------------------------------------- Chat

const CHAT_MAX = 200;
/** How long a message stays on screen when you aren't writing (ms). */
const LINE_MS = 12_000;

function Line({ name, text, at, keep }: { name: string; text: string; at: number; keep: boolean }) {
  const [old, setOld] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOld(true), Math.max(0, at + LINE_MS - performance.now()));
    return () => clearTimeout(t);
  }, [at]);
  if (old && !keep) return null;
  return (
    <p className={styles.line}>
      <strong>{name}</strong> {text}
    </p>
  );
}

export function ChatLog() {
  const chat = useHall((s) => s.chat);
  const typing = useHall((s) => s.typing);
  const online = useHall((s) => s.roomId !== null);
  const touch = useTouch((s) => s.on);
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [chat, typing]);
  if (!online) return null;
  const done = () => {
    setText("");
    useHall.setState({ typing: false });
  };
  return (
    <div className={styles.chat} data-touch={touch || undefined} data-typing={typing || undefined}>
      <div ref={list} className={styles.lines} role="log" aria-label="Chat">
        {chat.slice(typing ? -40 : -5).map((c) => (
          <Line key={c.id} name={c.name} text={c.text} at={c.at} keep={typing} />
        ))}
      </div>
      {typing && (
        <form
          className={styles.say}
          onSubmit={(e) => {
            e.preventDefault();
            hall.say(text);
            done();
          }}
        >
          <input
            autoFocus
            className={styles.input}
            aria-label="Message"
            placeholder="Say something to the room"
            maxLength={CHAT_MAX}
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              done();
            }}
            onBlur={done}
          />
          {/* Before the blur, which closes it. */}
          <IconButton type="submit" label="Send" icon={<IconSend />} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} />
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Who is here

function InviteFriends() {
  const roomId = useHall((s) => s.roomId);
  const people = useHall((s) => s.people);
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let live = true;
    api.friends
      .list()
      .then((r) => live && setFriends(r.friends))
      .catch(() => live && setFriends([]));
    return () => {
      live = false;
    };
  }, []);
  const online = (friends ?? []).filter((f) => f.online && !people.some((p) => p.user.id === f.user.id));
  const invite = async (id: string) => {
    if (!roomId) return;
    try {
      await api.invites.send(id, roomId);
      setSent((s) => ({ ...s, [id]: true }));
    } catch (e) {
      toast.error("Invite not sent", errorMessage(e));
    }
  };
  return (
    <section aria-label="Invite friends">
      <h3 className={styles.label}>Friends online</h3>
      {friends === null ? (
        <p className={styles.note}>Loading friends…</p>
      ) : online.length === 0 ? (
        <p className={styles.note}>No other friends are online. Send them the link.</p>
      ) : (
        online.map((f) => (
          <div key={f.user.id} className={styles.player}>
            <Avatar avatar={f.user.avatar} name={f.user.username} size={40} online />
            <span className={styles.name}>{displayName(f.user)}</span>
            <Button size="sm" variant="secondary" icon={<IconSend />} disabled={sent[f.user.id]} onClick={() => void invite(f.user.id)}>
              {sent[f.user.id] ? "Invited" : "Invite"}
            </Button>
          </div>
        ))
      )}
    </section>
  );
}

function People() {
  const everybody = useHall((s) => s.people);
  const people = everybody.filter(isHuman);
  const host = useHall((s) => s.host);
  const myId = useHall((s) => s.myId);
  const tables = useHall((s) => s.tables);
  const silenced = useHall((s) => s.silenced);
  return (
    <section aria-label="People in this room">
      <h3 className={styles.label}>{people.length === 1 ? "1 person here" : `${people.length} people here`}</h3>
      {people.map(({ user, connected }) => {
        const seat = seatOf(tables, user.id);
        const quiet = silenced.includes(user.id);
        const where = !connected ? "Lost the connection" : seat ? `At ${atTable(seat.table)}` : "Watching";
        const items: MenuEntry[] = [{ label: quiet ? "Unmute" : "Mute chat and voice", onSelect: () => toggleSilenced(user.id) }];
        if (host === myId) {
          items.push({ label: "Send out", onSelect: () => hall.kick(user.id, false) });
          items.push({ label: "Ban from this room", tone: "danger", onSelect: () => hall.kick(user.id, true) });
        }
        return (
          <div key={user.id} className={styles.player}>
            <Avatar avatar={user.avatar} name={displayName(user)} size={40} online={connected} decorative />
            <span className={styles.name}>
              {displayName(user)}
              <span className={styles.where}>
                {[user.id === myId && "You", user.id === host && "Host", where, quiet && "Muted"].filter(Boolean).join(", ")}
              </span>
            </span>
            <VoiceBadge userId={user.id} />
            {user.id !== myId && <Menu aria-label={`Options for ${displayName(user)}`} items={items} trigger={(p) => <IconButton {...p} label={`Options for ${displayName(user)}`} icon={<IconMore />} />} />}
          </div>
        );
      })}
    </section>
  );
}

function RoomDialog() {
  const name = useHall((s) => s.name);
  const code = useHall((s) => s.code);
  const isPublic = useHall((s) => s.public);
  const isHost = useHall((s) => s.host !== null && s.host === s.myId);
  const close = () => useHall.setState({ info: false });
  const link = `${window.location.origin}/join/${code}`;
  return (
    <Dialog open onClose={close} title={name || "Room"} description={isPublic ? "A public room. Anybody can walk in." : "A private room. People need the code or an invite."} size="md" icon={<IconUsers size={22} />}>
      <div className={styles.stack}>
        <div className={hud.codeRow}>
          <span className={hud.code} aria-label={`Room code ${code.split("").join(" ")}`}>
            {code}
          </span>
          <IconButton
            label="Copy invite link"
            icon={<IconCopy />}
            variant="outline"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(
                () => toast.success("Link copied", link),
                () => toast.error("Couldn't copy the link", link),
              )
            }
          />
        </div>
        {isHost && (
          <Toggle
            label="Public room"
            description="Listed on the home page for everyone. There is no voice chat in public rooms."
            checked={isPublic}
            onChange={(on) => hall.setPublic(on)}
            alignEnd
          />
        )}
        <People />
        <InviteFriends />
      </div>
    </Dialog>
  );
}

function Gone({ title, text }: { title: string; text: string }) {
  const router = useRouter();
  const home = () => router.push("/home");
  return (
    <Dialog
      open
      onClose={home}
      dismissable={false}
      role="alertdialog"
      title={title}
      description={text}
      size="sm"
      footer={
        <>
          {text.includes("Reload") && (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Reload
            </Button>
          )}
          <Button icon={<IconHome />} onClick={home}>
            Back to home
          </Button>
        </>
      }
    />
  );
}

/** The dialogs of a room, one at a time. */
export function RoomPanels() {
  const panel = useHall((s) => s.panel);
  const info = useHall((s) => s.info);
  const gone = useHall((s) => s.gone);
  const table = useHall((s) => (panel === null ? null : s.tables[panel]));
  const paused = useGame((s) => s.paused);
  if (gone) return <Gone {...gone} />;
  if (paused) return null;
  if (info) return <RoomDialog />;
  if (table) return <TablePanel key={`${table.table} ${sideUsers(table, 0).length + sideUsers(table, 1).length > 0}`} info={table} />;
  return null;
}
