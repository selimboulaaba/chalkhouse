//! One WebSocket connection: reads client messages, validates them, and drives rooms.

use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, Utf8Bytes, WebSocket};
use futures_util::{SinkExt, StreamExt};
use pool_core::economy::rewards;
use pool_core::{Game, Item, ItemUse, Knock, Rules, ShotOutcome, SimResult, V2};
use rand::Rng;
use sqlx::types::Json as SqlJson;
use tokio::sync::mpsc;
use uuid::Uuid;

use super::hub::{encode, push, RoomHandle, Tx};
use super::protocol::{ClientMsg, ServerMsg};
use super::room::{animation_block, item_block, sanitize_shot, Conn, Forfeit, MatchStatus, Rolling, Room, RoomError, Seat};
use crate::db::{match_by_id, user_by_id, MatchRow, User, UserRow};
use crate::{economy, friends, matches, AppState};

const SEND_QUEUE: usize = 256;
const PING_EVERY: Duration = Duration::from_secs(25);
/// No frame at all (browsers answer our pings automatically) for this long means the peer is gone.
const IDLE_TIMEOUT: Duration = Duration::from_secs(70);
const CHAT_MAX_CHARS: usize = 200;
const ANIM_MAX_LEN: usize = 24;
/// Positions are on a ~12 x 9 m floor; anything far outside is junk.
const WORLD_LIMIT: f64 = 50.0;

#[derive(Debug, thiserror::Error)]
enum WsError {
    #[error(transparent)]
    Room(#[from] RoomError),
    #[error("{0}")]
    Msg(&'static str),
    #[error("server error")]
    Db(#[from] sqlx::Error),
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

    session.leave_room().await;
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
            ClientMsg::JoinRoom { match_id } => self.join_room(match_id).await,
            ClientMsg::LeaveRoom => {
                self.leave_room().await;
                Ok(())
            }
            ClientMsg::Avatar { x, z, yaw, anim, item } => {
                if !finite(&[x, z, yaw]) || x.abs() > WORLD_LIMIT || z.abs() > WORLD_LIMIT || !valid_anim(&anim) {
                    return Err(WsError::Msg("invalid avatar update"));
                }
                let user_id = self.user.id;
                self.relay(ServerMsg::Avatar { user_id, x, z, yaw, anim, item }).await
            }
            ClientMsg::Aim { angle, power, spin_x, spin_y } => {
                if !finite(&[angle, power, spin_x, spin_y]) {
                    return Err(WsError::Msg("invalid aim update"));
                }
                let msg = ServerMsg::Aim {
                    user_id: self.user.id,
                    angle,
                    power: power.clamp(0.0, 1.0),
                    spin_x: spin_x.clamp(-1.0, 1.0),
                    spin_y: spin_y.clamp(-1.0, 1.0),
                };
                self.relay(msg).await
            }
            ClientMsg::Chalk => self.relay(ServerMsg::Chalk { user_id: self.user.id }).await,
            ClientMsg::Emote { name } => self.relay(ServerMsg::Emote { user_id: self.user.id, name }).await,
            ClientMsg::PlaceCue { x, z } => self.place_cue(x, z).await,
            ClientMsg::Shoot { shot } => self.shoot(shot).await,
            ClientMsg::UseItem { item, x, z } => self.use_item(item, x, z).await,
            ClientMsg::Knock { seq, knock, prop } => {
                if !valid_anim(&prop) {
                    return Err(WsError::Msg("invalid knock"));
                }
                self.knock(seq, knock, prop).await
            }
            ClientMsg::Props { ev } => {
                let handle = self.current_room()?;
                let mut room = handle.lock().await;
                let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
                let ev = room.props.accept(seat, ev);
                if !ev.is_empty() {
                    room.send_others(seat, &ServerMsg::Props { seat, sync: false, ev });
                }
                Ok(())
            }
            ClientMsg::Jukebox { on } => {
                let handle = self.current_room()?;
                let mut room = handle.lock().await;
                room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
                let now = Instant::now();
                room.set_music(on, rand::thread_rng().gen(), now);
                room.broadcast(&room.music_state(now));
                Ok(())
            }
            ClientMsg::VoiceState { on, id, muted, claim } => {
                if !valid_voice_id(&id) {
                    return Err(WsError::Msg("invalid voice id"));
                }
                let handle = self.current_room()?;
                let mut room = handle.lock().await;
                let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
                match room.set_voice(seat, on, id, muted, claim) {
                    // The player's other tabs only hear of a takeover. Anything else would look like one.
                    Ok(msg) if on && claim => room.broadcast(&msg),
                    Ok(msg) => room.send_others(seat, &msg),
                    Err(id) => self.send(&ServerMsg::VoiceState { seat, on: true, id, muted: false }),
                }
                Ok(())
            }
            ClientMsg::VoiceSignal { from, to, data } => {
                let handle = self.current_room()?;
                let room = handle.lock().await;
                let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
                // Late ones, for a tab that has switched off or been replaced, go nowhere.
                if room.has_voice(seat, &from) && room.has_voice(1 - seat, &to) {
                    room.send_others(seat, &ServerMsg::VoiceSignal { from, to, data });
                }
                Ok(())
            }
            ClientMsg::Rematch => self.rematch().await,
            ClientMsg::Chat { text } => {
                let text = clean_chat(&text).ok_or(WsError::Msg("empty message"))?;
                let handle = self.current_room()?;
                let room = handle.lock().await;
                room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
                room.broadcast(&ServerMsg::Chat { user_id: self.user.id, text });
                Ok(())
            }
        }
    }

    /// The music, and where the things in the room are. Sent even when nothing was touched: it tells the
    /// browser that this server relays them.
    fn send_props(&self, room: &Room) {
        self.send(&room.music_state(Instant::now()));
        for seat in 0..2 {
            self.send(&ServerMsg::Props { seat, sync: true, ev: room.props.by_seat(seat) });
        }
    }

    fn current_room(&self) -> Result<RoomHandle, WsError> {
        self.room.clone().ok_or(WsError::Msg("join a room first"))
    }

    /// Avatar, aim, chalk and emotes go to the other seat only.
    async fn relay(&self, msg: ServerMsg) -> Result<(), WsError> {
        let handle = self.current_room()?;
        let room = handle.lock().await;
        let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
        room.send_others(seat, &msg);
        Ok(())
    }

    async fn build_room(&self, row: &MatchRow) -> Result<Room, WsError> {
        let p1 = user_by_id(&self.state.db, row.p1).await?.ok_or(WsError::Msg("match player not found"))?;
        let p2 = match row.p2 {
            Some(id) => user_by_id(&self.state.db, id).await?,
            None => None,
        };
        let status = MatchStatus::parse(&row.status);
        let game = row.state.clone().and_then(|v| serde_json::from_value::<Game>(v).ok());
        let mut room = Room::new(
            row.id,
            row.code.clone(),
            status,
            [Some(Seat::new(User::from(&p1))), p2.as_ref().map(|u| Seat::new(User::from(u)))],
            game,
            row.sabotage,
            Rules::parse(&row.rules),
        );
        if status == MatchStatus::Playing && room.game.is_none() {
            room.start_game(rand::thread_rng().gen_range(0..2));
        }
        Ok(room)
    }

    async fn join_room(&mut self, match_id: Uuid) -> Result<(), WsError> {
        if let Some(h) = &self.room {
            let room = h.lock().await;
            if room.match_id == match_id {
                self.send(&room.state_for(room.seat_of(self.user.id)));
                self.send_props(&room);
                return Ok(());
            }
        }
        self.leave_room().await;

        let row = match_by_id(&self.state.db, match_id).await?.ok_or(WsError::Msg("match not found"))?;
        if !row.has_player(self.user.id) {
            return Err(WsError::Msg("you are not in this match"));
        }

        // Retry if the janitor closed the room between lookup and lock.
        for _ in 0..3 {
            let handle = match self.state.hub.room(match_id) {
                Some(h) => h,
                None => {
                    let built = self.build_room(&row).await?;
                    self.state.hub.room_or_insert(match_id, || built)
                }
            };
            let mut room = handle.lock().await;
            if room.closed {
                continue;
            }
            if room.seats[1].is_none() {
                if let Some(p2) = row.p2 {
                    if let Some(u) = user_by_id(&self.state.db, p2).await? {
                        room.seats[1] = Some(Seat::new(User::from(&u)));
                    }
                }
            }
            if !room.attach(self.user.id, Conn { id: self.conn_id, tx: self.tx.clone() }) {
                return Err(WsError::Msg("you are not in this match"));
            }
            if room.status == MatchStatus::Waiting && room.both_seated() {
                room.start_game(rand::thread_rng().gen_range(0..2));
                self.persist_state(&room, Some(MatchStatus::Playing)).await;
            }
            room.broadcast_state();
            self.send_props(&room);
            watch_absence(&self.state, &handle, &mut room);
            drop(room);
            self.room = Some(handle);
            return Ok(());
        }
        Err(WsError::Msg("room is restarting, try again"))
    }

    async fn leave_room(&mut self) {
        let Some(handle) = self.room.take() else { return };
        let mut room = handle.lock().await;
        if room.detach(self.conn_id, Instant::now()) {
            room.broadcast_state();
        }
        watch_absence(&self.state, &handle, &mut room);
    }

    /// Saves the game (and optionally a new status) so a restart can restore the room.
    async fn persist_state(&self, room: &Room, status: Option<MatchStatus>) {
        let state = room.game.as_ref().and_then(|g| serde_json::to_value(g).ok());
        let res = sqlx::query("UPDATE matches SET state = $2, status = COALESCE($3, status) WHERE id = $1")
            .bind(room.match_id)
            .bind(state.map(SqlJson))
            .bind(status.map(MatchStatus::as_str))
            .execute(&self.state.db)
            .await;
        if let Err(e) = res {
            tracing::warn!(error = %e, match_id = %room.match_id, "could not persist room state");
        }
    }

    async fn place_cue(&mut self, x: f64, z: f64) -> Result<(), WsError> {
        if !finite(&[x, z]) {
            return Err(WsError::Msg("invalid position"));
        }
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let seat = room.seat_of(self.user.id);
        room.check_turn(seat, Instant::now())?;
        let game = room.game.as_mut().ok_or(RoomError::NotPlaying)?;
        game.place_cue(V2::new(x, z)).map_err(RoomError::from)?;
        room.broadcast(&ServerMsg::CuePlaced { x, z });
        Ok(())
    }

    async fn shoot(&mut self, shot: pool_core::Shot) -> Result<(), WsError> {
        let shot = sanitize_shot(&shot)?;
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let seat = room.seat_of(self.user.id);
        let before = room.check_turn(seat, Instant::now())?.clone();

        // On a rule error pool-core leaves the game untouched, and so do we.
        let (sim, outcome, state_after) = self.run_shot(before.clone(), shot, Vec::new()).await?;

        let started = Instant::now();
        room.game = Some(state_after.clone());
        room.seq += 1;
        room.busy_until = Some(started + animation_block(sim.duration));
        room.rolling = Some(Rolling { before: before.clone(), shot, knocks: Vec::new(), started });
        let seq = room.seq;
        let shooter = outcome.shooter;
        room.broadcast(&ServerMsg::Shot { shot, seq, shooter, state_before: Box::new(before) });
        room.broadcast(&ServerMsg::ShotResult { seq, state: Box::new(state_after), outcome });
        self.after_shot(&handle, &mut room).await;
        Ok(())
    }

    /// Something the opponent threw hit a rolling ball: the shot is run again with it.
    async fn knock(&mut self, seq: u64, knock: Knock, prop: String) -> Result<(), WsError> {
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
        let Some(rolling) = room.with_knock(seat, seq, knock, Instant::now()) else {
            tracing::debug!(user = %self.user.id, seq, "knock ignored");
            return Ok(());
        };
        let (sim, outcome, state) = self.run_shot(rolling.before.clone(), rolling.shot, rolling.knocks.clone()).await?;
        room.game = Some(state.clone());
        room.busy_until = Some(rolling.started + animation_block(sim.duration));
        room.broadcast(&ServerMsg::Knocked { seq, seat, prop, knocks: rolling.knocks.clone(), state: Box::new(state), outcome });
        room.rolling = Some(rolling);
        self.after_shot(&handle, &mut room).await;
        Ok(())
    }

    /// The sim is CPU-bound (a few ms); keep it off the async workers.
    async fn run_shot(&self, before: Game, shot: pool_core::Shot, knocks: Vec<Knock>) -> Result<(SimResult, ShotOutcome, Game), WsError> {
        let (applied, game) = tokio::task::spawn_blocking(move || {
            let mut game = before;
            let applied = game.apply_shot_knocked(&shot, &knocks, false);
            (applied, game)
        })
        .await
        .map_err(|_| WsError::Msg("server error"))?;
        let (sim, outcome) = applied.map_err(RoomError::from)?;
        Ok((sim, outcome, game))
    }

    /// Saves the state after a shot, or, if it ended the rack, closes the match once the balls
    /// stop: until then a knock can still change the result. Nothing is saved meanwhile, so a
    /// restart in those seconds goes back to before the shot.
    async fn after_shot(&self, handle: &RoomHandle, room: &mut Room) {
        if room.check_finish(room.seq, Instant::now()).is_some() {
            tokio::spawn(finish_when_still(self.state.clone(), Arc::clone(handle), room.seq));
        } else {
            self.persist_state(room, None).await;
        }
        // The break may have been played with the other seat empty.
        watch_absence(&self.state, handle, room);
    }

    async fn use_item(&mut self, item: Item, x: f64, z: f64) -> Result<(), WsError> {
        if !finite(&[x, z]) {
            return Err(WsError::Msg("invalid position"));
        }
        let (x, z) = if item.needs_target() { (x, z) } else { (0.0, 0.0) };
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let (seat, before) = room.check_item(room.seat_of(self.user.id), item, Instant::now())?;
        let before = before.clone();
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

        // Paid for only once the throw is known to count, and before anyone sees it.
        if !item.is_free() && !economy::spend_item(&self.state.db, self.user.id, item, true).await? {
            return Err(RoomError::NotCarried.into());
        }

        room.game = Some(state_after.clone());
        room.seq += 1;
        room.rolling = None;
        room.busy_until = Some(Instant::now() + item_block(item, sim.duration));
        room.broadcast(&ServerMsg::ItemUsed {
            seq: room.seq,
            item_use,
            state_before: Box::new(before),
            state: Box::new(state_after),
            outcome,
        });
        self.persist_state(&room, None).await;
        drop(room);

        if !item.is_free() {
            match economy::load_profile(&self.state.db, self.user.id).await {
                Ok(profile) => {
                    self.state.hub.send_to_user(self.user.id, &ServerMsg::Profile { profile });
                }
                Err(e) => tracing::warn!(error = %e, "could not load the profile after an item use"),
            }
        }
        Ok(())
    }

    async fn rematch(&mut self) -> Result<(), WsError> {
        let handle = self.current_room()?;
        let mut room = handle.lock().await;
        let seat = room.seat_of(self.user.id).ok_or(RoomError::NotSeated)?;
        if room.status != MatchStatus::Finished {
            return Err(WsError::Msg("the game is still going"));
        }
        room.rematch[usize::from(seat)] = true;
        room.broadcast(&ServerMsg::RematchRequested { seat });
        if room.rematch != [true, true] {
            return Ok(());
        }

        // Each game is its own match row so history keeps every result.
        let (Some(p1), Some(p2)) = (room.user_at(0).map(|u| u.id), room.user_at(1).map(|u| u.id)) else {
            return Err(WsError::Msg("both players are needed for a rematch"));
        };
        let loser = room.game.as_ref().and_then(|g| g.winner).map_or(0, |w| 1 - w.min(1));
        let (new_id, code) = matches::insert_match(&self.state.db, p1, Some(p2), MatchStatus::Playing, room.sabotage, room.rules).await?;
        let old_id = room.match_id;
        room.match_id = new_id;
        room.code = code;
        room.seq = 0;
        room.start_game(loser);
        self.state.hub.rekey_room(old_id, new_id);
        self.persist_state(&room, None).await;
        room.broadcast_state();
        Ok(())
    }
}

/// Closes the match that shot `seq` ended, records it and pays both players. A knock may start
/// a second one of these; whichever comes first closes the match and the other finds nothing.
async fn finish_when_still(state: AppState, handle: RoomHandle, seq: u64) {
    loop {
        let mut room = handle.lock().await;
        let Some(wait) = room.check_finish(seq, Instant::now()) else { return };
        if !wait.is_zero() {
            drop(room);
            tokio::time::sleep(wait).await;
            continue;
        }
        let Some((game, winner)) = room.game.clone().and_then(|g| g.winner.map(|w| (g, w))) else { return };
        room.status = MatchStatus::Finished;
        room.rolling = None;
        record_result(&state, &room, winner).await;
        let finished = FinishedRack::of(&room, game);
        // The payouts don't touch the room, so don't hold up a rematch.
        drop(room);
        tokio::join!(finished.pay(&state, 0), finished.pay(&state, 1));
        return;
    }
}

/// Saves the finished rack and tells the room who won.
async fn record_result(state: &AppState, room: &Room, winner_seat: u8) {
    let Some(winner_user_id) = room.user_at(winner_seat).map(|u| u.id) else { return };
    let res = sqlx::query("UPDATE matches SET status = 'finished', winner = $2, ended_at = now(), state = $3 WHERE id = $1")
        .bind(room.match_id)
        .bind(winner_user_id)
        .bind(room.game.as_ref().map(SqlJson))
        .execute(&state.db)
        .await;
    if let Err(e) = res {
        tracing::error!(error = %e, "could not record the match result");
    }
    room.broadcast(&ServerMsg::GameOver { winner_seat, winner_user_id });
}

/// What the payouts need, copied so the room can be unlocked (and rematched) meanwhile.
struct FinishedRack {
    match_id: Uuid,
    players: [Option<Uuid>; 2],
    game: Game,
}

impl FinishedRack {
    fn of(room: &Room, game: Game) -> Self {
        Self { match_id: room.match_id, players: [0, 1].map(|seat| room.user_at(seat).map(|u| u.id)), game }
    }

    /// Pays one seat and tells that player.
    async fn pay(&self, state: &AppState, seat: u8) {
        let [p1, p2] = self.players;
        let (user, opponent) = if seat == 0 { (p1, p2) } else { (p2, p1) };
        let Some(user_id) = user else { return };
        let match_id = self.match_id;
        match economy::grant_match(&state.db, user_id, opponent, match_id, rewards(&self.game, seat, 100)).await {
            Ok(Some(grant)) => {
                state.hub.send_to_user(user_id, &ServerMsg::Rewards { grant: Box::new(grant) });
            }
            Ok(None) => tracing::warn!(%user_id, %match_id, "this match was already paid"),
            Err(e) => tracing::error!(error = %e, %user_id, %match_id, "could not pay the match rewards"),
        }
    }
}

/// Starts a forfeit timer if a player just went missing from a running rack.
fn watch_absence(state: &AppState, handle: &RoomHandle, room: &mut Room) {
    if let Some(since) = room.track_absence(Instant::now()) {
        tokio::spawn(forfeit_when_due(state.clone(), Arc::clone(handle), since));
    }
}

/// Ends the rack if the absence that began at `since` lasts too long. Everything is decided
/// under the room lock, so a reconnect or a shot at the deadline lands before or after it.
async fn forfeit_when_due(state: AppState, handle: RoomHandle, since: Instant) {
    let after = state.cfg.forfeit_after;
    let mut wait = after;
    loop {
        tokio::time::sleep(wait).await;
        let mut room = handle.lock().await;
        let winner = match room.check_forfeit(since, after, Instant::now()) {
            Forfeit::Off => return,
            Forfeit::Wait(left) => {
                wait = left;
                continue;
            }
            Forfeit::WonBy(seat) => seat,
        };
        room.end_by_forfeit(winner);
        let Some(game) = room.game.clone() else { return };
        room.broadcast_state();
        record_result(&state, &room, winner).await;
        let finished = FinishedRack::of(&room, game);
        drop(room);
        finished.pay(&state, winner).await;
        return;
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
