use pool_core::{Phase, Rules};
use tokio::sync::mpsc::{self, Receiver, UnboundedReceiver};

use super::super::table::{Mode, Stage};
use super::*;
use crate::db::Avatar;

const ANN: Uuid = Uuid::from_u128(1);
const BEN: Uuid = Uuid::from_u128(2);
const CAT: Uuid = Uuid::from_u128(3);

struct Hall {
    room: Room,
    jobs: UnboundedReceiver<Job>,
    now: Instant,
}

fn user(id: Uuid) -> User {
    User { id, username: Some(format!("user{}", id.as_u128())), avatar: Avatar::default() }
}

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn setup(mode: Mode) -> Setup {
    Setup { rules: Rules::EightBall, mode, sabotage: false }
}

impl Hall {
    /// Ann's room, with everybody in `people` inside. The number of a user is also their socket.
    fn new(public: bool, people: &[Uuid]) -> Self {
        let (tx, jobs) = mpsc::unbounded_channel();
        let now = Instant::now();
        let info = RoomInfo { id: Uuid::nil(), code: "ABC234".into(), name: "Ann's room".into(), public, host: Some(ANN) };
        let mut hall = Self { room: Room::new(info, FORFEIT_AFTER, tx, now), jobs, now };
        for id in people {
            let _ = hall.enter(*id);
        }
        hall
    }

    fn enter(&mut self, id: Uuid) -> Option<Receiver<axum::extract::ws::Utf8Bytes>> {
        let (tx, rx) = mpsc::channel(64);
        self.room.enter(user(id), Conn { id: id.as_u128() as u64, tx }).then_some(rx)
    }

    fn drop(&mut self, id: Uuid, left: bool) {
        self.room.drop_conn(id.as_u128() as u64, left, self.now);
    }

    fn wait(&mut self, n: u64) -> bool {
        self.now += secs(n);
        self.room.tick(self.now)
    }

    /// Ann against Ben at table 1, past the break.
    fn rack(&mut self) {
        self.room.open_table(ANN, 1, setup(Mode::Singles), None, self.now).unwrap();
        self.room.sit(BEN, 1, None, self.now).unwrap();
        self.room.tables[1].game.as_mut().unwrap().phase = Phase::Play;
    }

    fn stage(&self) -> Stage {
        self.room.tables[1].stage
    }
}

fn texts(rx: &mut Receiver<axum::extract::ws::Utf8Bytes>) -> Vec<String> {
    std::iter::from_fn(|| rx.try_recv().ok()).map(|t| t.as_str().to_owned()).collect()
}

#[test]
fn a_room_should_hold_sixteen_people() {
    let all: Vec<Uuid> = (1..=16).map(Uuid::from_u128).collect();
    let mut h = Hall::new(true, &all);
    assert!(h.enter(Uuid::from_u128(17)).is_none());
    assert!(h.enter(ANN).is_some(), "a second tab isn't a second person");
    let mut slots: Vec<u8> = h.room.people.iter().map(|p| p.slot).collect();
    slots.sort_unstable();
    assert_eq!(slots, (0..16).collect::<Vec<u8>>());
    h.drop(BEN, true);
    assert!(h.enter(Uuid::from_u128(17)).is_some());
}

#[test]
fn people_should_have_a_place_at_one_table_only() {
    let mut h = Hall::new(false, &[ANN, BEN, CAT]);
    h.rack();
    assert_eq!(h.room.open_table(ANN, 2, setup(Mode::Alone), None, h.now), Err(RoomError::Elsewhere));
    assert_eq!(h.room.line_up(BEN, 2, true, h.now), Err(RoomError::Elsewhere));
    h.room.line_up(CAT, 1, true, h.now).unwrap();
    h.room.open_table(CAT, 2, setup(Mode::Alone), None, h.now).unwrap();
    assert!(h.room.tables[1].queue.is_empty(), "no longer waiting elsewhere");
    assert_eq!(h.room.open_table(CAT, 7, setup(Mode::Alone), None, h.now), Err(RoomError::NoTable));
}

#[test]
fn outsiders_should_not_do_anything() {
    let mut h = Hall::new(true, &[ANN]);
    assert_eq!(h.room.open_table(BEN, 1, setup(Mode::Alone), None, h.now), Err(RoomError::NotHere));
    assert_eq!(h.room.set_pose(BEN, 0.0, 0.0, 0.0, "idle".into(), None), Err(RoomError::NotHere));
    assert_eq!(h.room.kick(BEN, ANN, true, h.now), Err(RoomError::NotHere));
}

#[test]
fn a_player_should_have_two_minutes_to_come_back() {
    let mut h = Hall::new(false, &[ANN, BEN]);
    h.rack();
    h.drop(ANN, false);
    h.wait(119);
    assert_eq!(h.stage(), Stage::Playing);
    let _ = h.enter(ANN);
    h.wait(60);
    assert_eq!(h.stage(), Stage::Playing);
    h.drop(ANN, false);
    h.wait(120);
    assert_eq!((h.stage(), h.room.table_of(ANN), h.room.host), (Stage::Between, None, Some(BEN)));
}

#[test]
fn leaving_on_purpose_should_count_at_once() {
    let mut h = Hall::new(false, &[ANN, BEN]);
    h.rack();
    h.drop(BEN, true);
    assert_eq!((h.stage(), h.room.people.len()), (Stage::Between, 1));
}

#[test]
fn spectators_should_be_gone_after_a_moment() {
    let mut h = Hall::new(false, &[ANN, CAT]);
    h.drop(CAT, false);
    h.wait(19);
    assert_eq!(h.room.people.len(), 2);
    h.wait(1);
    assert_eq!(h.room.people.len(), 1);
}

#[test]
fn only_the_host_should_kick_and_change_the_room() {
    let mut h = Hall::new(true, &[ANN, BEN, CAT]);
    assert_eq!(h.room.kick(BEN, CAT, false, h.now), Err(RoomError::NotHost));
    assert_eq!(h.room.set_public(BEN, false, h.now), Err(RoomError::NotHost));
    h.rack();
    h.room.kick(ANN, BEN, true, h.now).unwrap();
    assert!(h.room.is_banned(BEN) && h.room.person(BEN).is_err() && h.stage() == Stage::Between);
    assert!(std::iter::from_fn(|| h.jobs.try_recv().ok()).any(|j| matches!(j, Job::Ban(BEN))));
    h.room.set_public(ANN, false, h.now).unwrap();
    assert!(!h.room.public && h.room.tables.iter().all(|t| !t.timed));
}

#[test]
fn the_longest_present_should_become_host() {
    let mut h = Hall::new(true, &[ANN, CAT, BEN]);
    h.drop(ANN, true);
    assert_eq!(h.room.host, Some(CAT));
    let _ = h.enter(ANN);
    assert_eq!(h.room.host, Some(CAT));
}

#[test]
fn a_friend_who_comes_first_should_not_take_the_room() {
    let mut h = Hall::new(false, &[BEN, ANN]);
    assert_eq!(h.room.host, Some(ANN));
    h.wait(61);
    assert_eq!(h.room.host, Some(ANN));

    let mut h = Hall::new(false, &[BEN]);
    h.wait(59);
    assert_eq!(h.room.host, Some(ANN));
    h.wait(1);
    assert_eq!(h.room.host, Some(BEN), "she never came");
}

#[test]
fn an_empty_room_should_close_after_ten_minutes() {
    let mut h = Hall::new(false, &[ANN]);
    assert!(!h.wait(3600), "somebody is here");
    h.drop(ANN, false);
    assert!(!h.wait(600));
    assert!(h.wait(1) && h.room.closed);
}

#[test]
fn a_rack_from_before_a_restart_should_go_on() {
    let mut h = Hall::new(false, &[]);
    for u in [ANN, BEN] {
        h.room.expect(user(u), h.now);
    }
    let game = pool_core::Game::rack(Rules::EightBall, false).broken_by(1);
    h.room.tables[1].restore(Uuid::from_u128(9), setup(Mode::Singles), &[(ANN, 0, 0), (BEN, 1, 0)], game, [0, 0]);
    let _ = h.enter(ANN);
    let _ = h.enter(BEN);
    assert!(h.room.tables[1].check_turn(BEN, h.now).is_ok());
    h.wait(130);
    assert_eq!(h.stage(), Stage::Playing);
}

#[test]
fn moves_should_go_out_together_and_only_when_something_changed() {
    let mut h = Hall::new(false, &[BEN, CAT]);
    let mut rx = h.enter(ANN).unwrap();
    for u in [BEN, CAT] {
        h.room.set_pose(u, 1.234, 0.0, 0.0, "walk".into(), None).unwrap();
    }
    h.wait(0);
    let sent = texts(&mut rx);
    assert_eq!(sent, [r#"{"t":"moves","m":[{"s":0,"x":1.23,"z":0.0,"y":0.0,"a":"walk"},{"s":1,"x":1.23,"z":0.0,"y":0.0,"a":"walk"}]}"#]);
    h.room.set_pose(BEN, 1.234, 0.0, 0.0, "walk".into(), None).unwrap();
    h.wait(0);
    assert!(texts(&mut rx).is_empty());
}

#[test]
fn newcomers_should_hear_about_their_own_things_last() {
    let h = Hall::new(false, &[ANN, BEN]);
    let last = h.room.welcome(0, h.now).pop();
    assert!(matches!(last, Some(ServerMsg::Props { slot: 0, sync: true, .. })));
}

#[test]
fn voice_should_reach_the_whole_room_but_not_public_ones() {
    let mut h = Hall::new(false, &[ANN, BEN, CAT]);
    h.rack();
    for (u, id) in [(ANN, "a"), (BEN, "b"), (CAT, "c")] {
        assert!(h.room.set_voice(u, true, id.into(), false, true).unwrap().is_ok());
    }
    let peer = |h: &Hall, to: &str| h.room.voice_peer(ANN, "a", to).map(|p| p.user.id);
    assert_eq!((peer(&h, "b"), peer(&h, "c"), peer(&h, "a")), (Some(BEN), Some(CAT), None), "Cat only watches");
    assert!(h.room.voice_peer(ANN, "b", "a").is_none(), "not their id");
    assert!(matches!(h.room.set_voice(ANN, true, "a2".into(), false, false), Ok(Err(tab)) if tab == "a"));
    h.room.set_public(ANN, true, h.now).unwrap();
    assert!(peer(&h, "b").is_none());
    assert!(matches!(h.room.set_voice(ANN, true, "a".into(), false, true), Err(RoomError::NotNow)));
}

#[test]
fn strangers_should_not_touch_things_in_public_rooms() {
    let mut h = Hall::new(true, &[ANN, BEN, CAT]);
    h.rack();
    assert!(h.room.may_touch(ANN) && !h.room.may_touch(CAT));
    h.room.set_public(ANN, false, h.now).unwrap();
    assert!(h.room.may_touch(CAT));
}

#[test]
fn walking_off_should_free_a_table_in_a_public_room() {
    let mut h = Hall::new(true, &[ANN]);
    h.room.open_table(ANN, 1, setup(Mode::Alone), None, h.now).unwrap();
    h.room.set_pose(ANN, 1.0, -4.0, 0.0, "idle".into(), None).unwrap();
    h.wait(300);
    assert_eq!(h.stage(), Stage::Playing);
    h.room.set_pose(ANN, 1.0, 4.0, 0.0, "idle".into(), None).unwrap();
    h.wait(0);
    h.wait(60);
    assert_eq!(h.stage(), Stage::Free);
}

#[test]
fn jukebox_should_keep_its_song_until_it_is_switched_off() {
    let mut h = Hall::new(false, &[ANN]);
    h.room.set_music(true, 7, h.now);
    h.room.set_music(true, 8, h.now + secs(5));
    assert!(matches!(h.room.music_state(h.now + secs(5)), ServerMsg::Jukebox { on: true, seed: 7, at } if (at - 5.0).abs() < 1e-9));
    h.room.set_music(false, 0, h.now);
    assert!(matches!(h.room.music_state(h.now), ServerMsg::Jukebox { on: false, .. }));
}

// ---- Bots ---------------------------------------------------------------------

/// What `Hub::run_bot` does, on the clock of the test.
fn work(h: &mut Hall) {
    for task in std::mem::take(&mut h.room.tasks) {
        match task {
            Task::Plan { table, seq, game, level, seed } => h.room.bot_planned(table, seq, &pool_core::bot::choose(&game, level, seed), h.now).unwrap(),
            Task::Shoot { table, rolling, .. } => {
                let (sim, outcome, after) = crate::ws::table::simulate(&rolling).unwrap();
                h.room.took_shot(table, *rolling, outcome, after, sim.duration, h.now).unwrap();
            }
            Task::Item { table, by, game, item, .. } => {
                let mut after = (*game).clone();
                let (sim, outcome) = after.use_item(&item, false).unwrap();
                h.room.used_item(table, by, item, *game, after, outcome, sim.duration, h.now).unwrap();
            }
        }
    }
}

#[test]
fn a_bot_should_walk_up_and_play_its_turn() {
    for (table, rules) in [(0, Rules::SnookerSix), (1, Rules::EightBall)] {
        let mut h = Hall::new(false, &[ANN]);
        let setup = Setup { rules, mode: Mode::Singles, sabotage: true };
        h.room.open_table(ANN, table, setup, Some(BotLevel::Easy), h.now).unwrap();
        h.room.flush(h.now);
        assert_eq!((h.room.people.len(), h.room.here()), (1, 1), "a bot isn't one of the people");
        let no = usize::from(table);
        let t = &mut h.room.tables[no];
        t.game = Some(Game::rack(rules, true).broken_by(1));
        let seq = t.seq;
        // Long enough for thinking, walking around the table and aiming.
        let ticks = (0..200)
            .find(|_| {
                h.now += TICK;
                h.room.tick(h.now);
                work(&mut h);
                h.room.tables[no].seq != seq
            })
            .expect("it never shoots");
        assert!(ticks > 25, "nobody could follow that: {ticks}");
        assert_eq!(h.room.tables[no].game.as_ref().unwrap().shot_number, 1);
    }
}

#[test]
fn newcomers_should_hear_about_the_bots() {
    let mut h = Hall::new(false, &[ANN]);
    h.room.open_table(ANN, 1, setup(Mode::Doubles), Some(BotLevel::Hard), h.now).unwrap();
    h.room.flush(h.now);
    let msgs = h.room.welcome(0, h.now);
    let ServerMsg::RoomState { people, .. } = &msgs[0] else { panic!() };
    assert_eq!(people.iter().filter(|p| p.bot == Some(BotLevel::Hard)).count(), 3);
    assert!(msgs.iter().any(|m| matches!(m, ServerMsg::Moves { m } if m.len() == 3)));
    h.room.my_table(ANN).unwrap().leave(ANN, h.now);
    h.room.flush(h.now);
    let ServerMsg::RoomState { people, .. } = h.room.state_for(0) else { panic!() };
    assert_eq!(people.len(), 1);
}

#[test]
fn a_plan_should_be_dropped_when_somebody_takes_the_bots_place() {
    let mut h = Hall::new(false, &[ANN, BEN]);
    h.room.open_table(ANN, 1, setup(Mode::Doubles), Some(BotLevel::Easy), h.now).unwrap();
    h.room.flush(h.now);
    h.room.tables[1].game = Some(Game::rack(Rules::EightBall, false).broken_by(1));
    while h.room.tasks.is_empty() {
        h.now += TICK;
        h.room.tick(h.now);
    }
    let up = h.room.tables[1].up()[1];
    h.room.sit(BEN, 1, Some(1), h.now).unwrap();
    h.room.flush(h.now);
    assert!(h.room.tables[1].up()[1] == Some(BEN) && up != Some(BEN));
    let before = h.room.tables[1].game.clone().unwrap();
    work(&mut h);
    let seq = h.room.tables[1].seq;
    for _ in 0..100 {
        h.now += TICK;
        h.room.tick(h.now);
        work(&mut h);
    }
    let t = &h.room.tables[1];
    assert_eq!((t.seq, t.game.as_ref().unwrap().balls[0].pos), (seq, before.balls[0].pos), "the shot is Ben's now");
}
