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
pub const MU_SLIDE: f64 = 0.2;
pub const MU_ROLL: f64 = 0.011;
/// Angular deceleration of side spin (rad/s²).
pub const SPIN_DECEL: f64 = 11.0;

pub const BALL_RESTITUTION: f64 = 0.95;
pub const CUSHION_RESTITUTION: f64 = 0.78;
/// Fraction of tangential velocity kept along a cushion.
pub const CUSHION_TANGENT_KEEP: f64 = 0.92;
/// How strongly side spin bends the rebound off a cushion.
pub const CUSHION_SPIN_TRANSFER: f64 = 0.22;
pub const CUSHION_SPIN_KEEP: f64 = 0.55;

/// Cue speed at full power (m/s). A strong break is about 7–8 m/s.
pub const MAX_CUE_SPEED: f64 = 7.2;
/// Maximum tip offset from center as a fraction of the radius (miscue limit).
pub const MAX_TIP_OFFSET: f64 = 0.5;

pub const DT: f64 = 1.0 / 1200.0;
pub const FRAME_EVERY: u32 = 20; // 60 Hz playback
pub const MAX_SIM_TIME: f64 = 40.0;
pub const REST_SPEED: f64 = 1e-3;
