// The room you share with others: who is in it, what happens at its three tables, and the chat.
// For the HUD and the scene; the balls of the table you are at are in store.ts.

import { create } from "zustand";
import type { PublicUser, RoomPerson, TableMode, TablePlace, TableStage, TableState } from "@/lib/types";
import { gameName, type Rules } from "@/lib/games";
import { keep } from "./keep";
import { SNOOKER_TABLE, TABLE_SPOTS } from "./rooms";

export type TableInfo = {
  table: number;
  stage: TableStage;
  rules: Rules;
  mode: TableMode;
  sabotage: boolean;
  places: TableState["places"];
  up: TableState["up"];
  queue: string[];
  asks: string[];
  /** When the next rack starts and when the shot has to be played, on the performance.now() clock. */
  nextAt: number | null;
  clockAt: number | null;
};

export type ChatLine = { id: number; userId: string; name: string; text: string; at: number };

type HallStore = {
  roomId: string | null;
  code: string;
  name: string;
  public: boolean;
  host: string | null;
  /** Your user id and slot. */
  myId: string | null;
  you: number;
  people: RoomPerson[];
  /** People in this room can talk (private rooms). */
  voice: boolean;
  tables: TableInfo[];
  /** The table you are at: your own, or else the nearest. */
  focus: number;
  /** The table you stand next to, or null. */
  near: number | null;
  /** The table whose panel is open. */
  panel: number | null;
  /** The list of people, with the code and invites, is open. */
  info: boolean;
  chat: ChatLine[];
  typing: boolean;
  /** People whose chat you don't want to read and whose voice you don't want to hear. */
  silenced: readonly string[];
  /** Why you were sent out, or the connection can't go on. */
  gone: { title: string; text: string } | null;
};

const CHAT_LINES = 40;

const freeTable = (table: number): TableInfo => ({
  table,
  stage: "free",
  rules: table === SNOOKER_TABLE ? "snooker" : "eight_ball",
  mode: "singles",
  sabotage: true,
  places: [[null, null], [null, null]],
  up: [null, null],
  queue: [],
  asks: [],
  nextAt: null,
  clockAt: null,
});

const initial = (): HallStore => ({
  roomId: null,
  code: "",
  name: "",
  public: false,
  host: null,
  myId: null,
  you: -1,
  people: [],
  voice: false,
  tables: TABLE_SPOTS.map((_, i) => freeTable(i)),
  focus: 0,
  near: null,
  panel: null,
  info: false,
  chat: [],
  typing: false,
  silenced: [],
  gone: null,
});

export const useHall = keep("hall-store", () => create<HallStore>(() => initial()));

export const resetHall = (): void => useHall.setState(initial());

export const inMs = (seconds: number | undefined): number | null => (seconds === undefined ? null : performance.now() + seconds * 1000);

export function setTableInfo(table: number, patch: Partial<TableInfo>): void {
  useHall.setState((s) => ({ tables: s.tables.map((t) => (t.table === table ? { ...t, ...patch } : t)) }));
}

export const displayName = (u: PublicUser | undefined | null): string => u?.username ?? "Player";

export const isHuman = (p: RoomPerson): boolean => !p.bot;
export const personById = (id: string | null | undefined): RoomPerson | undefined => (id ? useHall.getState().people.find((p) => p.user.id === id) : undefined);
export const nameById = (id: string | null | undefined): string => displayName(personById(id)?.user);

export type Seat = { table: number; side: number; place: number };

/** Where somebody plays, or null. */
export function seatOf(tables: readonly TableInfo[], userId: string | null): Seat | null {
  if (!userId) return null;
  for (const t of tables)
    for (let side = 0; side < 2; side++)
      for (let place = 0; place < 2; place++) if (t.places[side][place]?.user_id === userId) return { table: t.table, side, place };
  return null;
}

export const sideUsers = (t: TableInfo, side: number): string[] => t.places[side].flatMap((p: TablePlace | null) => (p ? [p.user_id] : []));
export const players = (t: TableInfo): string[] => [...sideUsers(t, 0), ...sideUsers(t, 1)];
export const perSide = (mode: TableMode): number => (mode === "doubles" ? 2 : 1);
export const hasBot = (t: TableInfo, side: number): boolean => sideUsers(t, side).some((id) => !!personById(id)?.bot);
/** A 2 vs 2 rack is on, and you could go on in place of one of its bots. */
export const canTakeOver = (t: TableInfo): boolean => t.stage === "playing" && t.mode === "doubles" && (hasBot(t, 0) || hasBot(t, 1));
/** Places nobody has taken, by side. */
export const freePlaces = (t: TableInfo, side: number): number => (t.mode === "alone" ? 0 : perSide(t.mode) - sideUsers(t, side).length);

export const MODE_NAME: Record<TableMode, string> = { alone: "Practice", singles: "1 vs 1", doubles: "2 vs 2" };

/** What the sign over a table says. */
export function signOf(t: TableInfo): { title: string; text: string } {
  if (t.stage === "free") return { title: t.table === SNOOKER_TABLE ? "Snooker" : "Pool", text: "Free table" };
  const title = `${gameName(t.rules).replace(/^./, (c) => c.toUpperCase())}, ${MODE_NAME[t.mode].toLowerCase()}`;
  if (t.mode === "alone") return { title, text: nameById(players(t)[0]) };
  const missing = freePlaces(t, 0) + freePlaces(t, 1);
  if (t.stage === "waiting" && missing > 0) return { title, text: missing === 1 ? "Needs 1 player" : `Needs ${missing} players` };
  if (t.stage === "waiting") return { title, text: "About to start" };
  const team = (side: number) => sideUsers(t, side).map(nameById).join(" & ") || "Nobody";
  return { title, text: t.stage === "between" ? "Between racks" : `${team(0)} vs ${team(1)}` };
}

/** In public rooms only players may touch the things lying around. */
export function mayTouch(): boolean {
  const s = useHall.getState();
  return !s.roomId || !s.public || seatOf(s.tables, s.myId) !== null;
}

let chatId = 0;
export function addChat(userId: string, text: string): void {
  const s = useHall.getState();
  if (s.silenced.includes(userId)) return;
  useHall.setState({ chat: [...s.chat.slice(1 - CHAT_LINES), { id: ++chatId, userId, name: nameById(userId), text, at: performance.now() }] });
}

export function toggleSilenced(userId: string): void {
  useHall.setState((s) => ({ silenced: s.silenced.includes(userId) ? s.silenced.filter((u) => u !== userId) : [...s.silenced, userId] }));
}
