//! Chalkhouse server: REST + WebSocket backend for online 8-ball.

mod auth;
mod catalog;
mod config;
mod db;
mod economy;
mod error;
mod friends;
mod invites;
mod mail;
mod matches;
mod users;
mod voice;
mod ws;

use std::net::SocketAddr;
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use anyhow::{Context, Result};
use axum::extract::DefaultBodyLimit;
use axum::http::header::CONTENT_TYPE;
use axum::http::{HeaderValue, Method};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use pool_core::Table;
use serde_json::json;
use sqlx::PgPool;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

use crate::config::Config;
use crate::mail::Mailer;
use crate::ws::hub::Hub;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub cfg: Arc<Config>,
    pub mailer: Arc<Mailer>,
    pub hub: Arc<Hub>,
    pub table: Arc<Table>,
    pub tickets: Arc<ws::ticket::Tickets>,
    pub voice: Arc<voice::Relay>,
}

fn router(state: AppState) -> Result<Router> {
    let origins = state
        .cfg
        .web_origins
        .iter()
        .map(|o| o.parse::<HeaderValue>().with_context(|| format!("WEB_ORIGIN entry is not a valid origin: {o}")))
        .collect::<Result<Vec<_>>>()?;
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_credentials(true)
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers([CONTENT_TYPE]);

    let api = Router::new()
        .route("/auth/request-code", post(auth::request_code))
        .route("/auth/verify", post(auth::verify))
        .route("/auth/logout", post(auth::logout))
        .route("/ws-ticket", post(ws::ticket::issue))
        .route("/me", get(users::get_me).patch(users::patch_me))
        .route("/profile", get(economy::get_profile))
        .route("/profile/loadout", post(economy::set_loadout))
        .route("/profile/consume", post(economy::consume))
        .route("/shop/buy", post(economy::buy))
        .route("/rewards/solo", post(economy::solo).layer(DefaultBodyLimit::max(economy::SOLO_BODY_LIMIT)))
        .route("/users/search", get(users::search))
        .route("/friends", get(friends::list))
        .route("/friends/request", post(friends::request))
        .route("/friends/{id}/accept", post(friends::accept))
        .route("/friends/{id}/decline", post(friends::decline))
        .route("/friends/{id}", delete(friends::remove))
        .route("/matches", post(matches::create))
        .route("/matches/join/{code}", post(matches::join_by_code))
        .route("/matches/history", get(matches::history))
        .route("/voice/ice", post(voice::ice))
        .route("/invites", get(invites::list).post(invites::create))
        .route("/invites/{id}/accept", post(invites::accept))
        .route("/invites/{id}/decline", post(invites::decline));

    Ok(Router::new()
        .nest("/api", api)
        .route("/ws", get(ws::ws_handler))
        .route("/health", get(|| async { Json(json!({ "ok": true })) }))
        .layer(TraceLayer::new_for_http())
        .layer(cors)
        .with_state(state))
}

#[tokio::main]
async fn main() -> Result<()> {
    // A missing .env is fine: production sets real environment variables.
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,chalkhouse_server=debug,tower_http=info")),
        )
        .init();

    LazyLock::force(&catalog::CATALOG);
    let cfg = Config::from_env()?;
    let db = db::connect(&cfg.database_url, &cfg.db_schema).await?;
    tracing::info!(schema = %cfg.db_schema, "database connected, migrations applied");
    db::spawn_cleanup(db.clone());

    let mailer = Mailer::new(&cfg)?;
    let hub = Arc::new(Hub::new());
    hub.spawn_janitor();

    let port = cfg.port;
    let tickets = Arc::new(ws::ticket::Tickets::default());
    ws::ticket::spawn_sweeper(tickets.clone(), Duration::from_secs(60));
    let voice = Arc::new(voice::Relay::new(cfg.turnix_token.clone())?);
    let state = AppState { db, cfg: Arc::new(cfg), mailer: Arc::new(mailer), hub, table: Arc::new(Table::standard()), tickets, voice };
    let app = router(state)?;

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await.with_context(|| format!("could not bind {addr}"))?;
    tracing::info!("chalkhouse-server listening on http://{addr}");
    axum::serve(listener, app).with_graceful_shutdown(shutdown_signal()).await.context("server error")?;
    Ok(())
}

async fn shutdown_signal() {
    if let Err(e) = tokio::signal::ctrl_c().await {
        tracing::warn!(error = %e, "could not listen for ctrl-c");
        std::future::pending::<()>().await;
    }
    tracing::info!("shutting down");
}
