//! Voice chat: hands out the STUN and TURN servers browsers need to reach each other.
//!
//! The audio itself goes from browser to browser and never through this server. Some networks block
//! direct connections; those calls go through a TURN relay by Turnix (https://turnix.io), which needs
//! short-lived credentials made with our secret token.

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::AppState;

const TURNIX_URL: &str = "https://turnix.io/api/v1/credentials/ice";
const TIMEOUT: Duration = Duration::from_secs(8);
/// A relay that is already running outlives its credential; only new ones need a valid one.
const TTL: Duration = Duration::from_secs(3600);
/// A player gets the same credential again while it has at least this long left, so nobody can
/// make us create them without end.
const MIN_LEFT: Duration = Duration::from_secs(600);
/// After a failure (used up, down), don't ask again for this long.
const RETRY_AFTER: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IceConfig {
    ice_servers: Value,
    /// A relay is included. Without one, only direct connections work.
    relay: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TurnixReply {
    ice_servers: Value,
}

#[derive(Default)]
struct Cache {
    /// Per player and address: the relay is picked by where they are.
    made: HashMap<(Uuid, Option<IpAddr>), (IceConfig, Instant)>,
    failed: Option<Instant>,
}

pub struct Relay {
    client: reqwest::Client,
    token: Option<String>,
    url: String,
    cache: Mutex<Cache>,
}

fn stun_only() -> IceConfig {
    let urls = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"];
    IceConfig { ice_servers: json!([{ "urls": urls }]), relay: false }
}

impl Relay {
    pub fn new(token: Option<String>) -> Result<Self> {
        if token.is_none() {
            tracing::warn!("TURNIX_API_TOKEN is not set: voice chat only works where browsers can connect directly");
        }
        let client = reqwest::Client::builder().timeout(TIMEOUT).build().context("building the HTTP client failed")?;
        Ok(Self { client, token, url: TURNIX_URL.to_string(), cache: Mutex::default() })
    }

    fn cached(&self, key: (Uuid, Option<IpAddr>), now: Instant) -> Option<IceConfig> {
        let mut cache = self.cache.lock().ok()?;
        cache.made.retain(|_, (_, until)| *until > now);
        if let Some((config, _)) = cache.made.get(&key) {
            return Some(config.clone());
        }
        cache.failed.is_some_and(|at| now.saturating_duration_since(at) < RETRY_AFTER).then(stun_only)
    }

    /// Never fails: without a relay, most players can still connect directly.
    async fn servers_for(&self, user: Uuid, ip: Option<IpAddr>) -> IceConfig {
        let Some(token) = &self.token else { return stun_only() };
        let now = Instant::now();
        if let Some(config) = self.cached((user, ip), now) {
            return config;
        }
        let made = self.create(token, ip).await;
        let Ok(mut cache) = self.cache.lock() else { return stun_only() };
        match made {
            Ok(ice_servers) => {
                let config = IceConfig { ice_servers, relay: true };
                cache.failed = None;
                cache.made.insert((user, ip), (config.clone(), now + TTL - MIN_LEFT));
                config
            }
            Err(e) => {
                tracing::error!(error = ?e, "no voice relay: direct connections only");
                cache.failed = Some(now);
                stun_only()
            }
        }
    }

    async fn create(&self, token: &str, ip: Option<IpAddr>) -> Result<Value> {
        let mut req = self.client.post(&self.url).bearer_auth(token).json(&json!({ "ttl": TTL.as_secs() }));
        if let Some(ip) = ip {
            // Otherwise the relay would be the one closest to this server.
            req = req.header("X-TURN-CLIENT-IP", ip.to_string());
        }
        let reply: TurnixReply = req
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .context("Turnix refused (401: wrong TURNIX_API_TOKEN, 429: this month's free traffic is used up)")?
            .json()
            .await
            .context("Turnix sent something unexpected")?;
        anyhow::ensure!(reply.ice_servers.as_array().is_some_and(|s| !s.is_empty()), "Turnix sent no servers");
        Ok(reply.ice_servers)
    }
}

/// The player's own address as the proxies in front of us saw it. Anyone can fake this header, so it
/// only ever picks the region of the relay.
fn client_ip(headers: &HeaderMap) -> Option<IpAddr> {
    let ip: IpAddr = headers.get("x-forwarded-for")?.to_str().ok()?.split(',').next()?.trim().parse().ok()?;
    let public = match ip {
        IpAddr::V4(v4) => !(v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified()),
        IpAddr::V6(v6) => !(v6.is_loopback() || v6.is_unspecified()),
    };
    public.then_some(ip)
}

#[derive(Deserialize)]
pub struct IceRequest {
    match_id: Uuid,
}

/// `POST /api/voice/ice {match_id}` → `{iceServers, relay}`, for the players of that match only.
pub async fn ice(
    State(state): State<AppState>,
    user: AuthUser,
    headers: HeaderMap,
    Json(req): Json<IceRequest>,
) -> AppResult<Json<IceConfig>> {
    let row = db::match_by_id(&state.db, req.match_id).await?.ok_or_else(|| AppError::not_found("match not found"))?;
    if !row.has_player(user.user.id) {
        return Err(AppError::forbidden("you are not in this match"));
    }
    Ok(Json(state.voice.servers_for(user.user.id, client_ip(&headers)).await))
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use axum::http::StatusCode;
    use axum::response::IntoResponse;
    use axum::routing::post;
    use axum::Router;

    use super::*;

    /// A stand-in for Turnix that wants the token "right" and counts its calls.
    async fn relay(token: Option<&str>) -> (Relay, Arc<AtomicUsize>) {
        let calls = Arc::new(AtomicUsize::new(0));
        let seen = calls.clone();
        let app = Router::new().route(
            "/",
            post(move |headers: HeaderMap, Json(body): Json<Value>| async move {
                seen.fetch_add(1, Ordering::SeqCst);
                if headers.get("authorization").is_none_or(|v| v != "Bearer right") || body["ttl"] != 3600 {
                    return StatusCode::UNAUTHORIZED.into_response();
                }
                let region = headers.get("x-turn-client-ip").map_or("none", |v| v.to_str().unwrap()).to_string();
                Json(json!({ "iceServers": [{ "urls": ["turn:x"], "username": region, "credential": "c" }], "expiresAt": "2027-01-01T00:00:00Z" }))
                    .into_response()
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let mut relay = Relay::new(token.map(String::from)).unwrap();
        relay.url = url;
        (relay, calls)
    }

    #[tokio::test]
    async fn relay_should_be_made_for_the_players_address_and_reused() {
        let (relay, calls) = relay(Some("right")).await;
        let user = Uuid::new_v4();
        let ip = Some("203.0.113.9".parse().unwrap());
        let first = relay.servers_for(user, ip).await;
        assert!(first.relay);
        assert_eq!(first.ice_servers[0]["username"], "203.0.113.9");
        assert_eq!(relay.servers_for(user, ip).await, first);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        relay.servers_for(Uuid::new_v4(), ip).await;
        assert_eq!(calls.load(Ordering::SeqCst), 2, "players never share a credential");
    }

    #[tokio::test]
    async fn refusal_should_fall_back_to_direct_connections_and_not_be_hammered() {
        let (relay, calls) = relay(Some("wrong")).await;
        for _ in 0..3 {
            assert_eq!(relay.servers_for(Uuid::new_v4(), None).await, stun_only());
        }
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn no_token_should_mean_direct_connections_only() {
        let (relay, calls) = relay(None).await;
        assert_eq!(relay.servers_for(Uuid::new_v4(), None).await, stun_only());
        assert_eq!(calls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn config_should_use_the_browsers_field_names() {
        let json = serde_json::to_value(stun_only()).unwrap();
        assert!(json["iceServers"].is_array() && json["relay"] == false);
    }

    #[test]
    fn client_ip_should_take_the_first_public_address() {
        let ip = |v: &str| client_ip(&HeaderMap::from_iter([("x-forwarded-for".parse().unwrap(), v.parse().unwrap())]));
        assert_eq!(ip("203.0.113.9, 10.0.0.1"), Some("203.0.113.9".parse().unwrap()));
        assert_eq!((ip("10.0.0.1"), ip("127.0.0.1"), ip("junk"), client_ip(&HeaderMap::new())), (None, None, None, None));
    }
}
