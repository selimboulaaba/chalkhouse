//! Match invites between friends.

use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{match_by_id, Avatar, User};
use crate::error::{AppError, AppResult};
use crate::friends::are_friends;
use crate::matches::join_match;
use crate::ws::protocol::{InviteView, ServerMsg};
use crate::ws::room::MatchStatus;
use crate::AppState;

#[derive(FromRow)]
struct InviteRow {
    id: Uuid,
    match_id: Uuid,
    code: String,
    rules: String,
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
            match_id: r.match_id,
            code: r.code,
            rules: r.rules,
            created_at: r.created_at,
        }
    }
}

const INVITE_SELECT: &str = "SELECT i.id, i.match_id, m.code, m.rules, i.created_at, \
        u.id AS from_id, u.username::text AS from_username, u.avatar AS from_avatar \
     FROM invites i JOIN matches m ON m.id = i.match_id JOIN users u ON u.id = i.from_user";

#[derive(Deserialize)]
pub struct CreateBody {
    friend_id: Uuid,
    match_id: Uuid,
}

pub async fn create(State(state): State<AppState>, me: AuthUser, Json(body): Json<CreateBody>) -> AppResult<Json<Value>> {
    me.require_username()?;
    if !are_friends(&state.db, me.user.id, body.friend_id).await? {
        return Err(AppError::forbidden("you can only invite friends"));
    }
    let m = match_by_id(&state.db, body.match_id).await?.ok_or_else(|| AppError::not_found("match not found"))?;
    if !m.has_player(me.user.id) {
        return Err(AppError::forbidden("you are not in this match"));
    }
    if MatchStatus::parse(&m.status) == MatchStatus::Finished {
        return Err(AppError::conflict("that match is over"));
    }
    if m.has_player(body.friend_id) {
        return Err(AppError::conflict("they are already in this match"));
    }
    if m.p2.is_some() {
        return Err(AppError::conflict("that match is full"));
    }

    // Re-inviting returns the existing pending invite instead of stacking duplicates.
    let existing = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM invites WHERE from_user = $1 AND to_user = $2 AND match_id = $3 AND status = 'pending'",
    )
    .bind(me.user.id)
    .bind(body.friend_id)
    .bind(m.id)
    .fetch_optional(&state.db)
    .await?;
    let invite_id = match existing {
        Some(id) => id,
        None => {
            let id = Uuid::new_v4();
            sqlx::query("INSERT INTO invites (id, from_user, to_user, match_id, status) VALUES ($1, $2, $3, $4, 'pending')")
                .bind(id)
                .bind(me.user.id)
                .bind(body.friend_id)
                .bind(m.id)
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
        "{INVITE_SELECT} WHERE i.to_user = $1 AND i.status = 'pending' AND m.status <> 'finished' \
         ORDER BY i.created_at DESC LIMIT 50"
    ))
    .bind(me.user.id)
    .fetch_all(&state.db)
    .await?;
    let invites: Vec<InviteView> = rows.into_iter().map(InviteView::from).collect();
    Ok(Json(json!({ "invites": invites })))
}

/// Returns the invite's match id if it is pending and addressed to `user`.
async fn pending_invite_for(db: &PgPool, invite_id: Uuid, user: Uuid) -> AppResult<Uuid> {
    sqlx::query_scalar::<_, Uuid>("SELECT match_id FROM invites WHERE id = $1 AND to_user = $2 AND status = 'pending'")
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
    let match_id = pending_invite_for(&state.db, id, me.user.id).await?;
    let joined = join_match(&state.db, match_id, me.user.id).await;
    // A full or finished match makes the invite useless either way.
    set_status(&state.db, id, if joined.is_ok() { "accepted" } else { "declined" }).await?;
    Ok(Json(json!({ "match_id": joined? })))
}

pub async fn decline(State(state): State<AppState>, me: AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    pending_invite_for(&state.db, id, me.user.id).await?;
    set_status(&state.db, id, "declined").await?;
    Ok(Json(json!({ "ok": true })))
}
