//! 9-ball and snooker rules, and games saved before they existed.

use crate::bot::{choose, BotLevel};
use crate::consts::*;
use crate::physics::{Ball, Event, Shot};
use crate::rules::{Foul, Game, Phase, Rules, ShotOutcome};
use crate::snooker::{BallOn, BLACK, YELLOW};
use crate::table::{Table, TableKind};
use crate::vec::V2;

/// After the break, with only these balls on the table.
fn table_with(rules: Rules, balls: &[(usize, V2)]) -> Game {
    let mut g = Game::rack(rules, false);
    g.phase = Phase::Play;
    g.ball_in_hand = false;
    g.kitchen_only = false;
    g.balls = [Ball::off(); BALL_COUNT];
    for &(id, p) in balls {
        g.balls[id] = Ball::at(p);
    }
    g
}

const ALL: [Rules; 5] = [Rules::EightBall, Rules::NineBall, Rules::Snooker, Rules::SnookerTen, Rules::SnookerSix];

const START: V2 = V2 { x: 0.4, z: 0.15 };

fn to_corner(rules: Rules) -> V2 {
    let t = rules.table();
    (V2::new(t.hx, t.hz) - START).norm()
}

/// `target` hangs on a straight line to the corner, the cue ball behind it.
fn easy_pot(rules: Rules, target: usize, others: &[(usize, V2)]) -> Game {
    let mut balls = vec![(CUE, START), (target, START + to_corner(rules) * 0.3)];
    balls.extend_from_slice(others);
    table_with(rules, &balls)
}

fn shoot(g: &mut Game, angle: f64, power: f64) -> ShotOutcome {
    g.apply_shot(&Shot { angle, power, spin_x: 0.0, spin_y: 0.0 }, false).unwrap().1
}

fn pot(g: &mut Game) -> ShotOutcome {
    let d = to_corner(g.rules);
    shoot(g, d.z.atan2(d.x), 0.4)
}

const FAR: V2 = V2 { x: -0.8, z: -0.4 };
const FAR2: V2 = V2 { x: -0.8, z: 0.4 };

fn snooker(g: &mut Game) -> &mut crate::snooker::Snooker {
    g.snooker.as_mut().unwrap()
}

#[test]
fn racks_hold_the_right_balls_without_overlap() {
    for (rules, count) in [(Rules::EightBall, 15), (Rules::NineBall, 9), (Rules::Snooker, 21), (Rules::SnookerTen, 16), (Rules::SnookerSix, 12)] {
        let g = Game::rack(rules, false);
        let on: Vec<usize> = (0..BALL_COUNT).filter(|&i| g.balls[i].on_table).collect();
        assert_eq!(on.len(), count + 1, "{rules:?}");
        for &a in &on {
            assert!(g.table().inside_playfield(g.balls[a].pos));
            for &b in on.iter().filter(|&&b| b > a) {
                assert!((g.balls[a].pos - g.balls[b].pos).len() >= g.table().ball_d(), "{rules:?}: {a} and {b}");
            }
        }
        assert!(g.can_place_cue(g.balls[CUE].pos));
    }
}

#[test]
fn games_saved_with_16_balls_still_load() {
    let mut v = serde_json::to_value(Game::new()).unwrap();
    v["balls"].as_array_mut().unwrap().truncate(16);
    v.as_object_mut().unwrap().remove("rules");
    let g: Game = serde_json::from_value(v.clone()).unwrap();
    assert_eq!(g.rules, Rules::EightBall);
    assert!(g.balls[15].on_table && !g.balls[16].on_table);
    v["balls"].as_array_mut().unwrap().truncate(3);
    assert!(serde_json::from_value::<Game>(v).is_err());
}

#[test]
fn rules_names_match_their_json() {
    for r in ALL {
        assert_eq!(serde_json::to_value(r).unwrap(), r.as_str());
        assert_eq!(Rules::parse(r.as_str()), r);
    }
}

// ---------- 9-ball ----------

#[test]
fn nine_ball_lowest_ball_is_on() {
    let mut g = easy_pot(Rules::NineBall, 3, &[(5, FAR), (9, FAR2)]);
    assert_eq!(g.legal_targets(0), [3]);
    let out = pot(&mut g);
    assert!(out.continues && out.foul.is_none(), "{out:?}");
    assert_eq!(g.legal_targets(0), [5]);
}

#[test]
fn nine_ball_wrong_ball_first_is_a_foul() {
    let mut g = easy_pot(Rules::NineBall, 5, &[(3, FAR), (9, FAR2)]);
    let out = pot(&mut g);
    assert_eq!(out.foul, Some(Foul::WrongBallFirst));
    assert!(g.ball_in_hand && !g.kitchen_only && g.turn == 1);
}

#[test]
fn nine_ball_nine_wins_early_by_combination() {
    let d = to_corner(Rules::NineBall);
    let nine = START + d * 0.3;
    let mut g = table_with(Rules::NineBall, &[(CUE, START), (1, nine - d * (Table::pool().ball_d() + 1e-4)), (9, nine), (5, FAR)]);
    let out = pot(&mut g);
    assert_eq!((out.winner, g.phase), (Some(0), Phase::Over), "{out:?}");
}

#[test]
fn nine_ball_nine_on_a_foul_is_spotted() {
    let mut g = easy_pot(Rules::NineBall, 9, &[(1, FAR)]);
    let out = pot(&mut g);
    assert_eq!((out.foul, out.winner), (Some(Foul::WrongBallFirst), None));
    assert!(g.balls[NINE].on_table && (g.balls[NINE].pos.x - Table::pool().foot_x).abs() < 1e-9);
}

// ---------- Snooker ----------

#[test]
fn snooker_red_then_colour_then_red() {
    let mut g = easy_pot(Rules::Snooker, 1, &[(2, FAR), (BLACK, FAR2)]);
    let out = pot(&mut g);
    assert!(out.continues, "{out:?}");
    assert_eq!((snooker(&mut g).scores, snooker(&mut g).on), ([1, 0], BallOn::Colour));

    let mut g = easy_pot(Rules::Snooker, BLACK, &[(2, FAR)]);
    snooker(&mut g).on = BallOn::Colour;
    let out = pot(&mut g);
    assert!(out.continues && g.balls[BLACK].on_table, "{out:?}");
    assert_eq!(g.balls[BLACK].pos, Table::snooker().colour_spot(BLACK));
    assert_eq!((snooker(&mut g).scores, snooker(&mut g).on), ([7, 0], BallOn::Red));
}

#[test]
fn snooker_a_missed_colour_goes_back_to_reds() {
    let mut g = table_with(Rules::Snooker, &[(CUE, V2::ZERO), (1, FAR), (YELLOW, V2::new(0.5, 0.0))]);
    snooker(&mut g).on = BallOn::Colour;
    let out = shoot(&mut g, 0.0, 0.1);
    assert!(out.foul.is_none() && !out.continues, "{out:?}");
    assert_eq!((g.turn, snooker(&mut g).on), (1, BallOn::Red));
}

#[test]
fn snooker_foul_gives_the_value_of_the_ball_and_keeps_the_cue_ball() {
    let mut g = easy_pot(Rules::Snooker, 20, &[(1, FAR)]);
    let out = pot(&mut g);
    assert_eq!(out.foul, Some(Foul::WrongBallFirst));
    assert_eq!(snooker(&mut g).scores, [0, 6]);
    assert!(!g.ball_in_hand && g.turn == 1);
    assert_eq!(g.balls[20].pos, Table::snooker().colour_spot(20));
}

#[test]
fn snooker_scratch_puts_the_cue_ball_in_the_d() {
    let d = to_corner(Rules::Snooker);
    let mut g = table_with(Rules::Snooker, &[(CUE, START), (1, FAR)]);
    let out = shoot(&mut g, d.z.atan2(d.x), 0.4);
    assert_eq!((out.foul, snooker(&mut g).scores), (Some(Foul::Scratch), [0, 4]));
    assert!(g.ball_in_hand && g.kitchen_only);
    assert!(g.can_place_cue(g.balls[CUE].pos));
    let t = g.table();
    assert!(g.can_place_cue(V2::new(t.baulk_x, t.d_radius * 0.9)));
    assert!(!g.can_place_cue(V2::new(t.baulk_x + 0.05, 0.0)) && !g.can_place_cue(V2::new(-t.hx + 0.1, 0.5)));
}

#[test]
fn snooker_colours_go_down_in_order_and_stay_down() {
    let mut g = easy_pot(Rules::Snooker, 16, &[(17, FAR), (BLACK, FAR2)]);
    snooker(&mut g).on = BallOn::Only(16);
    let out = pot(&mut g);
    assert!(out.continues && !g.balls[16].on_table, "{out:?}");
    assert_eq!((snooker(&mut g).scores[0], snooker(&mut g).on), (2, BallOn::Only(17)));
}

#[test]
fn snooker_black_ends_the_frame_for_whoever_leads() {
    for (scores, winner) in [([10, 5], 0), ([10, 40], 1)] {
        let mut g = easy_pot(Rules::Snooker, BLACK, &[]);
        *snooker(&mut g) = crate::snooker::Snooker { scores, on: BallOn::Only(BLACK as u8), ..Default::default() };
        let out = pot(&mut g);
        assert_eq!((out.winner, g.phase, out.continues), (Some(winner), Phase::Over, false));
    }
}

#[test]
fn snooker_level_scores_respot_the_black() {
    let mut g = easy_pot(Rules::Snooker, BLACK, &[]);
    *snooker(&mut g) = crate::snooker::Snooker { scores: [3, 10], on: BallOn::Only(BLACK as u8), ..Default::default() };
    let out = pot(&mut g);
    assert_eq!((out.winner, g.phase, g.turn), (None, Phase::Play, 1));
    assert!(g.balls[BLACK].on_table && g.ball_in_hand && g.kitchen_only);
    assert_eq!(g.legal_targets(1), [BLACK]);
}

#[test]
fn snooker_free_ball_after_a_foul_that_hides_the_reds() {
    // A feather-light touch that hits nothing, with the blue between the cue ball and the red.
    let balls = [(CUE, V2::new(-0.3, 0.0)), (19, V2::new(-0.2, 0.0)), (1, V2::new(0.8, 0.0)), (BLACK, FAR2)];
    let mut g = table_with(Rules::Snooker, &balls);
    let out = shoot(&mut g, std::f64::consts::PI, 0.01);
    assert_eq!(out.foul, Some(Foul::NoContact));
    assert!(snooker(&mut g).free_ball, "{out:?}");
    assert_eq!(g.legal_targets(1), [1, 19, BLACK]);

    // The free ball counts as a red, comes back, and a colour is next.
    let mut g = easy_pot(Rules::Snooker, 19, &[(1, FAR)]);
    snooker(&mut g).free_ball = true;
    let out = pot(&mut g);
    assert!(out.continues && g.balls[19].on_table, "{out:?}");
    let s = snooker(&mut g);
    assert_eq!((s.scores, s.on, s.free_ball), ([1, 0], BallOn::Colour, false));

    // In plain sight there is no free ball.
    let mut g = table_with(Rules::Snooker, &[(CUE, V2::new(-0.3, 0.0)), (1, V2::new(0.8, 0.0)), (BLACK, FAR2)]);
    shoot(&mut g, std::f64::consts::PI, 0.01);
    assert!(!snooker(&mut g).free_ball);
}

#[test]
fn snooker_colour_takes_another_spot_when_its_own_is_covered() {
    let mut g = easy_pot(Rules::Snooker, 20, &[(1, Table::snooker().colour_spot(20)), (2, FAR)]);
    snooker(&mut g).on = BallOn::Colour;
    pot(&mut g);
    assert_eq!(g.balls[20].pos, Table::snooker().colour_spot(BLACK));
}

// ---------- Bot ----------

#[test]
fn bot_breaks_legally_in_every_game() {
    for rules in ALL {
        for seed in 1..12 {
            let mut g = Game::rack(rules, false);
            let mv = choose(&g, BotLevel::Hard, seed * 7919);
            g.place_cue(mv.place.unwrap()).unwrap();
            let (_, out) = g.apply_shot(&mv.shot, false).unwrap();
            assert!(!matches!(out.foul, Some(Foul::WrongBallFirst | Foul::NoContact)), "{rules:?} seed {seed}: {out:?}");
        }
    }
}

fn play_out(rules: Rules, seed: u64, max_shots: u64) -> Game {
    let mut g = Game::rack(rules, false);
    for i in 0..max_shots {
        let mv = choose(&g, BotLevel::Hard, seed + i * 101);
        if let Some(p) = mv.place {
            g.place_cue(p).unwrap();
        }
        g.apply_shot(&mv.shot, false).unwrap();
        if g.phase == Phase::Over {
            break;
        }
    }
    g
}

#[test]
fn bots_finish_a_nine_ball_rack() {
    let g = play_out(Rules::NineBall, 5, 200);
    assert_eq!(g.phase, Phase::Over);
    assert!(!g.balls[NINE].on_table);
}

#[test]
fn bots_finish_a_snooker_frame() {
    for (rules, seed) in [(Rules::Snooker, 11), (Rules::SnookerTen, 3), (Rules::SnookerSix, 4)] {
        let g = play_out(rules, seed, 700);
        let s = g.snooker.clone().unwrap();
        println!("{rules:?}: {} shots, {s:?}", g.shot_number);
        assert_eq!(g.phase, Phase::Over, "{rules:?} {s:?}");
        assert_eq!(g.winner, Some(u8::from(s.scores[1] > s.scores[0])));
        assert!((1..BLACK).all(|id| !g.balls[id].on_table));
    }
}

// ---------- Tables ----------

fn near(a: f64, b: f64, tolerance: f64) -> bool {
    (a - b).abs() <= tolerance
}

/// Nose-to-nose distances across a corner and a side pocket, where the nose lines end.
fn mouths(t: &Table) -> (f64, f64) {
    let on_side = |p: &&V2| (p.z - t.hz).abs() < 1e-9;
    let front: Vec<V2> = t.rails[3].iter().filter(on_side).copied().collect();
    let (side, corner) = (front[0], front[front.len() - 1]);
    let end = t.rails[5].iter().filter(|p| (p.x - t.hx).abs() < 1e-9).map(|p| p.z).fold(0.0, f64::max);
    ((corner - V2::new(t.hx, end)).len(), side.x * 2.0)
}

const INCH: f64 = 0.0254;

/// WPA equipment specifications, items 2 and 5 to 9 and 16.
#[test]
fn pool_table_meets_the_wpa_specifications() {
    let t = Table::pool();
    assert_eq!(t.kind, TableKind::Pool);
    assert!(near(t.hx * 2.0, 100.0 * INCH, 0.003) && near(t.hz * 2.0, 50.0 * INCH, 0.003));
    assert!(near(t.ball_d(), 2.25 * INCH, 0.000_127));
    assert!((29.25..=31.0).contains(&(t.bed_height / INCH)));
    assert!((0.625..=0.645).contains(&(t.nose_height / t.ball_d())));
    assert!(near(t.baulk_x, -25.0 * INCH, 1e-9) && near(t.foot_x, 25.0 * INCH, 1e-9));
    let (corner, side) = mouths(t);
    assert!((4.5..=4.625).contains(&(corner / INCH)), "corner {}", corner / INCH);
    assert!((5.0..=5.125).contains(&(side / INCH)), "side {}", side / INCH);
    // Shelf: from the middle of the mouth to the edge of the slate.
    let shelf = |i: usize, mouth: V2| ((t.pockets[i].center - mouth).len() - t.pockets[i].radius) / INCH;
    let cut = corner / 8.0_f64.sqrt();
    let corner_shelf = shelf(5, V2::new(t.hx - cut, t.hz - cut));
    assert!((1.0..=2.25).contains(&corner_shelf), "corner shelf {corner_shelf}");
    let side_shelf = shelf(4, V2::new(0.0, t.hz));
    assert!((0.0..=0.375).contains(&side_shelf), "side shelf {side_shelf}");
}

/// WPBSA rules of snooker, section 1.
#[test]
fn snooker_table_meets_the_wpbsa_rules() {
    let t = Table::snooker();
    assert_eq!(t.kind, TableKind::Snooker);
    assert!(near(t.hx * 2.0, 3.569, 1e-9) && near(t.hz * 2.0, 1.778, 1e-9));
    assert!(near(t.ball_d(), 0.0525, 0.000_05));
    assert!(near(t.bed_height + t.rail_top, 0.864, 1e-9));
    let from_bottom = |p: V2| p.x + t.hx;
    assert!(near(from_bottom(t.colour_spot(18)), 0.737, 1e-9));
    assert!(near(t.colour_spot(16).z, 0.292, 1e-9) && near(t.colour_spot(17).z, -0.292, 1e-9));
    assert_eq!(t.colour_spot(19), V2::ZERO);
    assert!(near(t.colour_spot(20).x, t.hx / 2.0, 1e-9));
    assert!(near(t.hx - t.colour_spot(BLACK).x, 0.324, 1e-9));
}

/// A ball rolled at the middle of any pocket drops; one rolled at a cushion doesn't.
#[test]
fn every_pocket_takes_a_ball() {
    for t in [Table::pool(), Table::snooker()] {
        for (i, pk) in t.pockets.iter().enumerate() {
            let from = pk.mouth * 0.5;
            for power in [0.15, 0.4, 0.9] {
                let mut balls = [Ball::off(); BALL_COUNT];
                balls[CUE] = Ball::at(if i % 3 == 1 { V2::ZERO } else { from });
                let d = pk.mouth - balls[CUE].pos;
                let shot = Shot { angle: d.z.atan2(d.x), power, spin_x: 0.0, spin_y: 0.0 };
                crate::physics::simulate(&mut balls, &shot, t, false);
                assert!(!balls[CUE].on_table, "{:?} pocket {i} at {power}: {:?}", t.kind, balls[CUE].pos);
            }
        }
    }
}

/// Millimeters of aim, 1 m from `pocket`, that put a ball in it: in all, and without touching a
/// jaw. The ball comes in `turn` radians off straight.
fn aim_room(t: &Table, pocket: usize, turn: f64, power: f64) -> (f64, f64) {
    let straight = if pocket == 4 { std::f64::consts::FRAC_PI_2 } else { std::f64::consts::FRAC_PI_4 };
    let base = straight + turn;
    let from = t.pockets[pocket].mouth - V2::from_angle(base);
    let (mut all, mut clean) = (0.0, 0.0);
    for i in -150..=150 {
        let mut balls = [Ball::off(); BALL_COUNT];
        balls[CUE] = Ball::at(from);
        let shot = Shot { angle: base + f64::from(i) * 0.0008, power, spin_x: 0.0, spin_y: 0.0 };
        let events = crate::physics::simulate(&mut balls, &shot, t, false).events;
        let fell = |e: &Event| matches!(e, Event::Pocket { pocket: p, .. } if usize::from(*p) == pocket);
        if events.iter().any(fell) {
            all += 0.8;
        }
        if events.first().is_some_and(fell) {
            clean += 0.8;
        }
    }
    (all, clean)
}

/// Without help from the jaws, snooker leaves less room, though its ball is smaller.
#[test]
fn snooker_pockets_are_tighter() {
    for (pocket, turn) in [(5, 0.0), (5, 0.35), (4, 0.0), (4, 0.35)] {
        let (pool, snooker) = (aim_room(Table::pool(), pocket, turn, 0.4), aim_room(Table::snooker(), pocket, turn, 0.4));
        println!("pocket {pocket} turn {turn}: pool {pool:.0?}, snooker {snooker:.0?}");
        assert!(snooker.1 < pool.1 && snooker.1 > 15.0);
    }
}

#[test]
fn a_passed_turn_should_leave_the_balls_and_the_score() {
    let mut g = Game::rack(Rules::EightBall, false).broken_by(0);
    let before = g.clone();
    g.pass_turn();
    assert_eq!((g.turn, g.phase, &g.balls), (1, before.phase, &before.balls));
    g.phase = Phase::Over;
    g.pass_turn();
    assert_eq!(g.turn, 1, "nothing to pass once it's over");
}

#[test]
fn a_passed_snooker_visit_should_start_on_a_red_again() {
    let mut g = Game::rack(Rules::SnookerSix, false).broken_by(0);
    let s = g.snooker.as_mut().unwrap();
    (s.on, s.scores) = (BallOn::Colour, [1, 0]);
    g.pass_turn();
    let s = g.snooker.as_ref().unwrap();
    assert_eq!((g.turn, s.on, s.scores), (1, BallOn::Red, [1, 0]));
}
