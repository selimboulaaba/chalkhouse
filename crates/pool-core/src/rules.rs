//! The game around the physics: turns, fouls and winning. 8-ball and 9-ball (WPA-style, no
//! call-shot, no push-out) are judged here, snooker in `snooker`.

use crate::consts::*;
use crate::physics::{run_knocked, strike, Ball, Event, Knock, Shot, SimResult};
use crate::sabotage::{Curse, Hazard, Item, SeatItems};
use crate::snooker::Snooker;
use crate::table::Table;
use crate::vec::V2;
use serde::{Deserialize, Deserializer, Serialize};

/// Which game is played on the table.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Rules {
    #[default]
    EightBall,
    NineBall,
    Snooker,
    /// Snooker with 10 or 6 reds.
    SnookerTen,
    SnookerSix,
}

impl Rules {
    pub fn as_str(self) -> &'static str {
        match self {
            Rules::EightBall => "eight_ball",
            Rules::NineBall => "nine_ball",
            Rules::Snooker => "snooker",
            Rules::SnookerTen => "snooker_ten",
            Rules::SnookerSix => "snooker_six",
        }
    }

    /// Anything unknown is 8-ball, the game every old match and link means.
    pub fn parse(s: &str) -> Self {
        match s {
            "nine_ball" => Rules::NineBall,
            "snooker" => Rules::Snooker,
            "snooker_ten" => Rules::SnookerTen,
            "snooker_six" => Rules::SnookerSix,
            _ => Rules::EightBall,
        }
    }

    pub fn is_snooker(self) -> bool {
        self.red_rows() > 0
    }

    /// Rows in the triangle of reds: 15, 10 or 6 of them.
    pub(crate) fn red_rows(self) -> usize {
        match self {
            Rules::EightBall | Rules::NineBall => 0,
            Rules::Snooker => 5,
            Rules::SnookerTen => 4,
            Rules::SnookerSix => 3,
        }
    }

    /// The table this game is played on.
    pub fn table(self) -> &'static Table {
        if self.is_snooker() {
            Table::snooker()
        } else {
            Table::pool()
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Group {
    Solids,
    Stripes,
}

impl Group {
    pub fn contains(self, id: usize) -> bool {
        match self {
            Group::Solids => (1..=7).contains(&id),
            Group::Stripes => (9..=15).contains(&id),
        }
    }
    pub fn of(id: usize) -> Option<Group> {
        match id {
            1..=7 => Some(Group::Solids),
            9..=15 => Some(Group::Stripes),
            _ => None,
        }
    }
    pub fn other(self) -> Group {
        match self {
            Group::Solids => Group::Stripes,
            Group::Stripes => Group::Solids,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Break,
    Play,
    Over,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Foul {
    Scratch,
    NoContact,
    WrongBallFirst,
    NoRail,
    /// Snooker: a ball went in that wasn't on.
    WrongBallPotted,
}

impl Foul {
    pub fn message(self) -> &'static str {
        match self {
            Foul::Scratch => "Scratch: the cue ball went in",
            Foul::NoContact => "Foul: no ball was hit",
            Foul::WrongBallFirst => "Foul: wrong ball hit first",
            Foul::NoRail => "Foul: no ball reached a rail after contact",
            Foul::WrongBallPotted => "Foul: wrong ball potted",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Game {
    #[serde(deserialize_with = "balls_of_any_age")]
    pub balls: [Ball; BALL_COUNT],
    /// Seat whose turn it is (0 or 1).
    pub turn: u8,
    /// Group per seat once the table is closed.
    pub groups: Option<[Group; 2]>,
    pub phase: Phase,
    pub ball_in_hand: bool,
    /// Ball in hand is restricted to behind the head string (the break), or to the D in snooker.
    pub kitchen_only: bool,
    pub winner: Option<u8>,
    pub shot_number: u32,
    // Everything below is newer than the first saved games, hence the defaults.
    /// Sabotage items are allowed in this rack.
    #[serde(default)]
    pub sabotage: bool,
    #[serde(default)]
    pub hazards: Vec<Hazard>,
    #[serde(default)]
    pub curses: Vec<Curse>,
    #[serde(default)]
    pub items: [SeatItems; 2],
    /// Balls potted legally, per seat.
    #[serde(default)]
    pub potted: [u8; 2],
    #[serde(default)]
    pub rules: Rules,
    /// Seat that broke this rack. The other one breaks the next.
    #[serde(default)]
    pub breaker: u8,
    /// Scores and the ball on. Only in snooker.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snooker: Option<Snooker>,
}

/// Games saved before snooker have 16 balls: the missing ones are off the table.
fn balls_of_any_age<'de, D: Deserializer<'de>>(d: D) -> Result<[Ball; BALL_COUNT], D::Error> {
    let saved = Vec::<Ball>::deserialize(d)?;
    if saved.len() != 16 && saved.len() != BALL_COUNT {
        return Err(serde::de::Error::invalid_length(saved.len(), &"16 or 22 balls"));
    }
    let mut balls = [Ball::off(); BALL_COUNT];
    balls[..saved.len()].copy_from_slice(&saved);
    Ok(balls)
}

/// What happened on the table during a shot, for the rules to judge.
pub(crate) struct Play {
    pub shooter: u8,
    pub was_break: bool,
    /// First ball the cue ball touched.
    pub first: Option<u8>,
    pub pocketed: Vec<u8>,
    /// Balls that were legal to hit first.
    pub legal_first: Vec<usize>,
    /// The shooter's 8-ball group was already gone.
    pub cleared_before: bool,
    /// A rail was hit after contact, or a ball went in.
    pub rail_after: bool,
}

pub(crate) struct Verdict {
    pub foul: Option<Foul>,
    pub continues: bool,
    pub winner: Option<u8>,
    pub groups_assigned: bool,
    pub ball_in_hand: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShotOutcome {
    pub shooter: u8,
    pub pocketed: Vec<u8>,
    pub first_contact: Option<u8>,
    pub foul: Option<Foul>,
    pub continues: bool,
    pub groups_assigned: bool,
    pub winner: Option<u8>,
    /// Seat whose sabotage came before this missed or fouled shot.
    #[serde(default)]
    pub sabotaged_by: Option<u8>,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuleError {
    GameOver,
    BallInHandPending,
    InvalidPlacement,
    NoBallInHand,
    SabotageOff,
    RackLimit,
    ItemSpent,
    MissedTable,
    NothingToWipe,
    AlreadyGuarded,
    BadItemUse,
}

impl std::fmt::Display for RuleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            RuleError::GameOver => "the game is over",
            RuleError::BallInHandPending => "place the cue ball first",
            RuleError::InvalidPlacement => "the cue ball can't go there",
            RuleError::NoBallInHand => "you don't have ball in hand",
            RuleError::SabotageOff => "this is a clean game: no sabotage",
            RuleError::RackLimit => "you've used all your sabotage for this rack",
            RuleError::ItemSpent => "you can't use that again this rack",
            RuleError::MissedTable => "that missed the table",
            RuleError::NothingToWipe => "there's nothing to wipe there",
            RuleError::AlreadyGuarded => "your bouncer is already on duty",
            RuleError::BadItemUse => "you can't use that",
        })
    }
}

impl std::error::Error for RuleError {}

impl Default for Game {
    fn default() -> Self {
        Self::new()
    }
}

impl Game {
    /// An 8-ball rack without sabotage.
    pub fn new() -> Self {
        Self::rack(Rules::EightBall, false)
    }

    /// A fresh rack of any game.
    pub fn rack(rules: Rules, sabotage: bool) -> Self {
        let mut balls = [Ball::off(); BALL_COUNT];
        balls[CUE] = Ball::at(cue_home(rules));
        for (id, pos) in rules.table().rack(rules) {
            balls[id] = Ball::at(pos);
        }
        Self {
            balls,
            turn: 0,
            groups: None,
            phase: Phase::Break,
            ball_in_hand: true,
            kitchen_only: true,
            winner: None,
            shot_number: 0,
            sabotage,
            hazards: Vec::new(),
            curses: Vec::new(),
            items: Default::default(),
            potted: [0; 2],
            rules,
            breaker: 0,
            snooker: rules.is_snooker().then(Snooker::default),
        }
    }

    /// Gives the break of a fresh rack to `seat`.
    pub fn broken_by(mut self, seat: u8) -> Self {
        self.breaker = seat.min(1);
        self.turn = self.breaker;
        self
    }

    /// Seat that breaks the rack after this one: players take turns, whoever won.
    pub fn next_breaker(&self) -> u8 {
        1 - self.breaker.min(1)
    }

    pub fn table(&self) -> &'static Table {
        self.rules.table()
    }

    pub fn group_of(&self, seat: u8) -> Option<Group> {
        self.groups.map(|g| g[seat as usize])
    }

    /// Balls `seat` may legally hit first.
    pub fn legal_targets(&self, seat: u8) -> Vec<usize> {
        let on = |id: usize| self.balls[id].on_table;
        match self.rules {
            Rules::EightBall => {}
            Rules::NineBall => return (1..=NINE).find(|&id| on(id)).into_iter().collect(),
            _ => return self.snooker_targets(),
        }
        match self.group_of(seat) {
            None => (1..BALL_COUNT).filter(|&id| id != EIGHT && on(id)).collect(),
            Some(g) => {
                let left: Vec<usize> = (1..BALL_COUNT).filter(|&id| g.contains(id) && on(id)).collect();
                if left.is_empty() {
                    vec![EIGHT]
                } else {
                    left
                }
            }
        }
    }

    pub fn group_cleared(&self, seat: u8) -> bool {
        match self.group_of(seat) {
            Some(g) => !(1..BALL_COUNT).any(|id| g.contains(id) && self.balls[id].on_table),
            None => false,
        }
    }

    pub fn can_place_cue(&self, p: V2) -> bool {
        let t = self.table();
        let in_d = || !self.rules.is_snooker() || (p - V2::new(t.baulk_x, 0.0)).len() <= t.d_radius;
        let allowed = !self.kitchen_only || (p.x <= t.baulk_x && in_d());
        if !allowed || !t.inside_playfield(p) {
            return false;
        }
        (1..BALL_COUNT).all(|id| !self.balls[id].on_table || (self.balls[id].pos - p).len() >= t.ball_d())
    }

    pub fn place_cue(&mut self, p: V2) -> Result<(), RuleError> {
        if self.phase == Phase::Over {
            return Err(RuleError::GameOver);
        }
        if !self.ball_in_hand {
            return Err(RuleError::NoBallInHand);
        }
        if !self.can_place_cue(p) {
            return Err(RuleError::InvalidPlacement);
        }
        self.balls[CUE] = Ball::at(p);
        Ok(())
    }

    /// The shooter took too long: the other seat shoots from where the balls lie. Not a foul.
    pub fn pass_turn(&mut self) {
        if self.phase == Phase::Over {
            return;
        }
        self.turn = 1 - self.turn.min(1);
        if self.snooker.is_some() {
            let on = self.start_of_visit();
            if let Some(s) = &mut self.snooker {
                *s = Snooker { scores: s.scores, on, ..Snooker::default() };
            }
        }
    }

    /// Runs the shot and applies the rules. On error the game is unchanged.
    pub fn apply_shot(&mut self, shot: &Shot, record_frames: bool) -> Result<(SimResult, ShotOutcome), RuleError> {
        self.apply_shot_knocked(shot, &[], record_frames)
    }

    /// Can `seat` throw things at the balls while this shot (this is the game before it) rolls?
    /// Both players, in a sabotage game.
    pub fn can_knock(&self, seat: u8) -> bool {
        self.sabotage && self.phase != Phase::Over && seat < 2
    }

    /// [`Game::apply_shot`] with thrown objects hitting balls while they roll. `knocks` must be
    /// in order of `step`. To add one to a shot, run it again from the game before the shot.
    pub fn apply_shot_knocked(
        &mut self,
        shot: &Shot,
        knocks: &[Knock],
        record_frames: bool,
    ) -> Result<(SimResult, ShotOutcome), RuleError> {
        if self.phase == Phase::Over {
            return Err(RuleError::GameOver);
        }
        if !self.balls[CUE].on_table {
            return Err(RuleError::BallInHandPending);
        }
        let shooter = self.turn;
        let was_break = self.phase == Phase::Break;
        let cleared_before = self.group_cleared(shooter);
        let legal_first = self.legal_targets(shooter);

        let mut shot = *shot;
        if let Some(c) = self.curses.iter().find(|c| c.seat == shooter && c.kind == Item::Butter) {
            // Greased cue: no grip for spin, and the tip slides off line.
            shot = Shot { angle: shot.angle + c.angle_error, spin_x: 0.0, spin_y: 0.0, ..shot };
        }
        let table = self.table();
        strike(&mut self.balls[CUE], &shot, table.ball_r);
        let sim = run_knocked(&mut self.balls, &self.hazards, knocks, table, record_frames);
        self.shot_number += 1;
        self.ball_in_hand = false;
        self.kitchen_only = false;

        let first_contact_ev = sim.events.iter().find_map(|e| match *e {
            Event::BallBall { t, a, b, .. } if a == 0 || b == 0 => Some((t, if a == 0 { b } else { a })),
            _ => None,
        });
        let first_contact = first_contact_ev.map(|(_, id)| id);
        let pocketed: Vec<u8> = sim
            .events
            .iter()
            .filter_map(|e| match *e {
                Event::Pocket { ball, .. } => Some(ball),
                _ => None,
            })
            .collect();
        let rail_after = match first_contact_ev {
            Some((t0, _)) => {
                sim.events.iter().any(|e| matches!(e, Event::Cushion { t, .. } if *t >= t0))
                    || pocketed.iter().any(|&b| b != 0)
            }
            None => false,
        };

        let play = Play { shooter, was_break, first: first_contact, pocketed, legal_first, cleared_before, rail_after };
        let v = match self.rules {
            Rules::EightBall => self.judge_eight_ball(&play),
            Rules::NineBall => self.judge_nine_ball(&play),
            _ => self.judge_snooker(&play),
        };
        if v.foul.is_none() {
            let made = play.pocketed.iter().filter(|&&b| b != 0).count() as u8;
            let mine = &mut self.potted[usize::from(shooter)];
            *mine = mine.saturating_add(made);
        }
        let sabotaged_by = self.settle_items(shooter, v.continues || v.winner == Some(shooter));

        self.phase = if v.winner.is_some() { Phase::Over } else { Phase::Play };
        self.winner = v.winner;
        if v.winner.is_none() {
            if v.ball_in_hand {
                self.ball_in_hand = true;
                self.kitchen_only = self.rules.is_snooker();
                if !self.balls[CUE].on_table || self.kitchen_only {
                    self.balls[CUE].on_table = false;
                    self.balls[CUE] = Ball::at(self.free_spot(cue_home(self.rules)));
                }
            }
            if !v.continues {
                self.turn = 1 - shooter;
            }
        }

        Ok((
            sim,
            ShotOutcome {
                shooter,
                pocketed: play.pocketed,
                first_contact,
                foul: v.foul,
                continues: v.continues,
                groups_assigned: v.groups_assigned,
                winner: v.winner,
                sabotaged_by,
                message: v.message.trim().to_string(),
            },
        ))
    }

    /// Fouls shared by the two pool games. `on_break`: the wrong-ball rule holds on the break too.
    fn pool_foul(p: &Play, on_break: bool) -> Option<Foul> {
        let Some(first) = p.first.filter(|_| !p.pocketed.contains(&0)) else {
            return Some(if p.pocketed.contains(&0) { Foul::Scratch } else { Foul::NoContact });
        };
        if (on_break || !p.was_break) && !p.legal_first.contains(&usize::from(first)) {
            Some(Foul::WrongBallFirst)
        } else if !p.was_break && !p.rail_after {
            Some(Foul::NoRail)
        } else {
            None
        }
    }

    fn judge_eight_ball(&mut self, p: &Play) -> Verdict {
        let shooter = p.shooter;
        let foul = Self::pool_foul(p, false);
        let eight_down = p.pocketed.contains(&(EIGHT as u8));
        let mut message = String::new();
        let mut winner = None;
        let mut groups_assigned = false;

        if eight_down && p.was_break {
            // 8 on the break: spot it and play on.
            self.spot(EIGHT);
            message.push_str("The 8 went in on the break and was spotted. ");
        } else if eight_down {
            winner = Some(if foul.is_none() && p.cleared_before { shooter } else { 1 - shooter });
        }

        if winner.is_none() && self.groups.is_none() && !p.was_break && foul.is_none() {
            if let Some(g) = p.pocketed.iter().find_map(|&b| Group::of(b as usize)) {
                let mut gs = [g, g.other()];
                if shooter == 1 {
                    gs.swap(0, 1);
                }
                self.groups = Some(gs);
                groups_assigned = true;
            }
        }

        let made_own = p.pocketed.iter().any(|&b| match self.group_of(shooter) {
            Some(g) => g.contains(b as usize),
            None => b != 0 && b != EIGHT as u8,
        });
        let continues = winner.is_none() && foul.is_none() && made_own;

        if let Some(w) = winner {
            message = if w == shooter {
                "The 8 is down. Game over.".into()
            } else if foul.is_some() {
                "The 8 went in on a foul. Game lost.".into()
            } else {
                "The 8 went in early. Game lost.".into()
            };
        } else if let Some(f) = foul {
            message.push_str(f.message());
            message.push_str(". Ball in hand.");
        } else if groups_assigned {
            message.push_str(match self.group_of(shooter) {
                Some(Group::Stripes) => "Stripes claimed.",
                _ => "Solids claimed.",
            });
        } else if continues {
            message.push_str("Good shot. Shoot again.");
        }
        Verdict { foul, continues, winner, groups_assigned, ball_in_hand: foul.is_some(), message }
    }

    /// Hit the lowest ball first; whoever legally pots the 9, on any shot, wins.
    fn judge_nine_ball(&mut self, p: &Play) -> Verdict {
        let foul = Self::pool_foul(p, true);
        let nine_down = p.pocketed.contains(&(NINE as u8));
        let winner = (nine_down && foul.is_none()).then_some(p.shooter);
        let continues = winner.is_none() && foul.is_none() && !p.pocketed.is_empty();
        let mut message = String::new();
        if winner.is_some() {
            message.push_str(if p.was_break { "The 9 on the break! Game over." } else { "The 9 is down. Game over." });
        } else if let Some(f) = foul {
            message = format!("{}. Ball in hand.", f.message());
            if nine_down {
                self.spot(NINE);
                message.push_str(" The 9 was spotted.");
            }
        } else if continues {
            message.push_str("Good shot. Shoot again.");
        }
        Verdict { foul, continues, winner, groups_assigned: false, ball_in_hand: foul.is_some(), message }
    }

    /// Back on the foot spot, or as near as it fits.
    fn spot(&mut self, id: usize) {
        self.balls[id] = Ball::at(self.free_spot(V2::new(self.table().foot_x, 0.0)));
    }

    /// No ball in the way of one lying at `q`.
    pub(crate) fn is_free(&self, q: V2) -> bool {
        let t = self.table();
        t.inside_playfield(q) && self.balls.iter().all(|b| !b.on_table || (b.pos - q).len() >= t.ball_d() + 1e-4)
    }

    /// Nearest free point to `p` along the long axis, moving toward the foot rail first.
    pub(crate) fn free_spot(&self, p: V2) -> V2 {
        let t = self.table();
        let mut step = 0.0;
        while step < t.hx * 2.0 {
            for cand in [V2::new(p.x + step, p.z), V2::new(p.x - step, p.z)] {
                if self.is_free(cand) {
                    return cand;
                }
            }
            step += t.ball_d() * 0.25;
        }
        p
    }
}

/// Where the cue ball waits when it's in hand: the head spot, or inside the D in snooker.
pub(crate) fn cue_home(rules: Rules) -> V2 {
    let t = rules.table();
    V2::new(t.baulk_x - t.d_radius * 0.5, 0.0)
}
