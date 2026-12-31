// Every tunable number for the 3D game lives here. Table numbers mirror
// crates/pool-core/src/consts.rs (meters). Three.js: y up, table plane x/z.

export const BALL_R = 0.028575;
export const TABLE_L = 2.54;
export const TABLE_W = 1.27;
export const HX = TABLE_L / 2;
export const HZ = TABLE_W / 2;
export const HEAD_SPOT_X = -HX / 2;

/** Height of the cloth above the floor. */
export const TABLE_H = 0.8;
export const BALL_Y = TABLE_H + BALL_R;
export const CUSHION_H = 0.037;
export const CUSHION_DEPTH = 0.05;
export const RAIL_W = 0.14;
export const RAIL_H = 0.045;

export const ROOM = { halfX: 6.2, halfZ: 4.6, height: 3.4 };

export const WALK = {
  speed: 1.9,
  jogSpeed: 3.4,
  accel: 14,
  bodyRadius: 0.28,
  turnRate: 12,
  /** Distance from the rail where you can step up to the shot. */
  reach: 0.75,
};

export const CAMERA = {
  followDistance: 3.1,
  followHeight: 1.55,
  minPitch: -0.15,
  maxPitch: 1.1,
  lookSensitivity: 0.0026,
  aimDistance: 0.95,
  aimHeight: 0.24,
  aimMinPitch: 0.08,
  aimMaxPitch: 1.25,
  fov: 55,
  blend: 6,
};

export const AIM = {
  sensitivity: 0.0011,
  fineSensitivity: 0.00022,
  /** Mouse travel (px) to pull the cue back to full power. */
  pullForFullPower: 260,
  maxPullback: 0.32,
  spinStep: 0.12,
};

export const SHOT = {
  strikeTime: 0.11,
  watchDelay: 0.55,
  bot: { walkTime: 1.4, aimTime: 1.1, thinkMin: 0.6 },
};

export const BALL_COLORS: Record<number, string> = {
  0: "#F3EEE2",
  1: "#E3A21A",
  2: "#1D4FA0",
  3: "#C4302B",
  4: "#5B2C83",
  5: "#E0661B",
  6: "#1F7A3D",
  7: "#7A2420",
  8: "#121212",
  9: "#E3A21A",
  10: "#1D4FA0",
  11: "#C4302B",
  12: "#5B2C83",
  13: "#E0661B",
  14: "#1F7A3D",
  15: "#7A2420",
};

/** Floats per playback frame: t + 16 × (x, z, qx, qy, qz, qw, on_table). Matches FRAME_STRIDE. */
export const FRAME_STRIDE = 1 + 16 * 7;
