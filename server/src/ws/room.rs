//! One room: the people in it, its three tables, and what they share (things lying around, the
//! jukebox, chat). Pure state; `ws::session` feeds it and `ws::save` writes to the database.

use std::collections::HashSet;
use std::time::{Duration, Instant};

use pool_core::bot::{BotLevel, BotMove};
use pool_core::{Game, Item, ItemOutcome, ItemUse, ShotOutcome};
use tokio::sync::mpsc::UnboundedSender;
use uuid::Uuid;

use super::bots::{Bots, Task};
use super::hub::{encode, push, Tx};
use super::props::PropLog;
use super::protocol::{Move, PersonView, ServerMsg, PROTOCOL};
pub use super::table::RoomError;
use super::table::{item_block, Out, Rolling, Save, Setup, Table, TABLES};
use crate::db::User;

pub const MAX_PEOPLE: usize = 16;
/// A player gone for this long in the middle of a rack loses their place.
pub const FORFEIT_AFTER: Duration = Duration::from_secs(120);
/// Anybody else gone for this long has left: enough to reload the page.
const GONE_AFTER: Duration = Duration::from_secs(20);
/// A friend may come in before whoever made the room, who stays its host if they come by then.
const HOST_COMES_BY: Duration = Duration::from_secs(60);
/// Empty rooms close after this long.
const EMPTY_TTL: Duration = Duration::from_secs(600);
/// Positions of moving people go out together, this often.
pub const TICK: Duration = Duration::from_millis(100);
/// Middle of each table along the room. Same as `TABLE_SPOTS` in web/src/game/core/rooms.ts.
pub const TABLE_Z: [f64; TABLES] = [0.0, -4.2, 4.2];
/// Half the space around a table that still counts as being at it (m).
const NEAR: (f64, f64) = (4.0, 2.7);

#[derive(Debug, Clone)]
pub struct Conn {
    pub id: u64,
    pub tx: Tx,
}

#[derive(Debug)]
pub struct Person {
    /// Small number that stands for them in frequent messages.
    pub slot: u8,
    pub user: User,
    pub conns: Vec<Conn>,
    gone: Option<Instant>,
    pose: Option<Move>,
    moved: bool,
    /// The id of the browser tab that has voice chat on.
    voice: Option<String>,
}

/// What to write to the database, in order.
#[derive(Debug, Clone)]
pub enum Job {
    Table(Save),
    Member(Uuid),
    Ban(Uuid),
    Meta { public: bool, host: Option<Uuid> },
    Seen,
    Close,
}

#[derive(Debug)]
pub struct Room {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub public: bool,
    pub host: Option<Uuid>,
    /// Longest present first.
    pub people: Vec<Person>,
    pub tables: [Table; TABLES],
    bots: Bots,
    /// What the bots want worked out. `hub::run_room` takes them.
    pub tasks: Vec<Task>,
    pub props: PropLog,
    /// The song the jukebox is playing: what its notes are made from, and when it began.
    pub music: Option<(u32, Instant)>,
    banned: HashSet<Uuid>,
    /// Until the host has come in: how long to wait for them.
    host_due: Option<Instant>,
    empty_since: Option<Instant>,
    /// Joiners holding a stale handle retry.
    pub closed: bool,
    forfeit_after: Duration,
    jobs: UnboundedSender<Job>,
}

pub struct RoomInfo {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub public: bool,
    pub host: Option<Uuid>,
}

impl Room {
    pub fn new(info: RoomInfo, forfeit_after: Duration, jobs: UnboundedSender<Job>, now: Instant) -> Self {
        let RoomInfo { id, code, name, public, host } = info;
        let tables = [0, 1, 2].map(|no| {
            let mut t = Table::new(no);
            t.timed = public;
            t
        });
        Self {
            id,
            code,
            name,
            public,
            host,
            people: Vec::new(),
            tables,
            bots: Bots::default(),
            tasks: Vec::new(),
            props: PropLog::default(),
            music: None,
            banned: HashSet::new(),
            host_due: Some(now + HOST_COMES_BY),
            empty_since: Some(now),
            closed: false,
            forfeit_after,
            jobs,
        }
    }

    fn job(&self, job: Job) {
        // The writer outlives the room.
        let _ = self.jobs.send(job);
    }

    // ---- People ---------------------------------------------------------------

    pub fn person(&self, user: Uuid) -> Result<&Person, RoomError> {
        self.people.iter().find(|p| p.user.id == user).ok_or(RoomError::NotHere)
    }

    fn person_mut(&mut self, user: Uuid) -> Result<&mut Person, RoomError> {
        self.people.iter_mut().find(|p| p.user.id == user).ok_or(RoomError::NotHere)
    }

    pub fn is_banned(&self, user: Uuid) -> bool {
        self.banned.contains(&user)
    }

    /// How many people are connected.
    pub fn here(&self) -> usize {
        self.people.iter().filter(|p| p.gone.is_none()).count()
    }

    /// Somebody from before a restart, who still has a place at a table.
    pub fn expect(&mut self, user: User, now: Instant) {
        if self.person(user.id).is_err() {
            if let Some(slot) = self.free_slot() {
                self.people.push(Person { slot, user, conns: Vec::new(), gone: Some(now), pose: None, moved: false, voice: None });
            }
        }
    }

    fn free_slot(&self) -> Option<u8> {
        (0..MAX_PEOPLE).filter_map(|s| u8::try_from(s).ok()).find(|s| self.people.iter().all(|p| p.slot != *s))
    }

    /// Lets a socket in. False if the room is full.
    pub fn enter(&mut self, user: User, conn: Conn) -> bool {
        let id = user.id;
        if let Ok(p) = self.person_mut(id) {
            p.user = user;
            p.gone = None;
            p.conns.retain(|c| c.id != conn.id);
            p.conns.push(conn);
        } else {
            let Some(slot) = self.free_slot() else { return false };
            self.people.push(Person { slot, user, conns: vec![conn], gone: None, pose: None, moved: false, voice: None });
        }
        self.empty_since = None;
        self.tables.iter_mut().for_each(|t| t.set_gone(id, false));
        self.job(Job::Member(id));
        if self.host == Some(id) {
            self.host_due = None;
        } else if self.host.is_none() || (self.host_due.is_none() && self.no_host()) {
            self.hand_over();
        }
        true
    }

    /// Removes a socket. They keep their place for a while, unless they `left` on purpose.
    pub fn drop_conn(&mut self, conn_id: u64, left: bool, now: Instant) {
        let Some(p) = self.people.iter_mut().find(|p| p.conns.iter().any(|c| c.id == conn_id)) else { return };
        p.conns.retain(|c| c.id != conn_id);
        if !p.conns.is_empty() {
            return;
        }
        p.gone = Some(now);
        let id = p.user.id;
        self.tables.iter_mut().for_each(|t| t.set_gone(id, true));
        if left {
            self.remove(id, now);
        }
        if self.here() == 0 {
            self.empty_since.get_or_insert(now);
            self.job(Job::Seen);
        }
        self.broadcast_room();
    }

    fn remove(&mut self, user: Uuid, now: Instant) {
        for t in &mut self.tables {
            t.leave(user, now);
        }
        self.people.retain(|p| p.user.id != user);
        if self.host == Some(user) {
            self.hand_over();
        }
    }

    fn no_host(&self) -> bool {
        self.host.is_none_or(|h| self.person(h).is_err())
    }

    /// Whoever has been here longest looks after the room.
    fn hand_over(&mut self) {
        let Some(next) = self.people.iter().find(|p| p.gone.is_none()).map(|p| p.user.id) else { return };
        if self.host != Some(next) {
            self.host = Some(next);
            self.job(Job::Meta { public: self.public, host: self.host });
        }
    }

    fn check_host(&self, user: Uuid) -> Result<(), RoomError> {
        self.person(user)?;
        if self.host == Some(user) {
            Ok(())
        } else {
            Err(RoomError::NotHost)
        }
    }

    pub fn set_public(&mut self, by: Uuid, public: bool, now: Instant) -> Result<(), RoomError> {
        self.check_host(by)?;
        self.public = public;
        for t in &mut self.tables {
            t.set_timed(public, now);
        }
        if public {
            // Voice goes from browser to browser, which shows strangers each other's address.
            self.people.iter_mut().for_each(|p| p.voice = None);
        }
        self.job(Job::Meta { public, host: self.host });
        self.broadcast_room();
        Ok(())
    }

    pub fn kick(&mut self, by: Uuid, user: Uuid, ban: bool, now: Instant) -> Result<(), RoomError> {
        self.check_host(by)?;
        if by == user {
            return Err(RoomError::NotNow);
        }
        let person = self.person(user)?;
        if let Some(bytes) = encode(&ServerMsg::Kicked { ban }) {
            person.conns.iter().for_each(|c| push(&c.tx, bytes.clone()));
        }
        self.remove(user, now);
        if ban {
            self.banned.insert(user);
            self.job(Job::Ban(user));
        }
        self.broadcast_room();
        Ok(())
    }

    // ---- Tables ---------------------------------------------------------------

    pub fn table(&mut self, no: u8) -> Result<&mut Table, RoomError> {
        self.tables.get_mut(usize::from(no)).ok_or(RoomError::NoTable)
    }

    /// The table `user` has a place at.
    pub fn table_of(&self, user: Uuid) -> Option<usize> {
        self.tables.iter().position(|t| t.side_of(user).is_some())
    }

    pub fn my_table(&mut self, user: Uuid) -> Result<&mut Table, RoomError> {
        let no = self.table_of(user).ok_or(RoomError::NotSeated)?;
        Ok(&mut self.tables[no])
    }

    /// One table at a time: before turning to table `no`, they let go of every other one.
    fn turn_to(&mut self, user: Uuid, no: u8, now: Instant) -> Result<(), RoomError> {
        self.person(user)?;
        self.table(no)?;
        if self.table_of(user).is_some_and(|t| t != usize::from(no)) {
            return Err(RoomError::Elsewhere);
        }
        for t in self.tables.iter_mut().filter(|t| t.no != no) {
            t.leave(user, now);
        }
        Ok(())
    }

    pub fn open_table(&mut self, user: Uuid, no: u8, setup: Setup, bots: Option<BotLevel>, now: Instant) -> Result<(), RoomError> {
        self.turn_to(user, no, now)?;
        let seated = self.table_of(user).is_some();
        let table = self.table(no)?;
        if seated {
            table.change(user, setup, now)?;
        } else {
            table.open(user, setup, now)?;
        }
        if let Some(level) = bots {
            table.fill(user, level, now);
        }
        Ok(())
    }

    pub fn sit(&mut self, user: Uuid, no: u8, side: Option<u8>, now: Instant) -> Result<(), RoomError> {
        self.turn_to(user, no, now)?;
        self.table(no)?.sit(user, side, now)
    }

    /// Waits for the next rack, or asks somebody who practices alone.
    pub fn line_up(&mut self, user: Uuid, no: u8, on: bool, now: Instant) -> Result<(), RoomError> {
        self.person(user)?;
        if self.table_of(user).is_some() {
            return Err(RoomError::Elsewhere);
        }
        if on {
            self.turn_to(user, no, now)?;
        }
        let table = self.table(no)?;
        if !on {
            table.leave(user, now);
            Ok(())
        } else if table.setup.mode == super::table::Mode::Alone {
            table.ask(user)
        } else {
            table.line_up(user, true, now)
        }
    }

    pub fn answer(&mut self, owner: Uuid, user: Uuid, yes: bool, now: Instant) -> Result<(), RoomError> {
        if self.person(user).is_err() {
            return Err(RoomError::NotHere);
        }
        self.my_table(owner)?.answer(owner, user, yes, now)
    }

    /// Somebody at table `no`, or a bot there, has shot: everybody sees it.
    pub fn took_shot(&mut self, no: u8, rolling: Rolling, outcome: ShotOutcome, after: Game, duration: f64, now: Instant) -> Result<(), RoomError> {
        let (shot, by, before) = (rolling.shot, rolling.user, Box::new(rolling.before.clone()));
        let t = self.table(no)?;
        t.apply(rolling, after.clone(), duration, now);
        let (seq, up, clock) = (t.seq, t.up(), t.clock_left(now));
        // As the table has it: in practice the turn never changes.
        let state = Box::new(t.game.clone().unwrap_or(after));
        self.broadcast(&ServerMsg::Shot { table: no, shot, seq, shooter: outcome.shooter, by, state_before: before });
        self.broadcast(&ServerMsg::ShotResult { table: no, seq, state, outcome, up, clock });
        self.flush(now);
        Ok(())
    }

    /// The same for an item.
    #[allow(clippy::too_many_arguments)]
    pub fn used_item(&mut self, no: u8, by: Uuid, item_use: ItemUse, before: Game, after: Game, outcome: ItemOutcome, duration: f64, now: Instant) -> Result<(), RoomError> {
        let t = self.table(no)?;
        t.apply_item(after.clone(), item_block(item_use.item, duration), now);
        let seq = t.seq;
        self.broadcast(&ServerMsg::ItemUsed { table: no, by, seq, item_use, state_before: Box::new(before), state: Box::new(after), outcome });
        self.flush(now);
        Ok(())
    }

    /// A bot knows what to play. It puts the cue ball down first, if it has it in hand.
    pub fn bot_planned(&mut self, no: u8, seq: u64, mv: &BotMove, now: Instant) -> Result<(), RoomError> {
        let t = self.table(no)?;
        if t.seq != seq {
            return Ok(());
        }
        let Some(game) = &t.game else { return Ok(()) };
        // Somebody may have taken its place while it was thinking.
        let up = t.up()[usize::from(game.turn.min(1))];
        let Some((bot, _)) = t.bots().find(|(id, _)| up == Some(*id)) else { return Ok(()) };
        if let Some(at) = mv.place {
            t.place_cue(bot, at.x, at.z, now)?;
            self.broadcast(&ServerMsg::CuePlaced { table: no, x: at.x, z: at.z });
        }
        self.bots.planned(&self.tables[usize::from(no)], mv);
        Ok(())
    }

    // ---- Moving around --------------------------------------------------------

    /// Somebody moved. Goes out with the next tick.
    pub fn set_pose(&mut self, user: Uuid, x: f64, z: f64, yaw: f64, anim: String, item: Option<Item>) -> Result<(), RoomError> {
        let p = self.person_mut(user)?;
        let cue = p.pose.as_ref().and_then(|m| m.c).filter(|_| anim == "aim");
        let next = Move { s: p.slot, x: cm(x), z: cm(z), y: cm(yaw), a: anim, i: item, c: cue };
        p.moved |= p.pose.as_ref() != Some(&next);
        p.pose = Some(next);
        Ok(())
    }

    /// How somebody at a table lines up their cue: angle, pull and spin.
    pub fn set_aim(&mut self, user: Uuid, cue: [f64; 4]) -> Result<(), RoomError> {
        self.table_of(user).ok_or(RoomError::NotSeated)?;
        let p = self.person_mut(user)?;
        if let Some(pose) = &mut p.pose {
            let cue = Some([(cue[0] * 1e4).round() / 1e4, cm(cue[1]), cm(cue[2]), cm(cue[3])]);
            p.moved |= pose.c != cue;
            pose.c = cue;
        }
        Ok(())
    }

    fn near(pose: Option<&Move>, table: usize) -> bool {
        // Unknown means they have only just come in.
        pose.is_none_or(|p| p.x.abs() < NEAR.0 && (p.z - TABLE_Z[table]).abs() < NEAR.1)
    }

    /// Everything that happens because time passes. True once the room has closed.
    pub fn tick(&mut self, now: Instant) -> bool {
        if self.empty_since.is_some_and(|t| now.saturating_duration_since(t) > EMPTY_TTL) {
            self.closed = true;
            self.job(Job::Close);
            return true;
        }
        let Self { tables, people, .. } = self;
        for (i, t) in tables.iter_mut().enumerate() {
            t.tick(|user| Self::near(people.iter().find(|p| p.user.id == user).and_then(|p| p.pose.as_ref()), i), now);
        }
        let lost: Vec<Uuid> = self
            .people
            .iter()
            .filter(|p| {
                let racked = self.table_of(p.user.id).is_some_and(|t| self.tables[t].in_rack());
                let after = if racked { self.forfeit_after } else { GONE_AFTER };
                p.gone.is_some_and(|t| now.saturating_duration_since(t) >= after)
            })
            .map(|p| p.user.id)
            .collect();
        if !lost.is_empty() {
            for user in lost {
                self.remove(user, now);
            }
            self.broadcast_room();
        }
        if self.host_due.is_some_and(|t| now >= t) {
            self.host_due = None;
            if self.no_host() {
                self.hand_over();
                self.broadcast_room();
            }
        }
        self.flush(now);
        let tasks = self.bots.tick(&self.tables, now);
        self.tasks.extend(tasks);
        self.send_moves();
        false
    }

    fn send_moves(&mut self) {
        let mut moved: Vec<Move> = self.people.iter_mut().filter_map(|p| if std::mem::take(&mut p.moved) { p.pose.clone() } else { None }).collect();
        moved.extend(self.bots.moves());
        if !moved.is_empty() {
            self.broadcast(&ServerMsg::Moves { m: moved });
        }
    }

    // ---- Things everybody shares ----------------------------------------------

    /// In a public room only players touch things: anybody could walk in and throw them at a game.
    pub fn may_touch(&self, user: Uuid) -> bool {
        !self.public || self.table_of(user).is_some()
    }

    /// Switches voice chat for the tab `id`. Returns what to tell the others, or the id of the tab
    /// that has it instead. Each player has it on in one tab, and only a `claim` takes over.
    pub fn set_voice(&mut self, user: Uuid, on: bool, id: String, muted: bool, claim: bool) -> Result<Result<ServerMsg, String>, RoomError> {
        let off = self.public;
        let p = self.person_mut(user)?;
        if off {
            return Err(RoomError::NotNow);
        }
        Ok(match &p.voice {
            Some(other) if *other != id && !(on && claim) => Err(other.clone()),
            _ => {
                p.voice = on.then(|| id.clone());
                Ok(ServerMsg::VoiceState { slot: p.slot, on, id, muted })
            }
        })
    }

    /// The person voice `to` belongs to, if `from` is `user`'s. Anybody in a private room can talk to anybody.
    pub fn voice_peer(&self, user: Uuid, from: &str, to: &str) -> Option<&Person> {
        let mine = self.person(user).ok().filter(|p| p.voice.as_deref() == Some(from))?;
        self.people.iter().find(|p| !self.public && p.voice.as_deref() == Some(to) && p.slot != mine.slot)
    }

    /// Switches the jukebox. Two people reaching for it at once want the same thing, so a song
    /// that already plays carries on.
    pub fn set_music(&mut self, on: bool, seed: u32, now: Instant) {
        self.music = on.then(|| self.music.unwrap_or((seed, now)));
    }

    pub fn music_state(&self, now: Instant) -> ServerMsg {
        let (seed, at) = self.music.map_or((0, 0.0), |(seed, began)| (seed, now.saturating_duration_since(began).as_secs_f64()));
        ServerMsg::Jukebox { on: self.music.is_some(), seed, at }
    }

    // ---- Telling people -------------------------------------------------------

    pub fn state_for(&self, you: u8) -> ServerMsg {
        ServerMsg::RoomState {
            v: PROTOCOL,
            room_id: self.id,
            code: self.code.clone(),
            name: self.name.clone(),
            public: self.public,
            host: self.host,
            people: self
                .people
                .iter()
                .map(|p| PersonView { slot: p.slot, user: p.user.clone(), connected: p.gone.is_none(), bot: None })
                .chain(self.bots.views())
                .collect(),
            you,
            voice: !self.public,
        }
    }

    /// Everything a newcomer has to know, in the order they need it.
    pub fn welcome(&self, slot: u8, now: Instant) -> Vec<ServerMsg> {
        let mut out = vec![self.state_for(slot)];
        out.extend(self.tables.iter().map(|t| ServerMsg::TableState { state: Box::new(t.view(true, now)) }));
        out.push(ServerMsg::Moves { m: self.people.iter().filter(|p| p.slot != slot).filter_map(|p| p.pose.clone()).chain(self.bots.poses()).collect() });
        out.push(self.music_state(now));
        // Their own things come last, which tells the browser that it has heard everything.
        let slots = (0..MAX_PEOPLE).filter_map(|s| u8::try_from(s).ok());
        for s in slots.filter(|s| *s != slot).chain([slot]) {
            let ev = self.props.by_slot(s);
            if s == slot || !ev.is_empty() {
                out.push(ServerMsg::Props { slot: s, sync: true, ev });
            }
        }
        out
    }

    /// Sends each person the room as they see it (they differ by `you`).
    pub fn broadcast_room(&self) {
        for p in self.people.iter().filter(|p| !p.conns.is_empty()) {
            if let Some(bytes) = encode(&self.state_for(p.slot)) {
                p.conns.iter().for_each(|c| push(&c.tx, bytes.clone()));
            }
        }
    }

    /// Sends and saves what the tables have to say.
    pub fn flush(&mut self, now: Instant) {
        // Before the tables, which only know them by their ids.
        if self.bots.sync(&self.tables) {
            self.broadcast_room();
        }
        for i in 0..TABLES {
            let out = std::mem::take(&mut self.tables[i].out);
            let mut state = false;
            for o in out {
                match o {
                    Out::State => state = true,
                    Out::Over { winner } => self.broadcast(&ServerMsg::GameOver { table: self.tables[i].no, winner_side: winner }),
                    Out::Save(save) => self.job(Job::Table(save)),
                }
            }
            if state {
                self.broadcast(&ServerMsg::TableState { state: Box::new(self.tables[i].view(false, now)) });
            }
        }
    }

    pub fn broadcast(&self, msg: &ServerMsg) {
        self.send_where(msg, |_| true);
    }

    pub fn send_others(&self, user: Uuid, msg: &ServerMsg) {
        self.send_where(msg, |p| p.user.id != user);
    }

    pub fn send_where(&self, msg: &ServerMsg, keep: impl Fn(&Person) -> bool) {
        let Some(bytes) = encode(msg) else { return };
        for c in self.people.iter().filter(|p| keep(p)).flat_map(|p| &p.conns) {
            push(&c.tx, bytes.clone());
        }
    }
}

pub fn cm(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
#[path = "room_tests.rs"]
mod tests;
