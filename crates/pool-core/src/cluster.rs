//! Simultaneous ball–ball contacts (the break, frozen balls, combinations).
//!
//! Resolving a tight rack one pair at a time with instantaneous impulses sends the
//! blow down single-file chains, like a Newton's cradle: the two corner balls leave
//! with all the energy and the rest of the rack barely moves. Real balls stay in
//! contact for about 0.3 ms (Alciatore, Billiards Digest, January 2017), longer than
//! the shock takes to reach the next ball, so everybody pushes on everybody at once.
//!
//! While balls touch in a group, the step is therefore split into micro-steps and each
//! contact is a damped Hertz spring, `F = K·δ^(3/2) + C·δ^(1/4)·δ̇`, with the same
//! Coulomb friction as the instantaneous model. The damping term gives a restitution
//! that does not depend on speed (Tsuji 1992; Antypov & Elliott 2011). Isolated
//! two-ball hits keep the instantaneous model, which gives the same result for a pair.
//!
//! Same determinism rule as `physics`: only + - * / and `sqrt`.

use crate::consts::*;
use crate::physics::{apply_ball_friction, Ball, Event};
use crate::table::Table;
use crate::vec::V2;

type Pair = (usize, usize);

#[derive(Clone, Copy)]
struct Contact {
    since: f64,
    /// Normal impulse so far, per unit mass.
    impulse: f64,
}

/// Contacts in progress; they can last over several steps.
#[derive(Default)]
pub(crate) struct Cluster {
    active: bool,
    contacts: [[Option<Contact>; BALL_COUNT]; BALL_COUNT],
}

fn gap(a: &Ball, b: &Ball, ball_d: f64) -> f64 {
    (b.pos - a.pos).len() - ball_d
}

/// Closest pairs first in index order, near enough to touch within one step.
fn near_pairs(balls: &[Ball; BALL_COUNT], ball_d: f64, out: &mut Vec<Pair>) {
    out.clear();
    let reach = ball_d + CLUSTER_REACH;
    for i in 0..BALL_COUNT {
        for j in (i + 1)..BALL_COUNT {
            if balls[i].on_table && balls[j].on_table && (balls[j].pos - balls[i].pos).len_sq() < reach * reach {
                out.push((i, j));
            }
        }
    }
}

/// True if a pair is about to collide while one of the two has a third ball so close
/// that it is reached before the first contact is over.
fn group_hit_ahead(balls: &[Ball; BALL_COUNT], ball_d: f64, pairs: &[Pair]) -> bool {
    pairs.iter().any(|&(i, j)| {
        let d = balls[j].pos - balls[i].pos;
        let approach = -(balls[j].vel - balls[i].vel).dot(d) / d.len();
        if approach <= 0.0 || gap(&balls[i], &balls[j], ball_d) > approach * DT {
            return false;
        }
        let near = FROZEN_GAP + approach * CONTACT_TIME;
        pairs.iter().any(|&(k, l)| {
            let shares_one = (k == i || k == j) != (l == i || l == j);
            shares_one && gap(&balls[k], &balls[l], ball_d) < near
        })
    })
}

impl Cluster {
    /// Moves all balls through one step of length `DT` if a group contact is under way or
    /// about to start. Returns false, touching nothing, when the ordinary step will do.
    pub(crate) fn step(
        &mut self,
        balls: &mut [Ball; BALL_COUNT],
        table: &Table,
        pairs: &mut Vec<Pair>,
        t: f64,
        events: &mut Vec<Event>,
    ) -> bool {
        let ball_d = table.ball_d();
        near_pairs(balls, ball_d, pairs);
        if !self.active && (pairs.len() < 2 || !group_hit_ahead(balls, ball_d, pairs)) {
            return false;
        }
        let h = DT / f64::from(MICRO_STEPS);
        for m in 0..MICRO_STEPS {
            for b in balls.iter_mut().filter(|b| b.on_table) {
                b.pos += b.vel * h;
            }
            let now = t + h * f64::from(m + 1);
            // Forces come from one snapshot of the positions, so no pair goes first.
            for &(i, j) in pairs.iter() {
                self.push_apart(balls, table, (i, j), now, h, events);
            }
        }
        self.active = pairs.iter().any(|&(i, j)| gap(&balls[i], &balls[j], ball_d) < -RESIDUAL_OVERLAP);
        if !self.active {
            self.finish(events);
        }
        true
    }

    fn push_apart(&mut self, balls: &mut [Ball; BALL_COUNT], table: &Table, (i, j): Pair, now: f64, h: f64, events: &mut Vec<Event>) {
        let ball_d = table.ball_d();
        let (lo, hi) = balls.split_at_mut(j);
        let (a, b) = (&mut lo[i], &mut hi[0]);
        let d = b.pos - a.pos;
        let dist_sq = d.len_sq();
        if dist_sq >= ball_d * ball_d || dist_sq == 0.0 {
            if let Some(c) = self.contacts[i][j].take() {
                events.push(hit(i, j, c));
            }
            return;
        }
        let dist = dist_sq.sqrt();
        let n: V2 = d * (1.0 / dist);
        let depth = ball_d - dist;
        let root = depth.sqrt();
        let approach = (a.vel - b.vel).dot(n);
        // Per unit mass. Balls never pull on each other.
        let accel = table.hertz_k * depth * root + table.hertz_c * root.sqrt() * approach;
        let jn = (accel * h).max(0.0);
        apply_ball_friction(a, b, n, jn, table.ball_r);
        a.vel -= n * jn;
        b.vel += n * jn;
        self.contacts[i][j].get_or_insert(Contact { since: now, impulse: 0.0 }).impulse += jn;
    }

    /// Reports the contacts still open.
    pub(crate) fn finish(&mut self, events: &mut Vec<Event>) {
        #[allow(clippy::needless_range_loop)] // i and j are ball numbers, not just positions
        for i in 0..BALL_COUNT {
            for j in (i + 1)..BALL_COUNT {
                if let Some(c) = self.contacts[i][j].take() {
                    events.push(hit(i, j, c));
                }
            }
        }
    }
}

/// The speed reported is that of the two-ball hit with the same impulse.
fn hit(i: usize, j: usize, c: Contact) -> Event {
    Event::BallBall { t: c.since, a: i as u8, b: j as u8, speed: c.impulse / (0.5 * (1.0 + BALL_RESTITUTION)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The spring contact between two lone balls must agree with the instantaneous model:
    /// restitution e at any speed, momentum kept, contact lasting a few tenths of a ms.
    #[test]
    fn hertz_pair_matches_the_restitution() {
        for (table, v) in [Table::pool(), Table::snooker()].into_iter().flat_map(|t| [0.05, 0.5, 2.0, 7.0, 11.0].map(|v| (t, v))) {
            let mut balls = [Ball::off(); BALL_COUNT];
            balls[0] = Ball::at(V2::new(-table.ball_d(), 0.0));
            balls[1] = Ball::at(V2::ZERO);
            balls[0].vel = V2::new(v, 0.0);
            let mut c = Cluster::default();
            let mut events = Vec::new();
            let h = DT / f64::from(MICRO_STEPS);
            let mut touching = 0;
            for m in 0..2000 {
                for b in &mut balls[..2] {
                    b.pos += b.vel * h;
                }
                c.push_apart(&mut balls, table, (0, 1), f64::from(m) * h, h, &mut events);
                touching += usize::from(c.contacts[0][1].is_some());
            }
            let e = (balls[1].vel.x - balls[0].vel.x) / v;
            assert!((e - BALL_RESTITUTION).abs() < 0.01, "e = {e} at {v} m/s");
            assert!((balls[0].vel.x + balls[1].vel.x - v).abs() < 1e-9);
            let ms = touching as f64 * h * 1e3;
            assert!((0.15..0.9).contains(&ms), "contact lasted {ms} ms at {v} m/s");
            assert!(matches!(events[..], [Event::BallBall { speed, .. }] if (speed / v - 1.0).abs() < 0.01));
        }
    }
}
