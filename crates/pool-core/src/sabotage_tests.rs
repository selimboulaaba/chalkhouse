use crate::bot::{choose_item, BotLevel};
use crate::consts::*;
use crate::economy::{level_for_xp, rewards, xp_for_level};
use crate::physics::{run, run_knocked, strike, Ball, Event, Knock, Shot, FRAME_STRIDE};
use crate::rules::{Game, Phase, RuleError};
use crate::sabotage::{Hazard, Item, ItemUse, MAX_ATTACKS_PER_RACK};
use crate::table::Table;
use crate::vec::V2;

/// Seat 1 is about to shoot after a real break, so seat 0 may sabotage.
fn after_break() -> Game {
    let mut g = Game::new_rack(true);
    g.apply_shot(&Shot { angle: 0.0, power: 0.9, spin_x: 0.0, spin_y: 0.0 }, &Table::standard(), false).unwrap();
    g.turn = 1;
    if !g.balls[CUE].on_table {
        g.balls[CUE] = Ball::at(V2::new(HEAD_SPOT_X, 0.0));
    }
    g
}

fn at(item: Item, x: f64, z: f64) -> ItemUse {
    ItemUse { item, seat: 0, x, z, seed: 7 }
}

/// Rolls a lone cue ball along +x at `power` over a hazard at the origin.
fn roll_over(kind: Option<Item>, power: f64) -> Ball {
    let r = match kind {
        Some(Item::Spit) => 0.07,
        Some(Item::Gum) => 0.035,
        Some(Item::Magnet) => 0.22,
        _ => 0.16,
    };
    let hazards: Vec<Hazard> =
        kind.map(|kind| Hazard { kind, pos: V2::ZERO, r, swirl: 1.0, shots_left: 3, by: 0 }).into_iter().collect();
    let mut balls = [Ball::off(); BALL_COUNT];
    let z = if kind == Some(Item::Magnet) { 0.1 } else { 0.0 };
    balls[CUE] = Ball::at(V2::new(-0.5, z));
    strike(&mut balls[CUE], &Shot { angle: 0.0, power, spin_x: 0.0, spin_y: 0.0 });
    let sim = run(&mut balls, &hazards, &Table::standard(), false);
    assert!(sim.duration < MAX_SIM_TIME, "{kind:?} never settled");
    balls[CUE]
}

#[test]
fn hazards_change_where_a_ball_ends_up() {
    let clean = roll_over(None, 0.16);
    assert!((clean.pos.z).abs() < 1e-9);
    assert!(roll_over(Some(Item::Spit), 0.16).pos.z.abs() > 0.05);
    let gum = roll_over(Some(Item::Gum), 0.16).pos;
    assert!(gum.x.abs() < 0.05 && gum.z.abs() < 1e-9, "gum should catch a slow ball: {gum:?}");
    let magnet = roll_over(Some(Item::Magnet), 0.16).pos;
    assert!((magnet.z - 0.1).abs() > 0.02, "{magnet:?}");
}

#[test]
fn hard_shots_get_through_gum() {
    let gum = Hazard { kind: Item::Gum, pos: V2::ZERO, r: 0.035, swirl: 1.0, shots_left: 3, by: 0 };
    let mut balls = [Ball::off(); BALL_COUNT];
    balls[CUE] = Ball::at(V2::new(-0.5, 0.0));
    strike(&mut balls[CUE], &Shot { angle: 0.0, power: 0.6, spin_x: 0.0, spin_y: 0.0 });
    let sim = run(&mut balls, &[gum], &Table::standard(), false);
    assert!(sim.events.iter().any(|e| matches!(e, Event::Cushion { .. })));
}

#[test]
fn every_hazard_settles_at_every_speed() {
    for kind in [Item::Spit, Item::Gum, Item::Beer, Item::Soap, Item::Magnet] {
        for p in 1..=10 {
            roll_over(Some(kind), f64::from(p) / 10.0);
        }
    }
}

#[test]
fn tv_scatters_balls_but_never_pots_them() {
    for seed in 0..40 {
        let mut g = after_break();
        let before: Vec<V2> = g.balls.iter().map(|b| b.pos).collect();
        let on = g.balls.iter().filter(|b| b.on_table).count();
        let (sim, out) = g.use_item(&ItemUse { seed, ..at(Item::Tv, 0.6, 0.1) }, &Table::standard(), true).unwrap();
        assert!(!out.blocked && !sim.frames.is_empty() && sim.duration < MAX_SIM_TIME);
        assert_eq!(g.balls.iter().filter(|b| b.on_table).count(), on);
        assert!(g.balls.iter().zip(&before).filter(|(b, p)| (b.pos - **p).len() > 0.02).count() >= 3);
        assert_eq!((g.turn, g.phase), (1, Phase::Play));
        for i in 0..BALL_COUNT {
            for j in (i + 1)..BALL_COUNT {
                if g.balls[i].on_table && g.balls[j].on_table {
                    assert!((g.balls[i].pos - g.balls[j].pos).len() > BALL_D - 1e-3, "{i} overlaps {j} (seed {seed})");
                }
            }
        }
    }
}

#[test]
fn same_seed_gives_the_same_result() {
    let play = || {
        let mut g = after_break();
        g.use_item(&at(Item::Tv, 0.3, 0.0), &Table::standard(), false).unwrap();
        serde_json::to_string(&g).unwrap()
    };
    assert_eq!(play(), play());
}

#[test]
fn state_survives_json_so_clients_replay_exactly() {
    let mut a = after_break();
    a.use_item(&at(Item::Spit, 0.0, 0.0), &Table::standard(), false).unwrap();
    let mut b: Game = serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
    let shot = Shot { angle: 0.2, power: 0.5, spin_x: 0.3, spin_y: 0.0 };
    a.apply_shot(&shot, &Table::standard(), false).unwrap();
    b.apply_shot(&shot, &Table::standard(), false).unwrap();
    assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
}

#[test]
fn saved_games_from_before_sabotage_still_load() {
    let mut v = serde_json::to_value(Game::new()).unwrap();
    for k in ["sabotage", "hazards", "curses", "items", "attacked", "potted"] {
        v.as_object_mut().unwrap().remove(k);
    }
    assert!(!serde_json::from_value::<Game>(v).unwrap().sabotage);
}

#[test]
fn attacks_are_limited() {
    let t = Table::standard();
    let mut g = after_break();
    g.use_item(&at(Item::Spit, 0.0, 0.0), &t, false).unwrap();
    assert_eq!(g.use_item(&at(Item::Gum, 0.0, 0.0), &t, false).err(), Some(RuleError::OneAttackPerShot));
    g.shot_number += 1;
    g.use_item(&at(Item::Spit, 0.0, 0.0), &t, false).unwrap();
    g.shot_number += 1;
    assert_eq!(g.check_item(0, Item::Spit), Err(RuleError::ItemSpent));
    g.items[0].attacks = MAX_ATTACKS_PER_RACK;
    assert_eq!(g.check_item(0, Item::Gum), Err(RuleError::RackLimit));
}

#[test]
fn attacks_need_the_right_moment() {
    let g = Game::new_rack(true);
    assert_eq!(g.check_item(1, Item::Spit), Err(RuleError::BeforeBreak));
    let mut g = after_break();
    assert_eq!(g.check_item(1, Item::Spit), Err(RuleError::OwnTurn));
    g.sabotage = false;
    assert_eq!(g.check_item(0, Item::Spit), Err(RuleError::SabotageOff));
}

#[test]
fn a_throw_that_misses_costs_nothing() {
    let mut g = after_break();
    assert_eq!(g.use_item(&at(Item::Tv, 3.0, 0.0), &Table::standard(), false).err(), Some(RuleError::MissedTable));
    assert_eq!(g.use_item(&at(Item::Tv, f64::NAN, 0.0), &Table::standard(), false).err(), Some(RuleError::MissedTable));
    assert_eq!(g.items[0].attacks, 0);
}

#[test]
fn bouncer_stops_one_attack_and_it_still_counts() {
    let t = Table::standard();
    let mut g = after_break();
    g.use_item(&ItemUse { seat: 1, ..at(Item::Bouncer, 0.0, 0.0) }, &t, false).unwrap();
    let (_, out) = g.use_item(&at(Item::Beer, 0.0, 0.0), &t, false).unwrap();
    assert!(out.blocked && g.hazards.is_empty() && !g.items[1].shield);
    assert_eq!((g.items[0].attacks, g.check_item(0, Item::Gum)), (1, Err(RuleError::OneAttackPerShot)));
}

#[test]
fn towel_wipes_the_nearest_hazard() {
    let t = Table::standard();
    let mut g = after_break();
    let towel = |x| ItemUse { seat: 1, ..at(Item::Towel, x, 0.0) };
    assert_eq!(g.check_item(1, Item::Towel), Err(RuleError::NothingToWipe));
    g.use_item(&at(Item::Beer, 0.5, 0.0), &t, false).unwrap();
    assert_eq!(g.use_item(&towel(-1.0), &t, false).err(), Some(RuleError::NothingToWipe));
    g.use_item(&towel(0.45), &t, false).unwrap();
    assert!(g.hazards.is_empty());
}

#[test]
fn hazards_dry_and_curses_end() {
    let t = Table::standard();
    let mut g = after_break();
    g.use_item(&at(Item::Spit, -1.1, 0.5), &t, false).unwrap();
    g.shot_number += 1;
    g.use_item(&at(Item::Butter, 0.0, 0.0), &t, false).unwrap();
    assert!(g.is_cursed(1, Item::Butter));
    let tap = Shot { angle: 3.0, power: 0.03, spin_x: 0.0, spin_y: 0.0 };
    let (_, o) = g.apply_shot(&tap, &t, false).unwrap();
    assert!(g.curses.is_empty());
    assert_eq!((o.sabotaged_by, g.items[0].paid_off, g.hazards[0].shots_left), (Some(0), 1, 2));
    g.apply_shot(&tap, &t, false).unwrap();
    g.apply_shot(&tap, &t, false).unwrap();
    assert!(g.hazards.is_empty());
}

#[test]
fn bot_only_proposes_legal_items_and_sometimes_does() {
    let mut g = after_break();
    g.turn = 0;
    let picks: Vec<ItemUse> = (0..400).filter_map(|s| choose_item(&g, BotLevel::Hard, s)).collect();
    assert!((40..240).contains(&picks.len()), "{}", picks.len());
    for u in picks {
        assert_eq!(u.seat, 1);
        g.clone().use_item(&u, &Table::standard(), false).unwrap();
    }
}

#[test]
fn winning_pays_more_and_clean_wins_pay_extra() {
    let mut g = after_break();
    assert_eq!(rewards(&g, 0, 100).chips, 0);
    (g.phase, g.winner, g.shot_number, g.potted) = (Phase::Over, Some(0), 20, [8, 3]);
    let clean = rewards(&g, 0, 100);
    assert_eq!((clean.chips, clean.xp), (200, 160));
    g.items[0].attacks = 1;
    assert_eq!(rewards(&g, 0, 100).chips, 160);
    assert_eq!(rewards(&g, 1, 100).chips, 60);
    g.shot_number = 3;
    assert_eq!(rewards(&g, 0, 100).chips, 40);
}

#[test]
fn level_curve_is_consistent() {
    assert_eq!([1, 2, 3, 4].map(xp_for_level), [0, 100, 250, 450]);
    assert_eq!([0, 99, 100, 249, 250].map(level_for_xp), [1, 1, 2, 2, 3]);
}

/// A lone cue ball rolling along +x, with `knocks` on the way.
fn roll_knocked(knocks: &[Knock]) -> (Ball, crate::physics::SimResult) {
    let mut balls = [Ball::off(); BALL_COUNT];
    balls[CUE] = Ball::at(V2::new(-0.8, 0.0));
    balls[1] = Ball::at(V2::new(-0.8, 0.4));
    strike(&mut balls[CUE], &Shot { angle: 0.0, power: 0.2, spin_x: 0.0, spin_y: 0.0 });
    let sim = run_knocked(&mut balls, &[], knocks, &Table::standard(), true);
    assert_eq!(balls[1].pos, V2::new(-0.8, 0.4), "a ball at rest must stay put");
    (balls[CUE], sim)
}

#[test]
fn a_knock_turns_a_rolling_ball_and_leaves_the_past_alone() {
    let (clean, before) = roll_knocked(&[]);
    // Step 600 is half a second in: frame 30.
    let (hit, after) = roll_knocked(&[Knock { step: 600, ball: 0, dv: V2::new(0.0, 0.5) }]);
    assert!(clean.pos.z.abs() < 1e-9 && hit.pos.z > 0.05, "{:?}", hit.pos);
    let same = 31 * FRAME_STRIDE;
    assert_eq!(before.frames[..same], after.frames[..same]);
    assert_ne!(before.frames[same..same + FRAME_STRIDE], after.frames[same..same + FRAME_STRIDE]);
}

#[test]
fn knocks_do_nothing_to_resting_or_missing_balls() {
    let (clean, _) = roll_knocked(&[]);
    let push = V2::new(1.0, 1.0);
    let (b, _) = roll_knocked(&[Knock { step: 100, ball: 1, dv: push }, Knock { step: 100, ball: 5, dv: push }]);
    assert_eq!(b.pos, clean.pos);
    // Long after everything stopped.
    assert_eq!(roll_knocked(&[Knock { step: 40_000, ball: 0, dv: push }]).0.pos, clean.pos);
}

#[test]
fn knocks_are_capped_and_junk_is_refused() {
    let k = Knock { step: 0, ball: 0, dv: V2::new(30.0, 40.0) };
    assert!((k.sanitized().unwrap().dv.len() - MAX_KNOCK).abs() < 1e-9);
    assert!(Knock { ball: 16, ..k }.sanitized().is_none());
    assert!(Knock { dv: V2::new(f64::NAN, 0.0), ..k }.sanitized().is_none());
}

#[test]
fn only_the_waiting_player_can_knock_balls() {
    let g = after_break();
    assert!(g.can_knock(0) && !g.can_knock(1) && !g.can_knock(2));
    assert!(!Game { sabotage: false, ..g.clone() }.can_knock(0));
    assert!(!Game { phase: Phase::Break, ..g }.can_knock(0));
}
