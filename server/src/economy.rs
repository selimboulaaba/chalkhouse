//! Chips, XP, the shop and payouts. Every write to a player's progress first locks
//! their `users` row, so concurrent requests from one player run one after another.

use std::collections::BTreeMap;

use axum::extract::rejection::JsonRejection;
use axum::extract::State;
use axum::Json;
use pool_core::bot::BotLevel;
use pool_core::consts::{EIGHT, NINE};
use pool_core::economy::{level_for_xp, level_up_chips, rewards, RewardLine, Rewards};
use pool_core::sabotage::MAX_ATTACKS_PER_RACK;
use pool_core::snooker::{BLACK, YELLOW};
use pool_core::{Game, Item, Phase, Rules};
use serde::{Deserialize, Serialize};
use sqlx::types::Json as SqlJson;
use sqlx::{FromRow, PgExecutor, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::catalog::{cosmetic_key, item_id, owning_keys, parse_item, Catalog, CosmeticKind, CATALOG};
use crate::db::Avatar;
use crate::error::{AppError, AppResult};
use crate::AppState;

/// Solo racks run in the browser and can be faked, so their payouts are rationed.
const SOLO_PER_DAY: i64 = 10;
const SOLO_SPACING_SECONDS: i32 = 60;
/// Two scripted accounts can finish racks in seconds, so online payouts are limited too.
const ONLINE_PER_DAY: i64 = 30;
const ONLINE_PER_OPPONENT: i64 = 10;
const ONLINE_SPACING_SECONDS: i32 = 90;
const DAILY_LIMIT: &str = "Daily limit reached";
const TOO_SOON: &str = "Too soon after your last rack";
/// A real `Game` is about 6 KB of JSON.
pub const SOLO_BODY_LIMIT: usize = 64 * 1024;
const MAX_RACK_SHOTS: u32 = 1000;
/// Object balls in an 8-ball rack.
const POOL_BALLS: usize = 15;

/// A player's progress. Same shape as `Profile` in `web/src/lib/economy.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    pub chips: i32,
    pub xp: i32,
    pub level: u32,
    pub inventory: BTreeMap<Item, i32>,
    pub loadout: Vec<Item>,
    /// Bought cosmetics only, as "hat:tophat".
    pub cosmetics: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RewardGrant {
    #[serde(flatten)]
    pub rewards: Rewards,
    pub levels_gained: u32,
    /// Paid on top of `rewards.chips`.
    pub level_chips: u32,
    pub profile: Profile,
}

// ---------- pure helpers ----------

fn level_of(xp: i32) -> u32 {
    level_for_xp(u32::try_from(xp).unwrap_or(0))
}

fn db_int(n: u32) -> i32 {
    i32::try_from(n).unwrap_or(i32::MAX)
}

/// Levels gained by going from `before` to `after` XP, and the chips they pay.
fn level_ups(before: i32, after: i32) -> (u32, u32) {
    let (from, to) = (level_of(before), level_of(after));
    (to.saturating_sub(from), (from + 1..=to).map(level_up_chips).sum())
}

/// Parses a loadout: known, bought (not free) items, each once, within the slots.
fn validate_loadout(catalog: &Catalog, ids: &[String]) -> Result<Vec<Item>, &'static str> {
    if ids.len() > catalog.loadout_slots {
        return Err("too many items in the loadout");
    }
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        let item = parse_item(id).ok_or("unknown item")?;
        if item.is_free() {
            return Err("free items don't need a loadout slot");
        }
        if out.contains(&item) {
            return Err("that item is in the loadout twice");
        }
        out.push(item);
    }
    Ok(out)
}

#[derive(Debug, PartialEq)]
enum Good {
    Item(Item),
    /// Its key, and every key that already makes it yours.
    Cosmetic { key: String, owned_by: Vec<String> },
}

#[derive(Debug, PartialEq)]
struct Purchase {
    good: Good,
    qty: i32,
    cost: i32,
    level: u32,
    free: bool,
}

/// Resolves a shop request against the catalog. Says nothing about the buyer.
fn price_purchase(catalog: &Catalog, kind: &str, id: &str, qty: i64) -> Result<Purchase, &'static str> {
    if kind == "item" {
        let entry = parse_item(id).and_then(|i| catalog.item(i)).ok_or("unknown item")?;
        let qty = i32::try_from(qty).ok().filter(|q| (1..=catalog.max_owned).contains(q)).ok_or("invalid quantity")?;
        let cost = entry.price.checked_mul(qty).ok_or("invalid quantity")?;
        return Ok(Purchase { good: Good::Item(entry.id), qty, cost, level: entry.level, free: entry.free });
    }
    let kind = CosmeticKind::parse(kind).ok_or("unknown kind of item")?;
    let entry = catalog.cosmetic(kind, id).ok_or("unknown item")?;
    if qty != 1 {
        return Err("invalid quantity");
    }
    Ok(Purchase { good: Good::Cosmetic { key: cosmetic_key(kind, id), owned_by: owning_keys(kind, id) }, qty: 1, cost: entry.price, level: entry.level, free: entry.is_free() })
}

/// Percent of the online payout for beating (or losing to) this bot.
pub fn bot_percent(level: BotLevel) -> u32 {
    match level {
        BotLevel::Easy => 30,
        BotLevel::Medium => 50,
        BotLevel::Hard => 75,
    }
}

fn solo_percent(level: &str) -> Option<u32> {
    serde_json::from_value(level.into()).ok().map(bot_percent)
}

/// Could this table be the end of its game? Returns the fewest shots that takes too.
fn is_cleared(game: &Game) -> Option<u32> {
    let down = |id: usize| !game.balls[id].on_table;
    match game.rules {
        // The 8 on the break is spotted, so it takes a second shot.
        Rules::EightBall => down(EIGHT).then_some(2),
        // The 9 on the break wins.
        Rules::NineBall => down(NINE).then_some(1),
        // A foul on the last black ends the frame with it still up. Every red takes a shot, unless
        // several go at once; the five colours before the black take one each.
        Rules::Snooker | Rules::SnookerTen | Rules::SnookerSix => {
            let scores = game.snooker.as_ref()?.scores;
            let winner = usize::from(game.winner?);
            let won = scores.get(winner)? > scores.get(1 - winner.min(1))?;
            (won && (1..YELLOW).chain(YELLOW..BLACK).all(down)).then_some(7)
        }
    }
}

/// Payout for a rack the browser says it finished. Rejects states that can't be the end
/// of a rack and caps every number that raises the payout.
fn solo_rewards(mut game: Game, percent: u32) -> Result<Rewards, &'static str> {
    let finished = game.phase == Phase::Over
        && game.winner.is_some_and(|w| w < 2)
        && is_cleared(&game).is_some_and(|min| (min..=MAX_RACK_SHOTS).contains(&game.shot_number));
    if !finished {
        return Err("that rack isn't finished");
    }
    // Snooker colours come back, so there the count can pass the balls down; `rewards` caps it.
    if !game.rules.is_snooker() {
        let in_rack = if game.rules == Rules::NineBall { NINE } else { POOL_BALLS };
        let down = game.balls[1..=in_rack].iter().filter(|b| !b.on_table).count();
        game.potted[0] = game.potted[0].min(u8::try_from(down).unwrap_or(0));
    }
    let attacks = if game.sabotage { MAX_ATTACKS_PER_RACK } else { 0 };
    let me = &mut game.items[0];
    me.paid_off = me.paid_off.min(me.attacks).min(attacks);
    Ok(rewards(&game, 0, percent))
}

/// Online racks that paid this player in the last 24 hours.
#[derive(Debug, Default, FromRow)]
struct OnlineCount {
    today: i64,
    same_opponent: i64,
    just_now: bool,
}

/// Why the next online rack pays nothing, if it doesn't.
fn online_limit(c: &OnlineCount) -> Option<&'static str> {
    if c.today >= ONLINE_PER_DAY || c.same_opponent >= ONLINE_PER_OPPONENT {
        Some(DAILY_LIMIT)
    } else if c.just_now {
        Some(TOO_SOON)
    } else {
        None
    }
}

/// An empty payout that says why.
fn no_rewards(reason: &str) -> Rewards {
    Rewards { chips: 0, xp: 0, lines: vec![RewardLine { label: reason.into(), chips: 0, xp: 0 }] }
}

// ---------- queries ----------

#[derive(FromRow)]
struct ProfileRow {
    chips: i32,
    xp: i32,
    loadout: Vec<String>,
    inventory: SqlJson<BTreeMap<String, i32>>,
    cosmetics: Vec<String>,
}

impl From<ProfileRow> for Profile {
    // Ids that left the catalog since they were stored are skipped.
    fn from(r: ProfileRow) -> Self {
        Self {
            chips: r.chips,
            xp: r.xp,
            level: level_of(r.xp),
            inventory: r.inventory.0.iter().filter_map(|(id, &qty)| Some((parse_item(id)?, qty))).collect(),
            loadout: r.loadout.iter().filter_map(|id| parse_item(id)).collect(),
            cosmetics: r.cosmetics,
        }
    }
}

pub async fn load_profile(db: impl PgExecutor<'_>, user: Uuid) -> sqlx::Result<Profile> {
    sqlx::query_as::<_, ProfileRow>(
        "SELECT u.chips, u.xp, u.loadout, \
                COALESCE((SELECT jsonb_object_agg(i.item, i.qty) FROM inventory i WHERE i.user_id = u.id AND i.qty > 0), \
                         '{}'::jsonb) AS inventory, \
                ARRAY(SELECT c.cosmetic FROM owned_cosmetics c WHERE c.user_id = u.id ORDER BY c.acquired_at, c.cosmetic) \
                    AS cosmetics \
         FROM users u WHERE u.id = $1",
    )
    .bind(user)
    .fetch_one(db)
    .await
    .map(Profile::from)
}

/// Locks the player's row for the rest of the transaction and returns their XP.
async fn lock_user(tx: &mut Transaction<'_, Postgres>, user: Uuid) -> sqlx::Result<i32> {
    sqlx::query_scalar("SELECT xp FROM users WHERE id = $1 FOR UPDATE").bind(user).fetch_one(&mut **tx).await
}

/// Adds the payout and its level bonuses. The caller must hold the lock from `lock_user`.
/// `None` if this match was already paid.
async fn pay(
    tx: &mut Transaction<'_, Postgres>,
    user: Uuid,
    match_id: Option<Uuid>,
    xp_before: i32,
    rewards: Rewards,
) -> sqlx::Result<Option<RewardGrant>> {
    let xp_after = xp_before.saturating_add(db_int(rewards.xp));
    let (levels_gained, level_chips) = level_ups(xp_before, xp_after);
    let recorded = sqlx::query(
        "INSERT INTO reward_ledger (id, user_id, match_id, chips, level_chips, xp) VALUES ($1, $2, $3, $4, $5, $6) \
         ON CONFLICT (user_id, match_id) DO NOTHING",
    )
    .bind(Uuid::new_v4())
    .bind(user)
    .bind(match_id)
    .bind(db_int(rewards.chips))
    .bind(db_int(level_chips))
    .bind(db_int(rewards.xp))
    .execute(&mut **tx)
    .await?;
    if recorded.rows_affected() == 0 {
        return Ok(None);
    }
    sqlx::query("UPDATE users SET chips = chips + $2, xp = $3 WHERE id = $1")
        .bind(user)
        .bind(db_int(rewards.chips + level_chips))
        .bind(xp_after)
        .execute(&mut **tx)
        .await?;
    let profile = load_profile(&mut **tx, user).await?;
    Ok(Some(RewardGrant { rewards, levels_gained, level_chips, profile }))
}

/// Pays `user` for an online match, once. `None` if they already got it. Past a limit the
/// grant is empty but still recorded, so the same match can't pay later either.
pub async fn grant_match(
    db: &PgPool,
    user: Uuid,
    match_id: Uuid,
    rewards: Rewards,
) -> sqlx::Result<Option<RewardGrant>> {
    let mut tx = db.begin().await?;
    // The lock makes parallel matches count each other's payouts.
    let xp = lock_user(&mut tx, user).await?;
    let recent = sqlx::query_as::<_, OnlineCount>(
        // `same_opponent`: the most racks already paid against any one of today's opponents.
        "WITH paid AS ( \
             SELECT l.match_id, l.created_at, me.side FROM reward_ledger l \
             JOIN match_players me ON me.match_id = l.match_id AND me.user_id = l.user_id \
             WHERE l.user_id = $1 AND l.chips > 0 AND l.created_at > clock_timestamp() - interval '1 day' \
         ), against AS ( \
             SELECT count(*) AS racks FROM paid \
             JOIN match_players o ON o.match_id = paid.match_id AND o.side <> paid.side \
             WHERE o.user_id IN ( \
                 SELECT b.user_id FROM match_players b \
                 JOIN match_players a ON a.match_id = b.match_id AND a.user_id = $1 AND a.side <> b.side \
                 WHERE b.match_id = $2) \
             GROUP BY o.user_id \
         ) \
         SELECT count(*) AS today, \
                COALESCE((SELECT max(racks) FROM against), 0) AS same_opponent, \
                COALESCE(bool_or(created_at > clock_timestamp() - make_interval(secs => $3)), false) AS just_now \
         FROM paid",
    )
    .bind(user)
    .bind(match_id)
    .bind(f64::from(ONLINE_SPACING_SECONDS))
    .fetch_one(&mut *tx)
    .await?;
    let rewards = online_limit(&recent).map_or(rewards, no_rewards);
    let grant = pay(&mut tx, user, Some(match_id), xp, rewards).await?;
    tx.commit().await?;
    Ok(grant)
}

/// Takes one `item` from the player's stock. False if they have none, or if
/// `from_loadout` is set and they didn't bring it to the table.
pub async fn spend_item(db: &PgPool, user: Uuid, item: Item, from_loadout: bool) -> sqlx::Result<bool> {
    let res = sqlx::query(
        "UPDATE inventory i SET qty = i.qty - 1 FROM users u \
         WHERE u.id = $1 AND i.user_id = u.id AND i.item = $2 AND i.qty > 0 AND (NOT $3 OR $2 = ANY(u.loadout))",
    )
    .bind(user)
    .bind(item_id(item))
    .bind(from_loadout)
    .execute(db)
    .await?;
    Ok(res.rows_affected() > 0)
}

/// Undoes `spend_item`.
pub async fn give_back(db: &PgPool, user: Uuid, item: Item) -> sqlx::Result<()> {
    sqlx::query("UPDATE inventory SET qty = qty + 1 WHERE user_id = $1 AND item = $2").bind(user).bind(item_id(item)).execute(db).await?;
    Ok(())
}

/// Rejects an avatar wearing something the player hasn't bought.
pub async fn require_owned(db: &PgPool, user: Uuid, avatar: &Avatar) -> AppResult<()> {
    let bought = bought_parts(&CATALOG, avatar);
    if bought.is_empty() {
        return Ok(());
    }
    let owned: Vec<String> = sqlx::query_scalar("SELECT cosmetic FROM owned_cosmetics WHERE user_id = $1 AND cosmetic = ANY($2)")
        .bind(user)
        .bind(bought.concat())
        .fetch_all(db)
        .await?;
    if !bought.iter().all(|keys| keys.iter().any(|k| owned.contains(k))) {
        return Err(AppError::forbidden("you don't own that yet, get it in the shop"));
    }
    Ok(())
}

/// For each avatar part that has to be bought, the keys that each make it the player's.
fn bought_parts(catalog: &Catalog, a: &Avatar) -> Vec<Vec<String>> {
    [
        (CosmeticKind::Hat, &a.hat),
        (CosmeticKind::Cue, &a.cue),
        (CosmeticKind::Cloth, &a.cloth),
        (CosmeticKind::Character, &a.character),
        (CosmeticKind::Top, &a.top),
        (CosmeticKind::Bottom, &a.bottom),
        (CosmeticKind::Shoes, &a.shoes),
        (CosmeticKind::Glasses, &a.glasses),
    ]
    .into_iter()
    .filter(|(_, id)| !id.is_empty())
    .filter(|(kind, id)| !catalog.cosmetic(*kind, id).is_some_and(|c| c.is_free()))
    .map(|(kind, id)| owning_keys(kind, id))
    .collect()
}

// ---------- handlers ----------

pub async fn get_profile(State(state): State<AppState>, me: AuthUser) -> AppResult<Json<Profile>> {
    Ok(Json(load_profile(&state.db, me.user.id).await?))
}

#[derive(Deserialize)]
pub struct LoadoutBody {
    loadout: Vec<String>,
}

/// Items the player has run out of may stay in the loadout: they work again once restocked.
pub async fn set_loadout(State(state): State<AppState>, me: AuthUser, Json(body): Json<LoadoutBody>) -> AppResult<Json<Profile>> {
    let loadout = validate_loadout(&CATALOG, &body.loadout).map_err(AppError::bad_request)?;
    let ids: Vec<String> = loadout.into_iter().map(item_id).collect();
    sqlx::query("UPDATE users SET loadout = $2 WHERE id = $1").bind(me.user.id).bind(ids).execute(&state.db).await?;
    Ok(Json(load_profile(&state.db, me.user.id).await?))
}

#[derive(Deserialize)]
pub struct ConsumeBody {
    item: String,
}

pub async fn consume(State(state): State<AppState>, me: AuthUser, Json(body): Json<ConsumeBody>) -> AppResult<Json<Profile>> {
    let item = parse_item(&body.item).ok_or_else(|| AppError::bad_request("unknown item"))?;
    if item.is_free() {
        return Err(AppError::bad_request("free items are never used up"));
    }
    if !spend_item(&state.db, me.user.id, item, false).await? {
        return Err(AppError::conflict("you're out of those"));
    }
    Ok(Json(load_profile(&state.db, me.user.id).await?))
}

fn one() -> i64 {
    1
}

#[derive(Deserialize)]
pub struct BuyBody {
    kind: String,
    id: String,
    #[serde(default = "one")]
    qty: i64,
}

pub async fn buy(State(state): State<AppState>, me: AuthUser, Json(body): Json<BuyBody>) -> AppResult<Json<Profile>> {
    let p = price_purchase(&CATALOG, &body.kind, &body.id, body.qty).map_err(AppError::bad_request)?;
    if p.free {
        return Err(AppError::conflict("you already have that"));
    }
    // Returning early drops the transaction, which rolls everything back.
    let mut tx = state.db.begin().await?;
    let xp = lock_user(&mut tx, me.user.id).await?;
    if level_of(xp) < p.level {
        return Err(AppError::forbidden(format!("you need level {} for that", p.level)));
    }
    match &p.good {
        Good::Item(item) => {
            let added = sqlx::query(
                "INSERT INTO inventory (user_id, item, qty) VALUES ($1, $2, $3) \
                 ON CONFLICT (user_id, item) DO UPDATE SET qty = inventory.qty + EXCLUDED.qty \
                 WHERE inventory.qty + EXCLUDED.qty <= $4",
            )
            .bind(me.user.id)
            .bind(item_id(*item))
            .bind(p.qty)
            .bind(CATALOG.max_owned)
            .execute(&mut *tx)
            .await?;
            if added.rows_affected() == 0 {
                return Err(AppError::conflict(format!("you can hold {} of those at most", CATALOG.max_owned)));
            }
        }
        Good::Cosmetic { key, owned_by } => {
            let added = sqlx::query(
                "INSERT INTO owned_cosmetics (user_id, cosmetic) SELECT $1::uuid, $2::text \
                 WHERE NOT EXISTS (SELECT 1 FROM owned_cosmetics WHERE user_id = $1 AND cosmetic = ANY($3)) \
                 ON CONFLICT DO NOTHING",
            )
            .bind(me.user.id)
            .bind(key)
            .bind(owned_by)
            .execute(&mut *tx)
            .await?;
            if added.rows_affected() == 0 {
                return Err(AppError::conflict("you already have that"));
            }
        }
    }
    let paid = sqlx::query("UPDATE users SET chips = chips - $2 WHERE id = $1 AND chips >= $2")
        .bind(me.user.id)
        .bind(p.cost)
        .execute(&mut *tx)
        .await?;
    if paid.rows_affected() == 0 {
        return Err(AppError::conflict("not enough chips"));
    }
    let profile = load_profile(&mut *tx, me.user.id).await?;
    tx.commit().await?;
    Ok(Json(profile))
}

#[derive(Deserialize)]
pub struct SoloBody {
    level: String,
    game: Game,
}

#[derive(FromRow)]
struct SoloCount {
    today: i64,
    just_now: bool,
}

pub async fn solo(
    State(state): State<AppState>,
    me: AuthUser,
    body: Result<Json<SoloBody>, JsonRejection>,
) -> AppResult<Json<RewardGrant>> {
    let Json(body) = body.map_err(|_| AppError::bad_request("invalid rack"))?;
    let percent = solo_percent(&body.level).ok_or_else(|| AppError::bad_request("unknown level"))?;
    let earned = solo_rewards(body.game, percent).map_err(AppError::bad_request)?;

    let mut tx = state.db.begin().await?;
    let (xp, limit) = bot_limit(&mut tx, me.user.id).await?;
    if let Some(reason) = limit {
        return Err(AppError::TooManyRequests(reason));
    }
    let grant = pay(&mut tx, me.user.id, None, xp, earned)
        .await?
        .ok_or_else(|| AppError::conflict("that rack was already paid"))?;
    tx.commit().await?;
    Ok(Json(grant))
}

/// Locks the player's row. Returns their XP, and why the next rack against a bot pays nothing, if it doesn't.
async fn bot_limit(tx: &mut Transaction<'_, Postgres>, user: Uuid) -> sqlx::Result<(i32, Option<String>)> {
    // The lock makes parallel submissions count each other's payouts.
    let xp = lock_user(tx, user).await?;
    // clock_timestamp, not now(): this transaction may have started before the previous payout.
    let recent = sqlx::query_as::<_, SoloCount>(
        "SELECT count(*) AS today, \
                COALESCE(bool_or(created_at > clock_timestamp() - make_interval(secs => $2)), false) AS just_now \
         FROM reward_ledger WHERE user_id = $1 AND match_id IS NULL AND created_at > clock_timestamp() - interval '1 day'",
    )
    .bind(user)
    .bind(f64::from(SOLO_SPACING_SECONDS))
    .fetch_one(&mut **tx)
    .await?;
    let limit = if recent.today >= SOLO_PER_DAY {
        Some(format!("only {SOLO_PER_DAY} racks a day pay against the bot"))
    } else if recent.just_now {
        Some("that was quick: racks against the bot pay once a minute".into())
    } else {
        None
    };
    Ok((xp, limit))
}

/// Pays `user` for a rack with a bot in a room. It counts as one of the day's bot racks.
pub async fn grant_bot_rack(db: &PgPool, user: Uuid, rewards: Rewards) -> sqlx::Result<RewardGrant> {
    let mut tx = db.begin().await?;
    let (xp, limit) = bot_limit(&mut tx, user).await?;
    let paid = if limit.is_none() { pay(&mut tx, user, None, xp, rewards).await? } else { None };
    let grant = match paid {
        Some(grant) => grant,
        // Not recorded: it must not use up one of the racks that pay.
        None => {
            let reason = limit.unwrap_or_else(|| "this rack was already paid".into());
            RewardGrant { rewards: no_rewards(&reason), levels_gained: 0, level_chips: 0, profile: load_profile(&mut *tx, user).await? }
        }
    };
    tx.commit().await?;
    Ok(grant)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finished(winner: u8) -> Game {
        let mut g = Game::new_rack(true);
        g.phase = Phase::Over;
        g.winner = Some(winner);
        g.shot_number = 12;
        g.balls[EIGHT].on_table = false;
        g
    }

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn level_ups_should_pay_every_level_crossed() {
        // Level 2 is at 100 XP, level 3 at 250.
        assert_eq!((level_ups(0, 99), level_ups(90, 110), level_ups(0, 250)), ((0, 0), (1, 60), (2, 130)));
    }

    #[test]
    fn validate_loadout_should_accept_up_to_four_bought_items() {
        assert_eq!(validate_loadout(&CATALOG, &ids(&["gum", "towel"])), Ok(vec![Item::Gum, Item::Towel]));
        assert_eq!(validate_loadout(&CATALOG, &[]), Ok(vec![]));
    }

    #[test]
    fn validate_loadout_should_reject_free_duplicate_unknown_and_too_many() {
        let bad: [&[&str]; 4] = [&["tv"], &["gum", "gum"], &["nuke"], &["gum", "beer", "soap", "smoke", "flash"]];
        assert!(bad.iter().all(|l| validate_loadout(&CATALOG, &ids(l)).is_err()));
    }

    #[test]
    fn price_purchase_should_multiply_items_and_name_cosmetics() {
        let gum = price_purchase(&CATALOG, "item", "gum", 3).unwrap();
        let hat = price_purchase(&CATALOG, "hat", "tophat", 1).unwrap();
        assert_eq!((gum.good, gum.cost), (Good::Item(Item::Gum), 90));
        assert_eq!((hat.good, hat.cost, hat.level), (Good::Cosmetic { key: "hat:tophat".into(), owned_by: vec!["hat:tophat".into()] }, 700, 5));
    }

    #[test]
    fn price_purchase_should_reject_unknown_goods_and_bad_quantities() {
        let bad = [
            ("item", "nuke", 1),
            ("car", "gum", 1),
            // "gold" is a cue and a cloth, not a hat.
            ("hat", "gold", 1),
            ("item", "gum", 0),
            ("item", "gum", -5),
            ("item", "gum", 21),
            ("item", "gum", i64::MAX),
            ("hat", "tophat", 2),
        ];
        assert!(bad.iter().all(|&(k, i, q)| price_purchase(&CATALOG, k, i, q).is_err()));
    }

    #[test]
    fn solo_rewards_should_scale_with_the_level() {
        let pay = |level| solo_rewards(finished(1), solo_percent(level).unwrap()).unwrap().chips;
        assert_eq!((pay("easy"), pay("medium"), pay("hard"), solo_percent("god")), (13, 22, 33, None));
    }

    #[test]
    fn solo_rewards_should_cap_inflated_counters() {
        let mut g = finished(0);
        g.potted = [255, 0];
        g.items[0].attacks = 200;
        g.items[0].paid_off = 200;
        // Only the 8 is down: one ball. Four attacks is the most a rack allows.
        assert_eq!(solo_rewards(g, 100).unwrap().chips, 120 + 5 + 4 * 15);
    }

    #[test]
    fn solo_rewards_should_know_how_each_game_ends() {
        let over = |rules| Game { phase: Phase::Over, winner: Some(0), shot_number: 12, ..Game::rack(rules, false) };
        let mut nine = over(Rules::NineBall);
        assert!(solo_rewards(nine.clone(), 100).is_err());
        nine.balls[NINE].on_table = false;
        nine.potted = [40, 0];
        assert_eq!(solo_rewards(nine, 100).unwrap().chips, 120 + 5);

        let short = over(Rules::SnookerSix);
        assert!(solo_rewards(short, 100).is_err(), "reds still up");

        let mut frame = over(Rules::Snooker);
        frame.snooker.as_mut().unwrap().scores = [50, 30];
        assert!(solo_rewards(frame.clone(), 100).is_err(), "reds still up");
        frame.balls[1..BLACK].iter_mut().for_each(|b| b.on_table = false);
        frame.potted = [30, 0];
        assert_eq!(solo_rewards(frame.clone(), 100).unwrap().chips, 120 + 5 * 15);
        frame.winner = Some(1);
        assert!(solo_rewards(frame, 100).is_err(), "the lower score can't win");
    }

    #[test]
    fn solo_rewards_should_ignore_tricks_in_a_clean_game() {
        let mut g = finished(0);
        g.sabotage = false;
        g.items[0].attacks = 4;
        g.items[0].paid_off = 4;
        assert_eq!(solo_rewards(g, 100).unwrap().chips, 120);
    }

    #[test]
    fn solo_rewards_should_reject_impossible_endings() {
        let bad = [
            Game::new_rack(true),
            Game { winner: Some(7), ..finished(0) },
            Game { winner: None, ..finished(0) },
            Game { phase: Phase::Play, ..finished(0) },
            Game { shot_number: 1, ..finished(0) },
            Game { shot_number: u32::MAX, ..finished(0) },
            Game { balls: Game::new().balls, ..finished(0) },
        ];
        assert!(bad.into_iter().all(|g| solo_rewards(g, 75).is_err()));
    }

    #[test]
    fn online_limit_should_allow_normal_play() {
        assert_eq!(online_limit(&OnlineCount { today: 29, same_opponent: 9, just_now: false }), None);
    }

    #[test]
    fn online_limit_should_name_the_reason() {
        let day = OnlineCount { today: 30, ..Default::default() };
        let pair = OnlineCount { today: 10, same_opponent: 10, just_now: true };
        let soon = OnlineCount { today: 1, same_opponent: 0, just_now: true };
        assert_eq!([day, pair, soon].map(|c| online_limit(&c)), [Some(DAILY_LIMIT), Some(DAILY_LIMIT), Some(TOO_SOON)]);
    }

    #[test]
    fn bought_parts_should_skip_free_cosmetics() {
        let a = Avatar { hat: "viking".into(), cloth: "green".into(), ..Avatar::default() };
        assert_eq!(bought_parts(&CATALOG, &a), [["hat:viking"], ["cloth:green"]]);
        assert!(bought_parts(&CATALOG, &Avatar::default()).is_empty());
    }

    #[test]
    fn bought_parts_should_accept_clothes_through_their_character() {
        let a = Avatar { character: "casual-m".into(), top: "king-m".into(), bottom: "beach-m".into(), shoes: "witch-w".into(), ..Avatar::default() };
        assert_eq!(bought_parts(&CATALOG, &a), [["top:king-m", "character:king-m"], ["shoes:witch-w", "character:witch-w"]]);
    }

    #[test]
    fn reward_grant_should_match_the_web_type() {
        let profile = Profile { chips: 5, xp: 100, level: 2, inventory: [(Item::Gum, 2)].into(), loadout: vec![Item::Gum], cosmetics: vec![] };
        let grant = RewardGrant { rewards: solo_rewards(finished(1), 100).unwrap(), levels_gained: 1, level_chips: 60, profile };
        let v = serde_json::to_value(&grant).unwrap();
        assert_eq!((&v["chips"], &v["lines"][0]["xp"], &v["level_chips"]), (&45.into(), &50.into(), &60.into()));
        assert_eq!(v["profile"]["inventory"], serde_json::json!({ "gum": 2 }));
    }
}
