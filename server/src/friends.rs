//! Friends: requests by username, accept/decline/remove, list with presence.
//!
//! Every `{id}` in `/api/friends/{id}/...` and every `id` in the list response is the
//! OTHER user's id (not the friendship row id), for friends, incoming and outgoing alike.

use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{Avatar, User, UserRow, USER_COLUMNS};
use crate::error::{is_unique_violation, AppError, AppResult};
use crate::ws::protocol::ServerMsg;
use crate::AppState;

/// Ids of accepted friends (used for presence fan-out).
pub async fn friend_ids(db: &PgPool, user_id: Uuid) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "SELECT CASE WHEN requester = $1 THEN addressee ELSE requester END FROM friendships \
         WHERE status = 'accepted' AND (requester = $1 OR addressee = $1)",
    )
    .bind(user_id)
    .fetch_all(db)
    .await
}

pub async fn are_friends(db: &PgPool, a: Uuid, b: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM friendships WHERE status = 'accepted' AND \
         ((requester = $1 AND addressee = $2) OR (requester = $2 AND addressee = $1)))",
    )
    .bind(a)
    .bind(b)
    .fetch_one(db)
    .await
}

#[derive(FromRow)]
struct FriendRow {
    other_id: Uuid,
    other_username: Option<String>,
    other_avatar: SqlJson<Avatar>,
    status: String,
    outgoing: bool,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct FriendView {
    user: User,
    online: bool,
}

#[derive(Serialize)]
struct RequestView {
    /// The other user's id; pass it to `/api/friends/{id}/accept|decline` or DELETE.
    id: Uuid,
    user: User,
    created_at: DateTime<Utc>,
}

pub async fn list(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query_as::<_, FriendRow>(
        "SELECT u.id AS other_id, u.username::text AS other_username, u.avatar AS other_avatar, \
                f.status, (f.requester = $1) AS outgoing, f.created_at \
         FROM friendships f \
         JOIN users u ON u.id = CASE WHEN f.requester = $1 THEN f.addressee ELSE f.requester END \
         WHERE f.requester = $1 OR f.addressee = $1 \
         ORDER BY lower(u.username::text)",
    )
    .bind(me.user.id)
    .fetch_all(&state.db)
    .await?;

    let mut friends = Vec::new();
    let mut incoming = Vec::new();
    let mut outgoing = Vec::new();
    for r in rows {
        let user = User { id: r.other_id, username: r.other_username, avatar: r.other_avatar.0 };
        match (r.status.as_str(), r.outgoing) {
            ("accepted", _) => friends.push(FriendView { online: state.hub.is_online(user.id), user }),
            (_, true) => outgoing.push(RequestView { id: user.id, user, created_at: r.created_at }),
            (_, false) => incoming.push(RequestView { id: user.id, user, created_at: r.created_at }),
        }
    }
    Ok(Json(json!({ "friends": friends, "incoming": incoming, "outgoing": outgoing })))
}

#[derive(Deserialize)]
pub struct RequestBody {
    username: String,
}

#[derive(FromRow)]
struct ExistingRow {
    requester: Uuid,
    status: String,
}

pub async fn request(State(state): State<AppState>, me: AuthUser, Json(body): Json<RequestBody>) -> AppResult<Json<Value>> {
    me.require_username()?;
    let target = sqlx::query_as::<_, UserRow>(&format!(
        "SELECT {USER_COLUMNS} FROM users u WHERE u.username = $1::citext"
    ))
    .bind(body.username.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("no player with that username"))?;
    if target.id == me.user.id {
        return Err(AppError::bad_request("you can't add yourself"));
    }

    let existing = sqlx::query_as::<_, ExistingRow>(
        "SELECT requester, status FROM friendships \
         WHERE (requester = $1 AND addressee = $2) OR (requester = $2 AND addressee = $1)",
    )
    .bind(me.user.id)
    .bind(target.id)
    .fetch_optional(&state.db)
    .await?;

    let me_view = User::from(&me.user);
    let target_view = User::from(&target);
    match existing {
        Some(e) if e.status == "accepted" => Err(AppError::conflict("you are already friends")),
        Some(e) if e.requester == me.user.id => Err(AppError::conflict("request already sent")),
        Some(_) => {
            // They already asked us: accept instead of creating a second request.
            accept_pending(&state.db, target.id, me.user.id).await?;
            state.hub.send_to_user(target.id, &ServerMsg::FriendAccepted { user: me_view });
            Ok(Json(json!({ "status": "accepted", "user": target_view })))
        }
        None => {
            sqlx::query("INSERT INTO friendships (id, requester, addressee, status) VALUES ($1, $2, $3, 'pending')")
                .bind(Uuid::new_v4())
                .bind(me.user.id)
                .bind(target.id)
                .execute(&state.db)
                .await
                .map_err(|e| if is_unique_violation(&e) { AppError::conflict("request already sent") } else { e.into() })?;
            state.hub.send_to_user(target.id, &ServerMsg::FriendRequest { from: me_view });
            Ok(Json(json!({ "status": "pending", "user": target_view })))
        }
    }
}

/// Accepts a pending request from `requester` to `addressee`. Returns false if none.
async fn accept_pending(db: &PgPool, requester: Uuid, addressee: Uuid) -> sqlx::Result<bool> {
    let res = sqlx::query(
        "UPDATE friendships SET status = 'accepted' WHERE requester = $1 AND addressee = $2 AND status = 'pending'",
    )
    .bind(requester)
    .bind(addressee)
    .execute(db)
    .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn accept(State(state): State<AppState>, me: AuthUser, Path(other): Path<Uuid>) -> AppResult<Json<Value>> {
    if !accept_pending(&state.db, other, me.user.id).await? {
        return Err(AppError::not_found("no pending request from that player"));
    }
    state.hub.send_to_user(other, &ServerMsg::FriendAccepted { user: User::from(&me.user) });
    Ok(Json(json!({ "ok": true })))
}

pub async fn decline(State(state): State<AppState>, me: AuthUser, Path(other): Path<Uuid>) -> AppResult<Json<Value>> {
    let res = sqlx::query("DELETE FROM friendships WHERE requester = $1 AND addressee = $2 AND status = 'pending'")
        .bind(other)
        .bind(me.user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::not_found("no pending request from that player"));
    }
    Ok(Json(json!({ "ok": true })))
}

/// Removes a friend, or cancels an outgoing/incoming request, in either direction.
pub async fn remove(State(state): State<AppState>, me: AuthUser, Path(other): Path<Uuid>) -> AppResult<Json<Value>> {
    let res = sqlx::query(
        "DELETE FROM friendships WHERE (requester = $1 AND addressee = $2) OR (requester = $2 AND addressee = $1)",
    )
    .bind(me.user.id)
    .bind(other)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::not_found("not friends with that player"));
    }
    Ok(Json(json!({ "ok": true })))
}
