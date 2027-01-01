//! Match rooms over REST: create, join by code, history.

use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Utc};
use pool_core::Rules;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{Avatar, User};
use crate::error::{is_unique_violation, AppError, AppResult};
use crate::ws::room::MatchStatus;
use crate::AppState;

/// No 0/O or 1/I, so codes survive being read aloud or typed from a phone.
pub const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub const CODE_LEN: usize = 6;

pub fn generate_match_code<R: Rng + ?Sized>(rng: &mut R) -> String {
    (0..CODE_LEN).map(|_| char::from(CODE_ALPHABET[rng.gen_range(0..CODE_ALPHABET.len())])).collect()
}

/// Uppercases user input and checks it only uses the code alphabet.
pub fn normalize_match_code(raw: &str) -> Option<String> {
    let code = raw.trim().to_ascii_uppercase();
    (code.len() == CODE_LEN && code.bytes().all(|b| CODE_ALPHABET.contains(&b))).then_some(code)
}

/// Inserts a match with a fresh code, retrying on the (rare) code collision.
pub async fn insert_match(
    db: &PgPool,
    p1: Uuid,
    p2: Option<Uuid>,
    status: MatchStatus,
    sabotage: bool,
    rules: Rules,
) -> sqlx::Result<(Uuid, String)> {
    let mut attempt = 0;
    loop {
        let id = Uuid::new_v4();
        let code = generate_match_code(&mut rand::thread_rng());
        let res = sqlx::query("INSERT INTO matches (id, code, status, p1, p2, sabotage, rules) VALUES ($1, $2, $3, $4, $5, $6, $7)")
            .bind(id)
            .bind(&code)
            .bind(status.as_str())
            .bind(p1)
            .bind(p2)
            .bind(sabotage)
            .bind(rules.as_str())
            .execute(db)
            .await;
        match res {
            Ok(_) => return Ok((id, code)),
            Err(e) if is_unique_violation(&e) && attempt < 5 => attempt += 1,
            Err(e) => return Err(e),
        }
    }
}

#[derive(FromRow)]
struct SeatRow {
    id: Uuid,
    status: String,
    p1: Uuid,
    p2: Option<Uuid>,
}

/// Puts `user` in seat 2 of the match, or does nothing if already seated.
pub async fn join_match(db: &PgPool, match_id: Uuid, user: Uuid) -> AppResult<Uuid> {
    let m = sqlx::query_as::<_, SeatRow>("SELECT id, status, p1, p2 FROM matches WHERE id = $1")
        .bind(match_id)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::not_found("match not found"))?;
    if m.p1 == user || m.p2 == Some(user) {
        return Ok(m.id);
    }
    if MatchStatus::parse(&m.status) == MatchStatus::Finished {
        return Err(AppError::conflict("that match is over"));
    }
    if m.p2.is_some() {
        return Err(AppError::conflict("that match is full"));
    }
    // The `p2 IS NULL` guard makes two simultaneous joiners race safely.
    let claimed = sqlx::query_scalar::<_, Uuid>("UPDATE matches SET p2 = $2 WHERE id = $1 AND p2 IS NULL RETURNING id")
        .bind(m.id)
        .bind(user)
        .fetch_optional(db)
        .await?;
    claimed.ok_or_else(|| AppError::conflict("that match is full"))
}

fn sabotage_on() -> bool {
    true
}

#[derive(Deserialize)]
struct CreateBody {
    /// False for a clean game without items.
    #[serde(default = "sabotage_on")]
    sabotage: bool,
    /// 8-ball unless the client says otherwise.
    #[serde(default)]
    rules: Rules,
}

/// The body is optional: older clients send none.
fn parse_create(body: &[u8]) -> Option<CreateBody> {
    if body.is_empty() {
        return Some(CreateBody { sabotage: sabotage_on(), rules: Rules::default() });
    }
    serde_json::from_slice(body).ok()
}

pub async fn create(State(state): State<AppState>, me: AuthUser, body: Bytes) -> AppResult<Json<Value>> {
    me.require_username()?;
    let body = parse_create(&body).ok_or_else(|| AppError::bad_request("invalid match options"))?;
    let (match_id, code) = insert_match(&state.db, me.user.id, None, MatchStatus::Waiting, body.sabotage, body.rules).await?;
    Ok(Json(json!({ "match_id": match_id, "code": code })))
}

pub async fn join_by_code(State(state): State<AppState>, me: AuthUser, Path(code): Path<String>) -> AppResult<Json<Value>> {
    me.require_username()?;
    let code = normalize_match_code(&code).ok_or_else(|| AppError::not_found("no match with that code"))?;
    let match_id = sqlx::query_scalar::<_, Uuid>("SELECT id FROM matches WHERE code = $1")
        .bind(&code)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::not_found("no match with that code"))?;
    let match_id = join_match(&state.db, match_id, me.user.id).await?;
    Ok(Json(json!({ "match_id": match_id })))
}

#[derive(FromRow)]
struct HistoryRow {
    id: Uuid,
    code: String,
    rules: String,
    winner: Option<Uuid>,
    created_at: DateTime<Utc>,
    ended_at: Option<DateTime<Utc>>,
    opp_id: Option<Uuid>,
    opp_username: Option<String>,
    opp_avatar: Option<SqlJson<Avatar>>,
}

#[derive(Serialize)]
struct HistoryItem {
    match_id: Uuid,
    code: String,
    rules: String,
    opponent: Option<User>,
    /// "win" or "loss" from the caller's point of view.
    result: &'static str,
    created_at: DateTime<Utc>,
    ended_at: Option<DateTime<Utc>>,
}

pub async fn history(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query_as::<_, HistoryRow>(
        "SELECT m.id, m.code, m.rules, m.winner, m.created_at, m.ended_at, \
                u.id AS opp_id, u.username::text AS opp_username, u.avatar AS opp_avatar \
         FROM matches m \
         LEFT JOIN users u ON u.id = CASE WHEN m.p1 = $1 THEN m.p2 ELSE m.p1 END \
         WHERE m.status = 'finished' AND (m.p1 = $1 OR m.p2 = $1) \
         ORDER BY m.ended_at DESC NULLS LAST LIMIT 20",
    )
    .bind(me.user.id)
    .fetch_all(&state.db)
    .await?;
    let items: Vec<HistoryItem> = rows
        .into_iter()
        .map(|r| HistoryItem {
            match_id: r.id,
            code: r.code,
            rules: r.rules,
            opponent: match (r.opp_id, r.opp_avatar) {
                (Some(id), Some(avatar)) => Some(User { id, username: r.opp_username, avatar: avatar.0 }),
                _ => None,
            },
            result: if r.winner == Some(me.user.id) { "win" } else { "loss" },
            created_at: r.created_at,
            ended_at: r.ended_at,
        })
        .collect();
    Ok(Json(json!({ "matches": items })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::rngs::StdRng;
    use rand::SeedableRng;

    #[test]
    fn match_code_should_use_only_unambiguous_characters() {
        let mut rng = StdRng::seed_from_u64(1);
        let ok = (0..500).map(|_| generate_match_code(&mut rng)).all(|c| {
            c.len() == CODE_LEN && !c.contains(['0', 'O', '1', 'I']) && c.bytes().all(|b| CODE_ALPHABET.contains(&b))
        });
        assert!(ok);
    }

    #[test]
    fn alphabet_should_exclude_ambiguous_characters() {
        assert!(!CODE_ALPHABET.iter().any(|b| b"0O1I".contains(b)));
    }

    #[test]
    fn create_body_should_be_optional_and_default_to_sabotage() {
        let on = |b: &str| parse_create(b.as_bytes()).map(|b| b.sabotage);
        assert_eq!((on(""), on("{}"), on(r#"{"sabotage":false}"#), on("nope")), (Some(true), Some(true), Some(false), None));
    }

    #[test]
    fn create_body_should_take_known_games_only() {
        let rules = |b: &str| parse_create(b.as_bytes()).map(|b| b.rules);
        assert_eq!(
            (rules("{}"), rules(r#"{"rules":"snooker"}"#), rules(r#"{"rules":"nine_ball"}"#), rules(r#"{"rules":"darts"}"#)),
            (Some(Rules::EightBall), Some(Rules::Snooker), Some(Rules::NineBall), None)
        );
    }

    #[test]
    fn normalize_match_code_should_uppercase_valid_codes() {
        assert_eq!(normalize_match_code(" abc234 ").as_deref(), Some("ABC234"));
    }

    #[test]
    fn normalize_match_code_should_reject_ambiguous_or_short_codes() {
        assert!(normalize_match_code("ABC10O").is_none() && normalize_match_code("ABC").is_none());
    }
}
