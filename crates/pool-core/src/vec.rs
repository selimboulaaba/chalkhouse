use serde::{Deserialize, Serialize};
use std::ops::{Add, AddAssign, Mul, Neg, Sub, SubAssign};

/// 2D vector on the table plane: `x` is the long axis, `z` the short axis.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct V2 {
    pub x: f64,
    pub z: f64,
}

impl V2 {
    pub const ZERO: V2 = V2 { x: 0.0, z: 0.0 };

    pub const fn new(x: f64, z: f64) -> Self {
        Self { x, z }
    }
    pub fn dot(self, o: V2) -> f64 {
        self.x * o.x + self.z * o.z
    }
    pub fn len_sq(self) -> f64 {
        self.dot(self)
    }
    pub fn len(self) -> f64 {
        self.len_sq().sqrt()
    }
    pub fn norm(self) -> V2 {
        let l = self.len();
        if l > 0.0 {
            self * (1.0 / l)
        } else {
            V2::ZERO
        }
    }
    pub fn perp(self) -> V2 {
        V2::new(-self.z, self.x)
    }
    /// Unit vector for an angle. Uses [`sin_cos`] so server and browser agree bit for bit.
    pub fn from_angle(a: f64) -> V2 {
        let (s, c) = sin_cos(a);
        V2::new(c, s)
    }
}

/// Deterministic sin/cos built from + - * / only (platform libm differs between
/// native and wasm in the last bit, which would desync online games).
pub fn sin_cos(a: f64) -> (f64, f64) {
    use std::f64::consts::{FRAC_PI_2, TAU};
    if !a.is_finite() {
        return (0.0, 1.0);
    }
    let r = a - (a / TAU).round() * TAU; // [-π, π]
    let q = (r / FRAC_PI_2).round(); // quadrant -2..2
    let x = r - q * FRAC_PI_2; // [-π/4, π/4]
    let x2 = x * x;
    let s = x * (1.0 - x2 / 6.0 * (1.0 - x2 / 20.0 * (1.0 - x2 / 42.0 * (1.0 - x2 / 72.0 * (1.0 - x2 / 110.0 * (1.0 - x2 / 156.0))))));
    let c = 1.0 - x2 / 2.0 * (1.0 - x2 / 12.0 * (1.0 - x2 / 30.0 * (1.0 - x2 / 56.0 * (1.0 - x2 / 90.0 * (1.0 - x2 / 132.0)))));
    match (q as i64).rem_euclid(4) {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

/// Deterministic e^(−x) for x ≥ 0, built from + - * / only (same reason as [`sin_cos`]).
/// Halves the argument until it is ≤ 1/8, sums the Taylor series, then squares back.
/// Relative error is below 1e-13 over the range the simulation uses.
pub fn exp_neg(x: f64) -> f64 {
    if x.is_nan() || x <= 0.0 {
        return 1.0;
    }
    if x > 700.0 {
        return 0.0;
    }
    let mut y = x;
    let mut halvings = 0;
    while y > 0.125 {
        y *= 0.5;
        halvings += 1;
    }
    // e^(−y) to y^9: the next term is below 1e-17 for y ≤ 1/8.
    let mut r = 1.0 - y / 9.0;
    for k in (1..=8).rev() {
        r = 1.0 - y / f64::from(k) * r;
    }
    for _ in 0..halvings {
        r *= r;
    }
    r
}

impl Add for V2 {
    type Output = V2;
    fn add(self, o: V2) -> V2 {
        V2::new(self.x + o.x, self.z + o.z)
    }
}
impl Sub for V2 {
    type Output = V2;
    fn sub(self, o: V2) -> V2 {
        V2::new(self.x - o.x, self.z - o.z)
    }
}
impl Mul<f64> for V2 {
    type Output = V2;
    fn mul(self, s: f64) -> V2 {
        V2::new(self.x * s, self.z * s)
    }
}
impl Neg for V2 {
    type Output = V2;
    fn neg(self) -> V2 {
        V2::new(-self.x, -self.z)
    }
}
impl AddAssign for V2 {
    fn add_assign(&mut self, o: V2) {
        self.x += o.x;
        self.z += o.z;
    }
}
impl SubAssign for V2 {
    fn sub_assign(&mut self, o: V2) {
        self.x -= o.x;
        self.z -= o.z;
    }
}

/// Closest point to `p` on segment `a`–`b`.
pub fn closest_on_segment(p: V2, a: V2, b: V2) -> V2 {
    let ab = b - a;
    let t = ((p - a).dot(ab) / ab.len_sq()).clamp(0.0, 1.0);
    a + ab * t
}
