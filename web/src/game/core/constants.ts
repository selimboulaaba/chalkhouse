// Every tunable number for the 3D game lives here; the tables are in tables.ts.
// Three.js: y up, table plane x/z.

/** Cue ball, 1-15 (pool balls or reds), 16-21 (snooker colors). Unused ones are off the table. */
export const BALL_COUNT = 22;

/** The room you are in. `setRoom` (scene/room/layout.ts) changes it, so never copy it into a constant. */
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

/** First person is the only view: these describe your head and neck. */
export const CAMERA = {
  /** Highest you can look down and up while standing (radians, positive = down). */
  minPitch: -1.2,
  maxPitch: 1.25,
  lookSensitivity: 0.0026,
  /** You always see at least this much from left to right (degrees): on an upright phone the view gets taller. */
  minWidthFov: 46,
  /** Eyes behind the cue ball at the table, and how close or far the wheel can bring them. */
  aimDistance: 0.86,
  aimMinDistance: 0.6,
  aimMaxDistance: 1.2,
  aimHeight: 0.1,
  /** Eyes at least this far above the cue. */
  aimClearance: 0.2,
  aimMinPitch: 0.08,
  aimMaxPitch: 0.85,
};

export const AIM = {
  /** Radians per pixel at aim sensitivity 1 (scaled by the player's settings). */
  sensitivity: 0.0011,
  maxPullback: 0.32,
  spinStep: 0.12,
  /** Hit point travel per pixel with the move-tip key held (1 = center to the miscue limit). */
  tipSensitivity: 0.008,
};

/** Fingers on the screen. Radians per pixel, scaled by the same settings as the mouse. */
export const TOUCH = {
  look: 0.0058,
  /** A slow finger aims finely, a quick swipe turns the cue a long way (`fast` px/ms and up). */
  aimSlow: 0.0005,
  aimFast: 0.006,
  fast: 1,
  aimPitch: 0.004,
  /** Two fingers: meters closer to the cue ball per pixel further apart. */
  pinch: 0.0025,
  /** Longest walk to the table after a tap (seconds). */
  walkOver: 8,
  /** A tap moves less than this (px). */
  tapMove: 10,
};

export const SHOT = {
  strikeTime: 0.11,
  /** Staying down on the shot after contact, before standing up (seconds). */
  followThrough: 0.55,
  /** `walkTime` is the least it takes to get in place: a longer way takes longer. */
  bot: { walkTime: 1.4, aimTime: 1.1, thinkMin: 0.6 },
  /** Slower with sabotage on (about 5 s in all), so there is time to pull something. */
  botSabotage: { walkTime: 1.6, aimTime: 1.5, thinkMin: 1.9 },
};

export const ITEM = {
  /** Seconds a thrown item is in the air. The server adds the same to its shot lock. */
  flightTime: 0.55,
  /** Peak of the arc above the straight line, meters, and the flatter ones. */
  arc: 0.45,
  arcs: { spit: 0.2, soap: 0.12, beer: 0.22, tv: 0.4 } as Partial<Record<string, number>>,
  /** Throws this far onto the rails still land on the cloth. */
  railSlack: 0.12,
  /** Air horn: largest wobble of the cue (radians). */
  tremor: 0.02,
  /** The bot waits this long (seconds) into your turn before it tries something. */
  botDelay: { min: 2, max: 6 },
};

/** Thrown things against rolling balls. The limits mirror crates/pool-core/src/consts.rs. */
export const KNOCK = {
  stepsPerSecond: 1200,
  perShot: 8,
  maxSpeed: 3,
  /** Changes smaller than this (m/s) aren't worth running the shot again. */
  minSpeed: 0.06,
};

/** Share of the full rack reward paid by each bot level (percent). */
export const BOT_REWARD = { easy: 30, medium: 50, hard: 75 };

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

/** Floats per playback frame: t + BALL_COUNT × (x, z, qx, qy, qz, qw, on_table). Matches FRAME_STRIDE. */
export const FRAME_STRIDE = 1 + BALL_COUNT * 7;
