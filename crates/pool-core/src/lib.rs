//! Chalkhouse pool core: table geometry, ball physics, 8-ball rules and the bot.
//! Shared by the Rust server (authoritative online play) and the browser (WASM).

pub mod bot;
pub mod consts;
pub mod physics;
pub mod predict;
pub mod rules;
pub mod table;
pub mod vec;

#[cfg(feature = "wasm")]
pub mod wasm;

pub use physics::{Ball, Event, Shot, SimResult, FRAME_STRIDE};
pub use rules::{Foul, Game, Group, Phase, RuleError, ShotOutcome};
pub use table::Table;
pub use vec::V2;

#[cfg(test)]
mod tests;
