use crate::consts::*;
use crate::physics::{simulate, Ball, Event, Shot};
use crate::rules::{Foul, Game, Group, Phase};
use crate::table::Table;
use crate::vec::{sin_cos, V2};

fn empty_table() -> [Ball; BALL_COUNT] {
    let mut balls = [Ball::off(); BALL_COUNT];
    balls[CUE] = Ball::at(V2::new(HEAD_SPOT_X, 0.0));
    balls
}

#[test]
fn sin_cos_matches_std_closely() {
    let mut a = -10.0;
    while a < 10.0 {
        let (s, c) = sin_cos(a);
        assert!((s - a.sin()).abs() < 1e-12, "sin {a}");
        assert!((c - a.cos()).abs() < 1e-12, "cos {a}");
        a += 0.0137;
    }
}

#[test]
fn cue_ball_alone_comes_to_rest_on_table() {
    let table = Table::standard();
    let mut balls = empty_table();
    let sim = simulate(&mut balls, &Shot { angle: 0.3, power: 0.6, spin_x: 0.0, spin_y: 0.0 }, &table, true);
    assert!(sim.duration < MAX_SIM_TIME);
    assert!(balls[CUE].vel.len() == 0.0);
    assert!(sim.events.iter().any(|e| matches!(e, Event::Cushion { .. })));
}

#[test]
fn straight_shot_pockets_ball_in_corner() {
    let table = Table::standard();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    balls[1] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    let angle = dir.z.atan2(dir.x);
    let sim = simulate(&mut balls, &Shot { angle, power: 0.4, spin_x: 0.0, spin_y: 0.0 }, &table, false);
    assert!(sim.events.iter().any(|e| matches!(e, Event::Pocket { ball: 1, pocket: 5, .. })), "{:?}", sim.events);
}

#[test]
fn draw_shot_brings_cue_ball_back() {
    let table = Table::standard();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(-0.3, 0.0));
    balls[1] = Ball::at(V2::new(0.2, 0.0));
    simulate(&mut balls, &Shot { angle: 0.0, power: 0.5, spin_x: 0.0, spin_y: -1.0 }, &table, false);
    assert!(balls[CUE].pos.x < 0.1, "cue ended at {:?}", balls[CUE].pos);
}

#[test]
fn follow_shot_pushes_cue_ball_forward() {
    let table = Table::standard();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(-0.3, 0.0));
    balls[1] = Ball::at(V2::new(0.2, 0.0));
    simulate(&mut balls, &Shot { angle: 0.0, power: 0.35, spin_x: 0.0, spin_y: 1.0 }, &table, false);
    assert!(balls[CUE].pos.x > 0.25, "cue ended at {:?}", balls[CUE].pos);
}

#[test]
fn break_spreads_the_rack_and_is_deterministic() {
    let table = Table::standard();
    let shot = Shot { angle: 0.0, power: 1.0, spin_x: 0.0, spin_y: 0.0 };
    let mut a = Game::new();
    let mut b = Game::new();
    let (sa, _) = a.apply_shot(&shot, &table, true).unwrap();
    let (sb, _) = b.apply_shot(&shot, &table, true).unwrap();
    assert_eq!(sa.frames, sb.frames);
    let moved = (1..BALL_COUNT).filter(|&i| a.balls[i].pos != Game::new().balls[i].pos).count();
    assert!(moved >= 10, "only {moved} balls moved");
    assert!(a.phase != Phase::Break);
}

#[test]
fn scratch_gives_ball_in_hand_to_opponent() {
    let table = Table::standard();
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.kitchen_only = false;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(HX - 0.3, HZ - 0.3));
    g.balls[3] = Ball::at(V2::new(-0.5, -0.3));
    let dir = (V2::new(HX, HZ) - g.balls[CUE].pos).norm();
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, &table, false).unwrap();
    assert_eq!(out.foul, Some(Foul::Scratch));
    assert_eq!(g.turn, 1);
    assert!(g.ball_in_hand);
    assert!(g.balls[CUE].on_table);
}

#[test]
fn pocketing_assigns_groups_and_keeps_turn() {
    let table = Table::standard();
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[11] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[2] = Ball::at(V2::new(-0.8, -0.4));
    g.balls[EIGHT] = Ball::at(V2::new(-0.8, 0.4));
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, &table, false).unwrap();
    assert!(out.groups_assigned, "{out:?}");
    assert_eq!(g.groups, Some([Group::Stripes, Group::Solids]));
    assert!(out.continues);
    assert_eq!(g.turn, 0);
}

#[test]
fn early_eight_loses() {
    let table = Table::standard();
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.groups = Some([Group::Solids, Group::Stripes]);
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[EIGHT] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[2] = Ball::at(V2::new(-0.8, -0.4));
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, &table, false).unwrap();
    assert_eq!(out.winner, Some(1));
    assert_eq!(g.phase, Phase::Over);
}

#[test]
fn bot_finds_an_easy_pot() {
    let table = Table::standard();
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.ball_in_hand = false;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[3] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[12] = Ball::at(V2::new(-0.9, -0.4));
    g.balls[EIGHT] = Ball::at(V2::new(-0.8, 0.4));
    let mv = crate::bot::choose(&g, &table, crate::bot::BotLevel::Hard, 7);
    let (_, out) = g.apply_shot(&mv.shot, &table, false).unwrap();
    assert!(!out.pocketed.is_empty(), "{out:?}");
}

#[test]
fn full_bot_game_terminates() {
    let table = Table::standard();
    let mut g = Game::new();
    let mut shots = 0;
    while g.phase != Phase::Over && shots < 200 {
        let mv = crate::bot::choose(&g, &table, crate::bot::BotLevel::Medium, shots as u64 + 1);
        if let Some(p) = mv.place {
            g.place_cue(p).unwrap();
        }
        g.apply_shot(&mv.shot, &table, false).unwrap();
        shots += 1;
    }
    assert_eq!(g.phase, Phase::Over, "game did not finish in {shots} shots");
}
