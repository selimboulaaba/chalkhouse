//! In-memory registry of live sockets (presence, pushes) and rooms.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use axum::extract::ws::Utf8Bytes;
use tokio::sync::mpsc;
use uuid::Uuid;

use super::protocol::ServerMsg;
use super::room::{Room, TICK};

/// Outgoing queue of one socket. Bounded so a stuck client cannot grow memory.
pub type Tx = mpsc::Sender<Utf8Bytes>;
pub type RoomHandle = Arc<tokio::sync::Mutex<Room>>;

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

    pub fn room(&self, id: Uuid) -> Option<RoomHandle> {
        lock(&self.rooms).get(&id).cloned()
    }

    pub fn rooms(&self) -> Vec<RoomHandle> {
        lock(&self.rooms).values().cloned().collect()
    }

    pub fn room_ids(&self) -> Vec<Uuid> {
        lock(&self.rooms).keys().copied().collect()
    }

    /// Returns the existing room, or puts in `room`. True if it is the new one.
    pub fn room_or_insert(&self, id: Uuid, room: Room) -> (RoomHandle, bool) {
        let mut new = false;
        let handle = lock(&self.rooms)
            .entry(id)
            .or_insert_with(|| {
                new = true;
                Arc::new(tokio::sync::Mutex::new(room))
            })
            .clone();
        (handle, new)
    }

    /// Keeps a room going (clocks, positions) until it has been empty for a while.
    pub fn run_room(self: &Arc<Self>, id: Uuid, room: &RoomHandle) {
        let (hub, room) = (Arc::clone(self), Arc::clone(room));
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(TICK);
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tick.tick().await;
                if room.lock().await.tick(Instant::now()) {
                    lock(&hub.rooms).remove(&id);
                    tracing::debug!(%id, "closed an empty room");
                    return;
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
