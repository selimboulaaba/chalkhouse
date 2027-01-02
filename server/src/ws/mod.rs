//! Realtime: `GET /ws` upgrade, presence, and rooms.

pub mod bots;
pub mod hub;
pub mod protocol;
pub mod props;
pub mod room;
pub mod save;
mod session;
pub mod table;
pub mod ticket;

use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{Query, State};
use axum::http::header::ORIGIN;
use axum::http::HeaderMap;
use axum::response::Response;

use serde::Deserialize;

use crate::auth::OptionalUser;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::AppState;

/// Frames larger than this are rejected; real messages are well under 1 KB.
const MAX_MESSAGE_BYTES: usize = 16 * 1024;

#[derive(Deserialize)]
pub struct WsQuery {
    ticket: Option<String>,
}

/// Upgrades to a WebSocket. Auth is a one-time `?ticket=` from `POST /api/ws-ticket`
/// (needed when the web app is on another site) or the session cookie (same site).
/// Browsers must also send an allowed `Origin` (stops cross-site socket hijacking).
pub async fn ws_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<WsQuery>,
    OptionalUser(cookie_user): OptionalUser,
    ws: WebSocketUpgrade,
) -> AppResult<Response> {
    if let Some(origin) = headers.get(ORIGIN) {
        if !origin.to_str().is_ok_and(|o| state.cfg.origin_allowed(o)) {
            return Err(AppError::forbidden("origin not allowed"));
        }
    }
    let user = match q.ticket.as_deref() {
        Some(t) => {
            let id = state.tickets.redeem(t).ok_or(AppError::Unauthorized)?;
            db::user_by_id(&state.db, id).await?.ok_or(AppError::Unauthorized)?
        }
        None => cookie_user.ok_or(AppError::Unauthorized)?.user,
    };
    if user.username.is_none() {
        return Err(AppError::forbidden("choose a username first"));
    }
    Ok(ws
        .max_message_size(MAX_MESSAGE_BYTES)
        .max_frame_size(MAX_MESSAGE_BYTES)
        .on_upgrade(move |socket| session::run(state, user, socket)))
}
