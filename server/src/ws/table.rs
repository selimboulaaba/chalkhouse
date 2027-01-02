//! One pool or snooker table of a room: who stands at it, the authoritative `pool_core::Game`, and
//! the rules about turns, places and time. Pure: what has to be sent or saved goes to `out`.

use std::time::{Duration, Instant};

use pool_core::bot::BotLevel;
use pool_core::consts::MAX_KNOCKS;
use pool_core::economy::{rewards, Rewards};
use pool_core::{Game, Item, Knock, Phase, RuleError, Rules, Shot, ShotOutcome, SimResult};
use rand::Rng;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::economy::bot_percent;

/// Tables in a room. Number 0 is the snooker table, the others are pool tables.
pub const TABLES: usize = 3;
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
/// Time to decide after a rack: play on, change the game, or leave the table.
pub const BETWEEN: Duration = Duration::from_secs(25);
/// The shot clock, for tables in public rooms.
const POOL_CLOCK: Duration = Duration::from_secs(60);
const SNOOKER_CLOCK: Duration = Duration::from_secs(90);
/// Turns in a row somebody may let run out before they lose their place.
const MAX_LATE: u8 = 2;
/// In public rooms a table is freed when its players walk off for this long.
const WALKED_OFF: Duration = Duration::from_secs(60);
/// People waiting for a table, or asking to join one.
const MAX_LINE: usize = 8;
/// Somebody has to play with them, so three of the four places at most.
pub const MAX_BOTS: u8 = 3;

/// Bot number `n` of a table. They aren't in the database, so nothing with a bot in it is saved.
pub fn bot_id(table: u8, n: u8) -> Uuid {
    Uuid::from_u128((0xb07 << 64) | u128::from(table) << 8 | u128::from(n))
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RoomError {
    #[error("you are not in this room")]
    NotHere,
    #[error("you are not playing at a table")]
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
    #[error("there is no such table")]
    NoTable,
    #[error("that game isn't played on this table")]
    WrongGame,
    #[error("somebody is using this table")]
    Taken,
    #[error("there is no free place")]
    NoPlace,
    #[error("finish or leave your own game first")]
    Elsewhere,
    #[error("you can't do that now")]
    NotNow,
    #[error("too many players for that")]
    TooMany,
    #[error("only the host can do that")]
    NotHost,
    #[error("{0}")]
    Rule(#[from] RuleError),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Practice: one player takes every shot.
    Alone,
    Singles,
    Doubles,
}

impl Mode {
    fn per_side(self) -> usize {
        if self == Self::Doubles {
            2
        } else {
            1
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Free,
    /// Somebody set up a game that needs more players.
    Waiting,
    Playing,
    /// The rack is over and the players decide about the next one.
    Between,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Setup {
    pub rules: Rules,
    pub mode: Mode,
    pub sabotage: bool,
}

#[derive(Debug, Clone)]
pub struct Place {
    pub user: Uuid,
    pub ready: bool,
    /// Turns in a row they let run out.
    late: u8,
    gone: bool,
    /// Away from the table since.
    off: Option<Instant>,
    /// The house bot sits here.
    pub bot: Option<BotLevel>,
}

/// The last shot, kept so it can be run again when something is thrown at its balls.
#[derive(Debug, Clone)]
pub struct Rolling {
    pub before: Game,
    pub shot: Shot,
    pub knocks: Vec<Knock>,
    pub started: Instant,
    /// Who shot: side and place.
    by: (usize, usize),
    pub user: Uuid,
    shooters: [u8; 2],
    potted: Vec<(Uuid, u8)>,
}

/// Payout of one player.
#[derive(Debug, Clone, PartialEq)]
pub struct Pay {
    pub user: Uuid,
    pub rewards: Rewards,
}

/// What the database should know, in order.
#[derive(Debug, Clone)]
pub enum Save {
    Begin { id: Uuid, table: u8, setup: Setup, players: Vec<(Uuid, u8, u8)>, game: Box<Game>, shooters: [u8; 2] },
    State { id: Uuid, game: Box<Game>, shooters: [u8; 2] },
    /// A rack nobody finished.
    Drop { id: Uuid },
    Finish { id: Uuid, side: u8, winner: Option<Uuid>, game: Box<Game>, pay: Vec<Pay> },
    /// A rack with a bot in it only pays.
    PayBotRack { pay: Vec<Pay> },
}

#[derive(Debug, Clone)]
pub enum Out {
    /// Everybody needs the new state of this table.
    State,
    Over { winner: u8 },
    Save(Save),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlaceView {
    pub user_id: Uuid,
    pub ready: bool,
}

/// A shot that is still rolling, for somebody who just walked in.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RollingView {
    pub shot: Shot,
    pub knocks: Vec<Knock>,
    pub before: Box<Game>,
    /// Seconds since it was struck.
    pub at: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableView {
    pub table: u8,
    pub stage: Stage,
    #[serde(flatten)]
    pub setup: Setup,
    /// By side, then place.
    pub places: [[Option<PlaceView>; 2]; 2],
    /// Who shoots next on each side.
    pub up: [Option<Uuid>; 2],
    /// Waiting for a place in the next rack.
    pub queue: Vec<Uuid>,
    /// Asking to join somebody who practices alone.
    pub asks: Vec<Uuid>,
    /// Goes up with everything that changes the balls or the turn.
    pub seq: u64,
    pub game: Option<Box<Game>>,
    /// Seconds until the next rack starts, or the places are given away.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_in: Option<f64>,
    /// Seconds left for this shot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clock: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rolling: Option<RollingView>,
}

#[derive(Debug)]
pub struct Table {
    pub no: u8,
    pub stage: Stage,
    pub setup: Setup,
    pub places: [[Option<Place>; 2]; 2],
    pub queue: Vec<Uuid>,
    pub asks: Vec<Uuid>,
    pub game: Option<Game>,
    pub seq: u64,
    pub busy_until: Option<Instant>,
    pub rolling: Option<Rolling>,
    /// Somebody's item is being paid for: nothing else happens until that is settled.
    pub paying: bool,
    /// Which place of each side shoots when it's that side's turn.
    shooters: [u8; 2],
    match_id: Option<Uuid>,
    /// Percent this rack pays if it began with a bot, and stays at that when people take over from
    /// the bots. None: a match.
    bot_pay: Option<u32>,
    /// Balls each player of this rack has potted.
    potted: Vec<(Uuid, u8)>,
    next_at: Option<Instant>,
    clock: Option<Instant>,
    /// There is a shot clock, and tables aren't kept for people who walk off.
    pub timed: bool,
    pub out: Vec<Out>,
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

/// Plays `rolling` out. CPU-bound (a few ms): keep it off the async workers.
pub fn simulate(rolling: &Rolling) -> Result<(SimResult, ShotOutcome, Game), RuleError> {
    let mut game = rolling.before.clone();
    let (sim, outcome) = game.apply_shot_knocked(&rolling.shot, &rolling.knocks, false)?;
    Ok((sim, outcome, game))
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

fn secs_until(t: Option<Instant>, now: Instant) -> Option<f64> {
    t.map(|t| t.saturating_duration_since(now).as_secs_f64())
}

impl Table {
    pub fn new(no: u8) -> Self {
        let rules = if no == 0 { Rules::Snooker } else { Rules::EightBall };
        Self {
            no,
            stage: Stage::Free,
            setup: Setup { rules, mode: Mode::Alone, sabotage: false },
            places: Default::default(),
            queue: Vec::new(),
            asks: Vec::new(),
            game: None,
            seq: 0,
            busy_until: None,
            rolling: None,
            paying: false,
            shooters: [0; 2],
            match_id: None,
            bot_pay: None,
            potted: Vec::new(),
            next_at: None,
            clock: None,
            timed: false,
            out: Vec::new(),
        }
    }

    /// A rack from before a restart. Nobody is back yet.
    pub fn restore(&mut self, id: Uuid, setup: Setup, players: &[(Uuid, u8, u8)], game: Game, shooters: [u8; 2]) {
        self.setup = setup;
        self.stage = Stage::Playing;
        self.match_id = Some(id);
        self.game = Some(game);
        self.shooters = shooters.map(|s| s.min(1));
        for &(user, side, place) in players {
            self.places[usize::from(side.min(1))][usize::from(place.min(1))] = Some(Place { gone: true, ..Place::of(user, false) });
        }
    }

    // ---- Who is here ----------------------------------------------------------

    fn seated(&self) -> impl Iterator<Item = &Place> {
        self.places.iter().flatten().flatten()
    }

    fn seated_mut(&mut self) -> impl Iterator<Item = &mut Place> {
        self.places.iter_mut().flatten().flatten()
    }

    pub fn users(&self) -> Vec<Uuid> {
        self.seated().map(|p| p.user).collect()
    }

    pub fn bots(&self) -> impl Iterator<Item = (Uuid, BotLevel)> + '_ {
        self.seated().filter_map(|p| Some((p.user, p.bot?)))
    }

    fn humans(&self) -> usize {
        self.seated().filter(|p| p.bot.is_none()).count()
    }

    fn find(&self, user: Uuid) -> Option<(usize, usize)> {
        (0..2).flat_map(|s| (0..2).map(move |p| (s, p))).find(|&(s, p)| self.places[s][p].as_ref().is_some_and(|x| x.user == user))
    }

    pub fn side_of(&self, user: Uuid) -> Option<u8> {
        self.find(user).and_then(|(s, _)| u8::try_from(s).ok())
    }

    fn count(&self, side: usize) -> usize {
        self.places[side].iter().flatten().count()
    }

    /// Place on `side` of whoever shoots next there. A partner who is gone is stood in for.
    fn up_place(&self, side: usize) -> Option<usize> {
        let first = usize::from(self.shooters[side]);
        let here = |p: usize| self.places[side][p].as_ref().is_some_and(|x| !x.gone);
        let taken = |p: usize| self.places[side][p].is_some();
        [first, 1 - first].into_iter().find(|&p| here(p)).or_else(|| [first, 1 - first].into_iter().find(|&p| taken(p)))
    }

    pub fn up(&self) -> [Option<Uuid>; 2] {
        [0, 1].map(|s| self.up_place(s).and_then(|p| self.places[s][p].as_ref()).map(|p| p.user))
    }

    /// `user` connected, or lost their connection.
    pub fn set_gone(&mut self, user: Uuid, gone: bool) {
        for p in self.seated_mut().filter(|p| p.user == user) {
            p.gone = gone;
            p.off = None;
        }
    }

    // ---- Setting up -----------------------------------------------------------

    fn allows(&self, rules: Rules) -> bool {
        rules.is_snooker() == (self.no == 0)
    }

    /// Takes a free table. Practice starts at once, everything else waits for players.
    pub fn open(&mut self, user: Uuid, setup: Setup, now: Instant) -> Result<(), RoomError> {
        if self.stage != Stage::Free {
            return Err(RoomError::Taken);
        }
        if !self.allows(setup.rules) {
            return Err(RoomError::WrongGame);
        }
        self.setup = setup;
        self.game = None;
        self.places = Default::default();
        self.stage = Stage::Waiting;
        self.places[0][0] = Some(Place::of(user, setup.mode != Mode::Doubles));
        self.arrange(now);
        Ok(())
    }

    /// Takes a place, or changes sides, before a rack starts. During one, only bots make room.
    pub fn sit(&mut self, user: Uuid, side: Option<u8>, now: Instant) -> Result<(), RoomError> {
        if self.stage == Stage::Playing {
            return self.take_over(user, side, now);
        }
        if !matches!(self.stage, Stage::Waiting | Stage::Between) || self.setup.mode == Mode::Alone {
            return Err(RoomError::NotNow);
        }
        let from = self.find(user);
        let side = side.map(|s| usize::from(s.min(1)));
        // Bots make room for people, but don't change sides with them.
        let (side, place) = self.free_place(side).or_else(|| if from.is_none() { self.bot_place(side) } else { None }).ok_or(RoomError::NoPlace)?;
        let me = match from {
            Some((s, p)) => self.places[s][p].take(),
            None => None,
        };
        let ready = self.stage == Stage::Between || self.setup.mode == Mode::Singles;
        self.places[side][place] = Some(me.unwrap_or_else(|| Place::of(user, ready)));
        self.queue.retain(|u| *u != user);
        self.complete();
        self.arrange(now);
        Ok(())
    }

    /// Takes the place of a bot in the middle of a 2 vs 2 rack, and its turn if it was the one to shoot.
    fn take_over(&mut self, user: Uuid, side: Option<u8>, now: Instant) -> Result<(), RoomError> {
        if self.setup.mode != Mode::Doubles || self.find(user).is_some() {
            return Err(RoomError::NotNow);
        }
        let turn = usize::from(self.live_game()?.turn.min(1));
        let (side, place) = self.bot_place(side.map(|s| usize::from(s.min(1)))).ok_or(RoomError::NoPlace)?;
        self.places[side][place] = Some(Place::of(user, false));
        self.queue.retain(|u| *u != user);
        // They need the time to walk up. While balls roll, the clock hasn't started yet.
        if turn == side && self.up_place(side) == Some(place) && !self.rolls(now) {
            self.wind_clock(now);
        }
        self.out.push(Out::State);
        Ok(())
    }

    /// The table they were all waiting for has no free place left.
    fn complete(&mut self) {
        if self.stage == Stage::Waiting && self.free_place(None).is_none() {
            self.seated_mut().for_each(|p| p.ready = true);
        }
    }

    fn new_bot(&self, level: BotLevel) -> Option<Place> {
        let user = (0..MAX_BOTS).map(|n| bot_id(self.no, n)).find(|id| self.find(*id).is_none())?;
        Some(Place { bot: Some(level), ..Place::of(user, true) })
    }

    /// `user` opened (or changed) this game to play it with bots: they take every free place.
    pub fn fill(&mut self, user: Uuid, level: BotLevel, now: Instant) {
        if !matches!(self.stage, Stage::Waiting | Stage::Between) || self.setup.mode == Mode::Alone {
            return;
        }
        while let Some((s, p)) = self.free_place(None) {
            let Some(bot) = self.new_bot(level) else { break };
            self.places[s][p] = Some(bot);
        }
        if let Some((s, p)) = self.find(user) {
            self.places[s][p].iter_mut().for_each(|p| p.ready = true);
        }
        self.arrange(now);
    }

    /// Puts a bot on a free place, before a rack starts.
    pub fn add_bot(&mut self, by: Uuid, side: u8, level: BotLevel, now: Instant) -> Result<(), RoomError> {
        self.find(by).ok_or(RoomError::NotSeated)?;
        if !matches!(self.stage, Stage::Waiting | Stage::Between) || self.setup.mode == Mode::Alone {
            return Err(RoomError::NotNow);
        }
        let (s, p) = self.free_place(Some(usize::from(side.min(1)))).ok_or(RoomError::NoPlace)?;
        self.places[s][p] = Some(self.new_bot(level).ok_or(RoomError::NoPlace)?);
        self.complete();
        self.arrange(now);
        Ok(())
    }

    pub fn remove_bot(&mut self, by: Uuid, bot: Uuid, now: Instant) -> Result<(), RoomError> {
        self.find(by).ok_or(RoomError::NotSeated)?;
        let (s, p) = self.find(bot).filter(|&(s, p)| self.places[s][p].as_ref().is_some_and(|x| x.bot.is_some())).ok_or(RoomError::NotSeated)?;
        if !matches!(self.stage, Stage::Waiting | Stage::Between) {
            return Err(RoomError::NotNow);
        }
        self.places[s][p] = None;
        self.arrange(now);
        Ok(())
    }

    /// A bot that gives its place to somebody, on `side` or where there are more bots.
    fn bot_place(&self, side: Option<usize>) -> Option<(usize, usize)> {
        let bots = |s: usize| self.places[s].iter().flatten().filter(|p| p.bot.is_some()).count();
        let sides = match side {
            Some(s) => vec![s],
            None if bots(0) > bots(1) => vec![0, 1],
            None => vec![1, 0],
        };
        sides.into_iter().find_map(|s| (0..2).find(|&p| self.places[s][p].as_ref().is_some_and(|x| x.bot.is_some())).map(|p| (s, p)))
    }

    /// On `side`, or on the one that needs somebody most.
    fn free_place(&self, side: Option<usize>) -> Option<(usize, usize)> {
        let per = self.setup.mode.per_side();
        let sides = match side {
            Some(s) => vec![s],
            None if self.count(1) < self.count(0) => vec![1, 0],
            None => vec![0, 1],
        };
        sides.into_iter().find_map(|s| (0..per).find(|&p| self.places[s][p].is_none()).map(|p| (s, p)))
    }

    /// Ready for the next rack (or to start without waiting for more players).
    pub fn ready(&mut self, user: Uuid, now: Instant) -> Result<(), RoomError> {
        let (s, p) = self.find(user).ok_or(RoomError::NotSeated)?;
        if !matches!(self.stage, Stage::Waiting | Stage::Between) {
            return Err(RoomError::NotNow);
        }
        if let Some(place) = &mut self.places[s][p] {
            place.ready = true;
        }
        self.arrange(now);
        Ok(())
    }

    /// Another game, or another number of players. The others have to agree. Bots go; `fill` brings new ones.
    pub fn change(&mut self, user: Uuid, setup: Setup, now: Instant) -> Result<(), RoomError> {
        self.find(user).ok_or(RoomError::NotSeated)?;
        if !matches!(self.stage, Stage::Waiting | Stage::Between) {
            return Err(RoomError::NotNow);
        }
        if !self.allows(setup.rules) {
            return Err(RoomError::WrongGame);
        }
        let max = if setup.mode == Mode::Alone { 1 } else { setup.mode.per_side() * 2 };
        if self.humans() > max {
            return Err(RoomError::TooMany);
        }
        self.setup = setup;
        // Fewer places a side: whoever no longer fits changes over.
        let old = std::mem::take(&mut self.places);
        let per = setup.mode.per_side();
        let mut homeless = Vec::new();
        for (s, side) in old.into_iter().enumerate() {
            for place in side.into_iter().flatten().filter(|p| p.bot.is_none()) {
                match (0..per).find(|&p| self.places[s][p].is_none()) {
                    Some(p) if setup.mode != Mode::Alone || s == 0 => self.places[s][p] = Some(place),
                    _ => homeless.push(place),
                }
            }
        }
        for place in homeless {
            if let Some((s, p)) = self.free_place(None) {
                self.places[s][p] = Some(place);
            }
        }
        for p in self.seated_mut() {
            p.ready = p.user == user;
        }
        self.arrange(now);
        Ok(())
    }

    /// Asks somebody who practices here for a game.
    pub fn ask(&mut self, user: Uuid) -> Result<(), RoomError> {
        if self.stage == Stage::Free || self.setup.mode != Mode::Alone {
            return Err(RoomError::NotNow);
        }
        if !self.asks.contains(&user) && self.asks.len() < MAX_LINE {
            self.asks.push(user);
            self.out.push(Out::State);
        }
        Ok(())
    }

    /// The player alone at this table lets `user` in, which starts a new rack, or doesn't.
    pub fn answer(&mut self, owner: Uuid, user: Uuid, yes: bool, now: Instant) -> Result<(), RoomError> {
        self.find(owner).ok_or(RoomError::NotSeated)?;
        if self.setup.mode != Mode::Alone || !self.asks.contains(&user) {
            return Err(RoomError::NotNow);
        }
        self.asks.retain(|u| *u != user);
        if yes {
            self.setup.mode = Mode::Singles;
            self.places[1][0] = Some(Place::of(user, true));
            self.seated_mut().for_each(|p| p.ready = true);
            self.stage = Stage::Waiting;
            self.game = None;
            self.rolling = None;
            self.busy_until = None;
            self.arrange(now);
        }
        self.out.push(Out::State);
        Ok(())
    }

    /// Lines up for the next rack.
    pub fn line_up(&mut self, user: Uuid, on: bool, now: Instant) -> Result<(), RoomError> {
        if !on {
            self.queue.retain(|u| *u != user);
            self.out.push(Out::State);
            return Ok(());
        }
        if !matches!(self.stage, Stage::Playing | Stage::Between) || self.setup.mode == Mode::Alone {
            return Err(RoomError::NotNow);
        }
        if !self.queue.contains(&user) && self.queue.len() < MAX_LINE {
            self.queue.push(user);
        }
        if self.stage == Stage::Between {
            self.arrange(now);
        }
        self.out.push(Out::State);
        Ok(())
    }

    /// Between racks: gives free places to the people in line, and starts once everybody is ready.
    fn arrange(&mut self, now: Instant) {
        self.out.push(Out::State);
        while self.setup.mode != Mode::Alone && !self.queue.is_empty() {
            let Some((s, p)) = self.free_place(None).or_else(|| self.bot_place(None)) else { break };
            let user = self.queue.remove(0);
            self.places[s][p] = Some(Place::of(user, true));
        }
        if self.humans() == 0 {
            return self.free();
        }
        let alone = self.setup.mode == Mode::Alone;
        let sides = alone || (self.count(0) > 0 && self.count(1) > 0);
        if sides && self.seated().all(|p| p.ready) {
            self.start(now);
        }
    }

    fn free(&mut self) {
        *self = Self { seq: self.seq + 1, timed: self.timed, out: std::mem::take(&mut self.out), ..Self::new(self.no) };
        self.out.push(Out::State);
    }

    fn start(&mut self, now: Instant) {
        let alone = self.setup.mode == Mode::Alone;
        let breaker = match &self.game {
            _ if alone => 0,
            Some(g) => g.next_breaker(),
            None => rand::thread_rng().gen_range(0..2),
        };
        let game = Game::rack(self.setup.rules, self.setup.sabotage && !alone).broken_by(breaker);
        self.stage = Stage::Playing;
        self.shooters = [0, 1].map(|s| u8::from(self.places[s][0].is_none()));
        self.seq += 1;
        self.busy_until = None;
        self.rolling = None;
        self.next_at = None;
        self.potted.clear();
        self.asks.clear();
        for p in self.seated_mut() {
            p.ready = p.bot.is_some();
            p.late = 0;
        }
        // Like practice, racks with a bot aren't part of anyone's history.
        // The easiest bot at the table decides what the rack is worth.
        self.bot_pay = self.bots().map(|(_, level)| bot_percent(level)).min();
        let saved = !alone && self.bot_pay.is_none();
        self.match_id = saved.then(Uuid::new_v4);
        if let Some(id) = self.match_id {
            let players = (0..2u8)
                .flat_map(|s| (0..2u8).map(move |p| (s, p)))
                .filter_map(|(s, p)| self.places[usize::from(s)][usize::from(p)].as_ref().map(|x| (x.user, s, p)))
                .collect();
            self.out.push(Out::Save(Save::Begin { id, table: self.no, setup: self.setup, players, game: Box::new(game.clone()), shooters: self.shooters }));
        }
        self.game = Some(game);
        self.wind_clock(now);
        self.out.push(Out::State);
    }

    // ---- Leaving --------------------------------------------------------------

    /// `user` gives up their place, or stops waiting for one. True if they had anything here.
    pub fn leave(&mut self, user: Uuid, now: Instant) -> bool {
        let waited = self.queue.contains(&user) || self.asks.contains(&user);
        self.queue.retain(|u| *u != user);
        self.asks.retain(|u| *u != user);
        let Some((s, p)) = self.find(user) else {
            if waited {
                self.out.push(Out::State);
            }
            return waited;
        };
        self.places[s][p] = None;
        self.out.push(Out::State);
        match self.stage {
            Stage::Playing if self.setup.mode != Mode::Alone => self.settle_sides(now),
            Stage::Playing => self.free(),
            _ => self.arrange(now),
        }
        true
    }

    /// Ends a rack that one side has left. Waits for rolling balls, so those who stayed see the end
    /// of their shot, and for somebody to be here to win it.
    fn settle_sides(&mut self, now: Instant) {
        if self.stage != Stage::Playing || self.setup.mode == Mode::Alone || self.paying {
            return;
        }
        let empty = [self.count(0) == 0, self.count(1) == 0];
        if self.humans() == 0 {
            self.drop_match();
            return self.free();
        }
        let Some(side) = empty.iter().position(|e| *e) else { return };
        let winner = 1 - side;
        let over = self.game.as_ref().is_none_or(|g| g.phase == Phase::Over);
        if over || self.rolls(now) || !self.places[winner].iter().flatten().any(|p| !p.gone) {
            return;
        }
        if self.game.as_ref().is_some_and(|g| g.phase == Phase::Break) {
            // Nobody has played yet: not a result.
            self.drop_match();
            self.stage = Stage::Waiting;
            self.game = None;
            self.clock = None;
            self.seq += 1;
            let ready = self.setup.mode == Mode::Singles;
            self.seated_mut().for_each(|p| p.ready = ready || p.bot.is_some());
            return self.arrange(now);
        }
        if let Some(game) = &mut self.game {
            game.phase = Phase::Over;
            game.winner = u8::try_from(winner).ok();
        }
        self.seq += 1;
        self.finish(now);
    }

    fn drop_match(&mut self) {
        if let Some(id) = self.match_id.take() {
            self.out.push(Out::Save(Save::Drop { id }));
        }
    }

    // ---- Playing --------------------------------------------------------------

    fn live_game(&self) -> Result<&Game, RoomError> {
        match (&self.game, self.stage) {
            (Some(g), Stage::Playing) if g.phase != Phase::Over => Ok(g),
            _ => Err(RoomError::NotPlaying),
        }
    }

    pub fn rolls(&self, now: Instant) -> bool {
        self.busy_until.is_some_and(|t| now < t)
    }

    fn check_still(&self, now: Instant) -> Result<(), RoomError> {
        if self.paying || self.rolls(now) {
            return Err(RoomError::ShotInProgress);
        }
        Ok(())
    }

    /// Common gate for shooting and placing the cue ball: `user` is the one to play, and nothing rolls.
    pub fn check_turn(&self, user: Uuid, now: Instant) -> Result<&Game, RoomError> {
        self.find(user).ok_or(RoomError::NotSeated)?;
        let game = self.live_game()?;
        if self.up()[usize::from(game.turn.min(1))] != Some(user) {
            return Err(RoomError::NotYourTurn);
        }
        self.check_still(now)?;
        Ok(game)
    }

    /// Gate for items, on either side's turn. Returns the user's side and the game.
    pub fn check_item(&self, user: Uuid, item: Item, now: Instant) -> Result<(u8, &Game), RoomError> {
        let side = self.side_of(user).ok_or(RoomError::NotSeated)?;
        let game = self.live_game()?;
        // First, so a throw that lost the race against a shot hears about the rolling balls
        // and not about a result that isn't visible yet.
        self.check_still(now)?;
        game.check_item(side, item)?;
        Ok((side, game))
    }

    /// The shot `user` is about to take.
    pub fn strike(&self, user: Uuid, shot: Shot, now: Instant) -> Result<Rolling, RoomError> {
        let before = self.check_turn(user, now)?.clone();
        let by = self.find(user).ok_or(RoomError::NotSeated)?;
        Ok(Rolling { before, shot, knocks: Vec::new(), started: now, by, user, shooters: self.shooters, potted: self.potted.clone() })
    }

    /// The rolling shot with `knock` added, or None if it comes too late or isn't allowed.
    /// Knocks race the end of the shot by nature, so a refusal isn't an error.
    pub fn with_knock(&self, user: Uuid, seq: u64, knock: Knock, now: Instant) -> Option<Rolling> {
        let side = self.side_of(user)?;
        let rolling = self.rolling.as_ref().filter(|_| seq == self.seq && self.stage == Stage::Playing)?;
        let knock = knock.sanitized()?;
        let last = rolling.knocks.last().map_or(0, |k| k.step);
        if !rolling.before.can_knock(side) || rolling.knocks.len() >= MAX_KNOCKS || knock.step < last || !self.rolls(now) {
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

    /// Takes over the result of `rolling`, which runs for `duration` seconds. Everything is worked
    /// out from before the shot, so running it again with a knock gives the right turn, too.
    pub fn apply(&mut self, mut rolling: Rolling, mut game: Game, duration: f64, now: Instant) {
        if rolling.knocks.is_empty() {
            self.seq += 1;
            rolling.started = now;
        }
        let (side, place) = rolling.by;
        if self.setup.mode == Mode::Alone {
            if game.phase != Phase::Over {
                game.turn = 0;
            }
        } else {
            self.shooters = rolling.shooters;
            if game.turn != rolling.before.turn {
                // The partner plays the next visit, if there is one.
                let partner = 1 - place;
                self.shooters[side] = u8::try_from(if self.places[side][partner].is_some() { partner } else { place }).unwrap_or(0);
            } else {
                self.shooters[side] = u8::try_from(place).unwrap_or(0);
            }
        }
        self.potted.clone_from(&rolling.potted);
        let made = game.potted[side].saturating_sub(rolling.before.potted[side]);
        match self.potted.iter_mut().find(|(u, _)| *u == rolling.user) {
            Some((_, n)) => *n = n.saturating_add(made),
            None => self.potted.push((rolling.user, made)),
        }
        if let Some(p) = &mut self.places[side][place] {
            p.late = 0;
        }
        self.busy_until = Some(rolling.started + animation_block(duration));
        self.game = Some(game);
        self.rolling = Some(rolling);
        self.wind_clock(now);
        self.save();
    }

    /// Takes over the result of an item.
    pub fn apply_item(&mut self, game: Game, block: Duration, now: Instant) {
        self.seq += 1;
        self.rolling = None;
        self.game = Some(game);
        self.busy_until = Some(now + block);
        // The shooter gets the time back.
        self.clock = self.clock.map(|t| t + block);
        self.save();
    }

    pub fn place_cue(&mut self, user: Uuid, x: f64, z: f64, now: Instant) -> Result<(), RoomError> {
        self.check_turn(user, now)?;
        let game = self.game.as_mut().ok_or(RoomError::NotPlaying)?;
        game.place_cue(pool_core::V2::new(x, z))?;
        Ok(())
    }

    /// Nothing is saved after the shot that ends the rack: until the balls stop, a knock can still
    /// change the result. A restart in those seconds goes back to before the shot.
    fn save(&mut self) {
        let (Some(id), Some(game)) = (self.match_id, &self.game) else { return };
        if game.phase != Phase::Over {
            self.out.push(Out::Save(Save::State { id, game: Box::new(game.clone()), shooters: self.shooters }));
        }
    }

    /// Not for practice: nobody waits for the end of that.
    pub fn in_rack(&self) -> bool {
        self.stage == Stage::Playing && self.setup.mode != Mode::Alone
    }

    pub fn set_timed(&mut self, on: bool, now: Instant) {
        if self.timed != on {
            self.timed = on;
            if self.stage == Stage::Playing {
                self.wind_clock(now);
                self.out.push(Out::State);
            }
        }
    }

    fn wind_clock(&mut self, now: Instant) {
        let limit = if self.no == 0 { SNOOKER_CLOCK } else { POOL_CLOCK };
        let on = self.timed && self.setup.mode != Mode::Alone;
        self.clock = on.then(|| self.busy_until.map_or(now, |t| t.max(now)) + limit);
    }

    /// The rack is over and its balls lie still.
    fn finish(&mut self, now: Instant) {
        let Some(game) = self.game.clone() else { return };
        self.stage = Stage::Between;
        self.rolling = None;
        self.clock = None;
        self.seated_mut().for_each(|p| {
            p.ready = p.bot.is_some();
            p.off = None;
        });
        let winner = game.winner.unwrap_or(0).min(1);
        if self.setup.mode != Mode::Alone {
            self.next_at = Some(now + BETWEEN);
            let percent = self.bot_pay;
            let side = |s: u8| self.places[usize::from(s)].iter().flatten();
            let pay = [winner, 1 - winner]
                .into_iter()
                .flat_map(|s| side(s).filter(|p| p.bot.is_none()).map(move |p| (s, p.user)))
                .map(|(s, user)| {
                    // Chips for balls go to whoever potted them.
                    let mut mine = game.clone();
                    mine.potted[usize::from(s)] = self.potted.iter().find(|(u, _)| *u == user).map_or(0, |(_, n)| *n);
                    Pay { user, rewards: rewards(&mine, s, percent.unwrap_or(100)) }
                })
                .collect();
            let won_by = side(winner).next().map(|p| p.user);
            if let Some(id) = self.match_id.take() {
                self.out.push(Out::Save(Save::Finish { id, side: winner, winner: won_by, game: Box::new(game), pay }));
            } else if percent.is_some() {
                self.out.push(Out::Save(Save::PayBotRack { pay }));
            }
        }
        self.out.push(Out::Over { winner });
        self.arrange(now);
    }

    // ---- Time -----------------------------------------------------------------

    /// Everything that happens because time passes. `near`: this player is at the table.
    pub fn tick(&mut self, near: impl Fn(Uuid) -> bool, now: Instant) {
        if self.paying {
            return;
        }
        match self.stage {
            Stage::Free => {}
            Stage::Playing => {
                let over = self.game.as_ref().is_some_and(|g| g.phase == Phase::Over);
                if over && !self.rolls(now) {
                    self.finish(now);
                } else if !over {
                    self.settle_sides(now);
                    self.check_clock(now);
                }
            }
            Stage::Between if self.next_at.is_some_and(|t| now >= t) => {
                self.next_at = None;
                for place in self.places.iter_mut().flatten() {
                    if place.as_ref().is_some_and(|p| !p.ready) {
                        *place = None;
                    }
                }
                self.stage = Stage::Waiting;
                self.arrange(now);
            }
            Stage::Between | Stage::Waiting => {}
        }
        let held = self.stage == Stage::Waiting || (self.setup.mode == Mode::Alone && self.stage != Stage::Free);
        if !self.timed || !held {
            return;
        }
        let mut left = Vec::new();
        for p in self.seated_mut().filter(|p| p.bot.is_none()) {
            p.off = if near(p.user) { None } else { p.off.or(Some(now)) };
            if p.off.is_some_and(|t| now.saturating_duration_since(t) >= WALKED_OFF) {
                left.push(p.user);
            }
        }
        for user in left {
            self.leave(user, now);
        }
    }

    /// The shooter's time is up: the other side plays. Twice in a row costs them their place.
    fn check_clock(&mut self, now: Instant) {
        if self.stage != Stage::Playing || self.clock.is_none_or(|t| now < t) || self.rolls(now) {
            return;
        }
        let Some(game) = &mut self.game else { return };
        let side = usize::from(game.turn.min(1));
        game.pass_turn();
        self.seq += 1;
        self.rolling = None;
        let Some(place) = self.up_place(side) else { return };
        if self.places[side][1 - place].is_some() {
            self.shooters[side] = u8::try_from(1 - place).unwrap_or(0);
        }
        let late = self.places[side][place].as_mut().filter(|p| p.bot.is_none()).map(|p| {
            p.late += 1;
            (p.user, p.late)
        });
        self.wind_clock(now);
        self.save();
        self.out.push(Out::State);
        if let Some((user, MAX_LATE..)) = late {
            self.leave(user, now);
        }
    }

    // ---- What others see ------------------------------------------------------

    /// `catch_up`: for somebody who just came in, with the shot that is still rolling.
    pub fn view(&self, catch_up: bool, now: Instant) -> TableView {
        let place = |s: usize, p: usize| self.places[s][p].as_ref().map(|x| PlaceView { user_id: x.user, ready: x.ready });
        let rolling = self.rolling.as_ref().filter(|_| catch_up && self.rolls(now)).map(|r| RollingView {
            shot: r.shot,
            knocks: r.knocks.clone(),
            before: Box::new(r.before.clone()),
            at: now.saturating_duration_since(r.started).as_secs_f64(),
        });
        TableView {
            table: self.no,
            stage: self.stage,
            setup: self.setup,
            places: [0, 1].map(|s| [0, 1].map(|p| place(s, p))),
            up: self.up(),
            queue: self.queue.clone(),
            asks: self.asks.clone(),
            seq: self.seq,
            game: self.game.clone().map(Box::new),
            next_in: secs_until(self.next_at, now),
            clock: secs_until(self.clock, now),
            rolling,
        }
    }

    /// Seconds left for this shot, for the messages that change it.
    pub fn clock_left(&self, now: Instant) -> Option<f64> {
        secs_until(self.clock, now)
    }
}

impl Place {
    fn of(user: Uuid, ready: bool) -> Self {
        Self { user, ready, late: 0, gone: false, off: None, bot: None }
    }
}

#[cfg(test)]
#[path = "table_tests.rs"]
mod tests;
