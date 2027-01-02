//! Snooker rules: 15, 10 or 6 reds, six colours, points instead of groups.
//!
//! Nobody calls a colour: the first ball hit counts as the nominated one. Left out on purpose:
//! the "miss" rule and making the offender play again.

use crate::consts::*;
use crate::physics::Ball;
use crate::rules::{Foul, Game, Play, Verdict};
use crate::vec::{closest_on_segment, V2};
use serde::{Deserialize, Serialize};

pub const YELLOW: usize = 16;
pub const BLACK: usize = 21;
const MIN_PENALTY: u16 = 4;

pub fn is_red(id: usize) -> bool {
    (1..=15).contains(&id)
}

pub fn is_colour(id: usize) -> bool {
    (YELLOW..=BLACK).contains(&id)
}

/// Red 1, yellow 2, green 3, brown 4, blue 5, pink 6, black 7. The cue ball is worth nothing.
pub fn value(id: usize) -> u16 {
    match id {
        1..=15 => 1,
        YELLOW..=BLACK => (id - YELLOW) as u16 + 2,
        _ => 0,
    }
}

/// What the shooter has to hit first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BallOn {
    #[default]
    Red,
    /// Any colour, after potting a red.
    Colour,
    /// The reds are gone: this colour.
    Only(u8),
}

impl BallOn {
    fn includes(self, id: usize) -> bool {
        match self {
            BallOn::Red => is_red(id),
            BallOn::Colour => is_colour(id),
            BallOn::Only(c) => id == usize::from(c),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Snooker {
    pub scores: [u16; 2],
    pub on: BallOn,
    /// Left snookered by a foul: any ball may stand in for the ball on.
    pub free_ball: bool,
    /// Points made in this visit.
    pub run: u16,
}

impl Game {
    pub(crate) fn snooker_targets(&self) -> Vec<usize> {
        let s = self.snooker.clone().unwrap_or_default();
        (1..BALL_COUNT).filter(|&id| self.balls[id].on_table && (s.free_ball || s.on.includes(id))).collect()
    }

    /// What a player who comes to the table has to hit: a red, or the lowest colour once they're gone.
    pub(crate) fn start_of_visit(&self) -> BallOn {
        match (YELLOW..=BLACK).find(|&id| self.balls[id].on_table) {
            _ if (1..YELLOW).any(|id| self.balls[id].on_table) => BallOn::Red,
            Some(id) => BallOn::Only(id as u8),
            None => self.snooker.as_ref().map_or(BallOn::Red, |s| s.on),
        }
    }

    /// Scores the shot, puts colours back and works out the next ball on.
    pub(crate) fn judge_snooker(&mut self, p: &Play) -> Verdict {
        let mut s = self.snooker.clone().unwrap_or_default();
        let (on, free) = (s.on, s.free_ball);
        let first = p.first.map(usize::from);
        let potted: Vec<usize> = p.pocketed.iter().map(|&b| usize::from(b)).filter(|&b| b != CUE).collect();
        // After a red only the colour hit first is on; a free ball is on beside the real one.
        let counts = |id: usize| match on {
            BallOn::Colour => is_colour(id) && first == Some(id),
            _ => on.includes(id) || (free && first == Some(id)),
        };

        let foul = if p.pocketed.contains(&(CUE as u8)) {
            Some(Foul::Scratch)
        } else if first.is_none() {
            Some(Foul::NoContact)
        } else if !first.is_some_and(counts) {
            Some(Foul::WrongBallFirst)
        } else if potted.iter().any(|&b| !counts(b)) {
            Some(Foul::WrongBallPotted)
        } else {
            None
        };

        let shooter = usize::from(p.shooter);
        let mut points = 0;
        let mut penalty = 0;
        if foul.is_some() {
            let on_value = if let BallOn::Only(c) = on { value(usize::from(c)) } else { 0 };
            let hit = first.filter(|_| !free).map_or(0, value);
            let worst = potted.iter().filter(|&&b| !(free && first == Some(b))).map(|&b| value(b)).max().unwrap_or(0);
            penalty = MIN_PENALTY.max(on_value).max(hit).max(worst);
            s.scores[1 - shooter] += penalty;
            s.run = 0;
        } else if !potted.is_empty() {
            points = match on {
                BallOn::Red => potted.len() as u16,
                BallOn::Colour => first.map_or(0, value),
                // The free ball and the ball on together still score once.
                BallOn::Only(c) => value(usize::from(c)),
            };
            s.scores[shooter] += points;
            s.run += points;
        } else {
            s.run = 0;
        }

        // Colours come back, except the ball on once the reds are gone. Highest value first.
        let stays = |id: usize| foul.is_none() && on == BallOn::Only(id as u8);
        for id in (YELLOW..=BLACK).rev().filter(|id| potted.contains(id) && !stays(*id)) {
            self.respot_colour(id);
        }

        let scored = points > 0;
        s.on = if scored && on == BallOn::Red { BallOn::Colour } else { self.start_of_visit() };
        s.free_ball = false;

        // With only the black left, the next score or foul ends the frame.
        let last = on == BallOn::Only(BLACK as u8) && (foul.is_some() || scored);
        let tied = last && s.scores[0] == s.scores[1];
        let winner = (last && !tied).then(|| u8::from(s.scores[1] > s.scores[0]));
        if tied {
            self.respot_colour(BLACK);
            s.on = BallOn::Only(BLACK as u8);
        }

        let ball_in_hand = foul == Some(Foul::Scratch) || tied;
        if foul.is_some() && !ball_in_hand && winner.is_none() {
            s.free_ball = self.is_snookered(s.on);
        }

        let mut message = match foul {
            Some(f) => format!("{}. {penalty} points to the other player.", f.message()),
            None if scored => format!("{points} {}. Break of {}.", if points == 1 { "point" } else { "points" }, s.run),
            None => String::new(),
        };
        if let Some(w) = winner {
            let (hi, lo) = (s.scores[usize::from(w)], s.scores[usize::from(1 - w)]);
            message = format!("Frame over, {hi} to {lo}.");
        } else if tied {
            message = "Level scores: the black goes back on its spot.".into();
        } else if s.free_ball {
            message.push_str(" Free ball.");
        } else if foul == Some(Foul::Scratch) {
            message.push_str(" Cue ball in the D.");
        }
        self.snooker = Some(s);
        Verdict { foul, continues: scored && winner.is_none() && !tied, winner, ball_in_hand, message, groups_assigned: false }
    }

    /// Back on its own spot, else the highest free one, else as close to its own as it gets.
    pub(crate) fn respot_colour(&mut self, id: usize) {
        self.balls[id].on_table = false;
        let free = |p: V2| self.is_free(p);
        let table = self.table();
        let own = table.colour_spot(id);
        let spot = std::iter::once(own)
            .chain((YELLOW..=BLACK).rev().map(|id| table.colour_spot(id)))
            .find(|&p| free(p))
            .or_else(|| {
                let toward_top = (0..).map(|i| V2::new(own.x + f64::from(i) * 0.002, own.z));
                toward_top.take_while(|p| table.inside_playfield(*p)).find(|&p| free(p))
            })
            .unwrap_or_else(|| self.free_spot(own));
        self.balls[id] = Ball::at(spot);
    }

    /// True if no ball on can be hit on both of its edges in a straight line.
    fn is_snookered(&self, on: BallOn) -> bool {
        let ball_d = self.table().ball_d();
        let cue = self.balls[CUE].pos;
        let blockers: Vec<V2> =
            (1..BALL_COUNT).filter(|&id| self.balls[id].on_table && !on.includes(id)).map(|id| self.balls[id].pos).collect();
        let clear = |to: V2| blockers.iter().all(|&b| (b - closest_on_segment(b, cue, to)).len() > ball_d - 1e-4);
        !(1..BALL_COUNT).filter(|&id| self.balls[id].on_table && on.includes(id)).any(|id| {
            let at = self.balls[id].pos;
            let side = (at - cue).norm().perp() * ball_d;
            clear(at + side) && clear(at - side)
        })
    }
}
