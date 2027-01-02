//! One match room: seats, the authoritative `pool_core::Game`, and the pure
//! validation rules (turns, shot bounds). I/O lives in `ws::session`.

use std::time::{Duration, Instant};

use pool_core::consts::MAX_KNOCKS;
use pool_core::{Game, Item, Knock, Phase, RuleError, Rules, Shot};
use uuid::Uuid;

use super::hub::{encode, push, Tx};
use super::props::PropLog;
use super::protocol::{PlayerView, ServerMsg};
use crate::db::User;

/// Upper bound on how long the server treats a shot as still rolling.
const MAX_SHOT_ANIMATION: Duration = Duration::from_secs(20);
/// Clients may finish replaying slightly early; do not block them for it.
const ANIMATION_SLACK: Duration = Duration::from_millis(500);
/// How long a thrown item is in the air before it lands.
const ITEM_FLIGHT: Duration = Duration::from_millis(550);
/// Lock for items without a flight, so the victim can't shoot before seeing the effect.
const INSTANT_ITEM_BLOCK: Duration = Duration::from_millis(400);
/// A knock is timed by the thrower's own playback, which may run this far ahead of ours...
const KNOCK_EARLY: Duration = Duration::from_millis(300);
/// ...or this far behind it.
const KNOCK_LATE: Duration = Duration::from_secs(3);
/// A player gone for this long in the middle of a rack loses it to the one who stayed.
pub const FORFEIT_AFTER: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchStatus {
    Waiting,
    Playing,
    Finished,
}

impl MatchStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Waiting => "waiting",
            Self::Playing => "playing",
            Self::Finished => "finished",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "playing" => Self::Playing,
            "finished" => Self::Finished,
            _ => Self::Waiting,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RoomError {
    #[error("you are not seated in this match")]
    NotSeated,
    #[error("the game is not in progress")]
    NotPlaying,
    #[error("it's not your turn")]
    NotYourTurn,
    #[error("wait for the balls to stop")]
    ShotInProgress,
    #[error("you don't have that with you")]
    NotCarried,
    #[error("invalid shot values")]
    BadShot,
    #[error("{0}")]
    Rule(#[from] RuleError),
}

#[derive(Debug, Clone)]
pub struct Conn {
    pub id: u64,
    pub tx: Tx,
}

#[derive(Debug, Clone)]
pub struct Seat {
    pub user: User,
    pub conns: Vec<Conn>,
}

impl Seat {
    pub fn new(user: User) -> Self {
        Self { user, conns: Vec::new() }
    }
    pub fn connected(&self) -> bool {
        !self.conns.is_empty()
    }
}

/// The last shot, kept so it can be run again when something is thrown at its balls.
#[derive(Debug, Clone)]
pub struct Rolling {
    pub before: Game,
    pub shot: Shot,
    pub knocks: Vec<Knock>,
    pub started: Instant,
}

#[derive(Debug)]
pub struct Room {
    pub match_id: Uuid,
    pub code: String,
    pub status: MatchStatus,
    /// Seat 0 is the match's p1, seat 1 its p2.
    pub seats: [Option<Seat>; 2],
    pub game: Option<Game>,
    /// Items are allowed in this match, rematches included.
    pub sabotage: bool,
    /// Which game this match is, rematches included.
    pub rules: Rules,
    /// Increments with every accepted shot or item.
    pub seq: u64,
    pub busy_until: Option<Instant>,
    /// Shot number `seq`, unless something else has happened since.
    pub rolling: Option<Rolling>,
    pub rematch: [bool; 2],
    pub props: PropLog,
    /// The song the jukebox is playing: what its notes are made from, and when it began.
    pub music: Option<(u32, Instant)>,
    /// Per seat, the id of the browser tab that has voice chat on.
    voice: [Option<String>; 2],
    /// The seat whose player is missing from a running rack, and since when.
    absent: Option<(u8, Instant)>,
    /// Set when the last socket leaves; the hub drops the room 10 minutes later.
    pub empty_since: Option<Instant>,
    /// Set by the janitor when it drops the room; joiners holding a stale handle retry.
    pub closed: bool,
}

/// Rejects non-finite values and clamps to the ranges pool-core expects.
pub fn sanitize_shot(shot: &Shot) -> Result<Shot, RoomError> {
    let vals = [shot.angle, shot.power, shot.spin_x, shot.spin_y];
    if !vals.iter().all(|v| v.is_finite()) || shot.angle.abs() > 1e3 {
        return Err(RoomError::BadShot);
    }
    Ok(Shot {
        angle: shot.angle,
        power: shot.power.clamp(0.0, 1.0),
        spin_x: shot.spin_x.clamp(-1.0, 1.0),
        spin_y: shot.spin_y.clamp(-1.0, 1.0),
    })
}

fn play_time(duration_secs: f64) -> Duration {
    if duration_secs.is_finite() && duration_secs > 0.0 {
        Duration::from_secs_f64(duration_secs.min(MAX_SHOT_ANIMATION.as_secs_f64()))
    } else {
        Duration::ZERO
    }
}

/// How long the next shot is blocked after one with this simulated duration.
pub fn animation_block(duration_secs: f64) -> Duration {
    play_time(duration_secs).saturating_sub(ANIMATION_SLACK)
}

/// How long shots and items are blocked after `item`, whose shock runs for this long. No
/// slack here: a shot sent early would beat an item the shooter hasn't seen yet.
pub fn item_block(item: Item, shock_secs: f64) -> Duration {
    if !item.needs_target() {
        return INSTANT_ITEM_BLOCK;
    }
    ITEM_FLIGHT + play_time(shock_secs)
}

/// What a forfeit timer should do now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Forfeit {
    /// The player came back, the rack ended, or another timer took over.
    Off,
    Wait(Duration),
    /// This seat stayed and wins.
    WonBy(u8),
}

impl Room {
    pub fn new(
        match_id: Uuid,
        code: String,
        status: MatchStatus,
        seats: [Option<Seat>; 2],
        game: Option<Game>,
        sabotage: bool,
        rules: Rules,
    ) -> Self {
        Self { match_id, code, status, seats, game, sabotage, rules, seq: 0, busy_until: None, rolling: None, rematch: [false; 2], props: PropLog::default(), music: None, voice: [None, None], absent: None, empty_since: None, closed: false }
    }

    pub fn seat_of(&self, user_id: Uuid) -> Option<u8> {
        self.seats.iter().position(|s| s.as_ref().is_some_and(|s| s.user.id == user_id)).and_then(|i| u8::try_from(i).ok())
    }

    pub fn user_at(&self, seat: u8) -> Option<&User> {
        self.seats.get(usize::from(seat))?.as_ref().map(|s| &s.user)
    }

    pub fn both_seated(&self) -> bool {
        self.seats.iter().all(Option::is_some)
    }

    pub fn anyone_connected(&self) -> bool {
        self.seats.iter().flatten().any(Seat::connected)
    }

    /// Starts the rack after the current one. The players take turns to break.
    pub fn start_next_game(&mut self) {
        self.start_game(self.game.as_ref().map_or(0, Game::next_breaker));
    }

    /// Starts a fresh rack with `breaker` to shoot first.
    pub fn start_game(&mut self, breaker: u8) {
        self.game = Some(Game::rack(self.rules, self.sabotage).broken_by(breaker));
        self.status = MatchStatus::Playing;
        self.busy_until = None;
        self.rolling = None;
        self.rematch = [false; 2];
        self.absent = None;
    }

    /// The one seat missing while the other player waits in a rack that is past its break.
    fn absent_seat(&self) -> Option<u8> {
        let running = self.status == MatchStatus::Playing && self.game.as_ref().is_some_and(|g| g.phase == Phase::Play);
        let [Some(a), Some(b)] = &self.seats else { return None };
        match (running, a.connected(), b.connected()) {
            (true, false, true) => Some(0),
            (true, true, false) => Some(1),
            _ => None,
        }
    }

    /// Call after anything that may change who is missing. Returns the start of a new
    /// countdown when one begins; that instant also identifies it.
    pub fn track_absence(&mut self, now: Instant) -> Option<Instant> {
        let seat = self.absent_seat();
        if seat == self.absent.map(|(s, _)| s) {
            return None;
        }
        self.absent = seat.map(|s| (s, now));
        seat.map(|_| now)
    }

    /// Where the countdown that began at `since` stands. Waits for rolling balls, so the
    /// player who stayed sees their last shot end.
    pub fn check_forfeit(&self, since: Instant, after: Duration, now: Instant) -> Forfeit {
        let gone = match self.absent {
            Some((seat, t)) if t == since && self.absent_seat() == Some(seat) => seat,
            _ => return Forfeit::Off,
        };
        let due = (since + after).max(self.busy_until.unwrap_or(since));
        if now < due {
            Forfeit::Wait(due - now)
        } else {
            Forfeit::WonBy(1 - gone)
        }
    }

    /// Ends the rack in favor of `winner` without a shot.
    pub fn end_by_forfeit(&mut self, winner: u8) {
        if let Some(game) = &mut self.game {
            game.phase = Phase::Over;
            game.winner = Some(winner);
        }
        self.status = MatchStatus::Finished;
        self.busy_until = None;
        self.rolling = None;
        self.absent = None;
    }

    /// Common gate for `shoot` and `place_cue`: it must be `seat`'s turn in a live
    /// game with nothing still rolling.
    pub fn check_turn(&self, seat: Option<u8>, now: Instant) -> Result<&Game, RoomError> {
        let seat = seat.ok_or(RoomError::NotSeated)?;
        let game = self.live_game()?;
        if game.turn != seat {
            return Err(RoomError::NotYourTurn);
        }
        self.check_still(now)?;
        Ok(game)
    }

    /// Gate for `use_item`, on either player's turn. Returns the user's seat and the game.
    pub fn check_item(&self, seat: Option<u8>, item: Item, now: Instant) -> Result<(u8, &Game), RoomError> {
        let seat = seat.ok_or(RoomError::NotSeated)?;
        let game = self.live_game()?;
        // First, so a throw that lost the race against a shot hears about the rolling balls
        // and not about a result that isn't visible yet.
        self.check_still(now)?;
        game.check_item(seat, item)?;
        Ok((seat, game))
    }

    /// The rolling shot with `knock` added, or None if it comes too late or isn't allowed.
    /// Knocks race the end of the shot by nature, so a refusal isn't an error.
    pub fn with_knock(&self, seat: u8, seq: u64, knock: Knock, now: Instant) -> Option<Rolling> {
        let rolling = self.rolling.as_ref().filter(|_| seq == self.seq && self.status == MatchStatus::Playing)?;
        let knock = knock.sanitized()?;
        let last = rolling.knocks.last().map_or(0, |k| k.step);
        if !rolling.before.can_knock(seat) || rolling.knocks.len() >= MAX_KNOCKS || knock.step < last || self.check_still(now).is_ok() {
            return None;
        }
        let elapsed = now.saturating_duration_since(rolling.started);
        let at = Duration::try_from_secs_f64(knock.t()).ok()?;
        if at > elapsed + KNOCK_EARLY || elapsed > at + KNOCK_LATE {
            return None;
        }
        let mut next = rolling.clone();
        next.knocks.push(knock);
        Some(next)
    }

    /// How long until a rack that shot `seq` ended can be closed: its balls still roll and may
    /// still be knocked. None when there is nothing (left) to close.
    pub fn check_finish(&self, seq: u64, now: Instant) -> Option<Duration> {
        let over = self.game.as_ref().is_some_and(|g| g.phase == Phase::Over);
        (over && self.seq == seq && self.status == MatchStatus::Playing)
            .then(|| self.busy_until.map_or(Duration::ZERO, |t| t.saturating_duration_since(now)))
    }

    fn live_game(&self) -> Result<&Game, RoomError> {
        match (&self.game, self.status) {
            (Some(g), MatchStatus::Playing) if g.phase != Phase::Over => Ok(g),
            _ => Err(RoomError::NotPlaying),
        }
    }

    fn check_still(&self, now: Instant) -> Result<(), RoomError> {
        if self.busy_until.is_some_and(|t| now < t) {
            return Err(RoomError::ShotInProgress);
        }
        Ok(())
    }

    pub fn state_for(&self, your_seat: Option<u8>) -> ServerMsg {
        let players = self
            .seats
            .iter()
            .enumerate()
            .filter_map(|(i, s)| {
                let s = s.as_ref()?;
                Some(PlayerView { seat: u8::try_from(i).ok()?, user: s.user.clone(), connected: s.connected() })
            })
            .collect();
        ServerMsg::RoomState {
            match_id: self.match_id,
            code: self.code.clone(),
            players,
            game: self.game.clone().map(Box::new),
            rules: self.rules,
            your_seat,
            status: self.status.as_str().to_string(),
            seq: self.seq,
            rematch: self.rematch,
            voice: true,
        }
    }

    /// Switches voice chat for the tab `id` of `seat`. Returns what to tell everyone, or the id of
    /// the tab that has it instead. Each player has it on in one tab, and only a `claim` takes over.
    pub fn set_voice(&mut self, seat: u8, on: bool, id: String, muted: bool, claim: bool) -> Result<ServerMsg, String> {
        let owner = &mut self.voice[usize::from(seat)];
        match owner {
            Some(other) if *other != id && !(on && claim) => return Err(other.clone()),
            _ => *owner = on.then(|| id.clone()),
        }
        Ok(ServerMsg::VoiceState { seat, on, id, muted })
    }

    pub fn has_voice(&self, seat: u8, id: &str) -> bool {
        self.voice[usize::from(seat)].as_deref() == Some(id)
    }

    /// Switches the jukebox. Both players reaching for it at once want the same thing, so a song
    /// that already plays carries on.
    pub fn set_music(&mut self, on: bool, seed: u32, now: Instant) {
        self.music = on.then(|| self.music.unwrap_or((seed, now)));
    }

    pub fn music_state(&self, now: Instant) -> ServerMsg {
        let (seed, at) = self.music.map_or((0, 0.0), |(seed, began)| (seed, now.saturating_duration_since(began).as_secs_f64()));
        ServerMsg::Jukebox { on: self.music.is_some(), seed, at }
    }

    /// Sends each connection its own `room_state` (they differ by `your_seat`).
    pub fn broadcast_state(&self) {
        for (i, seat) in self.seats.iter().enumerate() {
            let Some(seat) = seat else { continue };
            let Some(bytes) = encode(&self.state_for(u8::try_from(i).ok())) else { continue };
            for c in &seat.conns {
                push(&c.tx, bytes.clone());
            }
        }
    }

    pub fn broadcast(&self, msg: &ServerMsg) {
        self.send_where(msg, |_| true);
    }

    /// Sends to every seat except `seat` (relays of avatar/aim).
    pub fn send_others(&self, seat: u8, msg: &ServerMsg) {
        self.send_where(msg, |i| i != usize::from(seat));
    }

    fn send_where(&self, msg: &ServerMsg, keep: impl Fn(usize) -> bool) {
        let Some(bytes) = encode(msg) else { return };
        for (_, seat) in self.seats.iter().enumerate().filter(|(i, _)| keep(*i)) {
            for c in seat.iter().flat_map(|s| &s.conns) {
                push(&c.tx, bytes.clone());
            }
        }
    }

    /// Adds a socket to its seat. Returns false if the user has no seat.
    pub fn attach(&mut self, user_id: Uuid, conn: Conn) -> bool {
        let Some(seat) = self.seats.iter_mut().flatten().find(|s| s.user.id == user_id) else {
            return false;
        };
        seat.conns.retain(|c| c.id != conn.id);
        seat.conns.push(conn);
        self.empty_since = None;
        true
    }

    /// Removes a socket. Returns true if that seat just went from connected to not.
    pub fn detach(&mut self, conn_id: u64, now: Instant) -> bool {
        let mut seat_dropped = false;
        for seat in self.seats.iter_mut().flatten() {
            let before = seat.conns.len();
            seat.conns.retain(|c| c.id != conn_id);
            seat_dropped |= before > 0 && seat.conns.is_empty();
        }
        if !self.anyone_connected() && self.empty_since.is_none() {
            self.empty_since = Some(now);
        }
        seat_dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Avatar;

    fn user(n: u128) -> User {
        User { id: Uuid::from_u128(n), username: Some(format!("u{n}")), avatar: Avatar::default() }
    }

    fn playing_room(breaker: u8) -> Room {
        let mut r = Room::new(
            Uuid::nil(),
            "ABC234".into(),
            MatchStatus::Waiting,
            [Some(Seat::new(user(1))), Some(Seat::new(user(2)))],
            None,
            true,
            Rules::EightBall,
        );
        r.start_game(breaker);
        r
    }

    fn shot() -> Shot {
        Shot { angle: 0.0, power: 0.8, spin_x: 0.0, spin_y: 0.0 }
    }

    #[test]
    fn check_turn_should_accept_the_seat_to_play() {
        assert!(playing_room(1).check_turn(Some(1), Instant::now()).is_ok());
    }

    #[test]
    fn check_turn_should_reject_the_other_seat() {
        assert_eq!(playing_room(0).check_turn(Some(1), Instant::now()).err(), Some(RoomError::NotYourTurn));
    }

    #[test]
    fn check_turn_should_reject_spectators() {
        assert_eq!(playing_room(0).check_turn(None, Instant::now()).err(), Some(RoomError::NotSeated));
    }

    #[test]
    fn check_turn_should_reject_while_waiting() {
        let r = Room::new(Uuid::nil(), "X".into(), MatchStatus::Waiting, [Some(Seat::new(user(1))), None], None, true, Rules::EightBall);
        assert_eq!(r.check_turn(Some(0), Instant::now()).err(), Some(RoomError::NotPlaying));
    }

    #[test]
    fn check_turn_should_reject_while_a_shot_is_rolling() {
        let mut r = playing_room(0);
        let now = Instant::now();
        r.busy_until = Some(now + Duration::from_secs(3));
        assert_eq!(r.check_turn(Some(0), now).err(), Some(RoomError::ShotInProgress));
    }

    #[test]
    fn check_turn_should_allow_after_the_shot_settles() {
        let mut r = playing_room(0);
        let now = Instant::now();
        r.busy_until = Some(now);
        assert!(r.check_turn(Some(0), now + Duration::from_millis(1)).is_ok());
    }

    #[test]
    fn check_turn_should_reject_after_game_over() {
        let mut r = playing_room(0);
        r.status = MatchStatus::Finished;
        assert_eq!(r.check_turn(Some(0), Instant::now()).err(), Some(RoomError::NotPlaying));
    }

    #[test]
    fn start_game_should_set_breaker_and_clear_rematch() {
        let mut r = playing_room(0);
        r.rematch = [true, true];
        r.start_game(1);
        assert_eq!((r.game.as_ref().map(|g| g.turn), r.rematch, r.status), (Some(1), [false; 2], MatchStatus::Playing));
    }

    #[test]
    fn players_should_take_turns_to_break_whoever_wins() {
        for winner in [0, 1] {
            let mut r = playing_room(1);
            for breaker in [0, 1, 0] {
                r.end_by_forfeit(winner);
                // A finished room can be rebuilt from its saved game.
                let saved = serde_json::to_string(&r.game).unwrap();
                r.game = serde_json::from_str(&saved).unwrap();
                r.start_next_game();
                assert_eq!(r.game.as_ref().map(|g| (g.turn, g.breaker)), Some((breaker, breaker)));
            }
        }
    }

    /// Seat 0 to shoot, break already done.
    fn open_room() -> Room {
        let mut r = playing_room(0);
        r.game.as_mut().unwrap().phase = Phase::Play;
        r
    }

    #[test]
    fn check_item_should_accept_both_seats_before_and_after_the_break() {
        for r in [playing_room(0), open_room()] {
            for seat in [0, 1] {
                assert_eq!(r.check_item(Some(seat), Item::Tv, Instant::now()).map(|(s, _)| s), Ok(seat));
            }
        }
    }

    #[test]
    fn check_item_should_reject_spectators_and_clean_games() {
        let now = Instant::now();
        let mut clean = open_room();
        clean.game.as_mut().unwrap().sabotage = false;
        assert_eq!(clean.check_item(Some(1), Item::Tv, now).err(), Some(RoomError::Rule(RuleError::SabotageOff)));
        assert_eq!(open_room().check_item(None, Item::Tv, now).err(), Some(RoomError::NotSeated));
    }

    #[test]
    fn check_item_should_reject_while_balls_are_rolling() {
        let mut r = open_room();
        let now = Instant::now();
        r.busy_until = Some(now + Duration::from_secs(2));
        assert_eq!(r.check_item(Some(1), Item::Tv, now).err(), Some(RoomError::ShotInProgress));
    }

    /// Seat 0's shot has been rolling for a second.
    fn rolling_room() -> (Room, Instant) {
        let mut r = open_room();
        let started = Instant::now();
        r.seq = 5;
        r.busy_until = Some(started + Duration::from_secs(6));
        r.rolling = Some(Rolling { before: r.game.clone().unwrap(), shot: shot(), knocks: Vec::new(), started });
        (r, started + Duration::from_secs(1))
    }

    fn knock(step: u32) -> Knock {
        Knock { step, ball: 1, dv: pool_core::V2::new(0.5, 0.0) }
    }

    #[test]
    fn with_knock_should_take_either_players_throw_at_rolling_balls_only() {
        let (r, now) = rolling_room();
        assert_eq!(r.with_knock(1, 5, knock(1100), now).map(|s| s.knocks.len()), Some(1));
        assert_eq!(r.with_knock(0, 5, knock(1100), now).map(|s| s.knocks.len()), Some(1), "own shot");
        assert!(r.with_knock(1, 4, knock(1100), now).is_none(), "older shot");
        assert!(r.with_knock(1, 5, knock(1100), now + Duration::from_secs(5)).is_none(), "balls at rest");
    }

    #[test]
    fn with_knock_should_reject_impossible_times_and_too_many() {
        let (mut r, now) = rolling_room();
        assert!(r.with_knock(1, 5, knock(2400), now).is_none(), "in the future");
        assert!(r.with_knock(1, 5, knock(120), now + Duration::from_secs(4)).is_none(), "long gone");
        r.rolling.as_mut().unwrap().knocks = vec![knock(1000)];
        assert!(r.with_knock(1, 5, knock(999), now).is_none(), "before the last one");
        r.rolling.as_mut().unwrap().knocks = vec![knock(1000); MAX_KNOCKS];
        assert!(r.with_knock(1, 5, knock(1000), now).is_none(), "too many");
    }

    #[test]
    fn check_finish_should_wait_for_the_balls_and_run_once() {
        let (mut r, now) = rolling_room();
        assert_eq!(r.check_finish(5, now), None);
        r.game.as_mut().unwrap().phase = Phase::Over;
        assert_eq!(r.check_finish(5, now), Some(Duration::from_secs(5)));
        assert_eq!(r.check_finish(5, now + Duration::from_secs(9)), Some(Duration::ZERO));
        r.status = MatchStatus::Finished;
        assert_eq!(r.check_finish(5, now), None);
    }

    #[test]
    fn start_game_should_respect_a_clean_match() {
        let mut r = playing_room(0);
        r.sabotage = false;
        r.start_game(1);
        assert_eq!(r.game.map(|g| g.sabotage), Some(false));
    }

    #[test]
    fn every_rack_of_a_match_should_be_the_same_game() {
        let mut r = playing_room(0);
        r.rules = Rules::Snooker;
        r.start_game(1);
        assert!(r.game.is_some_and(|g| g.rules == Rules::Snooker && g.snooker.is_some()));
    }

    #[test]
    fn item_block_should_cover_the_flight_and_the_shock_without_slack() {
        assert_eq!(
            (item_block(Item::Tv, 2.0), item_block(Item::Smoke, 0.0), item_block(Item::Airhorn, 0.0)),
            (Duration::from_millis(2_550), Duration::from_millis(550), Duration::from_millis(400))
        );
    }

    const AFTER: Duration = Duration::from_secs(120);

    fn join(r: &mut Room, n: u128) {
        let (tx, _) = tokio::sync::mpsc::channel(1);
        // The test user's number doubles as the connection id.
        assert!(r.attach(Uuid::from_u128(n), Conn { id: u64::try_from(n).unwrap(), tx }));
    }

    /// Break done, both connected, then seat 0 leaves at the returned instant.
    fn abandoned_room() -> (Room, Instant) {
        let mut r = open_room();
        join(&mut r, 1);
        join(&mut r, 2);
        let now = Instant::now();
        assert_eq!(r.track_absence(now), None);
        r.detach(1, now);
        assert_eq!(r.track_absence(now), Some(now));
        (r, now)
    }

    #[test]
    fn forfeit_should_go_to_the_player_who_stayed_after_the_delay() {
        let (r, t) = abandoned_room();
        assert_eq!(r.check_forfeit(t, AFTER, t + Duration::from_secs(119)), Forfeit::Wait(Duration::from_secs(1)));
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::WonBy(1));
    }

    #[test]
    fn forfeit_should_be_cancelled_by_a_reconnect_and_restart_on_the_next_drop() {
        let (mut r, t) = abandoned_room();
        let later = t + Duration::from_secs(60);
        join(&mut r, 1);
        assert_eq!(r.track_absence(later), None);
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::Off);
        r.detach(1, later);
        assert_eq!(r.track_absence(later), Some(later));
        // The first timer must not fire for the second absence.
        assert_eq!(r.check_forfeit(t, AFTER, later + AFTER), Forfeit::Off);
        assert_eq!(r.check_forfeit(later, AFTER, later + AFTER), Forfeit::WonBy(1));
    }

    #[test]
    fn forfeit_should_not_apply_when_both_left_or_the_rack_ended() {
        let (mut r, t) = abandoned_room();
        r.detach(2, t);
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::Off);
        let (mut r, t) = abandoned_room();
        r.game.as_mut().unwrap().phase = Phase::Over;
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::Off);
    }

    #[test]
    fn absence_should_only_count_once_the_break_is_played() {
        let mut r = playing_room(0);
        join(&mut r, 1);
        let now = Instant::now();
        assert_eq!(r.track_absence(now), None);
        r.game.as_mut().unwrap().phase = Phase::Play;
        assert_eq!(r.track_absence(now), Some(now));
    }

    #[test]
    fn forfeit_should_wait_for_rolling_balls() {
        let (mut r, t) = abandoned_room();
        r.busy_until = Some(t + AFTER + Duration::from_secs(3));
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::Wait(Duration::from_secs(3)));
    }

    #[test]
    fn end_by_forfeit_should_leave_a_room_ready_for_a_rematch() {
        let (mut r, t) = abandoned_room();
        r.end_by_forfeit(1);
        let g = r.game.as_ref().unwrap();
        assert_eq!((g.phase, g.winner, r.status), (Phase::Over, Some(1), MatchStatus::Finished));
        assert_eq!(r.check_forfeit(t, AFTER, t + AFTER), Forfeit::Off);
    }

    #[test]
    fn turn_should_pass_after_a_missed_break() {
        // A soft tap that hits nothing: a foul, so the turn must change.
        let mut r = playing_room(0);
        let mut game = r.game.take().unwrap();
        let weak = Shot { angle: std::f64::consts::PI, power: 0.02, spin_x: 0.0, spin_y: 0.0 };
        let (_, outcome) = game.apply_shot(&weak, false).unwrap();
        r.game = Some(game);
        assert!(outcome.foul.is_some());
        assert_eq!(r.check_turn(Some(1), Instant::now()).map(|g| g.turn), Ok(1));
    }

    #[test]
    fn seat_of_should_map_p1_to_0_and_p2_to_1() {
        let r = playing_room(0);
        assert_eq!((r.seat_of(Uuid::from_u128(1)), r.seat_of(Uuid::from_u128(2)), r.seat_of(Uuid::from_u128(3))), (Some(0), Some(1), None));
    }

    #[test]
    fn sanitize_shot_should_reject_non_finite_values() {
        let bad = [
            Shot { angle: f64::NAN, ..shot() },
            Shot { power: f64::INFINITY, ..shot() },
            Shot { spin_y: f64::NEG_INFINITY, ..shot() },
        ];
        assert!(bad.iter().all(|s| sanitize_shot(s) == Err(RoomError::BadShot)));
    }

    #[test]
    fn sanitize_shot_should_clamp_ranges() {
        let s = sanitize_shot(&Shot { angle: 1.0, power: 7.0, spin_x: -3.0, spin_y: 2.0 }).unwrap();
        assert_eq!((s.power, s.spin_x, s.spin_y), (1.0, -1.0, 1.0));
    }

    #[test]
    fn animation_block_should_cap_and_subtract_slack() {
        assert_eq!(
            (animation_block(100.0), animation_block(2.0), animation_block(0.1), animation_block(f64::NAN)),
            (Duration::from_millis(19_500), Duration::from_millis(1_500), Duration::ZERO, Duration::ZERO)
        );
    }

    #[test]
    fn detach_should_mark_room_empty_when_last_socket_leaves() {
        let (tx, _rx) = tokio::sync::mpsc::channel(4);
        let mut r = playing_room(0);
        assert!(r.attach(Uuid::from_u128(1), Conn { id: 9, tx }));
        let now = Instant::now();
        assert!(r.detach(9, now) && r.empty_since == Some(now));
    }

    #[test]
    fn voice_should_stay_with_one_tab_until_another_claims_it() {
        let mut r = playing_room(0);
        assert!(r.set_voice(0, true, "a".into(), false, true).is_ok());
        assert_eq!(r.set_voice(0, true, "b".into(), false, false).unwrap_err(), "a");
        assert!(r.set_voice(0, true, "b".into(), false, true).is_ok());
        assert!(r.has_voice(0, "b") && !r.has_voice(0, "a") && !r.has_voice(1, "b"));
        assert!(r.set_voice(0, false, "a".into(), false, false).is_err(), "the replaced tab can't switch it off");
        assert!(r.set_voice(0, false, "b".into(), false, false).is_ok());
        assert!(!r.has_voice(0, "b"));
    }

    #[test]
    fn jukebox_should_play_one_song_until_switched_off() {
        let mut r = playing_room(0);
        let t0 = Instant::now();
        r.set_music(true, 7, t0);
        r.set_music(true, 8, t0 + Duration::from_secs(1));
        assert!(matches!(r.music_state(t0 + Duration::from_secs(3)), ServerMsg::Jukebox { on: true, seed: 7, at } if (at - 3.0).abs() < 1e-9));
        r.set_music(false, 9, t0 + Duration::from_secs(4));
        assert!(matches!(r.music_state(t0 + Duration::from_secs(5)), ServerMsg::Jukebox { on: false, .. }));
    }
}
