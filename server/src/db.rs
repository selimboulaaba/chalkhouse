//! Database pool, migrations and the shared row/view types.

use std::time::Duration;

use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use std::str::FromStr;
use sqlx::types::Json;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

/// Neon's free plan has few connections and autosuspends, so keep the pool small
/// and let idle connections go.
///
/// Every connection uses `search_path = <schema>` only, so all tables (and the
/// migrations ledger) live in that schema and nothing ever touches `public`.
/// This needs a direct connection: Neon's `-pooler` endpoint (PgBouncer) ignores
/// per-connection settings.
pub async fn connect(url: &str, schema: &str) -> Result<PgPool> {
    if url.contains("-pooler.") {
        tracing::warn!("DATABASE_URL uses Neon's pooled endpoint; use the direct one (without -pooler) so the schema setting applies");
    }
    let base = PgConnectOptions::from_str(url).context("DATABASE_URL is not a valid Postgres URL")?;
    // Create the schema with a plain connection first; search_path can't point at a missing schema.
    {
        let bootstrap = PgPoolOptions::new()
            .max_connections(1)
            .acquire_timeout(Duration::from_secs(30))
            .connect_with(base.clone())
            .await
            .context("could not connect to Postgres (check DATABASE_URL)")?;
        sqlx::query(&format!("CREATE SCHEMA IF NOT EXISTS \"{schema}\""))
            .execute(&bootstrap)
            .await
            .with_context(|| format!("could not create schema {schema}"))?;
        bootstrap.close().await;
    }
    let options = base.options([("search_path", schema)]);
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .min_connections(0)
        .acquire_timeout(Duration::from_secs(15))
        .idle_timeout(Duration::from_secs(240))
        .connect_with(options)
        .await
        .context("could not connect to Postgres (check DATABASE_URL)")?;
    let current: String = sqlx::query_scalar("SELECT current_schema()::text").fetch_one(&pool).await?;
    anyhow::ensure!(current == schema, "search_path did not apply (current schema is {current}); use Neon's direct connection string");
    sqlx::migrate!("./migrations").run(&pool).await.context("running migrations failed")?;
    Ok(pool)
}

/// Preset avatar: no uploads, just a few enums (validated in `users`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Avatar {
    pub color: String,
    pub hat: String,
    pub cue: String,
    /// Table cloth. Avatars saved before it existed don't have one.
    #[serde(default = "default_cloth")]
    pub cloth: String,
    /// 3D model id. Empty means a free one that the web app picks.
    #[serde(default)]
    pub character: String,
    /// Clothes, named after the character they come from. Empty means the character's own.
    #[serde(default)]
    pub top: String,
    #[serde(default)]
    pub bottom: String,
    #[serde(default)]
    pub shoes: String,
    #[serde(default = "no_glasses")]
    pub glasses: String,
    /// What each piece is dyed, as #RRGGBB. Empty means the color it comes in.
    #[serde(default)]
    pub top_color: String,
    #[serde(default)]
    pub bottom_color: String,
    #[serde(default)]
    pub shoes_color: String,
    #[serde(default)]
    pub hat_color: String,
}

fn default_cloth() -> String {
    "blue".into()
}

fn no_glasses() -> String {
    "none".into()
}

impl Default for Avatar {
    fn default() -> Self {
        Self {
            color: "#C9A04E".into(),
            hat: "none".into(),
            cue: "walnut".into(),
            cloth: default_cloth(),
            character: String::new(),
            top: String::new(),
            bottom: String::new(),
            shoes: String::new(),
            glasses: no_glasses(),
            top_color: String::new(),
            bottom_color: String::new(),
            shoes_color: String::new(),
            hat_color: String::new(),
        }
    }
}

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub email: String,
    pub username: Option<String>,
    pub avatar: Json<Avatar>,
    pub created_at: DateTime<Utc>,
}

/// Public view of a user. Email is never included here.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct User {
    pub id: Uuid,
    pub username: Option<String>,
    pub avatar: Avatar,
}

impl From<&UserRow> for User {
    fn from(r: &UserRow) -> Self {
        Self { id: r.id, username: r.username.clone(), avatar: r.avatar.0.clone() }
    }
}

/// The logged-in user's own view (`/api/me`), the only place email appears.
#[derive(Debug, Clone, Serialize)]
pub struct Me {
    pub id: Uuid,
    pub email: String,
    pub username: Option<String>,
    pub avatar: Avatar,
    pub created_at: DateTime<Utc>,
}

impl From<&UserRow> for Me {
    fn from(r: &UserRow) -> Self {
        Self {
            id: r.id,
            email: r.email.clone(),
            username: r.username.clone(),
            avatar: r.avatar.0.clone(),
            created_at: r.created_at,
        }
    }
}

/// Select list for `UserRow`. Queries must alias the users table as `u`.
pub const USER_COLUMNS: &str = "u.id, u.email::text AS email, u.username::text AS username, u.avatar, u.created_at";

pub async fn user_by_id(db: &PgPool, id: Uuid) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as::<_, UserRow>(&format!("SELECT {USER_COLUMNS} FROM users u WHERE u.id = $1"))
        .bind(id)
        .fetch_optional(db)
        .await
}

#[derive(Debug, Clone, FromRow)]
pub struct MatchRow {
    pub id: Uuid,
    pub code: String,
    pub status: String,
    pub p1: Uuid,
    pub p2: Option<Uuid>,
    pub state: Option<serde_json::Value>,
    pub sabotage: bool,
    pub rules: String,
}

impl MatchRow {
    pub fn has_player(&self, user: Uuid) -> bool {
        self.p1 == user || self.p2 == Some(user)
    }
}

pub async fn match_by_id(db: &PgPool, id: Uuid) -> sqlx::Result<Option<MatchRow>> {
    sqlx::query_as::<_, MatchRow>("SELECT id, code, status, p1, p2, state, sabotage, rules FROM matches WHERE id = $1")
        .bind(id)
        .fetch_optional(db)
        .await
}

/// Deletes expired login codes and sessions once an hour.
pub fn spawn_cleanup(db: PgPool) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let codes = sqlx::query("DELETE FROM login_codes WHERE expires_at < now()").execute(&db).await;
            let sessions = sqlx::query("DELETE FROM sessions WHERE expires_at < now()").execute(&db).await;
            if let Err(e) = codes.and(sessions) {
                tracing::warn!(error = %e, "cleanup of expired rows failed");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::Avatar;

    #[test]
    fn old_avatars_should_get_defaults_for_newer_fields() {
        let a: Avatar = serde_json::from_str(r##"{"color":"#C9A04E","hat":"none","cue":"walnut"}"##).unwrap();
        assert_eq!(a, Avatar::default());
    }
}
