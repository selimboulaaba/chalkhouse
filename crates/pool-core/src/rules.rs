//! 8-ball rules (WPA-style, no call-shot) layered on top of the physics.

use crate::consts::*;
use crate::physics::{simulate, Ball, Event, Shot, SimResult};
use crate::table::{rack_positions, Table};
use crate::vec::V2;
use serde::{Deserialize, Serialize};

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
}

impl Foul {
    pub fn message(self) -> &'static str {
        match self {
            Foul::Scratch => "Scratch: the cue ball went in",
            Foul::NoContact => "Foul: no ball was hit",
            Foul::WrongBallFirst => "Foul: wrong ball hit first",
            Foul::NoRail => "Foul: no ball reached a rail after contact",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Game {
    pub balls: [Ball; BALL_COUNT],
    /// Seat whose turn it is (0 or 1).
    pub turn: u8,
    /// Group per seat once the table is closed.
    pub groups: Option<[Group; 2]>,
    pub phase: Phase,
    pub ball_in_hand: bool,
    /// Ball in hand is restricted to behind the head string (the break).
    pub kitchen_only: bool,
    pub winner: Option<u8>,
    pub shot_number: u32,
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
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuleError {
    GameOver,
    BallInHandPending,
    InvalidPlacement,
    NoBallInHand,
}

impl std::fmt::Display for RuleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            RuleError::GameOver => "the game is over",
            RuleError::BallInHandPending => "place the cue ball first",
            RuleError::InvalidPlacement => "the cue ball can't go there",
            RuleError::NoBallInHand => "you don't have ball in hand",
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
    pub fn new() -> Self {
        let mut balls = [Ball::off(); BALL_COUNT];
        balls[CUE] = Ball::at(V2::new(HEAD_SPOT_X, 0.0));
        for (id, pos) in rack_positions() {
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
        }
    }

    pub fn group_of(&self, seat: u8) -> Option<Group> {
        self.groups.map(|g| g[seat as usize])
    }

    /// Balls `seat` may legally hit first.
    pub fn legal_targets(&self, seat: u8) -> Vec<usize> {
        let on = |id: usize| self.balls[id].on_table;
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
        if !Table::inside_playfield(p) || (self.kitchen_only && p.x > HEAD_SPOT_X) {
            return false;
        }
        (1..BALL_COUNT).all(|id| !self.balls[id].on_table || (self.balls[id].pos - p).len() >= BALL_D)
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

    /// Runs the shot and applies the rules. On error the game is unchanged.
    pub fn apply_shot(&mut self, shot: &Shot, table: &Table, record_frames: bool) -> Result<(SimResult, ShotOutcome), RuleError> {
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

        let sim = simulate(&mut self.balls, shot, table, record_frames);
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

        let foul = if pocketed.contains(&0) {
            Some(Foul::Scratch)
        } else if first_contact.is_none() {
            Some(Foul::NoContact)
        } else if !was_break && !legal_first.contains(&(first_contact.unwrap_or(0) as usize)) {
            Some(Foul::WrongBallFirst)
        } else if !was_break && !rail_after {
            Some(Foul::NoRail)
        } else {
            None
        };

        let eight_down = pocketed.contains(&(EIGHT as u8));
        let mut message = String::new();
        let mut winner = None;
        let mut groups_assigned = false;

        if eight_down && was_break {
            // 8 on the break: spot it and play on.
            self.spot_eight();
            message.push_str("The 8 went in on the break and was spotted. ");
        } else if eight_down {
            winner = Some(if foul.is_none() && cleared_before { shooter } else { 1 - shooter });
        }

        if winner.is_none() && self.groups.is_none() && !was_break && foul.is_none() {
            if let Some(g) = pocketed.iter().find_map(|&b| Group::of(b as usize)) {
                let mut gs = [g, g.other()];
                if shooter == 1 {
                    gs.swap(0, 1);
                }
                self.groups = Some(gs);
                groups_assigned = true;
            }
        }

        let made_own = pocketed.iter().any(|&b| match self.group_of(shooter) {
            Some(g) => g.contains(b as usize),
            None => b != 0 && b != EIGHT as u8,
        });
        let continues = winner.is_none() && foul.is_none() && made_own;

        if let Some(w) = winner {
            self.phase = Phase::Over;
            self.winner = Some(w);
            message = if w == shooter {
                "The 8 is down. Game over.".into()
            } else if foul.is_some() {
                "The 8 went in on a foul. Game lost.".into()
            } else {
                "The 8 went in early. Game lost.".into()
            };
        } else {
            self.phase = Phase::Play;
            if let Some(f) = foul {
                message.push_str(f.message());
                message.push_str(". Ball in hand.");
                self.ball_in_hand = true;
                if !self.balls[CUE].on_table {
                    self.balls[CUE] = Ball::at(self.free_spot(V2::new(HEAD_SPOT_X, 0.0)));
                }
            } else if groups_assigned {
                let g = self.group_of(shooter).unwrap_or(Group::Solids);
                message.push_str(match g {
                    Group::Solids => "Solids claimed.",
                    Group::Stripes => "Stripes claimed.",
                });
            } else if continues {
                message.push_str("Good shot. Shoot again.");
            }
            if !continues {
                self.turn = 1 - shooter;
            }
        }

        Ok((
            sim,
            ShotOutcome {
                shooter,
                pocketed,
                first_contact,
                foul,
                continues,
                groups_assigned,
                winner,
                message: message.trim().to_string(),
            },
        ))
    }

    fn spot_eight(&mut self) {
        let p = self.free_spot(V2::new(FOOT_SPOT_X, 0.0));
        self.balls[EIGHT] = Ball::at(p);
    }

    /// Nearest free point to `p` along the long axis, moving toward the foot rail first.
    fn free_spot(&self, p: V2) -> V2 {
        let free = |q: V2| {
            Table::inside_playfield(q)
                && self.balls.iter().all(|b| !b.on_table || (b.pos - q).len() >= BALL_D + 1e-4)
        };
        let mut step = 0.0;
        while step < TABLE_L {
            for cand in [V2::new(p.x + step, p.z), V2::new(p.x - step, p.z)] {
                if free(cand) {
                    return cand;
                }
            }
            step += BALL_D * 0.25;
        }
        p
    }
}
