//! Browser bindings. JSON for state and outcomes, a Float32Array for frames.

use crate::bot::{self, BotLevel};
use crate::physics::{simulate, Knock, Shot};
use crate::predict::predict;
use crate::economy;
use crate::rules::{Game, Rules};
use crate::sabotage::{Item, ItemUse};
use crate::vec::V2;
use wasm_bindgen::prelude::*;

fn js_err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

fn parse_level(level: &str) -> BotLevel {
    match level {
        "easy" => BotLevel::Easy,
        "hard" => BotLevel::Hard,
        _ => BotLevel::Medium,
    }
}

#[wasm_bindgen]
pub struct PoolGame {
    game: Game,
    last_frames: Vec<f32>,
}

#[wasm_bindgen]
impl PoolGame {
    #[wasm_bindgen(constructor)]
    pub fn new() -> PoolGame {
        PoolGame { game: Game::new(), last_frames: Vec::new() }
    }

    pub fn reset(&mut self) {
        self.game = Game::new();
    }

    /// Fresh rack with sabotage allowed or not, for seat `breaker` to break. `rules`: see `Rules::as_str`.
    #[wasm_bindgen(js_name = resetRack)]
    pub fn reset_rack(&mut self, sabotage: bool, rules: &str, breaker: u8) {
        self.game = Game::rack(Rules::parse(rules), sabotage).broken_by(breaker);
    }

    /// Uses an item (`ItemUse` JSON). Returns `{outcome, events, duration}` JSON; for
    /// shocks, `frames()` then has the playback (otherwise it is empty).
    #[wasm_bindgen(js_name = useItem)]
    pub fn use_item(&mut self, use_json: &str) -> Result<String, JsError> {
        let u: ItemUse = serde_json::from_str(use_json).map_err(js_err)?;
        let (sim, outcome) = self.game.use_item(&u, true).map_err(js_err)?;
        self.last_frames = sim.frames;
        let out = serde_json::json!({ "outcome": outcome, "events": sim.events, "duration": sim.duration });
        Ok(out.to_string())
    }

    /// Why `seat` can't use `item` now, or undefined if it can.
    #[wasm_bindgen(js_name = itemProblem)]
    pub fn item_problem(&self, seat: u8, item: &str) -> Option<String> {
        let Ok(item) = serde_json::from_value::<Item>(serde_json::Value::from(item)) else {
            return Some("unknown item".into());
        };
        self.game.check_item(seat, item).err().map(|e| e.to_string())
    }

    /// `ItemUse` JSON the bot wants to play against the current shooter, or undefined.
    #[wasm_bindgen(js_name = botItem)]
    pub fn bot_item(&self, level: &str, seed: u32) -> Option<String> {
        bot::choose_item(&self.game, parse_level(level), seed).and_then(|u| serde_json::to_string(&u).ok())
    }

    /// `Rewards` JSON for a finished rack; `percent` scales it (100 = online).
    #[wasm_bindgen(js_name = rewardsJson)]
    pub fn rewards_json(&self, seat: u8, percent: u32) -> Result<String, JsError> {
        serde_json::to_string(&economy::rewards(&self.game, seat, percent)).map_err(js_err)
    }

    #[wasm_bindgen(js_name = stateJson)]
    pub fn state_json(&self) -> Result<String, JsError> {
        serde_json::to_string(&self.game).map_err(js_err)
    }

    /// Replaces the state with an authoritative one from the server.
    #[wasm_bindgen(js_name = loadState)]
    pub fn load_state(&mut self, json: &str) -> Result<(), JsError> {
        self.game = serde_json::from_str(json).map_err(js_err)?;
        Ok(())
    }

    /// The table a game is played on.
    #[wasm_bindgen(js_name = tableJson)]
    pub fn table_json(&self, rules: &str) -> Result<String, JsError> {
        serde_json::to_string(Rules::parse(rules).table()).map_err(js_err)
    }

    #[wasm_bindgen(js_name = canPlaceCue)]
    pub fn can_place_cue(&self, x: f64, z: f64) -> bool {
        self.game.can_place_cue(V2::new(x, z))
    }

    #[wasm_bindgen(js_name = placeCue)]
    pub fn place_cue(&mut self, x: f64, z: f64) -> Result<(), JsError> {
        self.game.place_cue(V2::new(x, z)).map_err(js_err)
    }

    /// Applies a shot with the rules. `knocks_json` is a `Knock` array in order of `step`: things
    /// thrown at the rolling balls. Returns `{outcome, events, duration}` JSON;
    /// frames are fetched afterwards with `frames()`.
    #[wasm_bindgen(js_name = applyShot)]
    pub fn apply_shot(&mut self, angle: f64, power: f64, spin_x: f64, spin_y: f64, knocks_json: &str) -> Result<String, JsError> {
        let shot = Shot { angle, power, spin_x, spin_y };
        let knocks: Vec<Knock> = serde_json::from_str(knocks_json).map_err(js_err)?;
        let (sim, outcome) = self.game.apply_shot_knocked(&shot, &knocks, true).map_err(js_err)?;
        self.last_frames = sim.frames;
        let out = serde_json::json!({ "outcome": outcome, "events": sim.events, "duration": sim.duration });
        Ok(out.to_string())
    }

    /// Physics only, no rules — used for previews.
    #[wasm_bindgen(js_name = simulateOnly)]
    pub fn simulate_only(&mut self, angle: f64, power: f64, spin_x: f64, spin_y: f64) -> Result<String, JsError> {
        let mut balls = self.game.balls;
        let sim = simulate(&mut balls, &Shot { angle, power, spin_x, spin_y }, self.game.table(), true);
        self.last_frames = sim.frames;
        serde_json::to_string(&sim.events).map_err(js_err)
    }

    /// Frames from the last shot, see `FRAME_STRIDE`.
    pub fn frames(&self) -> Vec<f32> {
        self.last_frames.clone()
    }

    #[wasm_bindgen(js_name = predictAim)]
    pub fn predict_aim(&self, angle: f64) -> Result<String, JsError> {
        serde_json::to_string(&predict(&self.game.balls, self.game.table(), angle)).map_err(js_err)
    }

    /// `level`: "easy" | "medium" | "hard". Returns `{place, shot}` JSON without applying it.
    #[wasm_bindgen(js_name = botMove)]
    pub fn bot_move(&self, level: &str, seed: u32) -> Result<String, JsError> {
        let level = parse_level(level);
        let mv = bot::choose(&self.game, level, u64::from(seed) * 2_654_435_761 + 1);
        serde_json::to_string(&mv).map_err(js_err)
    }
}

impl Default for PoolGame {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen(js_name = frameStride)]
pub fn frame_stride() -> usize {
    crate::FRAME_STRIDE
}
