//! Invites to a room, between friends.

use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{Avatar, User};
use crate::error::{AppError, AppResult};
use crate::friends::are_friends;
use crate::rooms::{check_access, open_room};
use crate::ws::protocol::{InviteView, ServerMsg};
use crate::ws::save::add_member;
use crate::AppState;

#[derive(FromRow)]
struct InviteRow {
    id: Uuid,
    room_id: Uuid,
    code: String,
    room: String,
    created_at: DateTime<Utc>,
    from_id: Uuid,
    from_username: Option<String>,
    from_avatar: SqlJson<Avatar>,
}

impl From<InviteRow> for InviteView {
    fn from(r: InviteRow) -> Self {
        Self {
            id: r.id,
            from: User { id: r.from_id, username: r.from_username, avatar: r.from_avatar.0 },
            room_id: r.room_id,
            code: r.code,
            room: r.room,
            created_at: r.created_at,
        }
    }
}

const INVITE_SELECT: &str = "SELECT i.id, i.room_id, r.code, r.name AS room, i.created_at, \
        u.id AS from_id, u.username::text AS from_username, u.avatar AS from_avatar \
     FROM invites i JOIN rooms r ON r.id = i.room_id JOIN users u ON u.id = i.from_user";

#[derive(Deserialize)]
pub struct CreateBody {
    friend_id: Uuid,
    room_id: Uuid,
}

pub async fn create(State(state): State<AppState>, me: AuthUser, Json(body): Json<CreateBody>) -> AppResult<Json<Value>> {
    me.require_username()?;
    if !are_friends(&state.db, me.user.id, body.friend_id).await? {
        return Err(AppError::forbidden("you can only invite friends"));
    }
    let room = open_room(&state.db, body.room_id).await?;
    // Only from inside: whoever isn't let in can't let others in.
    check_access(&state.db, &room, me.user.id).await?;
    if let Some(live) = state.hub.room(room.id) {
        let live = live.lock().await;
        if live.person(body.friend_id).is_ok() {
            return Err(AppError::conflict("they are already in this room"));
        }
        if live.is_banned(body.friend_id) {
            return Err(AppError::conflict("the host has banned them from this room"));
        }
    }

    // Re-inviting returns the existing pending invite instead of stacking duplicates.
    let existing = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM invites WHERE from_user = $1 AND to_user = $2 AND room_id = $3 AND status = 'pending'",
    )
    .bind(me.user.id)
    .bind(body.friend_id)
    .bind(room.id)
    .fetch_optional(&state.db)
    .await?;
    let invite_id = match existing {
        Some(id) => id,
        None => {
            let id = Uuid::new_v4();
            sqlx::query("INSERT INTO invites (id, from_user, to_user, room_id, status) VALUES ($1, $2, $3, $4, 'pending')")
                .bind(id)
                .bind(me.user.id)
                .bind(body.friend_id)
                .bind(room.id)
                .execute(&state.db)
                .await?;
            id
        }
    };

    let invite: InviteView = sqlx::query_as::<_, InviteRow>(&format!("{INVITE_SELECT} WHERE i.id = $1"))
        .bind(invite_id)
        .fetch_one(&state.db)
        .await?
        .into();
    let delivered = state.hub.send_to_user(body.friend_id, &ServerMsg::Invite { invite: invite.clone() });
    Ok(Json(json!({ "invite": invite, "delivered": delivered })))
}

pub async fn list(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query_as::<_, InviteRow>(&format!(
        "{INVITE_SELECT} WHERE i.to_user = $1 AND i.status = 'pending' AND r.closed_at IS NULL \
         ORDER BY i.created_at DESC LIMIT 50"
    ))
    .bind(me.user.id)
    .fetch_all(&state.db)
    .await?;
    let invites: Vec<InviteView> = rows.into_iter().map(InviteView::from).collect();
    Ok(Json(json!({ "invites": invites })))
}

/// Returns the invite's room id if it is pending and addressed to `user`.
async fn pending_invite_for(db: &PgPool, invite_id: Uuid, user: Uuid) -> AppResult<Uuid> {
    sqlx::query_scalar::<_, Uuid>("SELECT room_id FROM invites WHERE id = $1 AND to_user = $2 AND status = 'pending' AND room_id IS NOT NULL")
        .bind(invite_id)
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::not_found("invite not found"))
}

async fn set_status(db: &PgPool, invite_id: Uuid, status: &str) -> sqlx::Result<()> {
    sqlx::query("UPDATE invites SET status = $2 WHERE id = $1").bind(invite_id).bind(status).execute(db).await?;
    Ok(())
}

pub async fn accept(State(state): State<AppState>, me: AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    me.require_username()?;
    let room_id = pending_invite_for(&state.db, id, me.user.id).await?;
    let let_in = async {
        let room = open_room(&state.db, room_id).await?;
        add_member(&state.db, room.id, me.user.id).await?;
        check_access(&state.db, &room, me.user.id).await
    };
    let joined = let_in.await;
    // A closed room makes the invite useless either way.
    set_status(&state.db, id, if joined.is_ok() { "accepted" } else { "declined" }).await?;
    joined?;
    Ok(Json(json!({ "room_id": room_id })))
}

pub async fn decline(State(state): State<AppState>, me: AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    pending_invite_for(&state.db, id, me.user.id).await?;
    set_status(&state.db, id, "declined").await?;
    Ok(Json(json!({ "ok": true })))
}
