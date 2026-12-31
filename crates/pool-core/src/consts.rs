//! Every tunable number for the table and the simulation lives here.
//! Units: meters, seconds, kilograms. Table plane is x (long axis) / z, y is up.

pub const BALL_R: f64 = 0.028_575;
pub const BALL_D: f64 = BALL_R * 2.0;
pub const BALL_COUNT: usize = 16;
pub const CUE: usize = 0;
pub const EIGHT: usize = 8;

/// 9-ft table playing surface, measured between cushion noses.
pub const TABLE_L: f64 = 2.54;
pub const TABLE_W: f64 = 1.27;
pub const HX: f64 = TABLE_L / 2.0;
pub const HZ: f64 = TABLE_W / 2.0;

/// Distance along each rail, from the corner, where the cushion nose ends.
pub const CORNER_CUT: f64 = 0.082;
/// Half of the side pocket mouth.
pub const SIDE_HALF_MOUTH: f64 = 0.066;
/// How far the pocket jaws extend past the cushion line.
pub const JAW_LEN: f64 = 0.065;

pub const CORNER_POCKET_OFFSET: f64 = 0.022;
pub const SIDE_POCKET_OFFSET: f64 = 0.046;
pub const POCKET_CAPTURE_R: f64 = 0.052;
/// Anything further than this past a cushion line is inside a pocket throat.
pub const THROAT_LIMIT: f64 = 0.034;

pub const HEAD_SPOT_X: f64 = -HX / 2.0;
pub const FOOT_SPOT_X: f64 = HX / 2.0;

pub const GRAVITY: f64 = 9.81;

// ---------------------------------------------------------------------------
// Ball–cloth friction (motion phases: sliding → rolling → spinning → rest).
// Values follow pooltool's defaults (github.com/ekiefl/pooltool, Apache-2.0,
// `pooltool/objects/ball/params.py`) and Alciatore, "The Illustrated Principles
// of Pool and Billiards" (2004), appendix values for a typical cloth.
// ---------------------------------------------------------------------------

/// Sliding friction between ball and cloth, μ_s ≈ 0.2 (pooltool `u_s = 0.2`).
pub const MU_SLIDE: f64 = 0.2;
/// Rolling resistance, μ_r ≈ 0.01 (pooltool `u_r = 0.01`; Alciatore ~0.005–0.015).
pub const MU_ROLL: f64 = 0.01;
/// Angular deceleration of side spin about the vertical axis (rad/s²). Real cloth is
/// about 5–15 rad/s² depending on nap and speed; a ball spun in place at 30 rad/s
/// stops in ~3 s, which matches high-speed video of a spinning cue ball.
pub const SPIN_DECEL: f64 = 10.0;

// ---------------------------------------------------------------------------
// Ball–ball collision (pooltool `frictional_inelastic`, after Alciatore TP A.5,
// A.6 and A.14: throw from ball–ball friction).
// ---------------------------------------------------------------------------

/// Normal coefficient of restitution between phenolic balls (pooltool `e_b = 0.95`).
pub const BALL_RESTITUTION: f64 = 0.95;
/// Alciatore's speed-dependent ball–ball friction fit (TP A.14 / "Pool and billiards
/// physics principles", Alciatore 2008): μ(v) = a + b·e^(−c·v), with `v` the relative
/// slip speed at the contact point. μ ≈ 0.06 at 0.5 m/s and ≈ 0.02 at 3 m/s.
pub const BALL_FRICTION_A: f64 = 9.951e-3;
pub const BALL_FRICTION_B: f64 = 0.108;
/// s/m
pub const BALL_FRICTION_C: f64 = 1.088;

// ---------------------------------------------------------------------------
// Groups of touching balls (`cluster`): Hertz contact between two phenolic spheres.
// ---------------------------------------------------------------------------

/// Hertz stiffness over the ball mass, `(4/3)·E*·√(R/2) / m` (m^-½ s⁻²), for phenolic resin
/// (E ≈ 5.8 GPa, ν ≈ 0.34 so E* ≈ 3.3 GPa) and a 170 g ball. Two balls then stay in
/// contact for about 0.27 ms at 7 m/s; Alciatore gives 0.3 ms as typical.
pub const HERTZ_K: f64 = 3.1e9;
/// Damping over the ball mass, `α·√(K/2)` per unit mass with
/// `α = −√5·ln e / √(ln² e + π²)`, for e = [`BALL_RESTITUTION`].
pub const HERTZ_C: f64 = 1437.0;
/// Upper estimate of how long two balls touch (s): decides what counts as a group.
pub const CONTACT_TIME: f64 = 4.0e-4;
/// Balls closer than this are frozen together, however soft the hit (m).
pub const FROZEN_GAP: f64 = 2.0e-5;
/// Pairs this close can meet within one step at any speed (m).
pub const CLUSTER_REACH: f64 = 0.02;
/// Overlap at which contact forces are down to cloth friction level (m).
pub const RESIDUAL_OVERLAP: f64 = 1.0e-6;
/// Micro-steps per step while a group is in contact (≈ 5 µs each).
pub const MICRO_STEPS: u32 = 160;

// ---------------------------------------------------------------------------
// Ball–cushion collision (Han 2005, "Dynamics in carom and three cushion
// billiards", J. Mech. Sci. Tech. 19(4); as implemented in pooltool
// `physics/resolve/ball_cushion/han_2005`).
// ---------------------------------------------------------------------------

/// Height of the cushion nose above the cloth as a fraction of the ball diameter.
/// WPA spec: 62.5–64.5 % of the ball diameter (pooltool uses h = 0.635·2R).
pub const CUSHION_HEIGHT_RATIO: f64 = 0.635;
/// sin θ of the contact angle above the equator: θ = asin(h/R − 1) ≈ 15.7°.
pub const CUSHION_SIN_THETA: f64 = 2.0 * CUSHION_HEIGHT_RATIO - 1.0;
/// Ball–cushion friction coefficient (pooltool `f_c = 0.2`; Mathavan et al. 2010
/// measured 0.14–0.21 for a snooker cushion).
pub const CUSHION_FRICTION: f64 = 0.2;
/// Speed-dependent cushion restitution e(v) = E0 − SLOPE·v_n, clamped to [MIN, MAX].
/// A linear fit to the drop of e with impact speed reported by Mathavan et al. 2010
/// ("A theoretical analysis of billiard ball-cushion dynamics under cushion
/// impacts", Proc. IMechE C 224): ≈ 0.9 at 1 m/s, ≈ 0.7 at 3 m/s.
pub const CUSHION_E0: f64 = 0.98;
pub const CUSHION_E_SLOPE: f64 = 0.1;
pub const CUSHION_E_MIN: f64 = 0.6;
pub const CUSHION_E_MAX: f64 = 0.95;

// ---------------------------------------------------------------------------
// Cue tip (Alciatore TP A.31 for squirt; cue impulse geometry after Leckie &
// Greenspan, as used by pooltool `physics/resolve/stick_ball/instantaneous_point`).
// ---------------------------------------------------------------------------

/// Ball mass over the effective cue end mass. A 170 g ball and ~6 g of effective
/// end mass (a low-deflection shaft) gives ≈ 2° of squirt at half a radius of
/// english (Alciatore TP A.31).
pub const SQUIRT_MASS_RATIO: f64 = 28.0;
/// Cue elevation above horizontal (radians, 5°). An elevated cue tilts the spin axis,
/// so side spin also carries a little spin about the travel axis: the ball swerves
/// while it slides (Alciatore, "Squirt, swerve and throw", Billiards Digest 2008).
pub const CUE_ELEVATION: f64 = 5.0 * std::f64::consts::PI / 180.0;

/// Cue ball speed at full power (m/s), 24.6 mph. A good power break is 25–30 mph
/// (Alciatore, Billiards Digest, January 2017).
pub const MAX_CUE_SPEED: f64 = 11.0;
/// Slope of the power curve for ordinary shots (m/s), see `physics::center_hit_speed`.
pub const STROKE_SPEED: f64 = 7.2;
/// Maximum tip offset from center as a fraction of the radius (miscue limit).
pub const MAX_TIP_OFFSET: f64 = 0.5;

/// Most a thrown object can change a ball's velocity in one hit (m/s).
pub const MAX_KNOCK: f64 = 3.0;
/// Hits by thrown objects that count during one shot.
pub const MAX_KNOCKS: usize = 8;
/// A ball slower than this isn't rolling any more, so a thrown object can't redirect it (m/s).
pub const KNOCK_MIN_SPEED: f64 = 0.02;

pub const DT: f64 = 1.0 / 1200.0;
pub const FRAME_EVERY: u32 = 20; // 60 Hz playback
pub const MAX_SIM_TIME: f64 = 40.0;
pub const REST_SPEED: f64 = 1e-3;
