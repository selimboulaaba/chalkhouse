//! Table geometry: cushion segments, pocket jaws and pocket capture points.

use crate::consts::*;
use crate::vec::V2;
use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Segment {
    pub a: V2,
    pub b: V2,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Pocket {
    pub center: V2,
    pub radius: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Table {
    pub cushions: Vec<Segment>,
    pub pockets: [Pocket; 6],
}

impl Table {
    pub fn standard() -> Self {
        let mut cushions = Vec::with_capacity(18);
        let jaw = JAW_LEN / std::f64::consts::SQRT_2;

        for &sz in &[-1.0_f64, 1.0] {
            let z = HZ * sz;
            // Long rails: two segments each, split by the side pocket.
            for &sx in &[-1.0_f64, 1.0] {
                let corner_end = V2::new(sx * (HX - CORNER_CUT), z);
                let side_end = V2::new(sx * SIDE_HALF_MOUTH, z);
                cushions.push(Segment { a: corner_end, b: side_end });
                // Corner jaw, parallel to the pocket's diagonal.
                cushions.push(Segment {
                    a: corner_end,
                    b: corner_end + V2::new(sx * jaw, sz * jaw),
                });
                // Side jaw, slightly converging into the pocket.
                cushions.push(Segment {
                    a: side_end,
                    b: side_end + V2::new(-sx * 0.008, sz * JAW_LEN),
                });
            }
        }
        for &sx in &[-1.0_f64, 1.0] {
            let x = HX * sx;
            let a = V2::new(x, -(HZ - CORNER_CUT));
            let b = V2::new(x, HZ - CORNER_CUT);
            cushions.push(Segment { a, b });
            for &sz in &[-1.0_f64, 1.0] {
                let end = V2::new(x, sz * (HZ - CORNER_CUT));
                cushions.push(Segment {
                    a: end,
                    b: end + V2::new(sx * jaw, sz * jaw),
                });
            }
        }

        let c = CORNER_POCKET_OFFSET;
        let r = POCKET_CAPTURE_R;
        let pockets = [
            Pocket { center: V2::new(-HX - c, -HZ - c), radius: r },
            Pocket { center: V2::new(0.0, -HZ - SIDE_POCKET_OFFSET), radius: r },
            Pocket { center: V2::new(HX + c, -HZ - c), radius: r },
            Pocket { center: V2::new(-HX - c, HZ + c), radius: r },
            Pocket { center: V2::new(0.0, HZ + SIDE_POCKET_OFFSET), radius: r },
            Pocket { center: V2::new(HX + c, HZ + c), radius: r },
        ];
        Self { cushions, pockets }
    }

    pub fn nearest_pocket(&self, p: V2) -> usize {
        let mut best = 0;
        let mut best_d = f64::MAX;
        for (i, pk) in self.pockets.iter().enumerate() {
            let d = (pk.center - p).len_sq();
            if d < best_d {
                best_d = d;
                best = i;
            }
        }
        best
    }

    /// True if a ball center at `p` is on the playing surface (inside cushion noses).
    pub fn inside_playfield(p: V2) -> bool {
        p.x.abs() <= HX - BALL_R && p.z.abs() <= HZ - BALL_R
    }
}

/// Standard rack: 1 at the apex on the foot spot, 8 in the center,
/// one solid and one stripe in the back corners.
pub fn rack_positions() -> [(usize, V2); 15] {
    const ROWS: [&[usize]; 5] = [&[1], &[10, 2], &[3, 8, 11], &[12, 4, 13, 5], &[6, 14, 7, 15, 9]];
    let gap = 1e-5;
    let dx = (BALL_D + gap) * 0.866_025_403_784_438_6; // cos 30°
    let mut out = [(0usize, V2::ZERO); 15];
    let mut i = 0;
    for (row, ids) in ROWS.iter().enumerate() {
        let n = ids.len() as f64;
        for (k, &id) in ids.iter().enumerate() {
            let z = (k as f64 - (n - 1.0) / 2.0) * (BALL_D + gap);
            out[i] = (id, V2::new(FOOT_SPOT_X + row as f64 * dx, z));
            i += 1;
        }
    }
    out
}
