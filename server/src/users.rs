//! `/api/me` and user search.

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;

use crate::auth::AuthUser;
use crate::catalog::{CosmeticKind, CATALOG};
use crate::db::{Avatar, Me, User, UserRow, USER_COLUMNS};
use crate::economy::require_owned;
use crate::error::{is_unique_violation, AppError, AppResult};
use crate::AppState;

/// 3 to 20 characters of `[a-zA-Z0-9_]`.
pub fn validate_username(raw: &str) -> Result<String, &'static str> {
    let name = raw.trim();
    if !(3..=20).contains(&name.len()) {
        return Err("usernames are 3 to 20 characters");
    }
    if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return Err("usernames can only use letters, digits and _");
    }
    Ok(name.to_string())
}

fn is_hex_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s.bytes().skip(1).all(|b| b.is_ascii_hexdigit())
}

/// Checks every field against the catalog, not whether the player owns it. Colors are normalized to uppercase.
pub fn validate_avatar(a: &Avatar) -> Result<Avatar, &'static str> {
    if !is_hex_color(&a.color) {
        return Err("avatar color must look like #RRGGBB");
    }
    if CATALOG.cosmetic(CosmeticKind::Hat, &a.hat).is_none() {
        return Err("unknown hat");
    }
    if CATALOG.cosmetic(CosmeticKind::Cue, &a.cue).is_none() {
        return Err("unknown cue");
    }
    if CATALOG.cosmetic(CosmeticKind::Cloth, &a.cloth).is_none() {
        return Err("unknown cloth");
    }
    if CATALOG.cosmetic(CosmeticKind::Glasses, &a.glasses).is_none() {
        return Err("unknown glasses");
    }
    // Empty is the default for these.
    let known = |kind, id: &str| id.is_empty() || CATALOG.cosmetic(kind, id).is_some();
    if !known(CosmeticKind::Character, &a.character) {
        return Err("unknown character");
    }
    if !known(CosmeticKind::Top, &a.top) || !known(CosmeticKind::Bottom, &a.bottom) || !known(CosmeticKind::Shoes, &a.shoes) {
        return Err("unknown clothes");
    }
    let dyes = [&a.top_color, &a.bottom_color, &a.shoes_color, &a.hat_color];
    if !dyes.into_iter().all(|c| c.is_empty() || is_hex_color(c)) {
        return Err("clothes colors must look like #RRGGBB");
    }
    Ok(Avatar {
        color: a.color.to_ascii_uppercase(),
        top_color: a.top_color.to_ascii_uppercase(),
        bottom_color: a.bottom_color.to_ascii_uppercase(),
        shoes_color: a.shoes_color.to_ascii_uppercase(),
        hat_color: a.hat_color.to_ascii_uppercase(),
        ..a.clone()
    })
}

/// Escapes LIKE wildcards; `_` is legal in usernames so it must be literal.
fn like_prefix(q: &str) -> String {
    let mut s = String::with_capacity(q.len() + 1);
    for c in q.chars() {
        if matches!(c, '%' | '_' | '\\') {
            s.push('\\');
        }
        s.push(c);
    }
    s.push('%');
    s
}

pub async fn get_me(user: AuthUser) -> Json<Me> {
    Json(Me::from(&user.user))
}

#[derive(Deserialize)]
pub struct PatchMe {
    username: Option<String>,
    avatar: Option<Avatar>,
}

pub async fn patch_me(State(state): State<AppState>, user: AuthUser, Json(body): Json<PatchMe>) -> AppResult<Json<Me>> {
    let username = body.username.as_deref().map(validate_username).transpose().map_err(AppError::bad_request)?;
    let avatar = body.avatar.as_ref().map(validate_avatar).transpose().map_err(AppError::bad_request)?;
    if let Some(a) = &avatar {
        require_owned(&state.db, user.user.id, a).await?;
    }

    let updated = sqlx::query_as::<_, UserRow>(&format!(
        "UPDATE users AS u SET username = COALESCE($2::citext, u.username), avatar = COALESCE($3, u.avatar) \
         WHERE u.id = $1 RETURNING {USER_COLUMNS}"
    ))
    .bind(user.user.id)
    .bind(username)
    .bind(avatar.map(SqlJson))
    .fetch_one(&state.db)
    .await
    .map_err(|e| if is_unique_violation(&e) { AppError::conflict("that username is taken") } else { e.into() })?;
    Ok(Json(Me::from(&updated)))
}

#[derive(Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    q: String,
}

pub async fn search(State(state): State<AppState>, user: AuthUser, Query(q): Query<SearchQuery>) -> AppResult<Json<Value>> {
    let q = q.q.trim();
    if q.is_empty() || q.len() > 20 {
        return Ok(Json(json!({ "users": [] })));
    }
    let rows = sqlx::query_as::<_, UserRow>(&format!(
        "SELECT {USER_COLUMNS} FROM users u \
         WHERE u.username IS NOT NULL AND u.username::text ILIKE $1 ESCAPE '\\' AND u.id <> $2 \
         ORDER BY lower(u.username::text) LIMIT 10"
    ))
    .bind(like_prefix(q))
    .bind(user.user.id)
    .fetch_all(&state.db)
    .await?;
    let users: Vec<User> = rows.iter().map(User::from).collect();
    Ok(Json(json!({ "users": users })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_username_should_accept_letters_digits_underscore() {
        assert_eq!(validate_username(" Eight_Ball9 "), Ok("Eight_Ball9".to_string()));
    }

    #[test]
    fn validate_username_should_reject_bad_lengths() {
        assert!(validate_username("ab").is_err() && validate_username(&"a".repeat(21)).is_err());
    }

    #[test]
    fn validate_username_should_reject_other_characters() {
        let bad = ["bad name", "dash-name", "dot.name", "émile", "semi;colon"];
        assert!(bad.iter().all(|n| validate_username(n).is_err()));
    }

    #[test]
    fn validate_avatar_should_accept_presets_and_uppercase_color() {
        let a = Avatar { color: "#1d4e8f".into(), hat: "crown".into(), cue: "maple".into(), cloth: "green".into(), ..Avatar::default() };
        assert_eq!(validate_avatar(&a).map(|a| a.color), Ok("#1D4E8F".to_string()));
    }

    #[test]
    fn validate_avatar_should_reject_unknown_values() {
        let base = Avatar::default();
        let bad = [
            Avatar { color: "red".into(), ..base.clone() },
            Avatar { color: "#12345G".into(), ..base.clone() },
            Avatar { hat: "sombrero".into(), ..base.clone() },
            Avatar { cue: "broom".into(), ..base.clone() },
            // A cue, not a hat.
            Avatar { hat: "carbon".into(), ..base.clone() },
            Avatar { cloth: "plaid".into(), ..base.clone() },
            Avatar { character: "robot-2".into(), ..base.clone() },
            Avatar { top: "cape".into(), ..base.clone() },
            Avatar { bottom: "../x".into(), ..base.clone() },
            Avatar { shoes: "skates".into(), ..base.clone() },
            Avatar { top_color: "green".into(), ..base.clone() },
            Avatar { hat_color: "#12".into(), ..base.clone() },
            Avatar { glasses: String::new(), ..base },
        ];
        assert!(bad.iter().all(|a| validate_avatar(a).is_err()));
    }

    #[test]
    fn validate_avatar_should_keep_a_valid_outfit() {
        let a = Avatar { character: "casual-m".into(), top: "king-m".into(), glasses: "shades".into(), ..Avatar::default() };
        assert_eq!(validate_avatar(&a), Ok(a));
    }

    #[test]
    fn validate_avatar_should_accept_dyes_and_their_absence() {
        let a = Avatar { top_color: "#2f7d4f".into(), ..Avatar::default() };
        let ok = validate_avatar(&a).expect("valid dye");
        assert_eq!((ok.top_color.as_str(), ok.hat_color.as_str()), ("#2F7D4F", ""));
        // Saved before clothes could be dyed.
        let old: Avatar = serde_json::from_str(r##"{"color":"#C9A04E","hat":"cap","cue":"walnut"}"##).expect("old avatar");
        assert_eq!(old.shoes_color, "");
    }

    #[test]
    fn like_prefix_should_escape_wildcards() {
        assert_eq!(like_prefix("a_b%"), "a\\_b\\%%");
    }
}
