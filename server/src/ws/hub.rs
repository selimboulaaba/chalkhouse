//! In-memory registry of live sockets (presence, pushes) and match rooms.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::extract::ws::Utf8Bytes;
use tokio::sync::mpsc;
use uuid::Uuid;

use super::protocol::ServerMsg;
use super::room::Room;

/// Outgoing queue of one socket. Bounded so a stuck client cannot grow memory.
pub type Tx = mpsc::Sender<Utf8Bytes>;
pub type RoomHandle = Arc<tokio::sync::Mutex<Room>>;

/// Rooms with nobody connected are dropped after this long.
pub const ROOM_IDLE_TTL: Duration = Duration::from_secs(600);

pub fn encode(msg: &ServerMsg) -> Option<Utf8Bytes> {
    match serde_json::to_string(msg) {
        Ok(s) => Some(Utf8Bytes::from(s)),
        Err(e) => {
            tracing::error!(error = %e, "could not serialize a server message");
            None
        }
    }
}

/// Queues a frame; drops it if the socket's queue is full or closed.
pub fn push(tx: &Tx, bytes: Utf8Bytes) {
    if let Err(mpsc::error::TrySendError::Full(_)) = tx.try_send(bytes) {
        tracing::warn!("socket send queue full, dropping a message");
    }
}

/// The maps are only touched in short, non-async sections, so std mutexes are fine.
/// A poisoned lock still holds consistent data (no invariants span the panic), so recover it.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[derive(Default)]
pub struct Hub {
    next_conn: AtomicU64,
    conns: Mutex<HashMap<Uuid, Vec<(u64, Tx)>>>,
    rooms: Mutex<HashMap<Uuid, RoomHandle>>,
}

impl Hub {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers a socket. Returns its id and whether it is the user's first one.
    pub fn connect(&self, user_id: Uuid, tx: Tx) -> (u64, bool) {
        let id = self.next_conn.fetch_add(1, Ordering::Relaxed);
        let mut conns = lock(&self.conns);
        let list = conns.entry(user_id).or_default();
        list.push((id, tx));
        (id, list.len() == 1)
    }

    /// Unregisters a socket. Returns true if the user has no sockets left.
    pub fn disconnect(&self, user_id: Uuid, conn_id: u64) -> bool {
        let mut conns = lock(&self.conns);
        let Some(list) = conns.get_mut(&user_id) else { return false };
        list.retain(|(id, _)| *id != conn_id);
        if list.is_empty() {
            conns.remove(&user_id);
            true
        } else {
            false
        }
    }

    pub fn is_online(&self, user_id: Uuid) -> bool {
        lock(&self.conns).contains_key(&user_id)
    }

    /// Sends to every socket of a user. Returns false if they are offline.
    pub fn send_to_user(&self, user_id: Uuid, msg: &ServerMsg) -> bool {
        let targets: Vec<Tx> = match lock(&self.conns).get(&user_id) {
            Some(list) => list.iter().map(|(_, tx)| tx.clone()).collect(),
            None => return false,
        };
        if let Some(bytes) = encode(msg) {
            for tx in &targets {
                push(tx, bytes.clone());
            }
        }
        true
    }

    pub fn room(&self, match_id: Uuid) -> Option<RoomHandle> {
        lock(&self.rooms).get(&match_id).cloned()
    }

    /// Returns the existing room, or inserts the one built by `make`.
    pub fn room_or_insert(&self, match_id: Uuid, make: impl FnOnce() -> Room) -> RoomHandle {
        lock(&self.rooms).entry(match_id).or_insert_with(|| Arc::new(tokio::sync::Mutex::new(make()))).clone()
    }

    /// Moves a room to a new match id (rematches get a fresh match row).
    pub fn rekey_room(&self, old: Uuid, new: Uuid) {
        let mut rooms = lock(&self.rooms);
        if let Some(room) = rooms.remove(&old) {
            rooms.insert(new, room);
        }
    }

    /// Drops rooms that have been empty for longer than `ROOM_IDLE_TTL`.
    pub fn spawn_janitor(self: &Arc<Self>) {
        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_secs(60));
            loop {
                tick.tick().await;
                let rooms: Vec<(Uuid, RoomHandle)> =
                    lock(&hub.rooms).iter().map(|(id, r)| (*id, Arc::clone(r))).collect();
                let now = Instant::now();
                for (id, room) in rooms {
                    // Skip rooms that are busy right now; they are clearly alive.
                    let Ok(mut r) = room.try_lock() else { continue };
                    if r.empty_since.is_some_and(|t| now.duration_since(t) > ROOM_IDLE_TTL) {
                        r.closed = true;
                        let mut rooms = lock(&hub.rooms);
                        if rooms.get(&id).is_some_and(|cur| Arc::ptr_eq(cur, &room)) {
                            rooms.remove(&id);
                        }
                        tracing::debug!(%id, "dropped idle room");
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connect_should_report_first_socket_only_once() {
        let hub = Hub::new();
        let (tx, _rx) = mpsc::channel(1);
        let u = Uuid::from_u128(1);
        let firsts = (hub.connect(u, tx.clone()).1, hub.connect(u, tx).1);
        assert_eq!(firsts, (true, false));
    }

    #[test]
    fn disconnect_should_report_last_socket() {
        let hub = Hub::new();
        let (tx, _rx) = mpsc::channel(1);
        let u = Uuid::from_u128(1);
        let (a, _) = hub.connect(u, tx.clone());
        let (b, _) = hub.connect(u, tx);
        assert_eq!((hub.disconnect(u, a), hub.disconnect(u, b), hub.is_online(u)), (false, true, false));
    }

    #[tokio::test]
    async fn send_to_user_should_reach_every_socket() {
        let hub = Hub::new();
        let (tx1, mut rx1) = mpsc::channel(4);
        let (tx2, mut rx2) = mpsc::channel(4);
        let u = Uuid::from_u128(1);
        hub.connect(u, tx1);
        hub.connect(u, tx2);
        assert!(hub.send_to_user(u, &ServerMsg::Pong));
        assert_eq!((rx1.recv().await.unwrap().as_str(), rx2.recv().await.unwrap().as_str()), (r#"{"t":"pong"}"#, r#"{"t":"pong"}"#));
    }
}
