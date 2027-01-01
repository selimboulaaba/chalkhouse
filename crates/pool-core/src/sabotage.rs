//! Sabotage items: hazards on the cloth, table shocks, and curses on the next shot.
//! All limits live here, inside `Game`, so the server and solo play enforce the same
//! rules. What a player *owns* is not known here: the caller checks inventory first.

use crate::consts::CUE;
use crate::physics::{run, Ball, SimResult};
use crate::rules::{cue_home, Game, Phase, RuleError, Rules};
use crate::snooker::is_colour;
use crate::vec::V2;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Attacks one player may make per rack, whatever they own.
pub const MAX_ATTACKS_PER_RACK: u8 = 4;
/// Hazards that fit on the cloth at once.
pub const MAX_HAZARDS: usize = 4;
/// How far past the cushion line a throw may land and still count as a hit.
const LANDING_SLACK: f64 = 0.2;
/// Reach of a towel wipe.
const WIPE_REACH: f64 = 0.3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Item {
    // Table shocks: move the balls right away.
    Tv,
    Chicken,
    // Hazards: stay on the cloth for a few shots, for everyone.
    Spit,
    Gum,
    Beer,
    Soap,
    Magnet,
    // Curses: spoil the victim's next shot.
    Smoke,
    Airhorn,
    Flash,
    Blackout,
    Butter,
    // Defense.
    Towel,
    Bouncer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemClass {
    Shock,
    Hazard,
    Curse,
    Defense,
}

impl Item {
    pub const ALL: [Item; 14] = [
        Item::Tv,
        Item::Chicken,
        Item::Spit,
        Item::Gum,
        Item::Beer,
        Item::Soap,
        Item::Magnet,
        Item::Smoke,
        Item::Airhorn,
        Item::Flash,
        Item::Blackout,
        Item::Butter,
        Item::Towel,
        Item::Bouncer,
    ];

    pub fn class(self) -> ItemClass {
        match self {
            Item::Tv | Item::Chicken => ItemClass::Shock,
            Item::Spit | Item::Gum | Item::Beer | Item::Soap | Item::Magnet => ItemClass::Hazard,
            Item::Smoke | Item::Airhorn | Item::Flash | Item::Blackout | Item::Butter => ItemClass::Curse,
            Item::Towel | Item::Bouncer => ItemClass::Defense,
        }
    }

    pub fn is_attack(self) -> bool {
        self.class() != ItemClass::Defense
    }

    /// Everyone has these without buying them.
    pub fn is_free(self) -> bool {
        matches!(self, Item::Tv | Item::Spit)
    }

    /// Uses per player per rack.
    pub fn per_rack(self) -> u8 {
        match self {
            Item::Spit | Item::Towel => 2,
            _ => 1,
        }
    }

    /// Needs a landing point on the table.
    pub fn needs_target(self) -> bool {
        matches!(self.class(), ItemClass::Shock | ItemClass::Hazard) || matches!(self, Item::Smoke | Item::Towel)
    }

    fn hazard_radius(self) -> f64 {
        match self {
            Item::Spit => 0.07,
            Item::Gum => 0.035,
            Item::Beer | Item::Soap => 0.16,
            Item::Magnet => 0.22,
            _ => 0.0,
        }
    }

    fn hazard_shots(self) -> u8 {
        match self {
            Item::Magnet => 2,
            _ => 3,
        }
    }
}

/// Something on the cloth. It affects every ball, whoever shoots.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Hazard {
    pub kind: Item,
    pub pos: V2,
    pub r: f64,
    /// +1 or -1: which way it bends a ball's path.
    pub swirl: f64,
    /// Shots until it dries up.
    pub shots_left: u8,
    pub by: u8,
}

/// Spoils `seat`'s next shot, then ends.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Curse {
    pub kind: Item,
    pub seat: u8,
    /// Where it landed (smoke only, else the table center).
    pub pos: V2,
    /// Butter: error added to the shot angle (radians).
    pub angle_error: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SeatItems {
    /// Attacks made this rack.
    pub attacks: u8,
    pub used: BTreeMap<Item, u8>,
    /// A bouncer is on duty and stops the next attack.
    pub shield: bool,
    /// Attacks after which the opponent missed or fouled.
    pub paid_off: u8,
    /// An attack landed and the opponent hasn't shot since.
    #[serde(default)]
    pub pending: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ItemUse {
    pub item: Item,
    pub seat: u8,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub z: f64,
    /// Randomness, chosen by the authority so every client gets the same result.
    #[serde(default)]
    pub seed: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemOutcome {
    pub item: Item,
    pub seat: u8,
    /// Landing point, clamped to the cloth.
    pub pos: V2,
    /// The victim's bouncer stopped it: nothing happened, but the use is spent.
    pub blocked: bool,
    /// Balls knocked into pockets by a shock and put back on the table.
    pub respotted: Vec<u8>,
}

pub(crate) struct ItemRng(u64);

impl ItemRng {
    pub(crate) fn new(seed: u32) -> Self {
        let mut r = Self((u64::from(seed) ^ 0x9E37_79B9).wrapping_mul(0x2545_F491_4F6C_DD1D) | 1);
        r.next();
        r.next();
        r
    }
    /// 0..1
    pub(crate) fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn sign(&mut self) -> f64 {
        if self.next() < 0.5 { -1.0 } else { 1.0 }
    }
}

/// Turns the travel direction by a small angle, spin axis included, so a rolling ball
/// keeps rolling on its new line.
fn bend(ball: &mut Ball, angle: f64) {
    let v = ball.vel;
    let len = v.len();
    let turned = V2::new(v.x - v.z * angle, v.z + v.x * angle);
    let tl = turned.len();
    if tl > 0.0 {
        ball.vel = turned * (len / tl);
    }
    let (wx, wz) = (ball.w[0], ball.w[2]);
    let wl = (wx * wx + wz * wz).sqrt();
    let (tx, tz) = (wx - wz * angle, wz + wx * angle);
    let twl = (tx * tx + tz * tz).sqrt();
    if twl > 0.0 {
        ball.w[0] = tx * wl / twl;
        ball.w[2] = tz * wl / twl;
    }
}

/// Slows the ball by `dv`, spin in proportion. Never reverses it.
fn drag(ball: &mut Ball, dv: f64) {
    let v = ball.vel.len();
    if v <= 0.0 {
        return;
    }
    let k = ((v - dv) / v).max(0.0);
    ball.vel = ball.vel * k;
    ball.w = [ball.w[0] * k, ball.w[1] * k, ball.w[2] * k];
}

/// Effect of the hazards on one moving ball during one step. `t` is the time since the
/// shot: the soap's push fades out so a ball can't be kept going forever.
pub(crate) fn apply_hazards(ball: &mut Ball, hazards: &[Hazard], t: f64, dt: f64) {
    for h in hazards {
        let to_center = h.pos - ball.pos;
        let d = to_center.len();
        let v = ball.vel.len();
        if d >= h.r || v < 0.02 {
            continue;
        }
        match h.kind {
            Item::Spit => {
                // Curvature per meter, weaker for hard shots: ~10° at 1 m/s, ~5° at 3 m/s.
                bend(ball, h.swirl * 2.6 / (1.0 + v) * v * dt);
                drag(ball, 0.7 * dt);
            }
            Item::Beer => {
                bend(ball, h.swirl * 0.5 / (1.0 + v) * v * dt);
                drag(ball, 1.6 * dt);
            }
            Item::Gum => drag(ball, 14.0 * dt),
            Item::Soap => {
                let push = 1.8 * (1.0 - t / 4.0).max(0.0) * dt;
                if v < 2.5 {
                    ball.vel = ball.vel * ((v + push) / v);
                }
                bend(ball, h.swirl * 0.35 * v * dt);
            }
            Item::Magnet if v > 0.08 && d > 0.01 => {
                ball.vel += to_center * (1.1 * dt / d);
                drag(ball, 0.3 * dt);
            }
            _ => {}
        }
    }
}

impl Game {
    /// A fresh 8-ball rack, with or without sabotage allowed.
    pub fn new_rack(sabotage: bool) -> Self {
        Self::rack(Rules::EightBall, sabotage)
    }

    pub fn is_cursed(&self, seat: u8, kind: Item) -> bool {
        self.curses.iter().any(|c| c.seat == seat && c.kind == kind)
    }

    /// Can `seat` use `item` right now? Whose turn it is doesn't matter. Ignores the target
    /// and the inventory.
    pub fn check_item(&self, seat: u8, item: Item) -> Result<(), RuleError> {
        if !self.sabotage {
            return Err(RuleError::SabotageOff);
        }
        if seat > 1 {
            return Err(RuleError::BadItemUse);
        }
        if self.phase == Phase::Over {
            return Err(RuleError::GameOver);
        }
        let mine = &self.items[usize::from(seat)];
        if mine.used.get(&item).copied().unwrap_or(0) >= item.per_rack() {
            return Err(RuleError::ItemSpent);
        }
        if item.is_attack() {
            if mine.attacks >= MAX_ATTACKS_PER_RACK {
                return Err(RuleError::RackLimit);
            }
        } else if item == Item::Bouncer && mine.shield {
            return Err(RuleError::AlreadyGuarded);
        } else if item == Item::Towel && self.hazards.is_empty() {
            return Err(RuleError::NothingToWipe);
        }
        Ok(())
    }

    /// Uses an item. On error the game is unchanged. Only shocks return frames and events.
    pub fn use_item(&mut self, u: &ItemUse, record_frames: bool) -> Result<(SimResult, ItemOutcome), RuleError> {
        self.check_item(u.seat, u.item)?;
        let table = self.table();
        let mut pos = V2::ZERO;
        if u.item.needs_target() {
            if !u.x.is_finite() || !u.z.is_finite() || u.x.abs() > table.hx + LANDING_SLACK || u.z.abs() > table.hz + LANDING_SLACK {
                return Err(RuleError::MissedTable);
            }
            let (x, z) = (table.hx - table.ball_r, table.hz - table.ball_r);
            pos = V2::new(u.x.clamp(-x, x), u.z.clamp(-z, z));
        }
        let wiped = if u.item == Item::Towel {
            let nearest = self
                .hazards
                .iter()
                .enumerate()
                .map(|(i, h)| (i, (h.pos - pos).len() - h.r))
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .filter(|&(_, d)| d < WIPE_REACH);
            Some(nearest.ok_or(RuleError::NothingToWipe)?.0)
        } else {
            None
        };

        let seat = usize::from(u.seat);
        let mine = &mut self.items[seat];
        *mine.used.entry(u.item).or_insert(0) += 1;
        if u.item.is_attack() {
            mine.attacks += 1;
        }

        let mut out = ItemOutcome { item: u.item, seat: u.seat, pos, blocked: false, respotted: Vec::new() };
        let mut sim = SimResult::default();
        if u.item.is_attack() {
            if std::mem::take(&mut self.items[1 - seat].shield) {
                out.blocked = true;
                return Ok((sim, out));
            }
            self.items[seat].pending = true;
        }

        let mut rng = ItemRng::new(u.seed);
        match u.item.class() {
            ItemClass::Shock => {
                sim = self.shock(u.item, pos, &mut rng, record_frames);
                out.respotted = self.respot_missing(&sim);
                // Before the break the cue ball has to stay where it may be placed.
                if self.kitchen_only && !self.can_place_cue(self.balls[CUE].pos) {
                    self.balls[CUE].on_table = false;
                    self.balls[CUE] = Ball::at(self.free_spot(cue_home(self.rules)));
                }
            }
            ItemClass::Hazard => {
                if self.hazards.len() >= MAX_HAZARDS {
                    self.hazards.remove(0);
                }
                self.hazards.push(Hazard {
                    kind: u.item,
                    pos,
                    r: u.item.hazard_radius(),
                    swirl: rng.sign(),
                    shots_left: u.item.hazard_shots(),
                    by: u.seat,
                });
            }
            ItemClass::Curse => {
                // 0.7° to 2°: enough to miss a pot, not enough to look like a glitch.
                let angle_error = if u.item == Item::Butter { rng.sign() * (0.012 + 0.023 * rng.next()) } else { 0.0 };
                self.curses.push(Curse { kind: u.item, seat: 1 - u.seat, pos, angle_error });
            }
            ItemClass::Defense => match wiped {
                Some(i) => {
                    self.hazards.remove(i);
                }
                None => self.items[seat].shield = true,
            },
        }
        Ok((sim, out))
    }

    /// Something heavy lands at `pos`: balls fly outward, harder the closer they were.
    fn shock(&mut self, item: Item, pos: V2, rng: &mut ItemRng, record_frames: bool) -> SimResult {
        let (reach, speed) = if item == Item::Tv { (0.85, 2.8) } else { (0.4, 1.2) };
        for b in self.balls.iter_mut().filter(|b| b.on_table) {
            let away = b.pos - pos;
            let d = away.len();
            // Drawn for every ball so the result doesn't depend on which are in reach.
            let (jitter, scale) = ((rng.next() - 0.5) * 0.9, 0.75 + 0.5 * rng.next());
            if d >= reach {
                continue;
            }
            let dir = if d > 1e-4 { away * (1.0 / d) } else { V2::from_angle(jitter * 7.0) };
            let dir = V2::new(dir.x - dir.z * jitter, dir.z + dir.x * jitter).norm();
            b.vel = dir * (speed * scale * (1.0 - d / reach));
        }
        run(&mut self.balls, &[], self.rules.table(), record_frames)
    }

    /// A shock never pots anything: whatever fell goes back on the table.
    fn respot_missing(&mut self, sim: &SimResult) -> Vec<u8> {
        let mut fallen: Vec<u8> = sim
            .events
            .iter()
            .filter_map(|e| match *e {
                crate::physics::Event::Pocket { ball, .. } => Some(ball),
                _ => None,
            })
            .collect();
        fallen.sort_unstable();
        for &id in &fallen {
            if self.rules.is_snooker() && is_colour(usize::from(id)) {
                self.respot_colour(usize::from(id));
                continue;
            }
            let p = self.free_spot(if id == 0 { cue_home(self.rules) } else { V2::new(self.table().foot_x, 0.0) });
            self.balls[usize::from(id)] = Ball::at(p);
        }
        fallen
    }

    /// Bookkeeping after a shot: curses end, hazards dry, the saboteur gets credit.
    pub(crate) fn settle_items(&mut self, shooter: u8, continues: bool) -> Option<u8> {
        self.curses.retain(|c| c.seat != shooter);
        for h in &mut self.hazards {
            h.shots_left = h.shots_left.saturating_sub(1);
        }
        self.hazards.retain(|h| h.shots_left > 0);
        // The shooter's own attacks stay open until the other player shoots.
        let by = 1 - shooter;
        let saboteur = &mut self.items[usize::from(by)];
        if !std::mem::take(&mut saboteur.pending) || continues {
            return None;
        }
        saboteur.paid_off += 1;
        Some(by)
    }
}
