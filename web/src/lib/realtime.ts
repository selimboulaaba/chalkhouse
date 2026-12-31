'use client';

// Singleton WebSocket client (PLAN.md §6). Auth is the ch_session cookie.
// Usage:
//   import { realtime } from '@/lib/realtime';
//   realtime.connect();
//   const off = realtime.on('room_state', (m) => ...);
//   realtime.send({ t: 'join_room', match_id });

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ClientMessage, ServerMessage, ServerMessageOf, ServerMessageType } from './types';

export type RealtimeStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

type Handler<T extends ServerMessageType> = (msg: ServerMessageOf<T>) => void;
type AnyHandler = (msg: ServerMessage) => void;
type StatusHandler = (status: RealtimeStatus) => void;

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:8080/ws';

/** Messages that are stale by the time a reconnect happens; dropped instead of queued. */
const VOLATILE: ReadonlySet<ClientMessage['t']> = new Set(['avatar', 'aim', 'ping']);

const BACKOFF_MIN_MS = 500;
const BACKOFF_MAX_MS = 15_000;
const PING_EVERY_MS = 25_000;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<AnyHandler>>();
  private anyHandlers = new Set<AnyHandler>();
  private statusHandlers = new Set<StatusHandler>();
  private queue: ClientMessage[] = [];
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private wanted = false;
  private room: string | null = null;
  private _status: RealtimeStatus = 'idle';
  /** True while a ticket request is in flight, so connect() isn't run twice. */
  private opening = false;

  get status(): RealtimeStatus {
    return this._status;
  }

  /** The room the client will rejoin after a reconnect. */
  get currentRoom(): string | null {
    return this.room;
  }

  /** Open the socket (no-op if already open or connecting). */
  connect(): void {
    if (typeof window === 'undefined') return;
    this.wanted = true;
    if (this.opening) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.clearReconnect();
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    this.opening = true;
    void this.fetchTicket().then((ticket) => {
      this.opening = false;
      if (!this.wanted) return;
      if (ticket === 'unauthorized') {
        // Signed out: stay closed until the next connect() after login.
        this.wanted = false;
        this.setStatus('closed');
        return;
      }
      if (ticket === null) {
        this.scheduleReconnect();
        return;
      }
      this.open(`${WS_URL}${WS_URL.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(ticket)}`);
    });
  }

  /**
   * The API server can live on another site than the web app (Render vs Vercel), where the
   * browser won't send the session cookie with the socket. A one-time ticket fetched through
   * the same-origin /api rewrite authenticates the socket instead.
   */
  private async fetchTicket(): Promise<string | 'unauthorized' | null> {
    try {
      const res = await fetch('/api/ws-ticket', { method: 'POST', credentials: 'include' });
      if (res.status === 401 || res.status === 403) return 'unauthorized';
      if (!res.ok) return null;
      const body = (await res.json()) as { ticket?: string };
      return body.ticket ?? null;
    } catch {
      return null;
    }
  }

  private open(url: string): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus('open');
      if (this.room) this.rawSend({ t: 'join_room', match_id: this.room });
      const pending = this.queue;
      this.queue = [];
      for (const m of pending) {
        if (m.t === 'join_room' && m.match_id === this.room) continue;
        this.rawSend(m);
      }
      this.startPing();
    };

    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as ServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') return;
      this.emit(msg);
    };

    ws.onclose = () => {
      this.stopPing();
      if (this.ws === ws) this.ws = null;
      if (this.wanted) this.scheduleReconnect();
      else this.setStatus('closed');
    };

    ws.onerror = () => {
      // onclose follows and handles the retry.
    };
  }

  /** Close the socket and stop reconnecting (e.g. on logout). */
  disconnect(): void {
    this.wanted = false;
    this.room = null;
    this.queue = [];
    this.clearReconnect();
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.close(1000, 'bye');
    }
    this.attempt = 0;
    this.setStatus('closed');
  }

  /** Send a typed message. Queued while disconnected unless it is volatile (avatar/aim/ping). */
  send(msg: ClientMessage): void {
    if (msg.t === 'join_room') this.room = msg.match_id;
    if (msg.t === 'leave_room') this.room = null;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.rawSend(msg);
      return;
    }
    if (!VOLATILE.has(msg.t)) this.queue.push(msg);
    if (!this.ws) this.connect();
  }

  /** Subscribe to one server message type. Returns an unsubscribe function. */
  on<T extends ServerMessageType>(type: T, handler: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const h = handler as unknown as AnyHandler;
    set.add(h);
    return () => {
      set?.delete(h);
    };
  }

  /** Subscribe to every server message. */
  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.add(handler);
    return () => {
      this.anyHandlers.delete(handler);
    };
  }

  /** Subscribe to connection status changes. Called immediately with the current status. */
  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this._status);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  private emit(msg: ServerMessage) {
    const set = this.handlers.get(msg.t);
    if (set) for (const h of [...set]) safeCall(h, msg);
    for (const h of [...this.anyHandlers]) safeCall(h, msg);
  }

  private rawSend(msg: ClientMessage) {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch {
      if (!VOLATILE.has(msg.t)) this.queue.push(msg);
    }
  }

  private setStatus(s: RealtimeStatus) {
    if (s === this._status) return;
    this._status = s;
    for (const h of [...this.statusHandlers]) h(s);
  }

  private scheduleReconnect() {
    this.clearReconnect();
    this.setStatus('reconnecting');
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** this.attempt);
    const delay = base / 2 + Math.random() * (base / 2);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.wanted) this.connect();
    }, delay);
  }

  private clearReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => this.rawSend({ t: 'ping' }), PING_EVERY_MS);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}

function safeCall(h: AnyHandler, msg: ServerMessage) {
  try {
    h(msg);
  } catch (err) {
    console.error('[realtime] handler failed', err);
  }
}

export const realtime = new RealtimeClient();

/** Shorthands bound to the singleton. */
export const send = (msg: ClientMessage) => realtime.send(msg);
export const on = <T extends ServerMessageType>(type: T, handler: Handler<T>) => realtime.on(type, handler);

/** React: current connection status. */
export function useRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(
    (cb) => realtime.onStatus(cb),
    () => realtime.status,
    () => 'idle',
  );
}

/** React: subscribe to a server message type for the component's lifetime. */
export function useRealtimeEvent<T extends ServerMessageType>(type: T, handler: Handler<T>): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => realtime.on(type, (m) => ref.current(m)), [type]);
}

export type { ClientMessage, ServerMessage, ServerMessageOf, ServerMessageType };
