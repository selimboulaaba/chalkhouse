//! Rooms over REST: open one, list the public ones, get in with a code. Also what the realtime
//! side needs to load a room from the database.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::extract::{Path, State};
use axum::Json;
use pool_core::{Game, Rules};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgPool};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::db::{user_by_id, User};
use crate::error::{is_unique_violation, AppError, AppResult};
use crate::ws::hub::RoomHandle;
use crate::ws::room::{Room, RoomInfo, MAX_PEOPLE};
use crate::ws::save::{self, add_member};
use crate::ws::table::{Mode, Setup, Stage};
use crate::AppState;

/// No 0/O or 1/I, so codes survive being read aloud or typed from a phone.
pub const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub const CODE_LEN: usize = 6;
const NAME_MAX_CHARS: usize = 40;
/// A code is all a private room needs, so guessing has to be slow.
const MAX_WRONG_CODES: u32 = 10;
const WRONG_CODE_WINDOW: Duration = Duration::from_secs(600);

pub fn generate_code<R: Rng + ?Sized>(rng: &mut R) -> String {
    (0..CODE_LEN).map(|_| char::from(CODE_ALPHABET[rng.gen_range(0..CODE_ALPHABET.len())])).collect()
}

/// Uppercases user input and checks it only uses the code alphabet.
pub fn normalize_code(raw: &str) -> Option<String> {
    let code = raw.trim().to_ascii_uppercase();
    (code.len() == CODE_LEN && code.bytes().all(|b| CODE_ALPHABET.contains(&b))).then_some(code)
}

/// A name on one line, or None for a blank one.
fn clean_name(raw: &str) -> Option<String> {
    let s: String = raw.chars().filter(|c| !c.is_control()).take(NAME_MAX_CHARS).collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    (!s.is_empty()).then_some(s)
}

/// Counts wrong codes per user.
#[derive(Default)]
pub struct Guesses(Mutex<HashMap<Uuid, (u32, Instant)>>);

impl Guesses {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<Uuid, (u32, Instant)>> {
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn allowed(&self, user: Uuid, now: Instant) -> bool {
        let mut map = self.lock();
        map.retain(|_, (_, since)| now.saturating_duration_since(*since) < WRONG_CODE_WINDOW);
        map.get(&user).is_none_or(|(n, _)| *n < MAX_WRONG_CODES)
    }

    fn wrong(&self, user: Uuid, now: Instant) {
        self.lock().entry(user).or_insert((0, now)).0 += 1;
    }
}

#[derive(Debug, Clone, FromRow)]
pub struct RoomRow {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub is_public: bool,
    pub host: Option<Uuid>,
    pub closed: bool,
}

const ROOM_SELECT: &str = "SELECT id, code, name, is_public, host, closed_at IS NOT NULL AS closed FROM rooms";

/// An open room, or why there is none.
pub async fn open_room(db: &PgPool, id: Uuid) -> AppResult<RoomRow> {
    let row = sqlx::query_as::<_, RoomRow>(&format!("{ROOM_SELECT} WHERE id = $1")).bind(id).fetch_optional(db).await?;
    check_open(row)
}

fn check_open(row: Option<RoomRow>) -> AppResult<RoomRow> {
    let row = row.ok_or_else(|| AppError::not_found("there is no such room"))?;
    if row.closed {
        return Err(AppError::conflict("that room has closed"));
    }
    Ok(row)
}

/// Lets in members, and everybody to a public room, but nobody who was banned.
pub async fn check_access(db: &PgPool, room: &RoomRow, user: Uuid) -> AppResult<()> {
    let banned = sqlx::query_scalar::<_, bool>("SELECT banned FROM room_members WHERE room_id = $1 AND user_id = $2")
        .bind(room.id)
        .bind(user)
        .fetch_optional(db)
        .await?;
    match banned {
        Some(true) => Err(AppError::forbidden("the host has banned you from this room")),
        None if !room.is_public && room.host != Some(user) => Err(AppError::forbidden("this room is private: ask for its code")),
        _ => Ok(()),
    }
}

#[derive(FromRow)]
struct RackRow {
    id: Uuid,
    table_no: i16,
    rules: String,
    sabotage: bool,
    doubles: bool,
    state: Option<SqlJson<Game>>,
    shooters: Vec<i16>,
}

/// The live room, loaded from the database if it isn't in memory: first visit, or a restart.
pub async fn live_room(state: &AppState, row: &RoomRow) -> sqlx::Result<RoomHandle> {
    if let Some(handle) = state.hub.room(row.id) {
        return Ok(handle);
    }
    let now = Instant::now();
    let (jobs, queue) = mpsc::unbounded_channel();
    let info = RoomInfo { id: row.id, code: row.code.clone(), name: row.name.clone(), public: row.is_public, host: row.host };
    let mut room = Room::new(info, state.cfg.forfeit_after, jobs, now);
    let racks = sqlx::query_as::<_, RackRow>(
        "SELECT id, table_no, rules, sabotage, doubles, state, shooters FROM matches \
         WHERE room_id = $1 AND status = 'playing' AND table_no IS NOT NULL ORDER BY created_at DESC",
    )
    .bind(row.id)
    .fetch_all(&state.db)
    .await?;
    for rack in racks {
        let players: Vec<(Uuid, i16, i16)> =
            sqlx::query_as("SELECT user_id, side, place FROM match_players WHERE match_id = $1").bind(rack.id).fetch_all(&state.db).await?;
        let (Ok(no), Some(game)) = (u8::try_from(rack.table_no), rack.state) else { continue };
        // Two racks can't be on one table: the newest counts.
        if room.table(no).map_or(true, |t| t.stage != Stage::Free) || players.is_empty() {
            continue;
        }
        let players: Vec<(Uuid, u8, u8)> = players.into_iter().map(|(u, s, p)| (u, u8::from(s != 0), u8::from(p != 0))).collect();
        for (user, _, _) in &players {
            if let Some(u) = user_by_id(&state.db, *user).await? {
                room.expect(User::from(&u), now);
            }
        }
        let setup = Setup { rules: Rules::parse(&rack.rules), mode: if rack.doubles { Mode::Doubles } else { Mode::Singles }, sabotage: rack.sabotage };
        let shooters = [0, 1].map(|i| u8::from(rack.shooters.get(i).is_some_and(|s| *s != 0)));
        if let Ok(t) = room.table(no) {
            t.restore(rack.id, setup, &players, game.0, shooters);
        }
    }
    let (handle, new) = state.hub.room_or_insert(row.id, room);
    if new {
        tokio::spawn(save::run(state.clone(), row.id, queue));
        state.hub.run_room(row.id, &handle);
    }
    Ok(handle)
}

// ---------- handlers ----------

#[derive(Deserialize, Default)]
pub struct CreateBody {
    #[serde(default)]
    name: String,
    #[serde(default)]
    public: bool,
}

pub async fn create(State(state): State<AppState>, me: AuthUser, Json(body): Json<CreateBody>) -> AppResult<Json<Value>> {
    let username = me.require_username()?;
    let name = clean_name(&body.name).unwrap_or_else(|| format!("{username}'s room"));
    let mut attempt = 0;
    loop {
        let id = Uuid::new_v4();
        let code = generate_code(&mut rand::thread_rng());
        let res = sqlx::query("INSERT INTO rooms (id, code, name, is_public, host) VALUES ($1, $2, $3, $4, $5)")
            .bind(id)
            .bind(&code)
            .bind(&name)
            .bind(body.public)
            .bind(me.user.id)
            .execute(&state.db)
            .await;
        match res {
            Ok(_) => {
                add_member(&state.db, id, me.user.id).await?;
                return Ok(Json(json!({ "room_id": id, "code": code })));
            }
            Err(e) if is_unique_violation(&e) && attempt < 5 => attempt += 1,
            Err(e) => return Err(e.into()),
        }
    }
}

pub async fn join_by_code(State(state): State<AppState>, me: AuthUser, Path(code): Path<String>) -> AppResult<Json<Value>> {
    me.require_username()?;
    let now = Instant::now();
    if !state.guesses.allowed(me.user.id, now) {
        return Err(AppError::TooManyRequests("too many wrong codes, try again in 10 minutes".into()));
    }
    let row = match normalize_code(&code) {
        Some(code) => sqlx::query_as::<_, RoomRow>(&format!("{ROOM_SELECT} WHERE code = $1")).bind(code).fetch_optional(&state.db).await?,
        None => None,
    };
    if row.is_none() {
        state.guesses.wrong(me.user.id, now);
        return Err(AppError::not_found("no room with that code"));
    }
    let row = check_open(row)?;
    // The code is the key: it makes you a member. Except when you were banned.
    add_member(&state.db, row.id, me.user.id).await?;
    check_access(&state.db, &row, me.user.id).await?;
    Ok(Json(json!({ "room_id": row.id })))
}

#[derive(Serialize)]
struct TableInfo {
    stage: Stage,
    #[serde(flatten)]
    setup: Setup,
    players: usize,
}

#[derive(Serialize)]
struct RoomCard {
    room_id: Uuid,
    name: String,
    host: Option<User>,
    people: usize,
    max: usize,
    tables: Vec<TableInfo>,
}

/// Public rooms with somebody in them, the liveliest first.
pub async fn list(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Value>> {
    let mut cards = Vec::new();
    for handle in state.hub.rooms() {
        let room = handle.lock().await;
        let people = room.here();
        if !room.public || room.closed || people == 0 || room.is_banned(me.user.id) {
            continue;
        }
        cards.push(RoomCard {
            room_id: room.id,
            name: room.name.clone(),
            host: room.host.and_then(|h| room.person(h).ok()).map(|p| p.user.clone()),
            people,
            max: MAX_PEOPLE,
            tables: room.tables.iter().map(|t| TableInfo { stage: t.stage, setup: t.setup, players: t.users().len() }).collect(),
        });
    }
    cards.sort_by_key(|c| (c.people >= c.max, std::cmp::Reverse(c.people)));
    cards.truncate(50);
    Ok(Json(json!({ "rooms": cards })))
}

/// Closes rooms that nobody came back to after a restart.
pub async fn close_forgotten(state: &AppState) -> sqlx::Result<()> {
    let live = state.hub.room_ids();
    sqlx::query("UPDATE rooms SET closed_at = now() WHERE closed_at IS NULL AND seen_at < now() - interval '1 day' AND id <> ALL($1)")
        .bind(live)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::rngs::StdRng;
    use rand::SeedableRng;

    #[test]
    fn code_should_use_only_unambiguous_characters() {
        let mut rng = StdRng::seed_from_u64(1);
        let ok = (0..500).map(|_| generate_code(&mut rng)).all(|c| c.len() == CODE_LEN && c.bytes().all(|b| CODE_ALPHABET.contains(&b)));
        assert!(ok && !CODE_ALPHABET.iter().any(|b| b"0O1I".contains(b)));
    }

    #[test]
    fn normalize_code_should_uppercase_valid_codes_and_reject_others() {
        assert_eq!(normalize_code(" abc234 ").as_deref(), Some("ABC234"));
        assert!(normalize_code("ABC10O").is_none() && normalize_code("ABC").is_none());
    }

    #[test]
    fn names_should_be_trimmed_cut_and_on_one_line() {
        assert_eq!(clean_name("  Friday\n  night  ").as_deref(), Some("Friday night"));
        assert_eq!(clean_name(" \t "), None);
        assert_eq!(clean_name(&"é".repeat(90)).map(|s| s.chars().count()), Some(NAME_MAX_CHARS));
    }

    #[test]
    fn guessing_codes_should_stop_after_ten_and_start_again_later() {
        let g = Guesses::default();
        let (ann, ben) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let now = Instant::now();
        (0..MAX_WRONG_CODES).for_each(|_| {
            assert!(g.allowed(ann, now));
            g.wrong(ann, now);
        });
        assert!(!g.allowed(ann, now) && g.allowed(ben, now));
        assert!(g.allowed(ann, now + WRONG_CODE_WINDOW));
    }
}
