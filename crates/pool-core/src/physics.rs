//! Fixed-step ball physics: sliding → rolling → spinning → rest, ball–ball and
//! cushion collisions, pocket capture. The step loop uses only + - * /, `sqrt`,
//! `abs`, `min`/`max`, `signum` and comparisons, so native and wasm builds produce
//! bit-identical results.
//!
//! Models (constants, values and sources are in `consts.rs`):
//! - Cue strike: tip offset plus a 5° cue elevation (Leckie & Greenspan geometry, as
//!   in pooltool's `instantaneous_point`); squirt from Alciatore TP A.31.
//! - Cloth: sliding friction on the contact-point slip, rolling resistance and
//!   vertical-axis spin decay (pooltool `evolution`).
//! - Ball–ball: impulse with restitution and Coulomb friction on the 3D slip at the
//!   contact point with Alciatore's speed-dependent μ (pooltool
//!   `frictional_inelastic`, Alciatore TP A.14). Gives cut- and spin-induced throw
//!   and spin transfer to the object ball.
//! - Groups of touching balls (the break): simultaneous Hertz contacts, see `cluster`.
//! - Ball–cushion: Han 2005 impulse model with the contact above the equator,
//!   cushion friction and speed-dependent restitution (pooltool `han_2005`).
//! - Contacts are resolved at their time of impact inside the step: the bodies are
//!   moved back to the moment of contact, resolved, then advanced by the time left.
//!
//! The collision equations are ports of pooltool (https://github.com/ekiefl/pooltool,
//! Copyright Evan Kiefl and contributors, Apache-2.0). The code is a rewrite in this
//! crate's coordinate frame, not a copy.

use crate::cluster::Cluster;
use crate::consts::*;
use crate::sabotage::{apply_hazards, Hazard};
use crate::table::Table;
use crate::vec::{closest_on_segment, exp_neg, sin_cos, V2};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Ball {
    pub pos: V2,
    pub vel: V2,
    /// Angular velocity (wx, wy, wz), y is the vertical axis. The frame (x, y-up, z)
    /// is right-handed, so a positive `wy` turns x toward −z.
    pub w: [f64; 3],
    /// Orientation quaternion (x, y, z, w) — only used for rendering.
    pub q: [f64; 4],
    pub on_table: bool,
}

impl Ball {
    pub fn at(pos: V2) -> Self {
        Self { pos, vel: V2::ZERO, w: [0.0; 3], q: [0.0, 0.0, 0.0, 1.0], on_table: true }
    }
    pub fn off() -> Self {
        Self { on_table: false, ..Self::at(V2::ZERO) }
    }
    pub fn is_moving(&self) -> bool {
        self.on_table
            && (self.vel.len_sq() > 0.0 || self.w[0] != 0.0 || self.w[1] != 0.0 || self.w[2] != 0.0)
    }
    /// Velocity of the cloth contact point, v + ω × (−R·ŷ) (zero when rolling).
    fn contact_velocity(&self) -> V2 {
        V2::new(self.vel.x + BALL_R * self.w[2], self.vel.z - BALL_R * self.w[0])
    }
    fn set_rolling(&mut self) {
        self.w[0] = self.vel.z / BALL_R;
        self.w[2] = -self.vel.x / BALL_R;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    /// Direction of travel of the cue ball, radians in the x/z plane.
    pub angle: f64,
    /// 0..1
    pub power: f64,
    /// Tip offset, -1..1 (right english is positive).
    pub spin_x: f64,
    /// Tip offset, -1..1 (follow is positive, draw negative).
    pub spin_y: f64,
}

impl Shot {
    pub fn sanitized(self) -> Shot {
        let finite = |v: f64| if v.is_finite() { v } else { 0.0 };
        let (mut sx, mut sy) = (finite(self.spin_x), finite(self.spin_y));
        let m = (sx * sx + sy * sy).sqrt();
        if m > 1.0 {
            sx /= m;
            sy /= m;
        }
        Shot {
            angle: finite(self.angle),
            power: finite(self.power).clamp(0.0, 1.0),
            spin_x: sx,
            spin_y: sy,
        }
    }
}

/// A thrown object hits a rolling ball during a shot.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Knock {
    /// Simulation step (of `DT`) at which it lands, counted from the strike.
    pub step: u32,
    pub ball: u8,
    /// Change in the ball's velocity (m/s).
    pub dv: V2,
}

impl Knock {
    /// Seconds after the strike.
    pub fn t(&self) -> f64 {
        f64::from(self.step) * DT
    }

    /// None if it makes no sense; otherwise with the push capped at `MAX_KNOCK`.
    pub fn sanitized(self) -> Option<Knock> {
        if usize::from(self.ball) >= BALL_COUNT || !self.dv.x.is_finite() || !self.dv.z.is_finite() {
            return None;
        }
        let limit = |v: f64| v.clamp(-1e3, 1e3);
        let dv = V2::new(limit(self.dv.x), limit(self.dv.z));
        let len = dv.len();
        Some(Knock { dv: if len > MAX_KNOCK { dv * (MAX_KNOCK / len) } else { dv }, ..self })
    }

    fn apply(&self, balls: &mut [Ball; BALL_COUNT]) {
        let Some(k) = self.sanitized() else { return };
        let ball = &mut balls[usize::from(k.ball)];
        // Only rolling balls can be redirected; one at rest holds its place.
        if ball.on_table && ball.vel.len() > KNOCK_MIN_SPEED {
            ball.vel += k.dv;
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Event {
    BallBall { t: f64, a: u8, b: u8, speed: f64 },
    Cushion { t: f64, ball: u8, speed: f64 },
    Pocket { t: f64, ball: u8, pocket: u8 },
}

impl Event {
    pub fn t(&self) -> f64 {
        match *self {
            Event::BallBall { t, .. } | Event::Cushion { t, .. } | Event::Pocket { t, .. } => t,
        }
    }
}

/// 60 Hz playback frames, flat: per frame `[t, (x, z, qx, qy, qz, qw, on_table) × 16]`.
pub const FRAME_STRIDE: usize = 1 + BALL_COUNT * 7;

#[derive(Debug, Clone, Default)]
pub struct SimResult {
    pub frames: Vec<f32>,
    pub events: Vec<Event>,
    pub duration: f64,
}

/// Squirt angle tangent for a side offset `a` (in ball radii), Alciatore TP A.31:
/// `tan α = (5/2)·a·√(1−a²) / (1 + m_ball/m_end + (5/2)·(1−a²))`.
pub fn squirt_tan(a: f64) -> f64 {
    let ca = (1.0 - a * a).max(0.0);
    2.5 * a * ca.sqrt() / (1.0 + SQUIRT_MASS_RATIO + 2.5 * ca)
}

/// Cue ball speed (m/s) for a center hit at `power` 0..1: nearly linear up to about 60 %,
/// so ordinary shots stay easy to control, then rising steeply to a power break.
pub fn center_hit_speed(power: f64) -> f64 {
    let p2 = power * power;
    power * (STROKE_SPEED + (MAX_CUE_SPEED - STROKE_SPEED) * p2 * p2)
}

/// Puts velocity and spin on the cue ball from a cue strike.
///
/// The tip offset `(a, b)` is measured perpendicular to the cue line, in ball radii
/// (right english `a > 0`, follow `b > 0`). With the cue elevated by θ, the impulse
/// per unit mass `J` points along `u = d·cosθ − up·sinθ`, and the angular impulse is
/// `r × J·u = J·R·(−b·right + a·sinθ·d + a·cosθ·up)`, so `ω = 5/(2R)·J·(…)`.
/// The `a·sinθ` term (spin about the travel axis) is what makes the ball swerve
/// while it slides. The horizontal speed keeps the original power curve
/// (`J·cosθ = speed`); the vertical part of the impulse goes into the slate.
pub fn strike(cue: &mut Ball, shot: &Shot) {
    let s = shot.sanitized();
    let dir = V2::from_angle(s.angle);
    // Shooter's right is dir × up in this right-handed (x, y-up, z) frame.
    let right = dir.perp();
    let a = s.spin_x * MAX_TIP_OFFSET;
    let b = s.spin_y * MAX_TIP_OFFSET;
    // Off-center hits transfer slightly less linear momentum.
    let speed = center_hit_speed(s.power) * (1.0 - 0.25 * (s.spin_x * s.spin_x + s.spin_y * s.spin_y) * MAX_TIP_OFFSET);

    // Squirt: the tip pushes the ball away from the english side.
    cue.vel = (dir - right * squirt_tan(a)).norm() * speed;

    let (sin_e, cos_e) = sin_cos(CUE_ELEVATION);
    let k = 2.5 * (speed / cos_e) / BALL_R;
    let w_right = -k * b;
    let w_fwd = k * a * sin_e;
    let w_up = k * a * cos_e;
    cue.w = [w_right * right.x + w_fwd * dir.x, w_up, w_right * right.z + w_fwd * dir.z];
}

/// Cloth friction and orientation over `dt`. The caller moves the ball.
fn integrate_motion(ball: &mut Ball, dt: f64) {
    let u = ball.contact_velocity();
    let u_len = u.len();
    let slide_dv = 3.5 * MU_SLIDE * GRAVITY * dt;

    if u_len > slide_dv {
        // Sliding: kinetic friction opposes the slip of the contact point. The slip
        // shrinks at 7/2·μ_s·g, so natural roll arrives after 2|u|/(7·μ_s·g).
        let un = u * (1.0 / u_len);
        let dv = MU_SLIDE * GRAVITY * dt;
        ball.vel -= un * dv;
        let dw = 2.5 * MU_SLIDE * GRAVITY * dt / BALL_R;
        ball.w[0] += un.z * dw;
        ball.w[2] -= un.x * dw;
    } else {
        // Rolling: constant rolling resistance μ_r·g along the velocity.
        let s = ball.vel.len();
        let roll_dv = MU_ROLL * GRAVITY * dt;
        if s <= roll_dv {
            ball.vel = V2::ZERO;
        } else {
            ball.vel -= ball.vel * (roll_dv / s);
        }
        ball.set_rolling();
    }

    // Spinning: vertical-axis spin decays at a constant rate, independent of the rest.
    let spin_dw = SPIN_DECEL * dt;
    if ball.w[1].abs() <= spin_dw {
        ball.w[1] = 0.0;
    } else {
        ball.w[1] -= spin_dw * ball.w[1].signum();
    }

    if ball.vel.len_sq() < REST_SPEED * REST_SPEED * 0.01 && ball.contact_velocity().len() < slide_dv {
        ball.vel = V2::ZERO;
        ball.w[0] = 0.0;
        ball.w[2] = 0.0;
    }

    // Orientation: q' = q + dt/2 · (0, w) ⊗ q
    let [wx, wy, wz] = ball.w;
    let [qx, qy, qz, qw] = ball.q;
    let h = 0.5 * dt;
    let nx = qx + h * (wx * qw + wy * qz - wz * qy);
    let ny = qy + h * (wy * qw + wz * qx - wx * qz);
    let nz = qz + h * (wz * qw + wx * qy - wy * qx);
    let nw = qw - h * (wx * qx + wy * qy + wz * qz);
    let n = (nx * nx + ny * ny + nz * nz + nw * nw).sqrt();
    ball.q = [nx / n, ny / n, nz / n, nw / n];
}

type V3 = [f64; 3];

fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn dot3(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Alciatore's ball–ball friction, μ(v) = a + b·e^(−c·v) (TP A.14).
fn ball_ball_friction(slip_speed: f64) -> f64 {
    BALL_FRICTION_A + BALL_FRICTION_B * exp_neg(BALL_FRICTION_C * slip_speed)
}

/// Impulse exchange between two touching balls of equal mass. `n` is the unit
/// normal from `a` to `b`. Returns the normal approach speed (≤ 0: separating,
/// nothing applied).
///
/// Normal: `J_n = (1+e)/2 · u_n` per unit mass. Tangential: Coulomb friction on the
/// full 3D slip of the contact point, `u = (v_a − v_b) + (ω_a + ω_b) × R·n`, capped
/// at the impulse that stops the slip (`|u_t|/7`: the effective inverse mass of the
/// pair at the contact is 2·(1 + 5/2)). The vertical part of the friction impulse
/// is absorbed by the cloth (no jumps) but its torque is kept. Both balls get the
/// same Δω, which is the spin transferred to the object ball.
/// After pooltool `resolve/ball_ball/frictional_inelastic`.
fn resolve_ball_ball(a: &mut Ball, b: &mut Ball, n: V2) -> f64 {
    let un = (a.vel - b.vel).dot(n);
    if un <= 0.0 {
        return un;
    }
    let jn = 0.5 * (1.0 + BALL_RESTITUTION) * un;

    apply_ball_friction(a, b, n, jn);
    a.vel -= n * jn;
    b.vel += n * jn;
    un
}

/// Friction part of a ball–ball impulse `jn` (per unit mass) along `n`; see
/// [`resolve_ball_ball`]. Call it before the normal part is applied.
pub(crate) fn apply_ball_friction(a: &mut Ball, b: &mut Ball, n: V2, jn: f64) {
    let n3 = [n.x, 0.0, n.z];
    let dv = [a.vel.x - b.vel.x, 0.0, a.vel.z - b.vel.z];
    let un = dot3(dv, n3);
    let ws = [a.w[0] + b.w[0], a.w[1] + b.w[1], a.w[2] + b.w[2]];
    let spin = cross(ws, [n3[0] * BALL_R, 0.0, n3[2] * BALL_R]);
    let u = [dv[0] + spin[0], dv[1] + spin[1], dv[2] + spin[2]];
    let ut = [u[0] - un * n3[0], u[1], u[2] - un * n3[2]];
    let ut_len = dot3(ut, ut).sqrt();
    if ut_len <= 1e-9 {
        return;
    }
    // Impulse on `a` (per unit mass); `b` receives the opposite.
    let s = (ball_ball_friction(ut_len) * jn).min(ut_len / 7.0) / ut_len;
    let pt = [-ut[0] * s, -ut[1] * s, -ut[2] * s];
    // Δω = r × P / I with r = R·n and I = 2/5·R² (unit mass).
    let tq = cross(n3, pt);
    let k = 2.5 / BALL_R;
    for (axis, t) in tq.iter().enumerate() {
        a.w[axis] += k * t;
        b.w[axis] += k * t;
    }
    a.vel += V2::new(pt[0], pt[2]);
    b.vel -= V2::new(pt[0], pt[2]);
}

/// How far back in time (clamped to `DT`) two overlapping, approaching balls first
/// touched: the positive root of |d − Δv·s|² = (2R)², in the stable form
/// `s = −2c / (b + √(b² − 4ac))`.
fn ball_ball_back_time(d: V2, dv: V2) -> f64 {
    let a = dv.len_sq();
    let b = -2.0 * d.dot(dv);
    let c = d.len_sq() - BALL_D * BALL_D;
    let disc = (b * b - 4.0 * a * c).max(0.0);
    let den = b + disc.sqrt();
    if den <= 0.0 {
        return 0.0;
    }
    (-2.0 * c / den).clamp(0.0, DT)
}

/// Upper bound on sequential contact resolutions in one step (the break needs a few).
const MAX_CONTACT_PASSES: usize = 48;

/// Resolves ball–ball contacts at their time of impact, earliest first. `t_end` is
/// the time at the end of the current step.
fn collide_balls(balls: &mut [Ball; BALL_COUNT], t_end: f64, events: &mut Vec<Event>) {
    for _ in 0..MAX_CONTACT_PASSES {
        let moving: [bool; BALL_COUNT] = std::array::from_fn(|k| balls[k].is_moving());
        let mut earliest: Option<(usize, usize, f64)> = None;
        for i in 0..BALL_COUNT {
            if !balls[i].on_table {
                continue;
            }
            for j in (i + 1)..BALL_COUNT {
                if !balls[j].on_table || (!moving[i] && !moving[j]) {
                    continue;
                }
                let d = balls[j].pos - balls[i].pos;
                let dist_sq = d.len_sq();
                if dist_sq >= BALL_D * BALL_D || dist_sq == 0.0 {
                    continue;
                }
                let dv = balls[j].vel - balls[i].vel;
                if d.dot(dv) >= 0.0 {
                    // Overlapping but not approaching: only separate them.
                    let dist = dist_sq.sqrt();
                    let push = d * ((BALL_D - dist) * 0.5 / dist);
                    balls[i].pos -= push;
                    balls[j].pos += push;
                    continue;
                }
                let s = ball_ball_back_time(d, dv);
                if earliest.is_none_or(|(_, _, es)| s > es) {
                    earliest = Some((i, j, s));
                }
            }
        }
        let Some((i, j, s)) = earliest else { return };

        let (lo, hi) = balls.split_at_mut(j);
        let (a, b) = (&mut lo[i], &mut hi[0]);
        // Back both balls up to the moment of contact.
        a.pos -= a.vel * s;
        b.pos -= b.vel * s;
        let d = b.pos - a.pos;
        let dist = d.len();
        let n = if dist > 0.0 { d * (1.0 / dist) } else { V2::new(1.0, 0.0) };
        // Remove any overlap the linear back-up could not (clamped to one step).
        if dist < BALL_D {
            let push = n * ((BALL_D - dist) * 0.5);
            a.pos -= push;
            b.pos += push;
        }
        let speed = resolve_ball_ball(a, b, n);
        // Advance through the rest of the step with the new velocities.
        a.pos += a.vel * s;
        b.pos += b.vel * s;
        if speed > 0.0 {
            events.push(Event::BallBall { t: t_end - s, a: i as u8, b: j as u8, speed });
        }
    }
}

/// Cushion restitution falls with the normal impact speed (Mathavan et al. 2010 trend).
fn cushion_restitution(vn: f64) -> f64 {
    (CUSHION_E0 - CUSHION_E_SLOPE * vn).clamp(CUSHION_E_MIN, CUSHION_E_MAX)
}

/// Han 2005 ball–cushion impulse. `n` is the unit normal pointing from the cushion
/// into the table; the ball must be approaching (`vel·n < 0`). Returns the normal
/// impact speed.
///
/// Works in the rail frame X = into the cushion, Y = along it, Z = up. The contact
/// is at angle θ above the equator, sin θ = h/R − 1. Slip at the contact (Han eq. 14):
///   s_x = v_X·sinθ + R·ω_Y,  s_y = −v_Y − R·ω_Z·cosθ + R·ω_X·sinθ,
/// normal impulse P_z = (1+e)·v_X·cosθ, tangential impulse s/A when the contact
/// sticks (A = 7/2 per unit mass), otherwise μ·P_z along the slip (eqs. 17–20).
/// P is mapped back to the rail frame (eqs. 21–22) and applied to v and ω (eq. 23).
/// The vertical linear impulse goes into the slate.
/// Port of pooltool `physics/resolve/ball_cushion/han_2005/model.py`.
fn resolve_cushion(ball: &mut Ball, n: V2) -> f64 {
    let ax = -n; // X axis, into the cushion
    let ay = V2::new(ax.z, -ax.x); // Y = up × X keeps (X, Y, Z-up) right-handed
    let vx = ball.vel.dot(ax);
    let vy = ball.vel.dot(ay);
    let wx = ball.w[0] * ax.x + ball.w[2] * ax.z;
    let wy = ball.w[0] * ay.x + ball.w[2] * ay.z;
    let wz = ball.w[1];

    let sin_t = CUSHION_SIN_THETA;
    let cos_t = (1.0 - sin_t * sin_t).sqrt();
    let e = cushion_restitution(vx);

    let sx = vx * sin_t + BALL_R * wy;
    let sy = -vy - BALL_R * wz * cos_t + BALL_R * wx * sin_t;
    let a_inv = 3.5;
    let pz_e = (1.0 + e) * vx * cos_t;
    let s_len = (sx * sx + sy * sy).sqrt();
    let (pxe, pye) = if s_len / a_inv <= CUSHION_FRICTION * pz_e {
        (sx / a_inv, sy / a_inv)
    } else {
        let k = CUSHION_FRICTION * pz_e / s_len;
        (k * sx, k * sy)
    };
    let px = -pxe * sin_t - pz_e * cos_t;
    let py = pye;
    let pz = pxe * cos_t - pz_e * sin_t;

    let vx2 = vx + px;
    let vy2 = vy + py;
    let k = 2.5 / BALL_R; // R / I per unit mass
    let wx2 = wx - k * py * sin_t;
    let wy2 = wy + k * (px * sin_t - pz * cos_t);
    let wz2 = wz + k * py * cos_t;

    ball.vel = ax * vx2 + ay * vy2;
    ball.w = [wx2 * ax.x + wy2 * ay.x, wz2, wx2 * ax.z + wy2 * ay.z];
    vx
}

/// Cushion and jaw contacts, resolved at their time of impact. `t_end` is the time
/// at the end of the current step.
fn collide_cushions(ball: &mut Ball, idx: usize, table: &Table, t_end: f64, events: &mut Vec<Event>) {
    if in_open_table(ball.pos) {
        return;
    }
    for seg in &table.cushions {
        let c = closest_on_segment(ball.pos, seg.a, seg.b);
        let d = ball.pos - c;
        let dist_sq = d.len_sq();
        if dist_sq >= BALL_R * BALL_R || dist_sq == 0.0 {
            continue;
        }
        let dist = dist_sq.sqrt();
        let n = d * (1.0 / dist);
        let vn = ball.vel.dot(n);
        if vn >= 0.0 {
            ball.pos = c + n * BALL_R;
            continue;
        }
        // Time since first contact along the normal; back up to it.
        let s = ((BALL_R - dist) / -vn).clamp(0.0, DT);
        ball.pos -= ball.vel * s;
        let speed = resolve_cushion(ball, n);
        ball.pos += ball.vel * s;
        // Make sure the ball ends outside the cushion (matters at jaw corners).
        let c2 = closest_on_segment(ball.pos, seg.a, seg.b);
        let d2 = ball.pos - c2;
        if d2.len_sq() < BALL_R * BALL_R {
            ball.pos = c2 + d2.norm() * BALL_R;
        }
        events.push(Event::Cushion { t: t_end - s, ball: idx as u8, speed });
    }
}

/// Clearance from the cushion lines inside which no cushion, jaw or pocket can be
/// touched (pockets reach at most ~31 mm inside the cushion lines, see
/// `tests::open_table_margin_clears_pockets_and_cushions`).
pub(crate) const OPEN_TABLE_MARGIN: f64 = BALL_R + 0.012;

/// Broad phase: true when the ball is well clear of every cushion and pocket.
fn in_open_table(p: V2) -> bool {
    p.x.abs() < HX - OPEN_TABLE_MARGIN && p.z.abs() < HZ - OPEN_TABLE_MARGIN
}

fn check_pocket(ball: &mut Ball, idx: usize, table: &Table, t: f64, events: &mut Vec<Event>) {
    let p = ball.pos;
    if in_open_table(p) {
        return;
    }
    let captured = table
        .pockets
        .iter()
        .position(|pk| (pk.center - p).len_sq() < pk.radius * pk.radius);
    let in_throat = p.x.abs() > HX + THROAT_LIMIT || p.z.abs() > HZ + THROAT_LIMIT;
    let pocket = match (captured, in_throat) {
        (Some(i), _) => i,
        (None, true) => table.nearest_pocket(p),
        _ => return,
    };
    ball.on_table = false;
    ball.vel = V2::ZERO;
    ball.w = [0.0; 3];
    ball.pos = table.pockets[pocket].center;
    events.push(Event::Pocket { t, ball: idx as u8, pocket: pocket as u8 });
}

fn push_frame(frames: &mut Vec<f32>, t: f64, balls: &[Ball; BALL_COUNT]) {
    frames.push(t as f32);
    for b in balls {
        frames.extend_from_slice(&[
            b.pos.x as f32,
            b.pos.z as f32,
            b.q[0] as f32,
            b.q[1] as f32,
            b.q[2] as f32,
            b.q[3] as f32,
            if b.on_table { 1.0 } else { 0.0 },
        ]);
    }
}

/// Strikes the cue ball and runs a clean table until everything is at rest.
pub fn simulate(balls: &mut [Ball; BALL_COUNT], shot: &Shot, table: &Table, record_frames: bool) -> SimResult {
    strike(&mut balls[CUE], shot);
    run(balls, &[], table, record_frames)
}

/// Runs the table until everything is at rest, from whatever velocities the balls have.
pub fn run(balls: &mut [Ball; BALL_COUNT], hazards: &[Hazard], table: &Table, record_frames: bool) -> SimResult {
    run_knocked(balls, hazards, &[], table, record_frames)
}

/// Like [`run`], with thrown objects hitting balls on the way. `knocks` must be in order of
/// `step`. Everything before the first one plays out exactly as without it.
pub fn run_knocked(
    balls: &mut [Ball; BALL_COUNT],
    hazards: &[Hazard],
    knocks: &[Knock],
    table: &Table,
    record_frames: bool,
) -> SimResult {
    let mut knocks = knocks.iter().peekable();
    let mut out = SimResult::default();
    let mut t = 0.0;
    let mut step: u32 = 0;
    let mut cluster = Cluster::default();
    let mut pairs = Vec::with_capacity(BALL_COUNT * 3);
    if record_frames {
        push_frame(&mut out.frames, t, balls);
    }
    while t < MAX_SIM_TIME {
        let t_end = t + DT;
        while let Some(k) = knocks.next_if(|k| k.step <= step) {
            k.apply(balls);
        }
        for b in balls.iter_mut().filter(|b| b.is_moving()) {
            integrate_motion(b, DT);
        }
        let grouped = cluster.step(balls, &mut pairs, t, &mut out.events);
        for (i, b) in balls.iter_mut().enumerate() {
            if b.is_moving() {
                if !grouped {
                    b.pos += b.vel * DT;
                }
                if !hazards.is_empty() {
                    apply_hazards(b, hazards, t, DT);
                }
                collide_cushions(b, i, table, t_end, &mut out.events);
                check_pocket(b, i, table, t, &mut out.events);
            }
        }
        if !grouped {
            collide_balls(balls, t_end, &mut out.events);
        }
        t = t_end;
        step += 1;
        if record_frames && step.is_multiple_of(FRAME_EVERY) {
            push_frame(&mut out.frames, t, balls);
        }
        if step.is_multiple_of(12) && !balls.iter().any(Ball::is_moving) {
            break;
        }
    }
    cluster.finish(&mut out.events);
    // Group contacts are reported when they end; put everything back in time order.
    out.events.sort_by(|a, b| a.t().total_cmp(&b.t()));
    for b in balls.iter_mut() {
        b.vel = V2::ZERO;
        b.w = [0.0; 3];
    }
    if record_frames {
        push_frame(&mut out.frames, t, balls);
    }
    out.duration = t;
    out
}
