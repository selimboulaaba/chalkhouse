//! One match room: seats, the authoritative `pool_core::Game`, and the pure
//! validation rules (turns, shot bounds). I/O lives in `ws::session`.

use std::time::{Duration, Instant};

use pool_core::{Game, Phase, RuleError, Shot};
use uuid::Uuid;

use super::hub::{encode, push, Tx};
use super::protocol::{PlayerView, ServerMsg};
use crate::db::User;

/// Upper bound on how long the server treats a shot as still rolling.
const MAX_SHOT_ANIMATION: Duration = Duration::from_secs(20);
/// Clients may finish replaying slightly early; do not block them for it.
const ANIMATION_SLACK: Duration = Duration::from_millis(500);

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

#[derive(Debug)]
pub struct Room {
    pub match_id: Uuid,
    pub code: String,
    pub status: MatchStatus,
    /// Seat 0 is the match's p1, seat 1 its p2.
    pub seats: [Option<Seat>; 2],
    pub game: Option<Game>,
    /// Increments with every accepted shot.
    pub seq: u64,
    pub busy_until: Option<Instant>,
    pub rematch: [bool; 2],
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

/// How long the next shot is blocked after one with this simulated duration.
pub fn animation_block(duration_secs: f64) -> Duration {
    let d = if duration_secs.is_finite() && duration_secs > 0.0 {
        Duration::from_secs_f64(duration_secs).min(MAX_SHOT_ANIMATION)
    } else {
        Duration::ZERO
    };
    d.saturating_sub(ANIMATION_SLACK)
}

impl Room {
    pub fn new(match_id: Uuid, code: String, status: MatchStatus, seats: [Option<Seat>; 2], game: Option<Game>) -> Self {
        Self { match_id, code, status, seats, game, seq: 0, busy_until: None, rematch: [false; 2], empty_since: None, closed: false }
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

    /// Starts a fresh rack with `breaker` to shoot first.
    pub fn start_game(&mut self, breaker: u8) {
        let mut game = Game::new();
        game.turn = breaker.min(1);
        self.game = Some(game);
        self.status = MatchStatus::Playing;
        self.busy_until = None;
        self.rematch = [false; 2];
    }

    /// Common gate for `shoot` and `place_cue`: it must be `seat`'s turn in a live
    /// game with nothing still rolling.
    pub fn check_turn(&self, seat: Option<u8>, now: Instant) -> Result<&Game, RoomError> {
        let seat = seat.ok_or(RoomError::NotSeated)?;
        let game = match (&self.game, self.status) {
            (Some(g), MatchStatus::Playing) if g.phase != Phase::Over => g,
            _ => return Err(RoomError::NotPlaying),
        };
        if game.turn != seat {
            return Err(RoomError::NotYourTurn);
        }
        if self.busy_until.is_some_and(|t| now < t) {
            return Err(RoomError::ShotInProgress);
        }
        Ok(game)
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
            your_seat,
            status: self.status.as_str().to_string(),
            seq: self.seq,
            rematch: self.rematch,
        }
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
    use pool_core::Table;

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
        let r = Room::new(Uuid::nil(), "X".into(), MatchStatus::Waiting, [Some(Seat::new(user(1))), None], None);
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
    fn turn_should_pass_after_a_missed_break() {
        // A soft tap that hits nothing: a foul, so the turn must change.
        let mut r = playing_room(0);
        let mut game = r.game.take().unwrap();
        let weak = Shot { angle: std::f64::consts::PI, power: 0.02, spin_x: 0.0, spin_y: 0.0 };
        let (_, outcome) = game.apply_shot(&weak, &Table::standard(), false).unwrap();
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
}
