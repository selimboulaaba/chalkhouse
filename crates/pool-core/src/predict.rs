//! Aim guide: where the cue ball first makes contact and where both balls head next.

use crate::consts::*;
use crate::physics::Ball;
use crate::table::Table;
use crate::vec::{closest_on_segment, V2};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AimPrediction {
    /// Cue ball center at the moment of first contact.
    pub ghost: V2,
    pub hit_ball: Option<u8>,
    /// Direction the object ball takes (unit), when a ball is hit.
    pub object_dir: Option<V2>,
    /// Direction the cue ball deflects along (tangent line), when a ball is hit.
    pub cue_dir: Option<V2>,
    /// Reflected direction when the first contact is a cushion.
    pub rail_dir: Option<V2>,
}

const MARCH_STEP: f64 = 0.0015;
const MAX_RANGE: f64 = 3.2;

pub fn predict(balls: &[Ball; BALL_COUNT], table: &Table, angle: f64) -> AimPrediction {
    let c = balls[CUE].pos;
    let d = V2::from_angle(angle);

    let mut best_t = f64::MAX;
    let mut hit = None;
    for (id, b) in balls.iter().enumerate().skip(1) {
        if !b.on_table {
            continue;
        }
        // |c + d t - p|² = (2R)²
        let m = c - b.pos;
        let bq = m.dot(d);
        let cq = m.len_sq() - BALL_D * BALL_D;
        let disc = bq * bq - cq;
        if disc < 0.0 {
            continue;
        }
        let t = -bq - disc.sqrt();
        if t > 0.0 && t < best_t {
            best_t = t;
            hit = Some(id);
        }
    }

    let mut t = 0.0;
    let mut rail = None;
    let limit = best_t.min(MAX_RANGE);
    while t < limit {
        let p = c + d * t;
        if let Some(seg) = table.cushions.iter().find(|s| (p - closest_on_segment(p, s.a, s.b)).len_sq() < BALL_R * BALL_R) {
            let n = (p - closest_on_segment(p, seg.a, seg.b)).norm();
            rail = Some((t, d - n * (2.0 * d.dot(n))));
            break;
        }
        t += MARCH_STEP;
    }

    match (rail, hit) {
        (Some((rt, rdir)), _) if rt < best_t => AimPrediction {
            ghost: c + d * rt,
            hit_ball: None,
            object_dir: None,
            cue_dir: None,
            rail_dir: Some(rdir),
        },
        (_, Some(id)) => {
            let ghost = c + d * best_t;
            let n = (balls[id].pos - ghost).norm();
            let tangent = d - n * d.dot(n);
            AimPrediction {
                ghost,
                hit_ball: Some(id as u8),
                object_dir: Some(n),
                cue_dir: if tangent.len_sq() > 1e-9 { Some(tangent.norm()) } else { None },
                rail_dir: None,
            }
        }
        _ => AimPrediction { ghost: c + d * limit, hit_ball: None, object_dir: None, cue_dir: None, rail_dir: None },
    }
}
