//! Writes what happens in a room to the database, in order and without holding up the room.

use sqlx::types::Json as SqlJson;
use sqlx::PgPool;
use tokio::sync::mpsc::UnboundedReceiver;
use uuid::Uuid;

use super::protocol::ServerMsg;
use super::room::Job;
use super::table::{Mode, Pay, Save};
use crate::{economy, AppState};

/// Runs until the room is gone and everything is written.
pub async fn run(state: AppState, room: Uuid, mut jobs: UnboundedReceiver<Job>) {
    while let Some(job) = jobs.recv().await {
        let what = job_name(&job);
        if let Err(e) = write(&state, room, job).await {
            tracing::error!(error = %e, %room, what, "could not save");
        }
    }
}

fn job_name(job: &Job) -> &'static str {
    match job {
        Job::Table(Save::Begin { .. }) => "a new rack",
        Job::Table(Save::State { .. }) => "a shot",
        Job::Table(Save::Drop { .. }) => "an unfinished rack",
        Job::Table(Save::Finish { .. } | Save::PayBotRack { .. }) => "a result",
        Job::Member(_) | Job::Ban(_) => "a member",
        Job::Meta { .. } | Job::Seen | Job::Close => "the room",
    }
}

async fn write(state: &AppState, room: Uuid, job: Job) -> sqlx::Result<()> {
    let db = &state.db;
    match job {
        Job::Table(save) => write_table(state, room, save).await?,
        Job::Member(user) => add_member(db, room, user).await?,
        Job::Ban(user) => {
            sqlx::query(
                "INSERT INTO room_members (room_id, user_id, banned) VALUES ($1, $2, true) \
                 ON CONFLICT (room_id, user_id) DO UPDATE SET banned = true",
            )
            .bind(room)
            .bind(user)
            .execute(db)
            .await?;
        }
        Job::Meta { public, host } => {
            sqlx::query("UPDATE rooms SET is_public = $2, host = $3 WHERE id = $1").bind(room).bind(public).bind(host).execute(db).await?;
        }
        Job::Seen => {
            sqlx::query("UPDATE rooms SET seen_at = now() WHERE id = $1").bind(room).execute(db).await?;
        }
        Job::Close => {
            sqlx::query("UPDATE rooms SET closed_at = now() WHERE id = $1").bind(room).execute(db).await?;
        }
    }
    Ok(())
}

/// Lets somebody back in later. Somebody banned stays banned.
pub async fn add_member(db: &PgPool, room: Uuid, user: Uuid) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(room).bind(user).execute(db).await?;
    Ok(())
}

async fn write_table(state: &AppState, room: Uuid, save: Save) -> sqlx::Result<()> {
    let db = &state.db;
    match save {
        Save::Begin { id, table, setup, players, game, shooters } => {
            let first = |side: u8| players.iter().find(|(_, s, _)| *s == side).map(|(u, _, _)| *u);
            let mut tx = db.begin().await?;
            sqlx::query(
                "INSERT INTO matches (id, status, p1, p2, sabotage, rules, room_id, table_no, doubles, state, shooters) \
                 VALUES ($1, 'playing', $2, $3, $4, $5, $6, $7, $8, $9, $10)",
            )
            .bind(id)
            .bind(first(0))
            .bind(first(1))
            .bind(setup.sabotage)
            .bind(setup.rules.as_str())
            .bind(room)
            .bind(i16::from(table))
            .bind(setup.mode == Mode::Doubles)
            .bind(SqlJson(&*game))
            .bind(shooters.map(i16::from).to_vec())
            .execute(&mut *tx)
            .await?;
            for (user, side, place) in players {
                sqlx::query("INSERT INTO match_players (match_id, user_id, side, place) VALUES ($1, $2, $3, $4)")
                    .bind(id)
                    .bind(user)
                    .bind(i16::from(side))
                    .bind(i16::from(place))
                    .execute(&mut *tx)
                    .await?;
            }
            tx.commit().await?;
        }
        Save::State { id, game, shooters } => {
            sqlx::query("UPDATE matches SET state = $2, shooters = $3 WHERE id = $1")
                .bind(id)
                .bind(SqlJson(&*game))
                .bind(shooters.map(i16::from).to_vec())
                .execute(db)
                .await?;
        }
        Save::Drop { id } => {
            // A rack that was never finished isn't part of anyone's history.
            sqlx::query("DELETE FROM matches WHERE id = $1 AND status <> 'finished'").bind(id).execute(db).await?;
        }
        Save::Finish { id, side, winner, game, pay } => {
            sqlx::query("UPDATE matches SET status = 'finished', winner_side = $2, winner = $3, ended_at = now(), state = $4 WHERE id = $1")
                .bind(id)
                .bind(i16::from(side))
                .bind(winner)
                .bind(SqlJson(&*game))
                .execute(db)
                .await?;
            for p in pay {
                pay_one(state, id, p).await;
            }
        }
        Save::PayBotRack { pay } => {
            for Pay { user, rewards } in pay {
                match economy::grant_bot_rack(db, user, rewards).await {
                    Ok(grant) => {
                        state.hub.send_to_user(user, &ServerMsg::Rewards { grant: Box::new(grant) });
                    }
                    Err(e) => tracing::error!(error = %e, %user, "could not pay a rack with a bot"),
                }
            }
        }
    }
    Ok(())
}

/// Pays one player and tells them.
async fn pay_one(state: &AppState, match_id: Uuid, Pay { user, rewards }: Pay) {
    match economy::grant_match(&state.db, user, match_id, rewards).await {
        Ok(Some(grant)) => {
            state.hub.send_to_user(user, &ServerMsg::Rewards { grant: Box::new(grant) });
        }
        Ok(None) => tracing::warn!(%user, %match_id, "this match was already paid"),
        Err(e) => tracing::error!(error = %e, %user, %match_id, "could not pay the match rewards"),
    }
}
