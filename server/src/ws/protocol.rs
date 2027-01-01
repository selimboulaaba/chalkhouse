//! WebSocket message types. Every message is a JSON object tagged by `"t"`.

use chrono::{DateTime, Utc};
use pool_core::{Game, Item, ItemOutcome, ItemUse, Knock, Rules, Shot, ShotOutcome};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::props::PropEvent;
use crate::db::User;
use crate::economy::{Profile, RewardGrant};

/// Gestures, a smoke, a drink: shown to the other player, with no effect on the game.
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
    JoinRoom { match_id: Uuid },
    LeaveRoom,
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
    Rematch,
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
pub struct PlayerView {
    pub seat: u8,
    pub user: User,
    pub connected: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InviteView {
    pub id: Uuid,
    pub from: User,
    pub match_id: Uuid,
    pub code: String,
    /// Which game it is, as `pool_core::Rules` names it.
    #[serde(default)]
    pub rules: String,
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
    RoomState {
        match_id: Uuid,
        code: String,
        players: Vec<PlayerView>,
        game: Option<Box<Game>>,
        /// Known before the first rack, for the lobby.
        #[serde(default)]
        rules: Rules,
        your_seat: Option<u8>,
        status: String,
        seq: u64,
        /// Which seats have asked for a rematch.
        rematch: [bool; 2],
        /// This server relays voice messages. Browsers stay quiet towards one that doesn't say so.
        #[serde(default)]
        voice: bool,
    },
    Avatar {
        user_id: Uuid,
        x: f64,
        z: f64,
        yaw: f64,
        anim: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        item: Option<Item>,
    },
    Aim { user_id: Uuid, angle: f64, power: f64, spin_x: f64, spin_y: f64 },
    Chalk { user_id: Uuid },
    Emote { user_id: Uuid, name: Emote },
    CuePlaced { x: f64, z: f64 },
    Shot { shot: Shot, seq: u64, shooter: u8, state_before: Box<Game> },
    ShotResult { seq: u64, state: Box<Game>, outcome: ShotOutcome },
    /// Shot `seq` goes differently from here on: replay it with all of `knocks`. Replaces its
    /// `shot_result`. `seat` threw the last one.
    Knocked { seq: u64, seat: u8, prop: String, knocks: Vec<Knock>, state: Box<Game>, outcome: ShotOutcome },
    /// Things in the room that `seat` moved. `sync`: everything there is to know about them, sent
    /// once per seat to a player who joins.
    Props { seat: u8, sync: bool, ev: Vec<PropEvent> },
    /// What the jukebox plays. `seed` decides the notes and `at` is how far in it is (seconds),
    /// so everyone hears the same thing.
    Jukebox { on: bool, seed: u32, at: f64 },
    /// Like a shot: replay `use` from `state_before`, then snap to `state`.
    ItemUsed {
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
    GameOver { winner_seat: u8, winner_user_id: Uuid },
    RematchRequested { seat: u8 },
    Chat { user_id: Uuid, text: String },
    /// The other player's voice chat. On your own seat, with another `id`: a different tab has it now.
    VoiceState { seat: u8, on: bool, id: String, muted: bool },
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
            ClientMsg::JoinRoom { match_id: Uuid::new_v4() },
            ClientMsg::LeaveRoom,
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
            ClientMsg::Rematch,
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
            ServerMsg::Shot { shot, seq: 1, shooter: 0, state_before: Box::new(before) },
            ServerMsg::ShotResult { seq: 1, state: Box::new(after.clone()), outcome },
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
        let m = ServerMsg::ItemUsed { seq: 2, item_use, state_before: Box::new(before), state: Box::new(after), outcome };
        let json = serde_json::to_string(&m).unwrap();
        assert!(json.starts_with(r#"{"t":"item_used","seq":2,"use":{"item":"tv","seat":1,"#), "{json}");
        let back: ServerMsg = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }

    #[test]
    fn server_room_state_should_round_trip_and_be_tagged() {
        let m = ServerMsg::RoomState {
            match_id: Uuid::nil(),
            code: "ABC234".into(),
            players: vec![PlayerView { seat: 0, user: user(), connected: true }],
            game: Some(Box::new(Game::new())),
            rules: Rules::EightBall,
            your_seat: Some(0),
            status: "playing".into(),
            seq: 0,
            rematch: [false, false],
            voice: true,
        };
        let json = serde_json::to_string(&m).unwrap();
        assert!(json.starts_with(r#"{"t":"room_state""#));
        let back: ServerMsg = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }

    #[test]
    fn server_simple_messages_should_round_trip() {
        let msgs = [
            ServerMsg::Presence { user_id: Uuid::nil(), online: true },
            ServerMsg::FriendRequest { from: user() },
            ServerMsg::Chalk { user_id: Uuid::nil() },
            ServerMsg::Emote { user_id: Uuid::nil(), name: Emote::CigaretteOut },
            ServerMsg::GameOver { winner_seat: 1, winner_user_id: Uuid::nil() },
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
