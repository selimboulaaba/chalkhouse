use super::*;

const ANN: Uuid = Uuid::from_u128(1);
const BEN: Uuid = Uuid::from_u128(2);
const CAT: Uuid = Uuid::from_u128(3);
const DAN: Uuid = Uuid::from_u128(4);
const EVE: Uuid = Uuid::from_u128(5);

fn setup(mode: Mode) -> Setup {
    Setup { rules: Rules::EightBall, mode, sabotage: true }
}

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn shot() -> Shot {
    Shot { angle: 0.0, power: 0.8, spin_x: 0.0, spin_y: 0.0 }
}

/// A soft tap that hits nothing: a foul, so the turn changes.
fn miss() -> Shot {
    Shot { angle: std::f64::consts::PI, power: 0.02, spin_x: 0.0, spin_y: 0.0 }
}

/// Ann and Ben in a rack that Ann breaks.
fn singles(now: Instant) -> Table {
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Singles), now).unwrap();
    t.sit(BEN, None, now).unwrap();
    begin(&mut t)
}

/// Ann and Cat against Ben and Dan, Ann breaks.
fn doubles(now: Instant) -> Table {
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    for u in [BEN, CAT, DAN] {
        t.sit(u, None, now).unwrap();
    }
    begin(&mut t)
}

fn begin(t: &mut Table) -> Table {
    assert_eq!(t.stage, Stage::Playing);
    t.game = Some(Game::rack(t.setup.rules, t.setup.sabotage).broken_by(0));
    t.out.clear();
    std::mem::replace(t, Table::new(1))
}

fn past_break(t: &mut Table) {
    t.game.as_mut().unwrap().phase = Phase::Play;
}

fn take_shot(t: &mut Table, user: Uuid, shot: Shot, now: Instant) -> Result<(), RoomError> {
    let rolling = t.strike(user, shot, now)?;
    run(t, rolling, now);
    Ok(())
}

fn run(t: &mut Table, rolling: Rolling, now: Instant) {
    let mut game = rolling.before.clone();
    let (sim, _) = game.apply_shot_knocked(&rolling.shot, &rolling.knocks, false).unwrap();
    t.apply(rolling, game, sim.duration, now);
}

/// The rack is won by `side`, with the balls at rest.
fn win(t: &mut Table, side: u8, now: Instant) {
    let g = t.game.as_mut().unwrap();
    g.phase = Phase::Over;
    g.winner = Some(side);
    t.busy_until = None;
    t.tick(|_| true, now);
    assert_eq!(t.stage, Stage::Between);
}

fn saves(t: &Table) -> Vec<&Save> {
    t.out.iter().filter_map(|o| if let Out::Save(s) = o { Some(s) } else { None }).collect()
}

#[test]
fn each_table_should_only_take_its_own_games() {
    let now = Instant::now();
    let snooker = Setup { rules: Rules::SnookerSix, ..setup(Mode::Alone) };
    assert_eq!(Table::new(0).open(ANN, setup(Mode::Alone), now), Err(RoomError::WrongGame));
    assert_eq!(Table::new(2).open(ANN, snooker, now), Err(RoomError::WrongGame));
    assert!(Table::new(0).open(ANN, snooker, now).is_ok());
}

#[test]
fn practice_should_start_at_once_and_leave_every_shot_to_the_player() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Alone), now).unwrap();
    assert_eq!((t.stage, t.game.as_ref().map(|g| (g.turn, g.sabotage))), (Stage::Playing, Some((0, false))));
    take_shot(&mut t, ANN, miss(), now).unwrap();
    assert!(t.check_turn(ANN, now + secs(30)).is_ok());
    assert!(saves(&t).is_empty(), "practice isn't a match");
    assert_eq!(t.open(BEN, setup(Mode::Alone), now), Err(RoomError::Taken));
}

#[test]
fn joining_somebody_alone_should_need_their_yes_and_start_a_new_rack() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Alone), now).unwrap();
    assert_eq!(t.sit(BEN, None, now), Err(RoomError::NotNow));
    t.ask(BEN).unwrap();
    t.ask(CAT).unwrap();
    assert_eq!(t.answer(CAT, CAT, true, now), Err(RoomError::NotSeated), "only the player decides");
    t.answer(ANN, BEN, false, now).unwrap();
    assert_eq!((t.side_of(BEN), t.asks.clone()), (None, vec![CAT]));
    t.answer(ANN, CAT, true, now).unwrap();
    assert_eq!((t.stage, t.setup.mode, t.side_of(CAT)), (Stage::Playing, Mode::Singles, Some(1)));
    assert!(t.game.as_ref().is_some_and(|g| g.shot_number == 0) && t.asks.is_empty());
}

#[test]
fn singles_should_start_with_the_second_player() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Singles), now).unwrap();
    assert_eq!(t.stage, Stage::Waiting);
    t.sit(BEN, None, now).unwrap();
    assert_eq!((t.stage, t.side_of(ANN), t.side_of(BEN)), (Stage::Playing, Some(0), Some(1)));
    assert!(matches!(saves(&t)[..], [Save::Begin { table: 1, .. }]));
    assert_eq!(t.sit(CAT, None, now), Err(RoomError::NotNow));
}

#[test]
fn doubles_should_start_full_or_when_three_agree() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.sit(BEN, None, now).unwrap();
    t.sit(CAT, Some(0), now).unwrap();
    assert_eq!((t.side_of(BEN), t.side_of(CAT), t.stage), (Some(1), Some(0), Stage::Waiting));
    assert_eq!(t.sit(DAN, Some(0), now), Err(RoomError::NoPlace));
    t.ready(ANN, now).unwrap();
    t.ready(BEN, now).unwrap();
    assert_eq!(t.stage, Stage::Waiting);
    t.ready(CAT, now).unwrap();
    assert_eq!(t.stage, Stage::Playing);
    assert_eq!(doubles(now).users().len(), 4);
}

#[test]
fn two_on_one_side_should_not_start() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.sit(BEN, Some(0), now).unwrap();
    t.ready(ANN, now).unwrap();
    t.ready(BEN, now).unwrap();
    assert_eq!(t.stage, Stage::Waiting);
    t.sit(BEN, Some(1), now).unwrap();
    assert_eq!((t.side_of(BEN), t.stage), (Some(1), Stage::Playing), "changing sides keeps them ready");
}

#[test]
fn only_the_shooter_should_play_and_only_when_the_balls_lie_still() {
    let now = Instant::now();
    let mut t = singles(now);
    assert_eq!(t.check_turn(BEN, now).err(), Some(RoomError::NotYourTurn));
    assert_eq!(t.check_turn(EVE, now).err(), Some(RoomError::NotSeated));
    take_shot(&mut t, ANN, shot(), now).unwrap();
    let next = t.up()[usize::from(t.game.as_ref().unwrap().turn)].unwrap();
    assert_eq!(t.check_turn(next, now).err(), Some(RoomError::ShotInProgress));
    assert_eq!(t.check_item(BEN, Item::Tv, now).err(), Some(RoomError::ShotInProgress));
}

#[test]
fn items_should_be_for_players_in_a_sabotage_rack() {
    let now = Instant::now();
    let mut t = singles(now);
    assert_eq!(t.check_item(BEN, Item::Tv, now).map(|(s, _)| s), Ok(1));
    assert_eq!(t.check_item(EVE, Item::Tv, now).err(), Some(RoomError::NotSeated));
    t.game.as_mut().unwrap().sabotage = false;
    assert_eq!(t.check_item(BEN, Item::Tv, now).err(), Some(RoomError::Rule(RuleError::SabotageOff)));
}

#[test]
fn partners_should_alternate_by_visit() {
    let now = Instant::now();
    let mut t = doubles(now);
    let order: Vec<Uuid> = (0..6)
        .map(|i| {
            let now = now + secs(i * 30);
            let user = t.up()[usize::from(t.game.as_ref().unwrap().turn)].unwrap();
            take_shot(&mut t, user, miss(), now).unwrap();
            user
        })
        .collect();
    assert_eq!(order, [ANN, BEN, CAT, DAN, ANN, BEN]);
}

#[test]
fn a_partner_should_stand_in_for_whoever_is_gone() {
    let now = Instant::now();
    let mut t = doubles(now);
    t.set_gone(ANN, true);
    assert!(t.check_turn(CAT, now).is_ok());
    take_shot(&mut t, CAT, miss(), now).unwrap();
    take_shot(&mut t, BEN, miss(), now + secs(30)).unwrap();
    assert!(t.check_turn(CAT, now + secs(60)).is_ok(), "still gone");
    t.set_gone(ANN, false);
    assert!(t.check_turn(ANN, now + secs(60)).is_ok());
}

#[test]
fn a_knock_should_work_out_the_turn_again() {
    let now = Instant::now();
    let mut t = doubles(now);
    past_break(&mut t);
    take_shot(&mut t, ANN, Shot { power: 0.6, ..miss() }, now).unwrap();
    let after = (t.up(), t.seq);
    let knock = Knock { step: 1, ball: 5, dv: pool_core::V2::new(0.1, 0.0) };
    let again = t.with_knock(BEN, t.seq, knock, now).expect("still rolling");
    run(&mut t, again, now);
    assert_eq!((t.up(), t.seq), after, "the partner moves up once, not twice");
    assert!(t.with_knock(EVE, t.seq, knock, now).is_none(), "spectators can't");
    assert!(t.with_knock(BEN, t.seq - 1, knock, now).is_none(), "older shot");
    assert!(t.with_knock(BEN, t.seq, knock, now + secs(40)).is_none(), "balls at rest");
}

#[test]
fn a_rack_should_be_closed_once_the_balls_stop_and_pay_everybody() {
    let now = Instant::now();
    let mut t = doubles(now);
    past_break(&mut t);
    t.potted = vec![(ANN, 5), (CAT, 2)];
    {
        let g = t.game.as_mut().unwrap();
        (g.phase, g.winner, g.shot_number, g.potted) = (Phase::Over, Some(0), 20, [7, 0]);
    }
    t.busy_until = Some(now + secs(5));
    t.tick(|_| true, now);
    assert_eq!(t.stage, Stage::Playing);
    t.tick(|_| true, now + secs(5));
    let Some(Save::Finish { side: 0, winner: Some(ANN), pay, .. }) = saves(&t).into_iter().next_back() else { panic!("not saved") };
    let chips = |u: Uuid| pay.iter().find(|p| p.user == u).map(|p| p.rewards.chips);
    assert_eq!(pay.len(), 4);
    assert_eq!(chips(ANN).unwrap() - chips(CAT).unwrap(), 15, "three balls more");
    assert!(chips(BEN).unwrap() < chips(CAT).unwrap());
}

#[test]
fn players_should_replay_or_leave_after_a_rack() {
    let now = Instant::now();
    let mut t = singles(now);
    win(&mut t, 1, now);
    t.ready(ANN, now).unwrap();
    assert_eq!(t.stage, Stage::Between);
    t.ready(BEN, now).unwrap();
    assert_eq!((t.stage, t.game.as_ref().map(|g| g.turn)), (Stage::Playing, Some(1)), "the other side breaks");

    win(&mut t, 1, now);
    t.leave(BEN, now);
    t.ready(ANN, now).unwrap();
    assert_eq!(t.stage, Stage::Between);
    t.sit(CAT, None, now).unwrap();
    assert_eq!((t.stage, t.side_of(CAT)), (Stage::Playing, Some(1)));
}

#[test]
fn places_should_go_to_the_line_when_nobody_answers_in_time() {
    let now = Instant::now();
    let mut t = singles(now);
    t.line_up(CAT, true, now).unwrap();
    win(&mut t, 0, now);
    t.ready(ANN, now).unwrap();
    t.tick(|_| true, now + secs(24));
    assert_eq!((t.stage, t.side_of(BEN)), (Stage::Between, Some(1)));
    t.tick(|_| true, now + secs(25));
    assert_eq!((t.stage, t.side_of(BEN), t.side_of(CAT)), (Stage::Playing, None, Some(1)));

    win(&mut t, 0, now);
    t.tick(|_| true, now + secs(60));
    assert_eq!((t.stage, t.users().len()), (Stage::Free, 0));
}

#[test]
fn another_game_should_need_everyone_to_agree() {
    let now = Instant::now();
    let mut t = singles(now);
    win(&mut t, 0, now);
    let nine = Setup { rules: Rules::NineBall, mode: Mode::Singles, sabotage: false };
    t.ready(BEN, now).unwrap();
    t.change(ANN, nine, now).unwrap();
    assert_eq!(t.stage, Stage::Between);
    t.ready(BEN, now).unwrap();
    assert!(t.game.as_ref().is_some_and(|g| g.rules == Rules::NineBall && !g.sabotage));
    win(&mut t, 0, now);
    assert_eq!(t.change(ANN, setup(Mode::Alone), now), Err(RoomError::TooMany));
}

#[test]
fn fewer_places_should_move_a_partner_to_the_other_side() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.sit(CAT, Some(0), now).unwrap();
    t.change(ANN, setup(Mode::Singles), now).unwrap();
    assert_eq!((t.side_of(ANN), t.side_of(CAT)), (Some(0), Some(1)));
}

#[test]
fn leaving_should_lose_a_rack_only_after_the_break() {
    let now = Instant::now();
    let mut t = singles(now);
    t.leave(ANN, now);
    assert_eq!((t.stage, t.users()), (Stage::Waiting, vec![BEN]));
    assert!(matches!(saves(&t)[..], [Save::Drop { .. }]));

    let mut t = singles(now);
    past_break(&mut t);
    t.leave(ANN, now);
    assert_eq!((t.stage, t.game.as_ref().and_then(|g| g.winner)), (Stage::Between, Some(1)));
    let pay = saves(&t).into_iter().find_map(|s| if let Save::Finish { pay, .. } = s { Some(pay.len()) } else { None });
    assert_eq!(pay, Some(1), "only whoever stayed");
}

#[test]
fn leaving_should_wait_for_rolling_balls() {
    let now = Instant::now();
    let mut t = singles(now);
    past_break(&mut t);
    t.busy_until = Some(now + secs(3));
    t.leave(BEN, now);
    assert_eq!(t.stage, Stage::Playing);
    t.tick(|_| true, now + secs(3));
    assert_eq!(t.stage, Stage::Between);
}

#[test]
fn a_rack_should_go_on_while_one_partner_stays() {
    let now = Instant::now();
    let mut t = doubles(now);
    past_break(&mut t);
    t.leave(ANN, now);
    t.tick(|_| true, now);
    assert_eq!(t.stage, Stage::Playing);
    assert!(t.check_turn(CAT, now).is_ok());
    t.leave(CAT, now);
    assert_eq!(t.stage, Stage::Between);
}

#[test]
fn nobody_should_win_while_everyone_is_gone() {
    let now = Instant::now();
    let mut t = singles(now);
    past_break(&mut t);
    t.set_gone(ANN, true);
    t.set_gone(BEN, true);
    t.leave(ANN, now);
    assert_eq!(t.stage, Stage::Playing);
    t.leave(BEN, now);
    assert_eq!(t.stage, Stage::Free);
}

#[test]
fn the_shot_clock_should_pass_the_turn_and_then_take_the_place() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.timed = true;
    t.open(ANN, setup(Mode::Singles), now).unwrap();
    t.sit(BEN, None, now).unwrap();
    past_break(&mut t);
    t.game.as_mut().unwrap().turn = 0;
    t.tick(|_| true, now + secs(59));
    assert_eq!(t.game.as_ref().unwrap().turn, 0);
    t.tick(|_| true, now + secs(60));
    assert_eq!((t.game.as_ref().unwrap().turn, t.stage), (1, Stage::Playing));
    take_shot(&mut t, BEN, miss(), now + secs(70)).unwrap();
    t.tick(|_| true, now + secs(160));
    assert_eq!((t.side_of(ANN), t.stage), (None, Stage::Between), "late twice in a row");
}

#[test]
fn private_rooms_should_have_no_clock() {
    let now = Instant::now();
    let mut t = singles(now);
    assert!(t.view(false, now).clock.is_none());
    t.tick(|_| false, now + secs(3600));
    assert_eq!((t.stage, t.game.as_ref().unwrap().turn), (Stage::Playing, 0));
}

#[test]
fn a_table_should_be_freed_when_its_only_player_walks_off() {
    let now = Instant::now();
    let mut t = Table::new(2);
    t.timed = true;
    t.open(ANN, setup(Mode::Alone), now).unwrap();
    t.tick(|_| false, now);
    t.tick(|_| true, now + secs(40));
    t.tick(|_| false, now + secs(50));
    t.tick(|_| false, now + secs(109));
    assert_eq!(t.stage, Stage::Playing);
    t.tick(|_| false, now + secs(110));
    assert_eq!(t.stage, Stage::Free);
}

#[test]
fn view_should_show_a_rolling_shot_to_newcomers_only() {
    let now = Instant::now();
    let mut t = singles(now);
    take_shot(&mut t, ANN, shot(), now).unwrap();
    let later = now + secs(1);
    assert!(t.view(false, later).rolling.is_none());
    assert!(t.view(true, later).rolling.is_some_and(|r| (r.at - 1.0).abs() < 1e-6));
    assert!(t.view(true, now + secs(30)).rolling.is_none());
}

#[test]
fn sanitize_shot_should_reject_junk_and_clamp() {
    let bad = [Shot { angle: f64::NAN, ..shot() }, Shot { power: f64::INFINITY, ..shot() }, Shot { spin_y: f64::NEG_INFINITY, ..shot() }];
    assert!(bad.iter().all(|s| sanitize_shot(s) == Err(RoomError::BadShot)));
    let s = sanitize_shot(&Shot { angle: 1.0, power: 7.0, spin_x: -3.0, spin_y: 2.0 }).unwrap();
    assert_eq!((s.power, s.spin_x, s.spin_y), (1.0, -1.0, 1.0));
}

#[test]
fn blocks_should_cover_what_the_others_have_to_see() {
    assert_eq!(
        (animation_block(100.0), animation_block(2.0), animation_block(f64::NAN)),
        (Duration::from_millis(19_500), Duration::from_millis(1_500), Duration::ZERO)
    );
    assert_eq!(
        (item_block(Item::Tv, 2.0), item_block(Item::Smoke, 0.0), item_block(Item::Airhorn, 0.0)),
        (Duration::from_millis(2_550), Duration::from_millis(550), Duration::from_millis(400))
    );
}

// ---- Bots ---------------------------------------------------------------------

/// Ann against a bot, Ann breaks.
fn with_bot(level: BotLevel, now: Instant) -> Table {
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Singles), now).unwrap();
    t.fill(ANN, level, now);
    assert!(saves(&t).is_empty(), "a rack with a bot isn't a match");
    begin(&mut t)
}

fn bots(t: &Table) -> usize {
    t.bots().count()
}

#[test]
fn bots_should_fill_a_table_and_start_it() {
    let now = Instant::now();
    let t = with_bot(BotLevel::Easy, now);
    assert_eq!((t.side_of(ANN), t.side_of(bot_id(1, 0))), (Some(0), Some(1)));
    let mut t = Table::new(2);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.fill(ANN, BotLevel::Hard, now);
    assert_eq!((t.stage, t.users().len(), bots(&t)), (Stage::Playing, 4, 3));
}

#[test]
fn a_bot_should_take_one_place_of_a_waiting_table() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.sit(BEN, Some(1), now).unwrap();
    assert_eq!(t.add_bot(CAT, 0, BotLevel::Easy, now), Err(RoomError::NotSeated));
    t.add_bot(ANN, 0, BotLevel::Easy, now).unwrap();
    assert_eq!(t.add_bot(ANN, 0, BotLevel::Easy, now), Err(RoomError::NoPlace));
    assert_eq!(t.stage, Stage::Waiting);
    t.remove_bot(ANN, bot_id(1, 0), now).unwrap();
    assert_eq!(t.remove_bot(ANN, BEN, now), Err(RoomError::NotSeated), "people aren't bots");
    t.add_bot(BEN, 0, BotLevel::Easy, now).unwrap();
    t.add_bot(BEN, 1, BotLevel::Hard, now).unwrap();
    assert_eq!((t.stage, bots(&t)), (Stage::Playing, 2));
}

#[test]
fn a_bot_should_make_room_for_whoever_waits_in_line() {
    let now = Instant::now();
    let mut t = with_bot(BotLevel::Easy, now);
    t.line_up(BEN, true, now).unwrap();
    win(&mut t, 0, now);
    assert_eq!((bots(&t), t.side_of(BEN)), (0, Some(1)));
    t.out.clear();
    t.ready(ANN, now).unwrap();
    assert!(matches!(saves(&t)[..], [Save::Begin { .. }]), "without a bot it is a match again");
}

#[test]
fn a_rack_with_a_bot_should_pay_only_people_and_by_its_level() {
    let now = Instant::now();
    for (level, chips) in [(BotLevel::Easy, 8), (BotLevel::Hard, 21)] {
        let mut t = with_bot(level, now);
        t.setup.sabotage = false;
        t.game.as_mut().unwrap().sabotage = false;
        win(&mut t, 0, now);
        let [Save::PayBotRack { pay }] = &saves(&t)[..] else { panic!("{:?}", saves(&t)) };
        // A short rack pays a quarter.
        assert_eq!(pay.iter().map(|p| (p.user, p.rewards.chips)).collect::<Vec<_>>(), [(ANN, chips)]);
        t.ready(ANN, now).unwrap();
        assert_eq!(t.stage, Stage::Playing, "the bot is always ready");
    }
}

#[test]
fn bots_should_not_keep_a_table_to_themselves() {
    let now = Instant::now();
    let mut t = with_bot(BotLevel::Easy, now);
    past_break(&mut t);
    t.leave(ANN, now);
    assert_eq!((t.stage, bots(&t)), (Stage::Free, 0));
    let mut t = with_bot(BotLevel::Easy, now);
    win(&mut t, 1, now);
    t.tick(|_| true, now + BETWEEN);
    assert_eq!((t.stage, bots(&t)), (Stage::Free, 0), "she didn't want another one");
}

#[test]
fn a_bot_should_play_on_when_its_partner_leaves() {
    let now = Instant::now();
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.sit(BEN, Some(1), now).unwrap();
    t.fill(ANN, BotLevel::Easy, now);
    t.ready(BEN, now).unwrap();
    let mut t = begin(&mut t);
    past_break(&mut t);
    t.leave(ANN, now);
    assert_eq!((t.stage, t.game.as_ref().unwrap().winner), (Stage::Playing, None));
}

#[test]
fn changing_the_game_should_send_the_bots_away() {
    let now = Instant::now();
    let mut t = with_bot(BotLevel::Easy, now);
    win(&mut t, 0, now);
    t.change(ANN, setup(Mode::Singles), now).unwrap();
    assert_eq!((t.stage == Stage::Playing, bots(&t)), (false, 0));
    t.fill(ANN, BotLevel::Hard, now);
    assert_eq!((t.stage, t.bots().next()), (Stage::Playing, Some((bot_id(1, 0), BotLevel::Hard))));
}

/// Ann and three bots, Ann breaks: she and bot 1 or 2 against the others.
fn doubles_with_bots(now: Instant) -> Table {
    let mut t = Table::new(1);
    t.open(ANN, setup(Mode::Doubles), now).unwrap();
    t.fill(ANN, BotLevel::Easy, now);
    begin(&mut t)
}

#[test]
fn people_should_take_over_from_bots_during_a_doubles_rack() {
    let now = Instant::now();
    let mut t = doubles_with_bots(now);
    past_break(&mut t);
    let seq = t.seq;
    t.line_up(BEN, true, now).unwrap();
    t.sit(BEN, Some(0), now).unwrap();
    assert_eq!((t.stage, t.side_of(BEN), bots(&t), t.seq), (Stage::Playing, Some(0), 2, seq), "the rack goes on");
    assert!(t.queue.is_empty());
    assert_eq!(t.sit(CAT, Some(0), now), Err(RoomError::NoPlace), "only people on that side");
    assert_eq!(t.sit(BEN, Some(1), now), Err(RoomError::NotNow), "no changing sides during a rack");
    t.sit(CAT, None, now).unwrap();
    t.sit(DAN, None, now).unwrap();
    assert_eq!((t.side_of(CAT), t.side_of(DAN), bots(&t)), (Some(1), Some(1), 0));
    assert_eq!(t.sit(EVE, None, now), Err(RoomError::NoPlace));
}

#[test]
fn whoever_takes_over_should_play_the_turn_of_the_bot_with_a_fresh_clock() {
    let now = Instant::now();
    let mut t = doubles_with_bots(now);
    past_break(&mut t);
    t.set_timed(true, now);
    t.game.as_mut().unwrap().turn = 1;
    let bot = t.up()[1].unwrap();
    assert!(t.check_turn(bot, now).is_ok());
    let later = now + secs(50);
    t.sit(BEN, Some(1), later).unwrap();
    assert!(t.check_turn(BEN, later).is_ok());
    assert!(t.check_turn(bot, later).is_err());
    assert_eq!(t.clock_left(later), Some(60.0));
    t.sit(CAT, Some(1), later + secs(5)).unwrap();
    assert_eq!(t.clock_left(later + secs(5)), Some(55.0), "a partner doesn't add time");
}

#[test]
fn a_rack_that_began_with_bots_should_still_pay_like_one() {
    let now = Instant::now();
    let mut t = doubles_with_bots(now);
    for u in [BEN, CAT, DAN] {
        t.sit(u, None, now).unwrap();
    }
    win(&mut t, 0, now);
    let [Save::PayBotRack { pay }] = &saves(&t)[..] else { panic!("{:?}", saves(&t)) };
    assert_eq!(pay.len(), 4);
    let full = rewards(t.game.as_ref().unwrap(), 0, 100).chips;
    assert!(pay.iter().all(|p| p.rewards.chips < full));
    t.out.clear();
    for u in [ANN, BEN, CAT, DAN] {
        t.ready(u, now).unwrap();
    }
    assert!(matches!(saves(&t)[..], [Save::Begin { .. }]), "the next one is a match");
}

#[test]
fn a_rack_that_is_won_or_singles_should_not_let_anybody_take_over() {
    let now = Instant::now();
    let mut t = with_bot(BotLevel::Easy, now);
    assert_eq!(t.sit(BEN, None, now), Err(RoomError::NotNow));
    let mut t = doubles_with_bots(now);
    t.game.as_mut().unwrap().phase = Phase::Over;
    t.busy_until = Some(now + secs(5));
    assert_eq!(t.sit(BEN, None, now), Err(RoomError::NotPlaying));
}
