//! The tables: playing surface, cushions, pockets, spots and balls of each game.
//!
//! Pool is a 9-ft table to the WPA equipment specifications (wpapool.com). Snooker is a
//! full-size table to section 1 of the WPBSA rules (wpbsa.com). Those rules don't give pocket
//! sizes (fitters use templates), so the snooker pockets follow the table measured for pooltool,
//! with the corners opened to the usual 86 mm.

use crate::consts::*;
use crate::rules::Rules;
use crate::snooker::{BLACK, YELLOW};
use crate::vec::{sin_cos, V2};
use serde::Serialize;
use std::sync::LazyLock;

const INCH: f64 = 0.0254;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Segment {
    pub a: V2,
    pub b: V2,
}

/// The hole in the slate: a ball whose center gets inside falls.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Pocket {
    pub center: V2,
    pub radius: f64,
    /// Where to aim to pot a ball here.
    pub mouth: V2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TableKind {
    Pool,
    Snooker,
}

/// Origin in the middle, x along the table, +x toward the foot (top) cushion. Meters.
#[derive(Debug, Clone, Serialize)]
pub struct Table {
    pub kind: TableKind,
    /// Half the playing surface, between cushion noses.
    pub hx: f64,
    pub hz: f64,
    pub ball_r: f64,
    /// Floor to cloth.
    pub bed_height: f64,
    /// Cloth to the top of the wooden rail.
    pub rail_top: f64,
    /// Cloth to the cushion nose.
    pub nose_height: f64,
    /// Nose to the wood behind it.
    pub cushion_width: f64,
    /// Head string, or the baulk line in snooker.
    pub baulk_x: f64,
    /// The D. 0 in pool.
    pub d_radius: f64,
    /// Foot spot, or the pink spot in snooker.
    pub foot_x: f64,
    pub black_x: f64,
    /// Nose line of each of the six cushions, with the jaws at both ends.
    pub rails: Vec<Vec<V2>>,
    /// The same, cut into straight pieces.
    #[serde(skip)]
    pub cushions: Vec<Segment>,
    pub pockets: [Pocket; 6],
    /// sin θ of the nose contact above the ball's equator: nose height / R − 1.
    #[serde(skip)]
    pub cushion_sin: f64,
    #[serde(skip)]
    pub cushion_friction: f64,
    #[serde(skip)]
    pub hertz_k: f64,
    #[serde(skip)]
    pub hertz_c: f64,
}

/// One kind of pocket opening: two jaws facing each other.
struct Opening {
    /// Along the cushion, from the corner (or the middle) to where nose and jaw lines cross.
    cut: f64,
    /// How far the jaw turns away from the nose line, radians.
    turn: f64,
    /// Radius of the curve from one to the other. 0: a sharp point, as in pool.
    curve: f64,
    /// Length of the jaw from the crossing.
    len: f64,
    /// Center of the hole in the slate, past the cushion line (on both axes in a corner).
    hole_out: f64,
    hole_r: f64,
}

/// A jaw from where it leaves the nose line to deep in the pocket. `along` points down the
/// cushion to the pocket, `out` away from the table, `cross` is where the two lines meet.
fn jaw(cross: V2, along: V2, out: V2, o: &Opening) -> Vec<V2> {
    const PIECES: u32 = 10;
    let (sin, cos) = sin_cos(o.turn);
    let dir = along * cos + out * sin;
    let mut pts = Vec::new();
    // Length of the tangents from the crossing to the ends of the curve: r·tan(turn/2).
    let tangent = o.curve * sin / (1.0 + cos);
    if o.curve > 0.0 {
        for i in 0..=PIECES {
            let (s, c) = sin_cos(o.turn * f64::from(i) / f64::from(PIECES));
            pts.push(cross - along * tangent + along * (o.curve * s) + out * (o.curve * (1.0 - c)));
        }
    } else {
        pts.push(cross);
    }
    if o.len > tangent + 1e-6 {
        pts.push(cross + dir * o.len);
    }
    pts
}

/// Cushions in the order back-left, back-right, front-left, front-right, left, right.
fn rails(hx: f64, hz: f64, corner: &Opening, side: &Opening) -> Vec<Vec<V2>> {
    let join = |first: Vec<V2>, second: Vec<V2>| first.into_iter().rev().chain(second).collect::<Vec<V2>>();
    let mut out = Vec::with_capacity(6);
    for sz in [-1.0, 1.0] {
        for sx in [-1.0, 1.0] {
            let away = V2::new(0.0, sz);
            out.push(join(
                jaw(V2::new(sx * side.cut, sz * hz), V2::new(-sx, 0.0), away, side),
                jaw(V2::new(sx * (hx - corner.cut), sz * hz), V2::new(sx, 0.0), away, corner),
            ));
        }
    }
    for sx in [-1.0, 1.0] {
        let end = |sz: f64| jaw(V2::new(sx * hx, sz * (hz - corner.cut)), V2::new(0.0, sz), V2::new(sx, 0.0), corner);
        out.push(join(end(-1.0), end(1.0)));
    }
    out
}

fn pockets(hx: f64, hz: f64, corner: &Opening, side: &Opening) -> [Pocket; 6] {
    std::array::from_fn(|i| {
        let sz = if i < 3 { -1.0 } else { 1.0 };
        let sx = (i % 3) as f64 - 1.0;
        if sx == 0.0 {
            Pocket { center: V2::new(0.0, sz * (hz + side.hole_out)), radius: side.hole_r, mouth: V2::new(0.0, sz * (hz + 0.011)) }
        } else {
            let at = |d: f64| V2::new(sx * (hx + d), sz * (hz + d));
            Pocket { center: at(corner.hole_out), radius: corner.hole_r, mouth: at(0.0) }
        }
    })
}

static POOL: LazyLock<Table> = LazyLock::new(Table::build_pool);
static SNOOKER: LazyLock<Table> = LazyLock::new(Table::build_snooker);

/// Anything further than this past a cushion line is inside a pocket throat.
pub const THROAT_LIMIT: f64 = 0.034;

impl Table {
    pub fn pool() -> &'static Table {
        &POOL
    }

    pub fn snooker() -> &'static Table {
        &SNOOKER
    }

    /// 9-ft table: 100 × 50 inches between the noses, 2¼ inch balls.
    fn build_pool() -> Table {
        let (hx, hz, ball_r) = (50.0 * INCH, 25.0 * INCH, 1.125 * INCH);
        // 4 9/16 inch mouth (4½ to 4⅝ allowed), 142° cut, 1½ inch shelf (1 to 2¼).
        let corner = Opening {
            cut: 4.5625 * INCH / std::f64::consts::SQRT_2,
            turn: 38_f64.to_radians(),
            curve: 0.0,
            len: 0.085,
            hole_out: 0.0353,
            hole_r: 0.07,
        };
        // 5 1/16 inch mouth (5 to 5⅛ allowed), 104° cut, 3/16 inch shelf (0 to ⅜).
        let side = Opening { cut: 5.0625 * INCH / 2.0, turn: 76_f64.to_radians(), curve: 0.0, len: 0.055, hole_out: 0.0608, hole_r: 0.056 };
        Table::build(
            Table {
                kind: TableKind::Pool,
                hx,
                hz,
                ball_r,
                bed_height: 30.0 * INCH, // 29¼ to 31 allowed
                rail_top: 0.043,
                nose_height: 0.635 * 2.0 * ball_r, // 62.5 to 64.5 % of the ball
                cushion_width: 2.0 * INCH,
                baulk_x: -hx / 2.0,
                d_radius: 0.0,
                foot_x: hx / 2.0,
                black_x: 0.0,
                rails: rails(hx, hz, &corner, &side),
                cushions: Vec::new(),
                pockets: pockets(hx, hz, &corner, &side),
                cushion_sin: 0.0,
                // pooltool `f_c = 0.2`.
                cushion_friction: 0.2,
                hertz_k: HERTZ_K_POOL,
                hertz_c: 0.0,
            },
        )
    }

    /// Full-size table: 11 ft 8½ in × 5 ft 10 in, 52.5 mm balls, 2 ft 10 in to the top of the
    /// rail, baulk line at 29 in, 11½ in D, black 12¾ in from the top cushion.
    fn build_snooker() -> Table {
        let (hx, hz, ball_r) = (3.569 / 2.0, 1.778 / 2.0, 0.052_5 / 2.0);
        // Rounded jaws, unlike pool: 83.3 mm apart in the throat, 86 mm at the fall of the slate.
        let corner = Opening {
            cut: 0.083_3 / std::f64::consts::SQRT_2,
            turn: 45_f64.to_radians(),
            curve: 0.0889,
            len: 0.075,
            hole_out: 0.067_35 / std::f64::consts::SQRT_2,
            hole_r: 0.0889,
        };
        // The middle fall is 3.5 inches wide, as a fitter's template has it, just behind the nose line.
        let side = Opening { cut: 0.084_57 / 2.0, turn: 90_f64.to_radians(), curve: 0.0669, len: 0.0669, hole_out: 0.050_5, hole_r: 0.044_45 };
        let rail_top = 0.048;
        Table::build(
            Table {
                kind: TableKind::Snooker,
                hx,
                hz,
                ball_r,
                bed_height: 0.864 - rail_top,
                rail_top,
                // 7R/5 (Mathavan et al. 2010).
                nose_height: 1.4 * ball_r,
                cushion_width: 0.047_63,
                baulk_x: -hx + 0.737,
                d_radius: 0.292,
                foot_x: hx / 2.0,
                black_x: hx - 0.324,
                rails: rails(hx, hz, &corner, &side),
                cushions: Vec::new(),
                pockets: pockets(hx, hz, &corner, &side),
                cushion_sin: 0.0,
                // Mathavan et al. 2010 measured 0.14–0.21 on a snooker cushion.
                cushion_friction: 0.14,
                hertz_k: HERTZ_K_SNOOKER,
                hertz_c: 0.0,
            },
        )
    }

    /// Fills in what follows from the rest.
    fn build(mut t: Table) -> Table {
        t.cushions = t.rails.iter().flat_map(|r| r.windows(2).map(|w| Segment { a: w[0], b: w[1] })).collect();
        t.cushion_sin = t.nose_height / t.ball_r - 1.0;
        t.hertz_c = HERTZ_ALPHA * (t.hertz_k / 2.0).sqrt();
        t
    }

    pub fn ball_d(&self) -> f64 {
        self.ball_r * 2.0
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
    pub fn inside_playfield(&self, p: V2) -> bool {
        p.x.abs() <= self.hx - self.ball_r && p.z.abs() <= self.hz - self.ball_r
    }

    /// Broad phase: true when a ball at `p` is well clear of every cushion, jaw and pocket (see
    /// `tests::open_table_margin_clears_pockets_and_cushions`).
    pub fn is_open(&self, p: V2) -> bool {
        let margin = self.open_margin();
        p.x.abs() < self.hx - margin && p.z.abs() < self.hz - margin
    }

    pub(crate) fn open_margin(&self) -> f64 {
        self.ball_r + 0.012
    }

    /// Where a snooker colour belongs. Seen from the baulk end, yellow is on the right.
    pub fn colour_spot(&self, id: usize) -> V2 {
        match id {
            16 => V2::new(self.baulk_x, self.d_radius),
            17 => V2::new(self.baulk_x, -self.d_radius),
            18 => V2::new(self.baulk_x, 0.0),
            19 => V2::ZERO,
            20 => V2::new(self.foot_x, 0.0),
            _ => V2::new(self.black_x, 0.0),
        }
    }

    /// Tight rows of balls, the first one on `apex`, widening or narrowing toward the foot rail.
    fn rack_rows(&self, rows: &[&[usize]], apex: f64) -> Vec<(usize, V2)> {
        let pitch = self.ball_d() + 1e-5;
        let dx = pitch * 0.866_025_403_784_438_6; // cos 30°
        let mut out = Vec::with_capacity(21);
        for (row, ids) in rows.iter().enumerate() {
            let n = ids.len() as f64;
            for (k, &id) in ids.iter().enumerate() {
                let z = (k as f64 - (n - 1.0) / 2.0) * pitch;
                out.push((id, V2::new(apex + row as f64 * dx, z)));
            }
        }
        out
    }

    /// Object balls at the start of a game.
    pub fn rack(&self, rules: Rules) -> Vec<(usize, V2)> {
        const REDS: [&[usize]; 5] = [&[1], &[2, 3], &[4, 5, 6], &[7, 8, 9, 10], &[11, 12, 13, 14, 15]];
        match rules {
            // 8 in the center, one solid and one stripe in the back corners.
            Rules::EightBall => self.rack_rows(&[&[1], &[10, 2], &[3, 8, 11], &[12, 4, 13, 5], &[6, 14, 7, 15, 9]], self.foot_x),
            // 1 in front, 9 in the center.
            Rules::NineBall => self.rack_rows(&[&[1], &[4, 2], &[6, 9, 7], &[3, 5], &[8]], self.foot_x),
            // Reds as close behind the pink as they get without touching it, colours on their spots.
            Rules::Snooker | Rules::SnookerTen | Rules::SnookerSix => {
                let mut out = self.rack_rows(&REDS[..rules.red_rows()], self.foot_x + self.ball_d() + 0.001);
                out.extend((YELLOW..=BLACK).map(|id| (id, self.colour_spot(id))));
                out
            }
        }
    }
}
