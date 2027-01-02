//! Things lying around the room. Whoever touched one last simulates it and streams it; the
//! server settles who that is, and remembers where everything is for whoever joins later.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// More than the room has things in it.
const MAX_PROPS: usize = 64;
const MAX_EVENTS: usize = 128;
const NAME_MAX_LEN: usize = 16;
/// Meters. The room is about 12 x 18 m.
const WORLD_LIMIT: f64 = 50.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PropState {
    // Arm moves: shown, not remembered.
    Grab,
    Wind,
    Slack,
    Throw,
    // Where the thing is.
    Held,
    Move,
    Rest,
    Mount,
    Home,
    Gone,
}

impl PropState {
    fn is_arm_move(self) -> bool {
        matches!(self, Self::Grab | Self::Wind | Self::Slack | Self::Throw)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PropEvent {
    /// The sender's clock, in seconds.
    pub t: f64,
    pub id: String,
    /// Counts how often the thing changed hands.
    pub rev: u32,
    pub st: PropState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub p: Option<[f64; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub q: Option<[f64; 4]>,
    /// What it just hit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    /// How fast it hit, how far the arm already is, or how long it's gone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub v: Option<f64>,
}

fn valid_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= NAME_MAX_LEN && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

impl PropEvent {
    fn is_valid(&self) -> bool {
        let within = |vals: &[f64]| vals.iter().all(|v| v.is_finite() && v.abs() <= WORLD_LIMIT);
        self.t.is_finite()
            && valid_name(&self.id)
            && self.on.as_deref().is_none_or(valid_name)
            && self.p.as_ref().is_none_or(|p| within(p))
            && self.q.as_ref().is_none_or(|q| within(q))
            && self.v.is_none_or(|v| within(&[v]))
    }
}

/// The last thing heard about every prop that was touched, and the slot of the person it came from.
#[derive(Debug, Default)]
pub struct PropLog(HashMap<String, (u8, PropEvent)>);

impl PropLog {
    /// Keeps the events that count. When two people grab something at once the lower slot gets
    /// it; the browsers decide the same way, so they agree without asking.
    pub fn accept(&mut self, slot: u8, events: Vec<PropEvent>) -> Vec<PropEvent> {
        events.into_iter().take(MAX_EVENTS).filter(|e| self.accept_one(slot, e)).collect()
    }

    fn accept_one(&mut self, slot: u8, e: &PropEvent) -> bool {
        if !e.is_valid() {
            return false;
        }
        if e.st.is_arm_move() {
            return true;
        }
        let full = self.0.len() >= MAX_PROPS;
        match self.0.get_mut(&e.id) {
            Some((by, last)) => {
                if e.rev < last.rev || (e.rev == last.rev && slot > *by) {
                    return false;
                }
                *by = slot;
                last.clone_from(e);
            }
            None if !full => {
                self.0.insert(e.id.clone(), (slot, e.clone()));
            }
            None => return false,
        }
        true
    }

    /// Everything known about the things `slot` touched last.
    pub fn by_slot(&self, slot: u8) -> Vec<PropEvent> {
        self.0.values().filter(|(by, _)| *by == slot).map(|(_, e)| e.clone()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(id: &str, rev: u32, st: PropState) -> PropEvent {
        PropEvent { t: 1.0, id: id.into(), rev, st, p: Some([0.0, 1.0, 0.0]), q: Some([0.0, 0.0, 0.0, 1.0]), on: None, v: None }
    }

    #[test]
    fn event_should_parse_what_the_browser_sends() {
        let e: PropEvent = serde_json::from_str(r#"{"t":3,"id":"bottle-1","rev":1,"st":"held"}"#).unwrap();
        assert_eq!((e.st, e.p, e.v), (PropState::Held, None, None));
    }

    #[test]
    fn taking_something_over_should_silence_its_last_owner() {
        let mut log = PropLog::default();
        assert_eq!(log.accept(0, vec![ev("bottle-1", 1, PropState::Move)]).len(), 1);
        assert_eq!(log.accept(1, vec![ev("bottle-1", 2, PropState::Held)]).len(), 1);
        assert!(log.accept(0, vec![ev("bottle-1", 1, PropState::Rest)]).is_empty());
        assert_eq!((log.by_slot(0).len(), log.by_slot(1)), (0, vec![ev("bottle-1", 2, PropState::Held)]));
    }

    #[test]
    fn grabbing_at_once_should_go_to_the_lower_slot_in_either_order() {
        for first in [0, 1] {
            let mut log = PropLog::default();
            log.accept(first, vec![ev("dart-1", 1, PropState::Held)]);
            log.accept(1 - first, vec![ev("dart-1", 1, PropState::Held)]);
            assert_eq!((log.by_slot(0).len(), log.by_slot(1).len()), (1, 0), "slot {first} first");
        }
    }

    #[test]
    fn arm_moves_should_pass_without_being_remembered() {
        let mut log = PropLog::default();
        assert_eq!(log.accept(1, vec![ev("tv-1", 0, PropState::Throw)]).len(), 1);
        assert!(log.by_slot(1).is_empty());
    }

    #[test]
    fn junk_should_be_dropped() {
        let mut log = PropLog::default();
        let far = PropEvent { p: Some([1e9, 0.0, 0.0]), ..ev("tv-1", 1, PropState::Move) };
        let nan = PropEvent { t: f64::NAN, ..ev("tv-1", 1, PropState::Move) };
        assert!(log.accept(0, vec![far, nan, ev("<b>", 1, PropState::Move)]).is_empty());
        let many = (0..200).map(|i| ev(&format!("x-{i}"), 1, PropState::Rest)).collect();
        assert_eq!(log.accept(0, many).len(), MAX_PROPS);
    }
}
