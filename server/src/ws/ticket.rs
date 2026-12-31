//! One-time WebSocket tickets.
//!
//! In production the web app (Vercel) and this server (Render) are on different
//! sites. REST calls go through the web app's `/api` rewrite, so the session
//! cookie stays first-party, but a WebSocket can't be proxied that way and the
//! browser won't send the cookie to another site. So the client asks for a
//! short-lived, single-use ticket over REST and passes it in the socket URL.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::{generate_session_token, AuthUser};
use crate::error::AppResult;
use crate::AppState;

/// Long enough to open a socket, short enough that a leaked URL is useless.
const TICKET_TTL: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Tickets {
    inner: Mutex<HashMap<String, (Uuid, Instant)>>,
}

impl Tickets {
    pub fn issue(&self, user: Uuid) -> String {
        let ticket = generate_session_token();
        if let Ok(mut map) = self.inner.lock() {
            map.insert(ticket.clone(), (user, Instant::now() + TICKET_TTL));
        }
        ticket
    }

    /// Returns the user and burns the ticket, or `None` if unknown or expired.
    pub fn redeem(&self, ticket: &str) -> Option<Uuid> {
        let (user, expires) = self.inner.lock().ok()?.remove(ticket)?;
        (Instant::now() < expires).then_some(user)
    }

    fn sweep(&self) {
        if let Ok(mut map) = self.inner.lock() {
            let now = Instant::now();
            map.retain(|_, (_, exp)| *exp > now);
        }
    }
}

pub fn spawn_sweeper(tickets: Arc<Tickets>, every: Duration) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(every);
        loop {
            tick.tick().await;
            tickets.sweep();
        }
    });
}

/// `POST /api/ws-ticket` → `{ticket}`
pub async fn issue(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_username()?;
    Ok(Json(json!({ "ticket": state.tickets.issue(user.user.id) })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_should_redeem_once() {
        let t = Tickets::default();
        let id = Uuid::new_v4();
        let ticket = t.issue(id);
        assert_eq!(t.redeem(&ticket), Some(id));
        assert_eq!(t.redeem(&ticket), None);
    }

    #[test]
    fn unknown_ticket_should_not_redeem() {
        assert_eq!(Tickets::default().redeem("nope"), None);
    }

    #[test]
    fn expired_ticket_should_not_redeem() {
        let t = Tickets::default();
        let id = Uuid::new_v4();
        t.inner.lock().unwrap().insert("old".into(), (id, Instant::now() - Duration::from_secs(1)));
        assert_eq!(t.redeem("old"), None);
    }
}
