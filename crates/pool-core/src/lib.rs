//! Chalkhouse pool core: table geometry, ball physics, the rules of 8-ball, 9-ball and snooker, and the bot.
//! Shared by the Rust server (authoritative online play) and the browser (WASM).

pub mod bot;
mod cluster;
pub mod consts;
pub mod economy;
pub mod physics;
pub mod predict;
pub mod rules;
pub mod sabotage;
pub mod snooker;
pub mod table;
pub mod vec;

#[cfg(feature = "wasm")]
pub mod wasm;

pub use physics::{Ball, Event, Knock, Shot, SimResult, FRAME_STRIDE};
pub use rules::{Foul, Game, Group, Phase, RuleError, Rules, ShotOutcome};
pub use sabotage::{Curse, Hazard, Item, ItemClass, ItemOutcome, ItemUse, SeatItems};
pub use table::Table;
pub use vec::V2;

#[cfg(test)]
mod mode_tests;
#[cfg(test)]
mod sabotage_tests;
#[cfg(test)]
mod tests;
