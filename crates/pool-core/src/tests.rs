use crate::consts::*;
use crate::physics::{simulate, strike, Ball, Event, Shot};
use crate::rules::{Foul, Game, Group, Phase, Rules};
use crate::table::{Table, THROAT_LIMIT};
use crate::vec::{sin_cos, V2};

// The pool table, which most of these tests are played on.
const HX: f64 = 1.27;
const HZ: f64 = 0.635;
const BALL_R: f64 = 0.028_575;
const BALL_D: f64 = BALL_R * 2.0;
const HEAD_SPOT_X: f64 = -HX / 2.0;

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
    let table = Table::pool();
    let mut balls = empty_table();
    let sim = simulate(&mut balls, &Shot { angle: 0.3, power: 0.6, spin_x: 0.0, spin_y: 0.0 }, table, true);
    assert!(sim.duration < MAX_SIM_TIME);
    assert!(balls[CUE].vel.len() == 0.0);
    assert!(sim.events.iter().any(|e| matches!(e, Event::Cushion { .. })));
}

#[test]
fn straight_shot_pockets_ball_in_corner() {
    let table = Table::pool();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    balls[1] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    let angle = dir.z.atan2(dir.x);
    let sim = simulate(&mut balls, &Shot { angle, power: 0.4, spin_x: 0.0, spin_y: 0.0 }, table, false);
    assert!(sim.events.iter().any(|e| matches!(e, Event::Pocket { ball: 1, pocket: 5, .. })), "{:?}", sim.events);
}

#[test]
fn draw_shot_brings_cue_ball_back() {
    let table = Table::pool();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(-0.3, 0.0));
    balls[1] = Ball::at(V2::new(0.2, 0.0));
    simulate(&mut balls, &Shot { angle: 0.0, power: 0.5, spin_x: 0.0, spin_y: -1.0 }, table, false);
    assert!(balls[CUE].pos.x < 0.1, "cue ended at {:?}", balls[CUE].pos);
}

#[test]
// Soft enough that the cue ball stops short of following its target into the pocket.
fn follow_shot_pushes_cue_ball_forward() {
    let (contact, end, dir) = straight_into_corner(0.45, 0.2, 1.0);
    let travel = (end - contact).dot(dir);
    assert!(travel > 0.1, "cue ball followed {travel} m");
}

#[test]
fn break_spreads_the_rack_and_is_deterministic() {
    let shot = Shot { angle: 0.0, power: 1.0, spin_x: 0.0, spin_y: 0.0 };
    let mut a = Game::new();
    let mut b = Game::new();
    let (sa, _) = a.apply_shot(&shot, true).unwrap();
    let (sb, _) = b.apply_shot(&shot, true).unwrap();
    assert_eq!(sa.frames, sb.frames);
    let moved = (1..BALL_COUNT).filter(|&i| a.balls[i].pos != Game::new().balls[i].pos).count();
    assert!(moved >= 10, "only {moved} balls moved");
    assert!(a.phase != Phase::Break);
}

#[test]
fn scratch_gives_ball_in_hand_to_opponent() {
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.kitchen_only = false;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(HX - 0.3, HZ - 0.3));
    g.balls[3] = Ball::at(V2::new(-0.5, -0.3));
    let dir = (V2::new(HX, HZ) - g.balls[CUE].pos).norm();
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, false).unwrap();
    assert_eq!(out.foul, Some(Foul::Scratch));
    assert_eq!(g.turn, 1);
    assert!(g.ball_in_hand);
    assert!(g.balls[CUE].on_table);
}

#[test]
fn pocketing_assigns_groups_and_keeps_turn() {
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[11] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[2] = Ball::at(V2::new(-0.8, -0.4));
    g.balls[EIGHT] = Ball::at(V2::new(-0.8, 0.4));
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, false).unwrap();
    assert!(out.groups_assigned, "{out:?}");
    assert_eq!(g.groups, Some([Group::Stripes, Group::Solids]));
    assert!(out.continues);
    assert_eq!(g.turn, 0);
}

#[test]
fn early_eight_loses() {
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.groups = Some([Group::Solids, Group::Stripes]);
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[EIGHT] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[2] = Ball::at(V2::new(-0.8, -0.4));
    let (_, out) = g.apply_shot(&Shot { angle: dir.z.atan2(dir.x), power: 0.4, spin_x: 0.0, spin_y: 0.0 }, false).unwrap();
    assert_eq!(out.winner, Some(1));
    assert_eq!(g.phase, Phase::Over);
}

#[test]
fn bot_finds_an_easy_pot() {
    let mut g = Game::new();
    g.phase = Phase::Play;
    g.ball_in_hand = false;
    g.balls = empty_table();
    g.balls[CUE] = Ball::at(V2::new(0.4, 0.15));
    let dir = (V2::new(HX, HZ) - V2::new(0.4, 0.15)).norm();
    g.balls[3] = Ball::at(V2::new(0.4, 0.15) + dir * 0.3);
    g.balls[12] = Ball::at(V2::new(-0.9, -0.4));
    g.balls[EIGHT] = Ball::at(V2::new(-0.8, 0.4));
    let mv = crate::bot::choose(&g, crate::bot::BotLevel::Hard, 7);
    let (_, out) = g.apply_shot(&mv.shot, false).unwrap();
    assert!(!out.pocketed.is_empty(), "{out:?}");
}

#[test]
fn full_bot_game_terminates() {
    let mut g = Game::new();
    let mut shots = 0;
    while g.phase != Phase::Over && shots < 200 {
        let mv = crate::bot::choose(&g, crate::bot::BotLevel::Medium, shots as u64 + 1);
        if let Some(p) = mv.place {
            g.place_cue(p).unwrap();
        }
        g.apply_shot(&mv.shot, false).unwrap();
        shots += 1;
    }
    assert_eq!(g.phase, Phase::Over, "game did not finish in {shots} shots");
}

// ---------------------------------------------------------------------------
// Real-world expectations
// ---------------------------------------------------------------------------

/// Full-ball hit on a ball that then drops in the corner, so it cannot rebound into
/// the cue ball. Returns the cue ball position at contact, at rest, and the shot line.
fn straight_into_corner(gap: f64, power: f64, spin_y: f64) -> (V2, V2, V2) {
    let table = Table::pool();
    let start = V2::new(0.2, 0.0);
    let dir = (V2::new(HX, HZ) - start).norm();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(start);
    balls[1] = Ball::at(start + dir * gap);
    let shot = Shot { angle: dir.z.atan2(dir.x), power, spin_x: 0.0, spin_y };
    let sim = simulate(&mut balls, &shot, table, false);
    assert!(!balls[1].on_table, "object ball should drop: {:?}", sim.events);
    assert!(balls[CUE].on_table, "cue ball scratched: {:?}", sim.events);
    (start + dir * (gap - BALL_D), balls[CUE].pos, dir)
}

fn frame_ball(frame: &[f32], ball: usize) -> V2 {
    V2::new(f64::from(frame[1 + ball * 7]), f64::from(frame[2 + ball * 7]))
}

/// Direction of `ball` from `from` to `from + span` seconds.
fn heading(frames: &[f32], ball: usize, from: f64, span: f64) -> V2 {
    let at = |t: f64| {
        let f = frames.chunks(crate::FRAME_STRIDE).find(|f| f64::from(f[0]) >= t).expect("frame");
        frame_ball(f, ball)
    };
    (at(from + span) - at(from)).norm()
}

/// A center-ball full hit from close range stops dead: equal masses swap velocity.
#[test]
fn stop_shot_stops_the_cue_ball() {
    let (contact, end, _) = straight_into_corner(0.12, 0.35, 0.0);
    let moved = (end - contact).len();
    assert!(moved < 0.05, "cue ball moved {moved} m after contact");
}

/// Maximum draw at medium power from about half a meter comes back roughly 0.3-1.2 m.
#[test]
fn medium_draw_comes_back_a_believable_distance() {
    let table = Table::pool();
    let mut balls = empty_table();
    balls[CUE] = Ball::at(V2::new(-0.6, 0.0));
    balls[1] = Ball::at(V2::new(-0.1, 0.0));
    simulate(&mut balls, &Shot { angle: 0.0, power: 0.4, spin_x: 0.0, spin_y: -1.0 }, table, false);
    let back = (-0.1 - BALL_D) - balls[CUE].pos.x;
    assert!((0.3..1.2).contains(&back), "drew back {back} m");
}

/// Half-ball cuts are thrown 0.5-4 degrees off the line of centers, toward the cue
/// ball's direction of travel (Alciatore TP A.14 and his throw plots).
#[test]
fn half_ball_cut_is_thrown() {
    let table = Table::pool();
    for power in [0.15, 0.25, 0.5] {
        let mut balls = empty_table();
        balls[CUE] = Ball::at(V2::new(-0.5, 0.0));
        balls[1] = Ball::at(V2::new(0.0, BALL_R));
        let sim = simulate(&mut balls, &Shot { angle: 0.0, power, spin_x: 0.0, spin_y: 0.0 }, table, true);
        let line = V2::new(3.0f64.sqrt() * BALL_R, BALL_R).norm();
        let dir = heading(&sim.frames, 1, sim.events[0].t() + 0.02, 0.08);
        let throw = -(line.x * dir.z - line.z * dir.x).asin().to_degrees();
        assert!((0.5..4.0).contains(&throw), "power {power}: thrown {throw} deg");
    }
}

/// Running english opens the rebound angle, reverse english closes it.
#[test]
fn english_changes_the_rebound_angle() {
    let table = Table::pool();
    // Angle from the rail normal just after a 45 degree approach to the +z rail.
    let rebound = |spin_x: f64| {
        let mut balls = empty_table();
        balls[CUE] = Ball::at(V2::new(-0.9, 0.0));
        let shot = Shot { angle: std::f64::consts::FRAC_PI_4, power: 0.3, spin_x, spin_y: 0.0 };
        let sim = simulate(&mut balls, &shot, table, true);
        let d = heading(&sim.frames, CUE, sim.events[0].t() + 0.01, 0.06);
        d.x.atan2(-d.z).to_degrees()
    };
    // Going +x into the +z rail, left english runs along with the ball.
    let (running, plain, reverse) = (rebound(-1.0), rebound(0.0), rebound(1.0));
    assert!(running > plain + 3.0, "running {running}, plain {plain}");
    assert!(reverse < plain - 1.0, "reverse {reverse}, plain {plain}");
}

/// Full right english squirts the cue ball 0.5-3 degrees to the left of the aim line.
#[test]
fn right_english_squirts_left() {
    let mut cue = Ball::at(V2::ZERO);
    strike(&mut cue, &Shot { angle: 0.0, power: 0.5, spin_x: 1.0, spin_y: 0.0 }, BALL_R);
    // Shooting along +x the shooter's right is +z.
    let left = (-cue.vel.z).atan2(cue.vel.x).to_degrees();
    assert!((0.5..3.0).contains(&left), "squirt {left} deg");
}

/// The server sends the game as JSON and the browser replays the shot: both must agree
/// to the bit.
#[test]
fn json_round_trip_keeps_shots_identical() {
    let mut a = Game::new();
    a.apply_shot(&Shot { angle: 0.01, power: 0.95, spin_x: 0.1, spin_y: 0.2 }, false).unwrap();
    let mut b: Game = serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
    if a.ball_in_hand {
        let spot = V2::new(HEAD_SPOT_X, 0.1);
        a.place_cue(spot).unwrap();
        b.place_cue(spot).unwrap();
    }
    let shot = Shot { angle: 0.7, power: 0.6, spin_x: -0.4, spin_y: -0.3 };
    let (sa, _) = a.apply_shot(&shot, true).unwrap();
    let (sb, _) = b.apply_shot(&shot, true).unwrap();
    assert_eq!(sa.frames, sb.frames);
    assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
}

/// The broad phase may only skip balls that cannot touch a cushion or a pocket.
#[test]
fn open_table_margin_clears_pockets_and_cushions() {
    for table in [Table::pool(), Table::snooker()] {
        let (x, z) = (table.hx - table.open_margin(), table.hz - table.open_margin());
        let clamp = |p: V2| V2::new(p.x.clamp(-x, x), p.z.clamp(-z, z));
        for pk in &table.pockets {
            assert!((pk.center - clamp(pk.center)).len() >= pk.radius, "pocket at {:?}", pk.center);
        }
        for seg in &table.cushions {
            for i in 0..=20 {
                let p = seg.a + (seg.b - seg.a) * (f64::from(i) / 20.0);
                assert!((p - clamp(p)).len() >= table.ball_r, "cushion at {p:?}");
            }
        }
    }
}

/// Balls never end up outside the cushions without being pocketed, at any speed.
#[test]
fn balls_stay_on_the_table() {
    for rules in [Rules::EightBall, Rules::Snooker] {
        let t = rules.table();
        for i in 0..60 {
            let mut g = Game::rack(rules, false);
            g.apply_shot(&Shot { angle: f64::from(i) * 0.02 - 0.6, power: 1.0, spin_x: 0.0, spin_y: 0.0 }, false).unwrap();
            for (k, b) in g.balls.iter().enumerate().filter(|(_, b)| b.on_table) {
                assert!(
                    b.pos.x.abs() < t.hx + THROAT_LIMIT && b.pos.z.abs() < t.hz + THROAT_LIMIT,
                    "{rules:?} break {i}: ball {k} at {:?}",
                    b.pos
                );
            }
        }
    }
}

/// A full-power break opens the whole rack: most balls reach a rail and travel far, not
/// just the two corner balls. Averaged over small aim differences.
#[test]
fn full_power_break_scatters_the_rack() {
    let table = Table::pool();
    let start = Game::new().balls;
    let (mut railed, mut travel, mut on_table) = (0, 0.0, 0);
    let breaks = 20;
    for i in 0..breaks {
        let mut balls = start;
        let angle = (f64::from(i) - 9.5) * 0.0008;
        let sim = simulate(&mut balls, &Shot { angle, power: 1.0, spin_x: 0.0, spin_y: 0.0 }, table, false);
        railed += (1..BALL_COUNT)
            .filter(|&k| sim.events.iter().any(|e| matches!(e, Event::Cushion { ball, .. } if usize::from(*ball) == k)))
            .count();
        for k in (1..BALL_COUNT).filter(|&k| balls[k].on_table) {
            travel += (balls[k].pos - start[k].pos).len();
            on_table += 1;
        }
    }
    let railed = railed as f64 / f64::from(breaks);
    let travel = travel / f64::from(on_table);
    assert!(railed >= 9.0, "only {railed} balls reached a rail");
    assert!(travel >= 0.7, "balls ended only {travel} m from the rack on average");
}

/// Shooting into a frozen pair in line: the far ball takes nearly all the speed, no
/// momentum or energy appears from nowhere, and nothing stays stuck together.
#[test]
fn frozen_line_passes_the_hit_on() {
    let table = Table::pool();
    for power in [0.1, 0.4, 1.0] {
        let mut balls = empty_table();
        balls[CUE] = Ball::at(V2::new(-0.3, 0.0));
        balls[1] = Ball::at(V2::ZERO);
        balls[2] = Ball::at(V2::new(BALL_D + 1e-5, 0.0));
        let sim = simulate(&mut balls, &Shot { angle: 0.0, power, spin_x: 0.0, spin_y: 0.0 }, table, true);
        let hit = |x: u8, y: u8| {
            sim.events.iter().find_map(|e| match *e {
                Event::BallBall { t, a, b, speed } if (a, b) == (x, y) => Some((t, speed)),
                _ => None,
            })
        };
        let (t, incoming) = hit(0, 1).expect("cue ball hits");
        let speed = |ball: usize| {
            let f: Vec<_> = sim.frames.chunks(crate::FRAME_STRIDE).filter(|f| f64::from(f[0]) > t + 0.01).take(2).collect();
            (frame_ball(f[1], ball) - frame_ball(f[0], ball)).len() / f64::from(f[1][0] - f[0][0])
        };
        let (cue, near, far) = (speed(0), speed(1), speed(2));
        assert!(far > 0.8 * incoming && far < incoming, "power {power}: far ball {far} of {incoming}");
        assert!(near < 0.25 * incoming, "power {power}: near ball {near} of {incoming}");
        assert!(cue * cue + near * near + far * far < incoming * incoming, "power {power}: energy grew");
    }
}

/// Events come out in time order even though group contacts are reported when they end.
#[test]
fn break_events_are_in_time_order_and_start_with_the_cue_ball() {
    let table = Table::pool();
    let mut balls = Game::new().balls;
    let sim = simulate(&mut balls, &Shot { angle: 0.0, power: 1.0, spin_x: 0.0, spin_y: 0.0 }, table, false);
    assert!(sim.events.windows(2).all(|w| w[0].t() <= w[1].t()));
    assert!(matches!(sim.events[0], Event::BallBall { a: 0, b: 1, .. }), "{:?}", sim.events[0]);
}
