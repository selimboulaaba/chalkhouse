//! Chips and XP: what a finished rack pays, and the level curve. Shared so the server
//! and the guest profile in the browser agree.

use crate::rules::{Game, Phase};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RewardLine {
    pub label: String,
    pub chips: u32,
    pub xp: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rewards {
    pub chips: u32,
    pub xp: u32,
    pub lines: Vec<RewardLine>,
}

/// Racks shorter than this pay a quarter, so throwing games quickly isn't worth it.
const SHORT_RACK_SHOTS: u32 = 6;
/// Most balls paid for: a full pool rack. A snooker frame can pot more than twice that.
const MAX_PAID_BALLS: u32 = 15;

/// What `seat` earns for a finished rack. `percent` scales it (100 online, less against
/// the bot). Empty while the rack is still going.
pub fn rewards(game: &Game, seat: u8, percent: u32) -> Rewards {
    let Some(winner) = game.winner.filter(|_| game.phase == Phase::Over && seat < 2) else {
        return Rewards::default();
    };
    let won = winner == seat;
    let me = &game.items[usize::from(seat)];
    let potted = u32::from(game.potted[usize::from(seat)]).min(MAX_PAID_BALLS);
    let tricks = u32::from(me.paid_off);
    let mut raw = vec![if won { ("Won the rack", 120, 100) } else { ("Played the rack", 45, 50) }];
    if potted > 0 {
        raw.push(("Balls potted", 5 * potted, 5 * potted));
    }
    if tricks > 0 {
        raw.push(("Sabotage that worked", 15 * tricks, 10 * tricks));
    }
    if won && game.sabotage && me.attacks == 0 {
        raw.push(("Won it clean", 40, 20));
    }
    let percent = if game.shot_number < SHORT_RACK_SHOTS { percent / 4 } else { percent };
    let mut out = Rewards::default();
    for (label, chips, xp) in raw {
        let (chips, xp) = (chips * percent / 100, xp * percent / 100);
        out.chips += chips;
        out.xp += xp;
        out.lines.push(RewardLine { label: label.into(), chips, xp });
    }
    out
}

/// Total XP needed to reach `level` (level 1 = 0). Each level costs 50 more than the last.
pub fn xp_for_level(level: u32) -> u32 {
    let n = level.saturating_sub(1);
    100 * n + 25 * n * n.saturating_sub(1)
}

pub fn level_for_xp(xp: u32) -> u32 {
    let mut level = 1;
    while level < 100 && xp_for_level(level + 1) <= xp {
        level += 1;
    }
    level
}

/// Bonus chips for reaching `level`.
pub fn level_up_chips(level: u32) -> u32 {
    40 + 10 * level
}
