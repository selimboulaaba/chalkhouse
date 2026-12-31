//! Fixed-step ball physics: sliding → rolling → spinning → rest, ball–ball and
//! cushion collisions, pocket capture. The step loop uses only + - * / and sqrt,
//! so native and wasm builds produce identical results.

use crate::consts::*;
use crate::table::Table;
use crate::vec::{closest_on_segment, V2};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Ball {
    pub pos: V2,
    pub vel: V2,
    /// Angular velocity (wx, wy, wz), y is the vertical axis.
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
    /// Velocity of the cloth contact point (zero when rolling).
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

/// Puts velocity and spin on the cue ball from a cue strike.
pub fn strike(cue: &mut Ball, shot: &Shot) {
    let s = shot.sanitized();
    let dir = V2::from_angle(s.angle);
    let a = s.spin_x * MAX_TIP_OFFSET * BALL_R;
    let b = s.spin_y * MAX_TIP_OFFSET * BALL_R;
    // Off-center hits transfer slightly less linear momentum.
    let speed = MAX_CUE_SPEED * s.power * (1.0 - 0.25 * (s.spin_x * s.spin_x + s.spin_y * s.spin_y) * MAX_TIP_OFFSET);
    cue.vel = dir * speed;
    let k = 5.0 * speed / (2.0 * BALL_R * BALL_R);
    // Follow/draw about the horizontal axis perpendicular to travel; natural roll at b = 2R/5.
    cue.w[0] = dir.z * k * b;
    cue.w[2] = -dir.x * k * b;
    // Right english spins clockwise seen from above (negative y).
    cue.w[1] = -k * a;
}

fn integrate_motion(ball: &mut Ball, dt: f64) {
    let u = ball.contact_velocity();
    let u_len = u.len();
    let slide_dv = 3.5 * MU_SLIDE * GRAVITY * dt;

    if u_len > slide_dv {
        let un = u * (1.0 / u_len);
        let dv = MU_SLIDE * GRAVITY * dt;
        ball.vel -= un * dv;
        let dw = 2.5 * MU_SLIDE * GRAVITY * dt / BALL_R;
        ball.w[0] += un.z * dw;
        ball.w[2] -= un.x * dw;
    } else {
        let s = ball.vel.len();
        let roll_dv = MU_ROLL * GRAVITY * dt;
        if s <= roll_dv {
            ball.vel = V2::ZERO;
        } else {
            ball.vel -= ball.vel * (roll_dv / s);
        }
        ball.set_rolling();
    }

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

    ball.pos += ball.vel * dt;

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

fn collide_balls(balls: &mut [Ball; BALL_COUNT], t: f64, events: &mut Vec<Event>) {
    for i in 0..BALL_COUNT {
        if !balls[i].on_table {
            continue;
        }
        for j in (i + 1)..BALL_COUNT {
            if !balls[j].on_table || (!balls[i].is_moving() && !balls[j].is_moving()) {
                continue;
            }
            let d = balls[j].pos - balls[i].pos;
            let dist_sq = d.len_sq();
            if dist_sq >= BALL_D * BALL_D || dist_sq == 0.0 {
                continue;
            }
            let dist = dist_sq.sqrt();
            let n = d * (1.0 / dist);
            let rel = (balls[i].vel - balls[j].vel).dot(n);
            // Separate overlap regardless, resolve velocity only when approaching.
            let push = n * ((BALL_D - dist) * 0.5);
            balls[i].pos -= push;
            balls[j].pos += push;
            if rel <= 0.0 {
                continue;
            }
            let jimp = 0.5 * (1.0 + BALL_RESTITUTION) * rel;
            balls[i].vel -= n * jimp;
            balls[j].vel += n * jimp;
            events.push(Event::BallBall { t, a: i as u8, b: j as u8, speed: rel });
        }
    }
}

fn collide_cushions(ball: &mut Ball, idx: usize, table: &Table, t: f64, events: &mut Vec<Event>) {
    for seg in &table.cushions {
        let c = closest_on_segment(ball.pos, seg.a, seg.b);
        let d = ball.pos - c;
        let dist_sq = d.len_sq();
        if dist_sq >= BALL_R * BALL_R || dist_sq == 0.0 {
            continue;
        }
        let dist = dist_sq.sqrt();
        let n = d * (1.0 / dist);
        ball.pos = c + n * BALL_R;
        let vn = ball.vel.dot(n);
        if vn >= 0.0 {
            continue;
        }
        let tangent = n.perp();
        let mut vt = ball.vel.dot(tangent) * CUSHION_TANGENT_KEEP;
        // Running/reverse english bends the rebound along the rail.
        vt += ball.w[1] * BALL_R * CUSHION_SPIN_TRANSFER;
        ball.w[1] *= CUSHION_SPIN_KEEP;
        ball.vel = n * (-vn * CUSHION_RESTITUTION) + tangent * vt;
        // The nose sits above center, which kills most follow/draw.
        ball.w[0] *= 0.4;
        ball.w[2] *= 0.4;
        events.push(Event::Cushion { t, ball: idx as u8, speed: -vn });
    }
}

fn check_pocket(ball: &mut Ball, idx: usize, table: &Table, t: f64, events: &mut Vec<Event>) {
    let p = ball.pos;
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

/// Strikes the cue ball and runs the table until everything is at rest.
pub fn simulate(balls: &mut [Ball; BALL_COUNT], shot: &Shot, table: &Table, record_frames: bool) -> SimResult {
    let mut out = SimResult::default();
    strike(&mut balls[CUE], shot);
    let mut t = 0.0;
    let mut step: u32 = 0;
    if record_frames {
        push_frame(&mut out.frames, t, balls);
    }
    while t < MAX_SIM_TIME {
        for (i, b) in balls.iter_mut().enumerate() {
            if b.is_moving() {
                integrate_motion(b, DT);
                collide_cushions(b, i, table, t, &mut out.events);
                check_pocket(b, i, table, t, &mut out.events);
            }
        }
        collide_balls(balls, t, &mut out.events);
        t += DT;
        step += 1;
        if record_frames && step.is_multiple_of(FRAME_EVERY) {
            push_frame(&mut out.frames, t, balls);
        }
        if step.is_multiple_of(12) && !balls.iter().any(Ball::is_moving) {
            break;
        }
    }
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
