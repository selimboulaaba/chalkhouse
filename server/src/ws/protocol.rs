//! WebSocket message types. Every message is a JSON object tagged by `"t"`.

use chrono::{DateTime, Utc};
use pool_core::{Game, Shot, ShotOutcome};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::User;

/// Client → server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum ClientMsg {
    JoinRoom { match_id: Uuid },
    LeaveRoom,
    Avatar { x: f64, z: f64, yaw: f64, anim: String },
    Aim { angle: f64, power: f64, spin_x: f64, spin_y: f64 },
    Shoot { shot: Shot },
    PlaceCue { x: f64, z: f64 },
    Rematch,
    Chat { text: String },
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
        your_seat: Option<u8>,
        status: String,
        seq: u64,
        /// Which seats have asked for a rematch.
        rematch: [bool; 2],
    },
    Avatar { user_id: Uuid, x: f64, z: f64, yaw: f64, anim: String },
    Aim { user_id: Uuid, angle: f64, power: f64, spin_x: f64, spin_y: f64 },
    CuePlaced { x: f64, z: f64 },
    Shot { shot: Shot, seq: u64, shooter: u8, state_before: Box<Game> },
    ShotResult { seq: u64, state: Box<Game>, outcome: ShotOutcome },
    GameOver { winner_seat: u8, winner_user_id: Uuid },
    RematchRequested { seat: u8 },
    Chat { user_id: Uuid, text: String },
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
    use pool_core::Table;

    fn user() -> User {
        User { id: Uuid::nil(), username: Some("ann".into()), avatar: Avatar::default() }
    }

    #[test]
    fn client_messages_should_round_trip() {
        let msgs = vec![
            ClientMsg::JoinRoom { match_id: Uuid::new_v4() },
            ClientMsg::LeaveRoom,
            ClientMsg::Avatar { x: 1.0, z: -2.0, yaw: 0.5, anim: "walk".into() },
            ClientMsg::Aim { angle: 1.0, power: 0.5, spin_x: 0.1, spin_y: -0.2 },
            ClientMsg::Shoot { shot: Shot { angle: 0.0, power: 0.8, spin_x: 0.0, spin_y: 0.0 } },
            ClientMsg::PlaceCue { x: -0.6, z: 0.0 },
            ClientMsg::Rematch,
            ClientMsg::Chat { text: "nice".into() },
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
        let (_, outcome) = after.apply_shot(&shot, &Table::standard(), false).unwrap();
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
    fn server_room_state_should_round_trip_and_be_tagged() {
        let m = ServerMsg::RoomState {
            match_id: Uuid::nil(),
            code: "ABC234".into(),
            players: vec![PlayerView { seat: 0, user: user(), connected: true }],
            game: Some(Box::new(Game::new())),
            your_seat: Some(0),
            status: "playing".into(),
            seq: 0,
            rematch: [false, false],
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
