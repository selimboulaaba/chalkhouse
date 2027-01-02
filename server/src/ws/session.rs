//! One WebSocket connection: reads client messages, validates them, and drives rooms.

use std::time::{Duration, Instant};

use axum::extract::ws::{Message, Utf8Bytes, WebSocket};
use futures_util::{SinkExt, StreamExt};
use pool_core::{Game, Item, ItemUse, Knock, ShotOutcome, SimResult};
use rand::Rng;
use tokio::sync::mpsc;
use uuid::Uuid;

use super::hub::{encode, push, RoomHandle, Tx};
use super::protocol::{ClientMsg, ServerMsg, PROTOCOL};
use super::room::{Conn, Room};
use super::table::{item_block, sanitize_shot, Rolling, RoomError};
use crate::db::{User, UserRow};
use crate::error::AppError;
use crate::{economy, friends, rooms, AppState};

const SEND_QUEUE: usize = 256;
const PING_EVERY: Duration = Duration::from_secs(25);
/// No frame at all (browsers answer our pings automatically) for this long means the peer is gone.
const IDLE_TIMEOUT: Duration = Duration::from_secs(70);
const CHAT_MAX_CHARS: usize = 200;
const ANIM_MAX_LEN: usize = 24;
/// Positions are on a ~12 x 18 m floor; anything far outside is junk.
const WORLD_LIMIT: f64 = 50.0;

#[derive(Debug, thiserror::Error)]
enum WsError {
    #[error(transparent)]
    Room(#[from] RoomError),
    #[error("{0}")]
    Msg(&'static str),
    /// Why they can't come in.
    #[error("{0}")]
    Door(AppError),
    #[error("server error")]
    Db(#[from] sqlx::Error),
}

impl From<AppError> for WsError {
    fn from(e: AppError) -> Self {
        match e {
            AppError::Db(e) => Self::Db(e),
            e => Self::Door(e),
        }
    }
}

/// Token bucket: `rate` messages per second with bursts up to `burst`.
#[derive(Debug, Clone)]
pub struct Bucket {
    tokens: f64,
    rate: f64,
    burst: f64,
    last: Instant,
}

impl Bucket {
    pub fn new(rate: f64, burst: f64, now: Instant) -> Self {
        Self { tokens: burst, rate, burst, last: now }
    }

    pub fn allow(&mut self, now: Instant) -> bool {
        let dt = now.saturating_duration_since(self.last).as_secs_f64();
        self.last = now;
        self.tokens = (self.tokens + dt * self.rate).min(self.burst);
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            true
        } else {
            false
        }
    }
}

struct Limits {
    avatar: Bucket,
    aim: Bucket,
    props: Bucket,
    voice: Bucket,
    emote: Bucket,
    chat: Bucket,
    other: Bucket,
}

struct Session {
    state: AppState,
    user: User,
    conn_id: u64,
    tx: Tx,
    room: Option<RoomHandle>,
    limits: Limits,
}

pub async fn run(state: AppState, row: UserRow, socket: WebSocket) {
    let user = User::from(&row);
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::channel::<Utf8Bytes>(SEND_QUEUE);

    let writer = tokio::spawn(async move {
        let mut ping = tokio::time::interval(PING_EVERY);
        ping.tick().await;
        loop {
            let frame = tokio::select! {
                next = rx.recv() => match next {
                    Some(text) => Message::Text(text),
                    None => break,
                },
                _ = ping.tick() => Message::Ping(Default::default()),
            };
            if sink.send(frame).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let (conn_id, first) = state.hub.connect(user.id, tx.clone());
    tracing::debug!(user = %user.id, conn_id, "socket connected");
    announce_presence(&state, user.id, true, first, &tx).await;

    let now = Instant::now();
    let mut session = Session {
        state: state.clone(),
        user,
        conn_id,
        tx,
        room: None,
        limits: Limits {
            avatar: Bucket::new(20.0, 5.0, now),
            aim: Bucket::new(20.0, 5.0, now),
            // A lost one leaves a thing in the wrong place, so a bad connection may catch up.
            props: Bucket::new(20.0, 60.0, now),
            // Setting up a call takes a burst of messages, then none.
            voice: Bucket::new(10.0, 80.0, now),
            // A move takes a second or more.
            emote: Bucket::new(1.0, 4.0, now),
            chat: Bucket::new(0.7, 5.0, now),
            other: Bucket::new(10.0, 20.0, now),
        },
    };

    loop {
        let next = match tokio::time::timeout(IDLE_TIMEOUT, stream.next()).await {
            Ok(Some(Ok(m))) => m,
            Ok(Some(Err(e))) => {
                tracing::debug!(error = %e, "socket read error");
                break;
            }
            Ok(None) | Err(_) => break,
        };
        match next {
            Message::Text(text) => session.handle_text(text.as_str()).await,
            Message::Close(_) => break,
            _ => {}
        }
    }

    session.leave_room(false).await;
    let user_id = session.user.id;
    if state.hub.disconnect(user_id, conn_id) {
        announce_presence(&state, user_id, false, true, &session.tx).await;
    }
    writer.abort();
    tracing::debug!(user = %user_id, conn_id, "socket closed");
}

/// Tells online friends when `user_id`'s first socket opens or last one closes.
/// On connect, also sends the new socket a snapshot of which friends are online.
async fn announce_presence(state: &AppState, user_id: Uuid, online: bool, changed: bool, own_tx: &Tx) {
    let friend_ids = match friends::friend_ids(&state.db, user_id).await {
        Ok(ids) => ids,
        Err(e) => {
            tracing::warn!(error = %e, "could not load friends for presence");
            return;
        }
    };
    for fid in friend_ids {
        if changed {
            state.hub.send_to_user(fid, &ServerMsg::Presence { user_id, online });
        }
        if online && state.hub.is_online(fid) {
            if let Some(b) = encode(&ServerMsg::Presence { user_id: fid, online: true }) {
                push(own_tx, b);
            }
        }
    }
}

fn finite(vals: &[f64]) -> bool {
    vals.iter().all(|v| v.is_finite())
}

fn valid_anim(anim: &str) -> bool {
    !anim.is_empty() && anim.len() <= ANIM_MAX_LEN && anim.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn valid_voice_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Trims and cuts chat text to `CHAT_MAX_CHARS` characters (not bytes). Control characters are dropped.
pub fn clean_chat(text: &str) -> Option<String> {
    let s: String = text.trim().chars().filter(|c| !c.is_control()).take(CHAT_MAX_CHARS).collect();
    let s = s.trim().to_string();
    (!s.is_empty()).then_some(s)
}

impl Session {
    fn send(&self, msg: &ServerMsg) {
        if let Some(b) = encode(msg) {
            push(&self.tx, b);
        }
    }

    async fn handle_text(&mut self, text: &str) {
        let msg = match serde_json::from_str::<ClientMsg>(text) {
            Ok(m) => m,
            Err(_) => {
                self.send(&ServerMsg::error("malformed message"));
                return;
            }
        };
        let now = Instant::now();
        let allowed = match msg {
            ClientMsg::Avatar { .. } => self.limits.avatar.allow(now),
            ClientMsg::Aim { .. } => self.limits.aim.allow(now),
            ClientMsg::Props { .. } => self.limits.props.allow(now),
            ClientMsg::Emote { .. } => self.limits.emote.allow(now),
            ClientMsg::Chat { .. } => self.limits.chat.allow(now),
            ClientMsg::VoiceState { .. } | ClientMsg::VoiceSignal { .. } => self.limits.voice.allow(now),
            _ => self.limits.other.allow(now),
        };
        if !allowed {
            // Drop silently: high-rate relays are lossy by design.
            return;
        }
        if let Err(e) = self.dispatch(msg).await {
            if let WsError::Db(db) = &e {
                tracing::error!(error = %db, "database error in websocket handler");
            }
            self.send(&ServerMsg::error(e.to_string()));
        }
    }

    async fn dispatch(&mut self, msg: ClientMsg) -> Result<(), WsError> {
        match msg {
            ClientMsg::Ping => {
                self.send(&ServerMsg::Pong);
                Ok(())
            }
            ClientMsg::JoinRoom { v, .. } if v < PROTOCOL => Err(WsError::Msg("Chalkhouse was updated. Reload the page to play on.")),
            ClientMsg::JoinRoom { room_id, .. } => self.join_room(room_id).await,
            ClientMsg::LeaveRoom => {
                self.leave_room(true).await;
                Ok(())
            }
            ClientMsg::Avatar { x, z, yaw, anim, item } => {
                if !finite(&[x, z, yaw]) || x.abs() > WORLD_LIMIT || z.abs() > WORLD_LIMIT || !valid_anim(&anim) {
                    return Err(WsError::Msg("invalid avatar update"));
                }
                self.quiet(|room, me| room.set_pose(me, x, z, yaw, anim, item)).await
            }
            ClientMsg::Aim { angle, power, spin_x, spin_y } => {
                if !finite(&[angle, power, spin_x, spin_y]) {
                    return Err(WsError::Msg("invalid aim update"));
                }
                let cue = [angle, power.clamp(0.0, 1.0), spin_x.clamp(-1.0, 1.0), spin_y.clamp(-1.0, 1.0)];
                self.quiet(|room, me| room.set_aim(me, cue)).await
            }
            ClientMsg::TableOpen { table, setup } => self.act(|room, me, now| room.open_table(me, table, setup, now)).await,
            ClientMsg::TableSit { table, side } => self.act(|room, me, now| room.sit(me, table, side, now)).await,
            ClientMsg::TableQueue { table, on } => self.act(|room, me, now| room.line_up(me, table, on, now)).await,
            ClientMsg::TableAnswer { user_id, yes } => self.act(|room, me, now| room.answer(me, user_id, yes, now)).await,
            ClientMsg::TableReady => self.act(|room, me, now| room.my_table(me)?.ready(me, now)).await,
            ClientMsg::TableLeave => {
                self.act(|room, me, now| {
                    room.my_table(me)?.leave(me, now);
                    Ok(())
                })
                .await
            }
            ClientMsg::Kick { user_id, ban } => self.act(|room, me, now| room.kick(me, user_id, ban, now)).await,
            ClientMsg::RoomPublic { on } => self.act(|room, me, now| room.set_public(me, on, now)).await,
            ClientMsg::Chalk => self.relay(ServerMsg::Chalk { user_id: self.user.id }).await,
            ClientMsg::Emote { name } => self.relay(ServerMsg::Emote { user_id: self.user.id, name }).await,
            ClientMsg::PlaceCue { x, z } => {
                if !finite(&[x, z]) {
                    return Err(WsError::Msg("invalid position"));
                }
                self.act(|room, me, now| {
                    let table = room.my_table(me)?;
                    table.place_cue(me, x, z, now)?;
                    let table = table.no;
                    room.broadcast(&ServerMsg::CuePlaced { table, x, z });
                    Ok(())
                })
                .await
            }
            ClientMsg::Shoot { shot } => self.shoot(shot).await,
            ClientMsg::UseItem { item, x, z } => self.use_item(item, x, z).await,
            ClientMsg::Knock { seq, knock, prop } => {
                if !valid_anim(&prop) {
                    return Err(WsError::Msg("invalid knock"));
                }
                self.knock(seq, knock, prop).await
            }
            ClientMsg::Props { ev } => {
                self.quiet(|room, me| {
                    let slot = room.person(me)?.slot;
                    if room.may_touch(me) {
                        let ev = room.props.accept(slot, ev);
                        if !ev.is_empty() {
                            room.send_others(me, &ServerMsg::Props { slot, sync: false, ev });
                        }
                    }
                    Ok(())
                })
                .await
            }
            ClientMsg::Jukebox { on } => {
                let seed = rand::thread_rng().gen();
                self.act(|room, me, now| {
                    room.person(me)?;
                    room.set_music(on, seed, now);
                    room.broadcast(&room.music_state(now));
                    Ok(())
                })
                .await
            }
            ClientMsg::VoiceState { on, id, muted, claim } => {
                if !valid_voice_id(&id) {
                    return Err(WsError::Msg("invalid voice id"));
                }
                let handle = self.current_room()?;
                let mut room = handle.lock().await;
                let me = self.user.id;
                let slot = room.person(me)?.slot;
                match room.set_voice(me, on, id, muted, claim)? {
                    // Their own other tabs only hear of a takeover. Anything else would look like one.
                    Ok(msg) if on && claim => room.broadcast(&msg),
                    Ok(msg) => room.send_others(me, &msg),
                    Err(id) => self.send(&ServerMsg::VoiceState { slot, on: true, id, muted: false }),
                }
                Ok(())
            }
            ClientMsg::VoiceSignal { from, to, data } => {
                let handle = self.current_room()?;
                let room = handle.lock().await;
                // Late ones, for a tab that has switched off or been replaced, go nowhere.
                if let Some(slot) = room.voice_peer(self.user.id, &from, &to).map(|p| p.slot) {
                    room.send_where(&ServerMsg::VoiceSignal { from, to, data }, |p| p.slot == slot);
                }
                Ok(())
            }
            ClientMsg::Chat { text } => {
                let text = clean_chat(&text).ok_or(WsError::Msg("empty message"))?;
                self.quiet(|room, me| {
                    room.person(me)?;
                    room.broadcast(&ServerMsg::Chat { user_id: me, text });
                    Ok(())
                })
                .await
            }
        }
    }

    fn current_room(&self) -> Result<RoomHandle, WsError> {
        self.room.clone().ok_or(WsError::Msg("join a room first"))
    }

    /// Does something in the room, then tells everybody what came of it.
    async fn act(&self, f: impl FnOnce(&mut Room, Uuid, Instant) -> Result<(), RoomError>) -> Result<(), WsError> {
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let now = Instant::now();
        let done = f(&mut room, self.user.id, now);
        room.flush(now);
        Ok(done?)
    }

    /// The same for the many small things. Nobody needs to hear that they came too late: a
    /// position sent while the host was kicking them, or an aim after the shot.
    async fn quiet(&self, f: impl FnOnce(&mut Room, Uuid) -> Result<(), RoomError>) -> Result<(), WsError> {
        let Some(handle) = &self.room else { return Ok(()) };
        let mut room = handle.lock().await;
        let _ = f(&mut room, self.user.id);
        Ok(())
    }

    async fn relay(&self, msg: ServerMsg) -> Result<(), WsError> {
        self.quiet(|room, me| {
            room.person(me)?;
            room.send_others(me, &msg);
            Ok(())
        })
        .await
    }

    async fn join_room(&mut self, room_id: Uuid) -> Result<(), WsError> {
        let again = match &self.room {
            Some(h) => h.lock().await.id == room_id,
            None => false,
        };
        if !again {
            self.leave_room(true).await;
        }
        let row = rooms::open_room(&self.state.db, room_id).await?;
        rooms::check_access(&self.state.db, &row, self.user.id).await?;

        let handle = rooms::live_room(&self.state, &row).await?;
        let mut room = handle.lock().await;
        if room.closed {
            return Err(WsError::Msg("that room has closed"));
        }
        if room.is_banned(self.user.id) {
            return Err(WsError::Msg("the host has banned you from this room"));
        }
        let known = room.person(self.user.id).is_ok_and(|p| !p.conns.is_empty());
        if !room.enter(self.user.clone(), Conn { id: self.conn_id, tx: self.tx.clone() }) {
            return Err(WsError::Msg("this room is full"));
        }
        let now = Instant::now();
        let slot = room.person(self.user.id)?.slot;
        for msg in room.welcome(slot, now) {
            self.send(&msg);
        }
        if !known {
            room.broadcast_room();
        }
        drop(room);
        self.room = Some(handle);
        Ok(())
    }

    /// `left`: on purpose, so nobody has to wait for them.
    async fn leave_room(&mut self, left: bool) {
        let Some(handle) = self.room.take() else { return };
        let mut room = handle.lock().await;
        let now = Instant::now();
        room.drop_conn(self.conn_id, left, now);
        room.flush(now);
    }

    async fn shoot(&mut self, shot: pool_core::Shot) -> Result<(), WsError> {
        let shot = sanitize_shot(&shot)?;
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let me = self.user.id;
        let rolling = room.my_table(me)?.strike(me, shot, Instant::now())?;

        // On a rule error pool-core leaves the game untouched, and so do we.
        let (sim, outcome, after) = self.run_shot(&rolling).await?;

        let now = Instant::now();
        let before = Box::new(rolling.before.clone());
        let shooter = outcome.shooter;
        let t = room.my_table(me)?;
        t.apply(rolling, after, sim.duration, now);
        let (table, seq, up, clock) = (t.no, t.seq, t.up(), t.clock_left(now));
        let Some(state) = t.game.clone().map(Box::new) else { return Ok(()) };
        room.broadcast(&ServerMsg::Shot { table, shot, seq, shooter, by: me, state_before: before });
        room.broadcast(&ServerMsg::ShotResult { table, seq, state, outcome, up, clock });
        room.flush(now);
        Ok(())
    }

    /// Something a player threw hit a rolling ball: the shot is run again with it.
    async fn knock(&mut self, seq: u64, knock: Knock, prop: String) -> Result<(), WsError> {
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let me = self.user.id;
        // Spectators throw things too. Their browser shows a hit, and that's all it is.
        let Ok(t) = room.my_table(me) else { return Ok(()) };
        let Some(rolling) = t.with_knock(me, seq, knock, Instant::now()) else {
            tracing::debug!(user = %me, seq, "knock ignored");
            return Ok(());
        };
        let (sim, outcome, after) = self.run_shot(&rolling).await?;
        let now = Instant::now();
        let knocks = rolling.knocks.clone();
        let t = room.my_table(me)?;
        t.apply(rolling, after, sim.duration, now);
        let (table, up, clock) = (t.no, t.up(), t.clock_left(now));
        let Some(state) = t.game.clone().map(Box::new) else { return Ok(()) };
        room.broadcast(&ServerMsg::Knocked { table, seq, by: me, prop, knocks, state, outcome, up, clock });
        room.flush(now);
        Ok(())
    }

    /// The sim is CPU-bound (a few ms); keep it off the async workers.
    async fn run_shot(&self, rolling: &Rolling) -> Result<(SimResult, ShotOutcome, Game), WsError> {
        let (mut game, shot, knocks) = (rolling.before.clone(), rolling.shot, rolling.knocks.clone());
        let (applied, game) = tokio::task::spawn_blocking(move || {
            let applied = game.apply_shot_knocked(&shot, &knocks, false);
            (applied, game)
        })
        .await
        .map_err(|_| WsError::Msg("server error"))?;
        let (sim, outcome) = applied.map_err(RoomError::from)?;
        Ok((sim, outcome, game))
    }

    async fn use_item(&mut self, item: Item, x: f64, z: f64) -> Result<(), WsError> {
        if !finite(&[x, z]) {
            return Err(WsError::Msg("invalid position"));
        }
        let (x, z) = if item.needs_target() { (x, z) } else { (0.0, 0.0) };
        let handle = self.current_room()?;
        let me = self.user.id;
        let mut room = handle.lock().await;
        let t = room.my_table(me)?;
        let (seat, before) = t.check_item(me, item, Instant::now())?;
        let (before, seq, table) = (before.clone(), t.seq, t.no);
        let item_use = ItemUse { item, seat, x, z, seed: rand::thread_rng().gen() };

        // A thrown TV is a full simulation, so it runs where shots do.
        let after = before.clone();
        let (applied, state_after) = tokio::task::spawn_blocking(move || {
            let mut game = after;
            let applied = game.use_item(&item_use, false);
            (applied, game)
        })
        .await
        .map_err(|_| WsError::Msg("server error"))?;
        let (sim, outcome) = applied.map_err(RoomError::from)?;

        // Paid for only once the throw is known to count, and before anyone sees it. This table
        // stands still meanwhile; the others don't.
        if !item.is_free() {
            room.table(table)?.paying = true;
            drop(room);
            let paid = economy::spend_item(&self.state.db, me, item, true).await;
            room = handle.lock().await;
            let t = room.table(table)?;
            t.paying = false;
            if !paid? {
                return Err(RoomError::NotCarried.into());
            }
            if t.seq != seq || t.side_of(me) != Some(seat) {
                // They left the table meanwhile.
                drop(room);
                economy::give_back(&self.state.db, me, item).await?;
                return Ok(());
            }
        }

        let now = Instant::now();
        let t = room.table(table)?;
        t.apply_item(state_after.clone(), item_block(item, sim.duration), now);
        let seq = t.seq;
        room.broadcast(&ServerMsg::ItemUsed { table, by: me, seq, item_use, state_before: Box::new(before), state: Box::new(state_after), outcome });
        room.flush(now);
        drop(room);

        if !item.is_free() {
            match economy::load_profile(&self.state.db, me).await {
                Ok(profile) => {
                    self.state.hub.send_to_user(me, &ServerMsg::Profile { profile });
                }
                Err(e) => tracing::warn!(error = %e, "could not load the profile after an item use"),
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bucket_should_allow_burst_then_drop() {
        let now = Instant::now();
        let mut b = Bucket::new(20.0, 5.0, now);
        let allowed = (0..10).filter(|_| b.allow(now)).count();
        assert_eq!(allowed, 5);
    }

    #[test]
    fn bucket_should_refill_at_rate() {
        let now = Instant::now();
        let mut b = Bucket::new(20.0, 5.0, now);
        (0..5).for_each(|_| {
            b.allow(now);
        });
        // 20/s refills one token every 50 ms.
        assert!(b.allow(now + Duration::from_millis(50)) && !b.allow(now + Duration::from_millis(51)));
    }

    #[test]
    fn bucket_should_sustain_twenty_per_second() {
        let start = Instant::now();
        let mut b = Bucket::new(20.0, 5.0, start);
        // 40 Hz for one second: about 20 + burst get through.
        let allowed = (0..40).filter(|i| b.allow(start + Duration::from_millis(25 * i))).count();
        assert!((20..=26).contains(&allowed), "{allowed}");
    }

    #[test]
    fn clean_chat_should_trim_and_cut_to_200_chars() {
        let long = format!("  {}  ", "é".repeat(300));
        assert_eq!(clean_chat(&long).map(|s| s.chars().count()), Some(200));
    }

    #[test]
    fn clean_chat_should_reject_blank_text() {
        assert_eq!(clean_chat("   \n\t "), None);
    }

    #[test]
    fn valid_anim_should_accept_simple_names_only() {
        assert!(valid_anim("walk") && valid_anim("idle_2") && !valid_anim("") && !valid_anim("<script>"));
    }
}
