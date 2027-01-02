//! Finished racks: everyone's history. New ones are written by `ws::save`.

use axum::extract::State;
use axum::Json;
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::FromRow;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{Avatar, User};
use crate::error::AppResult;
use crate::AppState;

#[derive(FromRow)]
struct HistoryRow {
    id: Uuid,
    rules: String,
    won: bool,
    created_at: DateTime<Utc>,
    ended_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct PlayerRow {
    match_id: Uuid,
    /// On the caller's side.
    partner: bool,
    id: Uuid,
    username: Option<String>,
    avatar: SqlJson<Avatar>,
}

#[derive(Serialize)]
struct HistoryItem {
    match_id: Uuid,
    rules: String,
    opponents: Vec<User>,
    partner: Option<User>,
    /// "win" or "loss" from the caller's point of view.
    result: &'static str,
    created_at: DateTime<Utc>,
    ended_at: Option<DateTime<Utc>>,
}

pub async fn history(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query_as::<_, HistoryRow>(
        "SELECT m.id, m.rules, COALESCE(m.winner_side = me.side, false) AS won, m.created_at, m.ended_at \
         FROM match_players me JOIN matches m ON m.id = me.match_id \
         WHERE me.user_id = $1 AND m.status = 'finished' \
         ORDER BY m.ended_at DESC NULLS LAST LIMIT 20",
    )
    .bind(me.user.id)
    .fetch_all(&state.db)
    .await?;
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut others = sqlx::query_as::<_, PlayerRow>(
        "SELECT o.match_id, o.side = me.side AS partner, u.id, u.username::text AS username, u.avatar \
         FROM match_players o \
         JOIN match_players me ON me.match_id = o.match_id AND me.user_id = $1 \
         JOIN users u ON u.id = o.user_id \
         WHERE o.match_id = ANY($2) AND o.user_id <> $1 ORDER BY o.place",
    )
    .bind(me.user.id)
    .bind(ids)
    .fetch_all(&state.db)
    .await?;
    let items: Vec<HistoryItem> = rows
        .into_iter()
        .map(|r| {
            let (mine, rest) = std::mem::take(&mut others).into_iter().partition(|o: &PlayerRow| o.match_id == r.id);
            others = rest;
            let (partners, opponents): (Vec<_>, Vec<_>) = Vec::into_iter(mine).partition(|o: &PlayerRow| o.partner);
            let user = |o: PlayerRow| User { id: o.id, username: o.username, avatar: o.avatar.0 };
            HistoryItem {
                match_id: r.id,
                rules: r.rules,
                opponents: opponents.into_iter().map(user).collect(),
                partner: partners.into_iter().next().map(user),
                result: if r.won { "win" } else { "loss" },
                created_at: r.created_at,
                ended_at: r.ended_at,
            }
        })
        .collect();
    Ok(Json(json!({ "matches": items })))
}
