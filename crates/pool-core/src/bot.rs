//! Solo-play opponent: tries ghost-ball shots into every pocket, simulates the
//! promising ones, and scores the outcome (made ball, foul, next-shot options).

use crate::consts::*;
use crate::physics::Shot;
use crate::predict::predict;
use crate::rules::{Game, Phase};
use crate::sabotage::{Item, ItemRng, ItemUse};
use crate::table::Table;
use crate::vec::V2;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BotLevel {
    Easy,
    Medium,
    Hard,
}

impl BotLevel {
    fn aim_noise(self) -> f64 {
        match self {
            BotLevel::Easy => 0.03,
            BotLevel::Medium => 0.011,
            BotLevel::Hard => 0.003,
        }
    }
    fn powers(self) -> &'static [f64] {
        match self {
            BotLevel::Easy => &[0.45],
            BotLevel::Medium => &[0.3, 0.55],
            BotLevel::Hard => &[0.25, 0.42, 0.65],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BotMove {
    pub place: Option<V2>,
    pub shot: Shot,
}

struct Rng(u64);
impl Rng {
    fn next_f64(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    /// Approximately normal, mean 0, sd 1.
    fn gauss(&mut self) -> f64 {
        (0..6).map(|_| self.next_f64()).sum::<f64>() - 3.0
    }
}

fn pocket_aim_point(table: &Table, pocket: usize) -> V2 {
    let c = table.pockets[pocket].center;
    // Aim at the throat, a little toward the table center.
    c - c.norm() * 0.035
}

struct Candidate {
    angle: f64,
    place: Option<V2>,
}

fn angle_of(v: V2) -> f64 {
    v.z.atan2(v.x)
}

fn candidates(game: &Game, table: &Table, seat: u8, ball_in_hand: bool) -> Vec<Candidate> {
    let mut out = Vec::new();
    for target in game.legal_targets(seat) {
        let tp = game.balls[target].pos;
        for pocket in 0..6 {
            let aim = pocket_aim_point(table, pocket);
            let to_pocket = (aim - tp).norm();
            let ghost = tp - to_pocket * BALL_D;
            if !Table::inside_playfield(ghost) {
                continue;
            }
            let place = if ball_in_hand {
                [0.25, 0.4, 0.15, 0.6]
                    .iter()
                    .map(|&dist| ghost - to_pocket * dist)
                    .find(|&p| game.can_place_cue(p))
            } else {
                None
            };
            if ball_in_hand && place.is_none() {
                continue;
            }
            let cue_pos = place.unwrap_or(game.balls[CUE].pos);
            let to_ghost = ghost - cue_pos;
            if to_ghost.len() < 1e-3 {
                continue;
            }
            // Cut angles beyond ~75° are unreliable.
            if to_ghost.norm().dot(to_pocket) < 0.26 {
                continue;
            }
            let angle = angle_of(to_ghost);
            let mut probe = game.balls;
            probe[CUE].pos = cue_pos;
            if predict(&probe, table, angle).hit_ball != Some(target as u8) {
                continue;
            }
            out.push(Candidate { angle, place });
        }
    }
    out
}

fn score(game: &Game, table: &Table, seat: u8) -> f64 {
    if let Some(w) = game.winner {
        return if w == seat { 10_000.0 } else { -10_000.0 };
    }
    if game.turn != seat {
        return if game.ball_in_hand { -600.0 } else { -50.0 };
    }
    // Shooting again: reward the number of makeable shots left.
    300.0 + 25.0 * candidates(game, table, seat, false).len() as f64
}

pub fn choose(game: &Game, table: &Table, level: BotLevel, seed: u64) -> BotMove {
    let seat = game.turn;
    let mut rng = Rng(seed | 1);
    // The bot plans as if the table were clean: sabotage has to work on it too.
    let cursed = game.curses.iter().any(|c| c.seat == seat && c.kind != Item::Butter);
    let mut clean = game.clone();
    clean.hazards.clear();
    clean.curses.clear();
    let game = &clean;
    let noise = level.aim_noise() * if cursed { 2.0 } else { 1.0 } + if cursed { 0.015 } else { 0.0 };

    if game.phase == Phase::Break {
        let place = V2::new(HEAD_SPOT_X, (rng.next_f64() - 0.5) * 0.2);
        let apex = game.balls[1].pos;
        let angle = angle_of(apex - place) + rng.gauss() * 0.002;
        return BotMove { place: Some(place), shot: Shot { angle, power: 0.95, spin_x: 0.0, spin_y: -0.1 } };
    }

    let ball_in_hand = game.ball_in_hand;
    let cands = candidates(game, table, seat, ball_in_hand);
    let mut best: Option<(f64, BotMove)> = None;

    for c in &cands {
        for &power in level.powers() {
            let mut g = game.clone();
            if let Some(p) = c.place {
                if g.place_cue(p).is_err() {
                    continue;
                }
            }
            let shot = Shot { angle: c.angle, power, spin_x: 0.0, spin_y: 0.0 };
            if g.apply_shot(&shot, table, false).is_err() {
                continue;
            }
            let s = score(&g, table, seat) - power * 10.0;
            if best.as_ref().is_none_or(|(bs, _)| s > *bs) {
                best = Some((s, BotMove { place: c.place, shot }));
            }
        }
    }

    let mut mv = best.map(|(_, m)| m).unwrap_or_else(|| fallback(game, seat));
    mv.shot.angle += rng.gauss() * noise;
    mv.shot.power = (mv.shot.power * (1.0 + rng.gauss() * noise)).clamp(0.05, 1.0);
    mv
}

/// No clean pot: roll toward the nearest legal ball so at least it isn't a foul.
fn fallback(game: &Game, seat: u8) -> BotMove {
    let mut place = None;
    if game.ball_in_hand {
        place = [V2::new(HEAD_SPOT_X, 0.0), V2::new(0.0, 0.0), V2::new(-0.3, 0.3), V2::new(-0.3, -0.3)]
            .into_iter()
            .find(|&p| game.can_place_cue(p));
    }
    let cue = place.unwrap_or(game.balls[CUE].pos);
    let target = game
        .legal_targets(seat)
        .into_iter()
        .min_by(|&a, &b| {
            let da = (game.balls[a].pos - cue).len();
            let db = (game.balls[b].pos - cue).len();
            da.total_cmp(&db)
        })
        .map(|id| game.balls[id].pos)
        .unwrap_or(V2::new(FOOT_SPOT_X, 0.0));
    BotMove { place, shot: Shot { angle: angle_of(target - cue), power: 0.45, spin_x: 0.0, spin_y: 0.0 } }
}

/// Sabotage the bot (the seat not shooting) would like to use now, or `None` if it
/// behaves. Hazards go on the line between the cue ball and the player's nearest target.
pub fn choose_item(game: &Game, level: BotLevel, seed: u32) -> Option<ItemUse> {
    let seat = 1 - game.turn.min(1);
    let mut rng = ItemRng::new(seed);
    let (mood, max_attacks) = match level {
        BotLevel::Easy => (0.12, 1),
        BotLevel::Medium => (0.2, 2),
        BotLevel::Hard => (0.28, 3),
    };
    if rng.next() > mood || game.items[usize::from(seat)].attacks >= max_attacks {
        return None;
    }
    const BAG: [Item; 9] =
        [Item::Spit, Item::Spit, Item::Gum, Item::Beer, Item::Chicken, Item::Airhorn, Item::Smoke, Item::Butter, Item::Tv];
    let item = BAG[((rng.next() * BAG.len() as f64) as usize).min(BAG.len() - 1)];
    game.check_item(seat, item).ok()?;
    let cue = game.balls[CUE].pos;
    let target = game
        .legal_targets(1 - seat)
        .into_iter()
        .map(|id| game.balls[id].pos)
        .min_by(|a, b| (*a - cue).len().total_cmp(&(*b - cue).len()))?;
    let at = if item == Item::Tv { V2::ZERO } else { cue + (target - cue) * (0.45 + 0.2 * rng.next()) };
    Some(ItemUse { item, seat, x: at.x, z: at.z, seed })
}
