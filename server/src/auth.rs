//! Email one-time-code login, sessions and the `AuthUser` / `OptionalUser` extractors.

use axum::extract::{FromRequestParts, State};
use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{Duration, Utc};
use rand::rngs::OsRng;
use rand::{Rng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::types::Json as SqlJson;
use uuid::Uuid;

use crate::catalog::CATALOG;
use crate::db::{Avatar, Me, UserRow, USER_COLUMNS};
use crate::error::{AppError, AppResult};
use crate::AppState;

pub const SESSION_COOKIE: &str = "ch_session";
const CODE_TTL_MINUTES: i64 = 10;
const CODE_RESEND_SECONDS: i64 = 30;
const MAX_CODE_ATTEMPTS: i32 = 5;
const SESSION_DAYS: i64 = 30;

// ---------- pure helpers ----------

/// Uniformly random 6-digit code from the OS CSPRNG, zero padded.
pub fn generate_code<R: Rng + ?Sized>(rng: &mut R) -> String {
    format!("{:06}", rng.gen_range(0..1_000_000u32))
}

pub fn sha256(data: &[u8]) -> Vec<u8> {
    Sha256::digest(data).to_vec()
}

/// The code hash is bound to the email so equal codes for different emails differ.
pub fn hash_code(email: &str, code: &str) -> Vec<u8> {
    sha256(format!("{email}:{code}").as_bytes())
}

/// 32 random bytes, hex encoded (64 chars). Only its sha256 is stored.
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    hex(&bytes)
}

pub fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
        // Writing to a String cannot fail.
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// Constant-time comparison so timing does not reveal how much of a hash matched.
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Loose email check, returns the normalized (trimmed, lowercase) address.
pub fn normalize_email(raw: &str) -> Option<String> {
    let email = raw.trim().to_lowercase();
    if email.len() > 254 || email.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let (local, domain) = email.split_once('@')?;
    let domain_ok = !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !domain.contains("..");
    (!local.is_empty() && local.len() <= 64 && domain_ok).then_some(email)
}

/// A 6-digit numeric code, tolerant of surrounding whitespace.
fn normalize_code(raw: &str) -> Option<String> {
    let code = raw.trim();
    (code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit())).then(|| code.to_string())
}

pub fn session_cookie(token: &str, secure: bool) -> String {
    format!(
        "{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{}",
        SESSION_DAYS * 86_400,
        if secure { "; Secure" } else { "" }
    )
}

fn clear_cookie(secure: bool) -> String {
    format!("{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{}", if secure { "; Secure" } else { "" })
}

/// Reads `ch_session` from the Cookie header(s).
pub fn session_token_from_headers(headers: &HeaderMap) -> Option<String> {
    headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(k, _)| *k == SESSION_COOKIE)
        .map(|(_, v)| v.trim().to_string())
        .filter(|v| !v.is_empty() && v.len() <= 128)
}

// ---------- extractors ----------

/// A logged-in user. Rejects with 401 `{"error":"not logged in"}`.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user: UserRow,
    pub token_hash: Vec<u8>,
}

impl AuthUser {
    /// Social and match features need a username so other players can see who you are.
    pub fn require_username(&self) -> AppResult<&str> {
        self.user.username.as_deref().ok_or_else(|| AppError::forbidden("choose a username first"))
    }
}

/// Like `AuthUser`, but never rejects.
#[derive(Debug, Clone)]
pub struct OptionalUser(pub Option<AuthUser>);

async fn load_session(parts: &Parts, state: &AppState) -> AppResult<Option<AuthUser>> {
    let Some(token) = session_token_from_headers(&parts.headers) else {
        return Ok(None);
    };
    let token_hash = sha256(token.as_bytes());
    let user = sqlx::query_as::<_, UserRow>(&format!(
        "SELECT {USER_COLUMNS} FROM sessions s JOIN users u ON u.id = s.user_id \
         WHERE s.token_hash = $1 AND s.expires_at > now()"
    ))
    .bind(&token_hash)
    .fetch_optional(&state.db)
    .await?;
    Ok(user.map(|user| AuthUser { user, token_hash }))
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        load_session(parts, state).await?.ok_or(AppError::Unauthorized)
    }
}

impl FromRequestParts<AppState> for OptionalUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        Ok(Self(load_session(parts, state).await?))
    }
}

// ---------- handlers ----------

#[derive(Deserialize)]
pub struct RequestCodeBody {
    email: String,
}

pub async fn request_code(State(state): State<AppState>, Json(body): Json<RequestCodeBody>) -> AppResult<Json<serde_json::Value>> {
    let email = normalize_email(&body.email).ok_or_else(|| AppError::bad_request("enter a valid email address"))?;
    let code = generate_code(&mut OsRng);
    let expires_at = Utc::now() + Duration::minutes(CODE_TTL_MINUTES);

    // One atomic statement: insert, or replace only if the previous code is older
    // than the resend window. No row back means we are rate limited.
    let inserted = sqlx::query(&format!(
        "INSERT INTO login_codes (email, code_hash, expires_at, attempts, created_at) \
         VALUES ($1::citext, $2, $3, 0, now()) \
         ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, \
             attempts = 0, created_at = now() \
         WHERE login_codes.created_at < now() - interval '{CODE_RESEND_SECONDS} seconds' \
         RETURNING email"
    ))
    .bind(&email)
    .bind(hash_code(&email, &code))
    .bind(expires_at)
    .fetch_optional(&state.db)
    .await?;
    if inserted.is_none() {
        return Err(AppError::TooManyRequests(format!(
            "please wait {CODE_RESEND_SECONDS} seconds before asking for another code"
        )));
    }

    if let Err(e) = state.mailer.send_login_code(&email, &code).await {
        tracing::error!(error = ?e, "sending the login code failed");
        // Let the user retry right away instead of waiting out the rate limit.
        sqlx::query("DELETE FROM login_codes WHERE email = $1::citext").bind(&email).execute(&state.db).await?;
        return Err(AppError::Internal(anyhow::anyhow!("could not send the email")));
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
pub struct VerifyBody {
    email: String,
    code: String,
}

#[derive(Serialize)]
pub struct VerifyResponse {
    user: Me,
    needs_username: bool,
}

#[derive(sqlx::FromRow)]
struct CodeRow {
    code_hash: Vec<u8>,
    expires_at: chrono::DateTime<Utc>,
    attempts: i32,
}

pub async fn verify(State(state): State<AppState>, Json(body): Json<VerifyBody>) -> AppResult<Response> {
    let email = normalize_email(&body.email).ok_or_else(|| AppError::bad_request("enter a valid email address"))?;
    let code = normalize_code(&body.code).ok_or_else(|| AppError::bad_request("the code is 6 digits"))?;

    let mut tx = state.db.begin().await?;
    let row = sqlx::query_as::<_, CodeRow>(
        "SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = $1::citext FOR UPDATE",
    )
    .bind(&email)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(row) = row else {
        return Err(AppError::bad_request("no active code for this email, request a new one"));
    };
    if row.expires_at <= Utc::now() || row.attempts >= MAX_CODE_ATTEMPTS {
        sqlx::query("DELETE FROM login_codes WHERE email = $1::citext").bind(&email).execute(&mut *tx).await?;
        tx.commit().await?;
        return Err(AppError::bad_request("this code expired or was tried too many times, request a new one"));
    }
    if !ct_eq(&row.code_hash, &hash_code(&email, &code)) {
        sqlx::query("UPDATE login_codes SET attempts = attempts + 1 WHERE email = $1::citext")
            .bind(&email)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        let left = MAX_CODE_ATTEMPTS - row.attempts - 1;
        return Err(AppError::bad_request(format!("wrong code ({left} attempts left)")));
    }

    sqlx::query("DELETE FROM login_codes WHERE email = $1::citext").bind(&email).execute(&mut *tx).await?;
    // The no-op update makes RETURNING give back the existing row on conflict.
    let user = sqlx::query_as::<_, UserRow>(&format!(
        "INSERT INTO users AS u (id, email, username, avatar, chips) VALUES ($1, $2::citext, NULL, $3, $4) \
         ON CONFLICT (email) DO UPDATE SET email = u.email RETURNING {USER_COLUMNS}"
    ))
    .bind(Uuid::new_v4())
    .bind(&email)
    .bind(SqlJson(Avatar::default()))
    .bind(CATALOG.starting_chips)
    .fetch_one(&mut *tx)
    .await?;

    let token = generate_session_token();
    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)")
        .bind(sha256(token.as_bytes()))
        .bind(user.id)
        .bind(Utc::now() + Duration::days(SESSION_DAYS))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let body = VerifyResponse { needs_username: user.username.is_none(), user: Me::from(&user) };
    let cookie = HeaderValue::from_str(&session_cookie(&token, state.cfg.cookie_secure))
        .map_err(|e| AppError::Internal(e.into()))?;
    Ok(([(SET_COOKIE, cookie)], Json(body)).into_response())
}

pub async fn logout(State(state): State<AppState>, OptionalUser(user): OptionalUser) -> AppResult<Response> {
    if let Some(u) = user {
        sqlx::query("DELETE FROM sessions WHERE token_hash = $1").bind(&u.token_hash).execute(&state.db).await?;
    }
    let cookie =
        HeaderValue::from_str(&clear_cookie(state.cfg.cookie_secure)).map_err(|e| AppError::Internal(e.into()))?;
    Ok(([(SET_COOKIE, cookie)], Json(json!({ "ok": true }))).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::rngs::StdRng;
    use rand::SeedableRng;

    #[test]
    fn generate_code_should_be_six_ascii_digits() {
        let mut rng = StdRng::seed_from_u64(7);
        assert!((0..1000).map(|_| generate_code(&mut rng)).all(|c| c.len() == 6 && c.bytes().all(|b| b.is_ascii_digit())));
    }

    #[test]
    fn generate_code_should_zero_pad_small_numbers() {
        struct Zero;
        impl RngCore for Zero {
            fn next_u32(&mut self) -> u32 {
                0
            }
            fn next_u64(&mut self) -> u64 {
                0
            }
            fn fill_bytes(&mut self, dest: &mut [u8]) {
                dest.fill(0);
            }
            fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), rand::Error> {
                dest.fill(0);
                Ok(())
            }
        }
        assert_eq!(generate_code(&mut Zero), "000000");
    }

    #[test]
    fn generate_code_should_vary() {
        let codes: std::collections::HashSet<_> = (0..50).map(|_| generate_code(&mut OsRng)).collect();
        assert!(codes.len() > 40);
    }

    #[test]
    fn sha256_should_match_known_vector() {
        assert_eq!(hex(&sha256(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn hash_code_should_depend_on_email() {
        assert_ne!(hash_code("a@x.io", "123456"), hash_code("b@x.io", "123456"));
    }

    #[test]
    fn hash_code_should_be_deterministic() {
        assert_eq!(hash_code("a@x.io", "123456"), hash_code("a@x.io", "123456"));
    }

    #[test]
    fn session_token_should_be_64_hex_chars() {
        let t = generate_session_token();
        assert!(t.len() == 64 && t.bytes().all(|b| b.is_ascii_hexdigit()));
    }

    #[test]
    fn ct_eq_should_compare_contents() {
        assert!(ct_eq(b"abc", b"abc") && !ct_eq(b"abc", b"abd") && !ct_eq(b"abc", b"ab"));
    }

    #[test]
    fn normalize_email_should_lowercase_and_trim() {
        assert_eq!(normalize_email("  Ann@Example.COM ").as_deref(), Some("ann@example.com"));
    }

    #[test]
    fn normalize_email_should_reject_malformed_addresses() {
        let bad = ["", "ann", "ann@", "@x.io", "ann@x", "a b@x.io", "a@b@x.io", "a@.io", "a@x..io"];
        assert!(bad.iter().all(|e| normalize_email(e).is_none()));
    }

    #[test]
    fn normalize_code_should_require_six_digits() {
        assert_eq!(normalize_code(" 012345 ").as_deref(), Some("012345"));
        assert!(normalize_code("12345").is_none() && normalize_code("12345a").is_none());
    }

    #[test]
    fn session_token_should_be_read_from_cookie_header() {
        let mut h = HeaderMap::new();
        h.insert(COOKIE, HeaderValue::from_static("theme=dark; ch_session=abc123; other=1"));
        assert_eq!(session_token_from_headers(&h).as_deref(), Some("abc123"));
    }

    #[test]
    fn session_cookie_should_add_secure_only_when_asked() {
        assert!(session_cookie("t", true).ends_with("; Secure") && !session_cookie("t", false).contains("Secure"));
    }
}
