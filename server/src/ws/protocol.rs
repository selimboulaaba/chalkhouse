//! WebSocket message types. Every message is a JSON object tagged by `"t"`.

use chrono::{DateTime, Utc};
use pool_core::bot::BotLevel;
use pool_core::{Game, Item, ItemOutcome, ItemUse, Knock, Shot, ShotOutcome};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::props::PropEvent;
use super::table::{Setup, TableView};
use crate::db::User;
use crate::economy::{Profile, RewardGrant};

/// Goes up when old browser tabs can't follow anymore. They are told to reload. Same as `PROTOCOL`
/// in web/src/lib/types.ts.
pub const PROTOCOL: u32 = 2;

/// Gestures, a smoke, a drink: shown to the others, with no effect on the game.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Emote {
    Finger,
    Clap,
    Beckon,
    ThumbsUp,
    Facepalm,
    Throat,
    Cigarette,
    CigaretteOut,
    Puff,
    Drink,
}

/// Client → server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum ClientMsg {
    JoinRoom {
        /// Tabs from before rooms had tables send `match_id`, and no version.
        #[serde(alias = "match_id")]
        room_id: Uuid,
        #[serde(default)]
        v: u32,
    },
    LeaveRoom,
    /// Takes a free table, or changes the game at your own one.
    TableOpen {
        table: u8,
        #[serde(flatten)]
        setup: Setup,
        /// Bots of this level take the places that are left.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bots: Option<BotLevel>,
    },
    /// Puts a bot on a free place of your table, or sends one away.
    BotAdd { side: u8, level: BotLevel },
    BotRemove { user_id: Uuid },
    /// Takes a place at a table that waits for players, or a bot's place in a 2 vs 2 rack. `side`: 0, 1, or wherever one is free.
    TableSit {
        table: u8,
        #[serde(default)]
        side: Option<u8>,
    },
    /// Waits for the next rack, or asks somebody who practices there for a game.
    TableQueue { table: u8, on: bool },
    /// Lets somebody who asked join you, or doesn't.
    TableAnswer { user_id: Uuid, yes: bool },
    /// Ready for the next rack.
    TableReady,
    TableLeave,
    /// For the host only, like `RoomPublic`.
    Kick { user_id: Uuid, ban: bool },
    RoomPublic { on: bool },
    Avatar {
        x: f64,
        z: f64,
        yaw: f64,
        anim: String,
        /// The hotbar item in their hand.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        item: Option<Item>,
    },
    Aim { angle: f64, power: f64, spin_x: f64, spin_y: f64 },
    Shoot { shot: Shot },
    PlaceCue { x: f64, z: f64 },
    /// Chalks their cue. Only for looks.
    Chalk,
    Emote { name: Emote },
    /// `x`/`z` only matter for thrown items.
    UseItem {
        item: Item,
        #[serde(default)]
        x: f64,
        #[serde(default)]
        z: f64,
    },
    /// Something thrown hit a ball of shot `seq` while it was rolling. `prop` is what it was.
    Knock { seq: u64, knock: Knock, prop: String },
    /// What this player did with the things in the room, oldest first.
    Props { ev: Vec<PropEvent> },
    /// Switches the music on or off for everyone.
    Jukebox { on: bool },
    Chat { text: String },
    /// Voice chat on or off. `id` names this browser tab's connection. `claim`: the player has just
    /// switched it on here, which ends it in their other tabs.
    VoiceState {
        on: bool,
        id: String,
        #[serde(default)]
        muted: bool,
        #[serde(default)]
        claim: bool,
    },
    /// WebRTC connection setup from voice `from` to voice `to`. The server doesn't look inside.
    VoiceSignal { from: String, to: String, data: Value },
    Ping,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PersonView {
    pub slot: u8,
    pub user: User,
    pub connected: bool,
    /// A house bot, not a person.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bot: Option<BotLevel>,
}

/// Where somebody is. Short names: there are many of these.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Move {
    /// Their slot.
    pub s: u8,
    pub x: f64,
    pub z: f64,
    /// Which way they face.
    pub y: f64,
    /// What their body does: "idle", "walk", "aim"...
    pub a: String,
    /// The hotbar item in their hand.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i: Option<Item>,
    /// Their cue over the table: angle, pull, spin x and y.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub c: Option<[f64; 4]>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InviteView {
    pub id: Uuid,
    pub from: User,
    pub room_id: Uuid,
    pub code: String,
    /// The room's name.
    pub room: String,
    pub created_at: DateTime<Utc>,
}

/// Server → client. Games are boxed to keep the enum small.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum ServerMsg {
    Presence { user_id: Uuid, online: bool },
    Invite { invite: InviteView },
    FriendRequest { from: User },
    FriendAccepted { user: User },
    /// The room and who is in it. Sent whenever that changes; the tables follow on their own.
    RoomState {
        v: u32,
        room_id: Uuid,
        code: String,
        name: String,
        public: bool,
        host: Option<Uuid>,
        people: Vec<PersonView>,
        /// Your slot.
        you: u8,
        /// Whether people in this room can talk (private rooms).
        voice: bool,
    },
    TableState {
        #[serde(flatten)]
        state: Box<TableView>,
    },
    /// Everybody who moved since the last one.
    Moves { m: Vec<Move> },
    /// The host sent you out.
    Kicked { ban: bool },
    Chalk { user_id: Uuid },
    Emote { user_id: Uuid, name: Emote },
    CuePlaced { table: u8, x: f64, z: f64 },
    /// `shooter` is their side, `by` the person.
    Shot { table: u8, shot: Shot, seq: u64, shooter: u8, by: Uuid, state_before: Box<Game> },
    /// `up`: who shoots next on each side. `clock`: seconds they have, if there is a limit.
    ShotResult {
        table: u8,
        seq: u64,
        state: Box<Game>,
        outcome: ShotOutcome,
        up: [Option<Uuid>; 2],
        #[serde(default, skip_serializing_if = "Option::is_none")]
        clock: Option<f64>,
    },
    /// Shot `seq` goes differently from here on: replay it with all of `knocks`. Replaces its
    /// `shot_result`. `by` threw the last one.
    Knocked {
        table: u8,
        seq: u64,
        by: Uuid,
        prop: String,
        knocks: Vec<Knock>,
        state: Box<Game>,
        outcome: ShotOutcome,
        up: [Option<Uuid>; 2],
        #[serde(default, skip_serializing_if = "Option::is_none")]
        clock: Option<f64>,
    },
    /// Things in the room that `slot` moved. `sync`: everything there is to know about them, sent
    /// once per person to whoever joins. Your own are the last.
    Props { slot: u8, sync: bool, ev: Vec<PropEvent> },
    /// What the jukebox plays. `seed` decides the notes and `at` is how far in it is (seconds),
    /// so everyone hears the same thing.
    Jukebox { on: bool, seed: u32, at: f64 },
    /// Like a shot: replay `use` from `state_before`, then snap to `state`.
    ItemUsed {
        table: u8,
        by: Uuid,
        seq: u64,
        #[serde(rename = "use")]
        item_use: ItemUse,
        state_before: Box<Game>,
        state: Box<Game>,
        outcome: ItemOutcome,
    },
    /// Sent to one player only, like `Rewards`.
    Profile { profile: Profile },
    Rewards { grant: Box<RewardGrant> },
    GameOver { table: u8, winner_side: u8 },
    Chat { user_id: Uuid, text: String },
    /// Somebody's voice chat. On your own slot, with another `id`: a different tab has it now.
    VoiceState { slot: u8, on: bool, id: String, muted: bool },
    VoiceSignal { from: String, to: String, data: Value },
    Error { msg: String },
    Pong,
}

impl ServerMsg {
    pub fn error(msg: impl Into<String>) -> Self {
        Self::Error { msg: msg.into() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Avatar;
    use crate::ws::table::{Mode, Table};
    use pool_core::Rules;

    fn setup() -> Setup {
        Setup { rules: Rules::NineBall, mode: Mode::Doubles, sabotage: true }
    }

    #[test]
    fn tables_should_open_with_the_documented_json() {
        let m: ClientMsg = serde_json::from_str(r#"{"t":"table_open","table":1,"rules":"nine_ball","mode":"doubles","sabotage":true}"#).unwrap();
        assert_eq!(m, ClientMsg::TableOpen { table: 1, setup: setup(), bots: None });
        let m: ClientMsg = serde_json::from_str(r#"{"t":"table_open","table":1,"rules":"nine_ball","mode":"doubles","sabotage":true,"bots":"hard"}"#).unwrap();
        assert_eq!(m, ClientMsg::TableOpen { table: 1, setup: setup(), bots: Some(BotLevel::Hard) });
    }

    #[test]
    fn old_tabs_should_be_recognized() {
        let m: ClientMsg = serde_json::from_str(&format!(r#"{{"t":"join_room","match_id":"{}"}}"#, Uuid::nil())).unwrap();
        assert_eq!(m, ClientMsg::JoinRoom { room_id: Uuid::nil(), v: 0 });
    }

    fn user() -> User {
        User { id: Uuid::nil(), username: Some("ann".into()), avatar: Avatar::default() }
    }

    #[test]
    fn only_known_emotes_should_parse() {
        let parse = |name: &str| serde_json::from_str::<ClientMsg>(&format!(r#"{{"t":"emote","name":"{name}"}}"#));
        assert_eq!(parse("cigarette_out").unwrap(), ClientMsg::Emote { name: Emote::CigaretteOut });
        assert_eq!(parse("puff").unwrap(), ClientMsg::Emote { name: Emote::Puff });
        assert!(parse("backflip").is_err());
    }

    #[test]
    fn client_messages_should_round_trip() {
        let msgs = vec![
            ClientMsg::JoinRoom { room_id: Uuid::new_v4(), v: PROTOCOL },
            ClientMsg::LeaveRoom,
            ClientMsg::TableOpen { table: 1, setup: setup(), bots: Some(BotLevel::Easy) },
            ClientMsg::BotAdd { side: 1, level: BotLevel::Medium },
            ClientMsg::BotRemove { user_id: Uuid::new_v4() },
            ClientMsg::TableSit { table: 1, side: Some(1) },
            ClientMsg::TableQueue { table: 0, on: true },
            ClientMsg::TableAnswer { user_id: Uuid::new_v4(), yes: false },
            ClientMsg::TableReady,
            ClientMsg::TableLeave,
            ClientMsg::Kick { user_id: Uuid::new_v4(), ban: true },
            ClientMsg::RoomPublic { on: false },
            ClientMsg::Avatar { x: 1.0, z: -2.0, yaw: 0.5, anim: "walk".into(), item: None },
            ClientMsg::Avatar { x: 1.0, z: -2.0, yaw: 0.5, anim: "idle".into(), item: Some(Item::Beer) },
            ClientMsg::Aim { angle: 1.0, power: 0.5, spin_x: 0.1, spin_y: -0.2 },
            ClientMsg::Shoot { shot: Shot { angle: 0.0, power: 0.8, spin_x: 0.0, spin_y: 0.0 } },
            ClientMsg::PlaceCue { x: -0.6, z: 0.0 },
            ClientMsg::Chalk,
            ClientMsg::Emote { name: Emote::ThumbsUp },
            ClientMsg::Jukebox { on: true },
            ClientMsg::UseItem { item: Item::Tv, x: 0.4, z: -0.1 },
            ClientMsg::Knock { seq: 3, knock: Knock { step: 700, ball: 4, dv: pool_core::V2::new(0.25, -0.5) }, prop: "bottle".into() },
            ClientMsg::Chat { text: "nice".into() },
            ClientMsg::VoiceState { on: true, id: "a1".into(), muted: false, claim: true },
            ClientMsg::VoiceSignal { from: "a1".into(), to: "b2".into(), data: serde_json::json!({ "restart": true }) },
            ClientMsg::Ping,
        ];
        for m in msgs {
            let json = serde_json::to_string(&m).unwrap();
            assert_eq!(serde_json::from_str::<ClientMsg>(&json).unwrap(), m, "{json}");
        }
    }

    #[test]
    fn client_message_should_parse_documented_json() {
        let m: ClientMsg =
            serde_json::from_str(r#"{"t":"shoot","shot":{"angle":3.14,"power":0.7,"spin_x":0,"spin_y":-0.5}}"#).unwrap();
        assert!(matches!(m, ClientMsg::Shoot { shot } if shot.power == 0.7));
    }

    #[test]
    fn use_item_should_parse_with_or_without_a_target() {
        let tv: ClientMsg = serde_json::from_str(r#"{"t":"use_item","item":"tv","x":0.5,"z":0.1}"#).unwrap();
        let horn: ClientMsg = serde_json::from_str(r#"{"t":"use_item","item":"airhorn"}"#).unwrap();
        assert_eq!((tv, horn), (ClientMsg::UseItem { item: Item::Tv, x: 0.5, z: 0.1 }, ClientMsg::UseItem { item: Item::Airhorn, x: 0.0, z: 0.0 }));
    }

    #[test]
    fn knock_should_parse_documented_json() {
        let json = r#"{"t":"knock","seq":2,"knock":{"step":600,"ball":3,"dv":{"x":0.5,"z":0}},"prop":"dart"}"#;
        assert!(matches!(serde_json::from_str(json).unwrap(), ClientMsg::Knock { seq: 2, knock, .. } if knock.ball == 3));
    }

    #[test]
    fn unknown_client_tag_should_fail() {
        assert!(serde_json::from_str::<ClientMsg>(r#"{"t":"teleport"}"#).is_err());
    }

    #[test]
    fn ping_should_serialize_as_tag_only() {
        assert_eq!(serde_json::to_string(&ClientMsg::Ping).unwrap(), r#"{"t":"ping"}"#);
    }

    #[test]
    fn server_shot_messages_should_round_trip() {
        let before = Game::new();
        let mut after = before.clone();
        let shot = Shot { angle: 0.0, power: 0.9, spin_x: 0.0, spin_y: 0.0 };
        let (_, outcome) = after.apply_shot(&shot, false).unwrap();
        let msgs = [
            ServerMsg::Shot { table: 1, shot, seq: 1, shooter: 0, by: Uuid::nil(), state_before: Box::new(before) },
            ServerMsg::ShotResult { table: 1, seq: 1, state: Box::new(after.clone()), outcome, up: [Some(Uuid::nil()), None], clock: Some(60.0) },
        ];
        for m in msgs {
            let json = serde_json::to_string(&m).unwrap();
            let back: ServerMsg = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&back).unwrap(), json);
        }
    }

    #[test]
    fn item_used_should_round_trip_with_the_documented_fields() {
        let before = Game { phase: pool_core::Phase::Play, ..Game::new_rack(true) };
        let mut after = before.clone();
        let item_use = ItemUse { item: Item::Tv, seat: 1, x: 0.6, z: 0.0, seed: 7 };
        let (_, outcome) = after.use_item(&item_use, false).unwrap();
        let m = ServerMsg::ItemUsed { table: 0, by: Uuid::nil(), seq: 2, item_use, state_before: Box::new(before), state: Box::new(after), outcome };
        let json = serde_json::to_string(&m).unwrap();
        assert!(json.starts_with(r#"{"t":"item_used","table":0,"by":"00000000-0000-0000-0000-000000000000","seq":2,"use":{"item":"tv","seat":1,"#), "{json}");
        let back: ServerMsg = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }

    #[test]
    fn server_room_state_should_round_trip_and_be_tagged() {
        let room = ServerMsg::RoomState {
            v: PROTOCOL,
            room_id: Uuid::nil(),
            code: "ABC234".into(),
            name: "Ann's room".into(),
            public: true,
            host: Some(Uuid::nil()),
            people: vec![PersonView { slot: 0, user: user(), connected: true, bot: None }],
            you: 0,
            voice: false,
        };
        let mut table = Table::new(1);
        table.open(Uuid::nil(), setup(), std::time::Instant::now()).unwrap();
        let table = ServerMsg::TableState { state: Box::new(table.view(true, std::time::Instant::now())) };
        for (m, start) in [(room, r#"{"t":"room_state""#), (table, r#"{"t":"table_state","table":1,"stage":"waiting","rules":"nine_ball","mode":"doubles""#)] {
            let json = serde_json::to_string(&m).unwrap();
            assert!(json.starts_with(start), "{json}");
            let back: ServerMsg = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&back).unwrap(), json);
        }
    }

    #[test]
    fn server_simple_messages_should_round_trip() {
        let msgs = [
            ServerMsg::Presence { user_id: Uuid::nil(), online: true },
            ServerMsg::FriendRequest { from: user() },
            ServerMsg::Chalk { user_id: Uuid::nil() },
            ServerMsg::Emote { user_id: Uuid::nil(), name: Emote::CigaretteOut },
            ServerMsg::GameOver { table: 2, winner_side: 1 },
            ServerMsg::Moves { m: vec![Move { s: 3, x: 1.5, z: -2.0, y: 0.5, a: "aim".into(), i: None, c: Some([1.0, 0.5, 0.0, 0.0]) }] },
            ServerMsg::error("not your turn"),
            ServerMsg::Pong,
        ];
        for m in msgs {
            let json = serde_json::to_string(&m).unwrap();
            let back: ServerMsg = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&back).unwrap(), json);
        }
    }
}
