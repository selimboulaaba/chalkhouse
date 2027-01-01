//! Runtime configuration read from the environment (and `.env` via dotenvy).

use std::time::Duration;

use anyhow::{bail, Context, Result};

use crate::ws::room::FORFEIT_AFTER;

#[derive(Debug, Clone)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub pass: String,
    pub from: String,
}

/// The Google Apps Script web app in `server/mail-script.gs`.
#[derive(Debug, Clone)]
pub struct MailScriptConfig {
    pub url: String,
    pub secret: String,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    /// Postgres schema that holds every Chalkhouse table (keeps it apart from `public`).
    pub db_schema: String,
    pub port: u16,
    /// Base URL used in emails: the first entry of `WEB_ORIGIN`.
    pub web_origin: String,
    /// Every allowed browser origin (`WEB_ORIGIN` is comma-separated), for CORS and the WS check.
    pub web_origins: Vec<String>,
    /// Sends mail over HTTPS. Wins over `smtp` when both are set.
    pub mail_script: Option<MailScriptConfig>,
    /// With no `mail_script` either, login codes are logged instead of emailed (dev mode).
    pub smtp: Option<SmtpConfig>,
    pub cookie_secure: bool,
    /// Relay for voice chat. Without it, only direct connections work.
    pub turnix_token: Option<String>,
    /// `FORFEIT_AFTER`, unless a test run shortens it with `FORFEIT_SECONDS`.
    pub forfeit_after: Duration,
}

fn var(name: &str) -> Option<String> {
    std::env::var(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn parse_bool(v: &str) -> bool {
    matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on")
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let database_url = var("DATABASE_URL").context("DATABASE_URL must be set (see server/.env.example)")?;
        let port = match var("PORT") {
            Some(p) => p.parse().with_context(|| format!("PORT is not a valid port: {p}"))?,
            None => 8080,
        };
        let db_schema = var("DB_SCHEMA").unwrap_or_else(|| "chalkhouse".to_string());
        if !valid_schema(&db_schema) {
            bail!("DB_SCHEMA must be lowercase letters, digits or underscores: {db_schema}");
        }
        let web_origins: Vec<String> = var("WEB_ORIGIN")
            .unwrap_or_else(|| "http://localhost:3000".to_string())
            .split(',')
            .map(|o| o.trim().trim_end_matches('/').to_string())
            .filter(|o| !o.is_empty())
            .collect();
        let web_origin = web_origins.first().cloned().context("WEB_ORIGIN is empty")?;
        let mail_script = match (var("MAIL_SCRIPT_URL"), var("MAIL_SCRIPT_SECRET")) {
            (None, None) => None,
            (Some(url), Some(secret)) => Some(MailScriptConfig { url, secret }),
            _ => bail!("MAIL_SCRIPT_URL and MAIL_SCRIPT_SECRET must be set together"),
        };
        let smtp = match var("SMTP_HOST") {
            None => None,
            Some(host) => {
                let port = match var("SMTP_PORT") {
                    Some(p) => p.parse().with_context(|| format!("SMTP_PORT is not a valid port: {p}"))?,
                    None => 587,
                };
                let user = var("SMTP_USER").unwrap_or_default();
                let from = var("SMTP_FROM").unwrap_or_else(|| user.clone());
                if from.is_empty() {
                    bail!("SMTP_FROM (or SMTP_USER) must be set when SMTP_HOST is set");
                }
                Some(SmtpConfig { host, port, user, pass: var("SMTP_PASS").unwrap_or_default(), from })
            }
        };
        let cookie_secure = var("COOKIE_SECURE").is_some_and(|v| parse_bool(&v));
        let forfeit_after = match var("FORFEIT_SECONDS") {
            Some(s) => Duration::from_secs(s.parse().with_context(|| format!("FORFEIT_SECONDS is not a number: {s}"))?),
            None => FORFEIT_AFTER,
        };
        Ok(Self { database_url, db_schema, port, web_origin, web_origins, mail_script, smtp, cookie_secure, turnix_token: var("TURNIX_API_TOKEN"), forfeit_after })
    }

    pub fn origin_allowed(&self, origin: &str) -> bool {
        let origin = origin.trim_end_matches('/');
        self.web_origins.iter().any(|o| o == origin)
    }
}

/// Schema names are interpolated into SQL, so only allow a safe identifier.
fn valid_schema(s: &str) -> bool {
    let mut chars = s.chars();
    matches!(chars.next(), Some('a'..='z' | '_'))
        && chars.all(|c| matches!(c, 'a'..='z' | '0'..='9' | '_'))
        && s.len() <= 63
}

#[cfg(test)]
mod tests {
    use super::{parse_bool, valid_schema};

    #[test]
    fn valid_schema_should_accept_plain_identifiers() {
        assert!(["chalkhouse", "_x", "game_2"].iter().all(|s| valid_schema(s)));
    }

    #[test]
    fn valid_schema_should_reject_injection_and_odd_names() {
        assert!(!["", "Public", "a-b", "x;drop", "1abc", "a b"].iter().any(|s| valid_schema(s)));
    }

    #[test]
    fn parse_bool_should_accept_common_truthy_values() {
        assert!(["1", "true", "TRUE", "yes", "on"].iter().all(|v| parse_bool(v)));
    }

    #[test]
    fn parse_bool_should_reject_other_values() {
        assert!(!["0", "false", "no", "", "maybe"].iter().any(|v| parse_bool(v)));
    }
}
