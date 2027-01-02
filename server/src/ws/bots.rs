//! The house bots of a room: they walk around their table, line up and shoot, and now and then spoil
//! somebody else's shot. Pure, like the tables. What takes real computing comes out as a `Task`.

use std::time::{Duration, Instant};

use pool_core::bot::{BotLevel, BotMove};
use pool_core::consts::CUE;
use pool_core::{Game, Item, Phase, Rules, Shot, V2};
use rand::Rng;
use uuid::Uuid;

use super::protocol::{Move, PersonView};
use super::room::{cm, TABLE_Z, TICK};
use super::table::{bot_id, Rolling, Stage, Table, MAX_BOTS, TABLES};
use crate::db::{Avatar, User};

/// Slots from here on are bots: people have the 16 before it. A multiple of `MAX_BOTS`.
const FIRST_SLOT: u8 = 18;
/// Same as `SPEED` in web/src/game/core/botWalk.ts (m/s).
const SPEED: f64 = 1.7;
/// Wood around the cushions, and a body next to it. Same as `BLOCK_X` in web/src/game/core/tables.ts.
const POOL_RAIL: f64 = 0.135;
const SNOOKER_RAIL: f64 = 0.14;
const BODY: f64 = 0.295;
/// They walk around the corners with this much room.
const CORNER: f64 = 0.05;
/// Where they wait for their turn: this far out from a corner.
const REST: f64 = 0.35;
/// Before they move, before they shoot, and with sabotage on, which leaves time to pull something.
/// Browsers start a shot a moment after we do, so there is a little extra.
const THINK: Duration = Duration::from_millis(1400);
const THINK_SABOTAGE: Duration = Duration::from_millis(2600);
const AIM: Duration = Duration::from_millis(1100);
const AIM_SABOTAGE: Duration = Duration::from_millis(1500);
/// How long after a shot they may use an item (s).
const MISCHIEF: std::ops::Range<f64> = 2.5..6.5;
/// They hold what they are going to throw for this long first.
const SHOW: Duration = Duration::from_secs(1);
/// An answer that takes longer than this got lost: start over.
const PLAN_TIMEOUT: Duration = Duration::from_secs(20);
const SHOT_TIMEOUT: Duration = Duration::from_secs(3);

/// Something that takes a while. `seq`: the table as it was; the answer is worth nothing once it changed.
#[derive(Debug)]
pub enum Task {
    Plan { table: u8, seq: u64, game: Box<Game>, level: BotLevel, seed: u64 },
    Shoot { table: u8, seq: u64, rolling: Box<Rolling> },
    Item { table: u8, seq: u64, by: Uuid, game: Box<Game>, item: pool_core::ItemUse },
}

#[derive(Debug)]
struct Body {
    id: Uuid,
    slot: u8,
    table: usize,
    level: BotLevel,
    at: V2,
    yaw: f64,
    aim: bool,
    item: Option<Item>,
    cue: Option<[f64; 4]>,
    moved: bool,
}

#[derive(Debug, Default)]
enum Step {
    #[default]
    Idle,
    Think { until: Instant },
    /// Waiting for the answer to a `Task`.
    Busy { until: Instant },
    Walk { shot: Shot, to: V2, yaw: f64 },
    Aim { shot: Shot, from: f64, began: Instant },
}

/// What the bots of one table are up to.
#[derive(Debug, Default)]
struct Mind {
    seq: u64,
    step: Step,
    /// When one of them uses an item, if the shot hasn't been played by then. None: not (again) this shot.
    mischief: Option<Instant>,
    /// Chosen and in their hand.
    thrown: Option<(Instant, pool_core::ItemUse, Uuid)>,
    /// The shot number the mischief is for.
    shot: Option<u32>,
}

#[derive(Debug, Default)]
pub struct Bots {
    bodies: Vec<Body>,
    minds: [Mind; TABLES],
}

/// Half of what nobody can walk into, measured from the middle of the table.
fn block(table: usize, rules: Rules) -> V2 {
    let t = rules.table();
    let out = t.cushion_width + if table == 0 { SNOOKER_RAIL } else { POOL_RAIL } + BODY;
    V2::new(t.hx + out, t.hz + out)
}

/// Where somebody stands for this shot, just outside the table. Same as `standPoint` in geometry.ts.
fn stand(cue: V2, angle: f64, block: V2) -> V2 {
    let back = V2::new(-angle.cos(), -angle.sin());
    let mut t = 0.5;
    let inside = |p: V2| p.x.abs() < block.x - 0.02 && p.z.abs() < block.z - 0.02;
    while t < 6.0 && inside(cue + back * t) {
        t += 0.02;
    }
    cue + back * t
}

/// Does the straight line from `a` to `b` cross the table?
fn crosses(a: V2, b: V2, block: V2) -> bool {
    let (mut from, mut to) = (0.0_f64, 1.0_f64);
    for (p, d, h) in [(a.x, b.x - a.x, block.x - 0.06), (a.z, b.z - a.z, block.z - 0.06)] {
        if d.abs() < 1e-9 {
            if p.abs() >= h {
                return false;
            }
            continue;
        }
        let (t1, t2) = ((-h - p) / d, (h - p) / d);
        from = from.max(t1.min(t2));
        to = to.min(t1.max(t2));
    }
    from < to
}

/// The next point on the shortest way around the table.
fn next_stop(a: V2, b: V2, block: V2) -> V2 {
    if !crosses(a, b, block) {
        return b;
    }
    let (x, z) = (block.x + CORNER, block.z + CORNER);
    let corners = [V2::new(x, z), V2::new(x, -z), V2::new(-x, -z), V2::new(-x, z)];
    let mut best = (f64::INFINITY, b);
    for c in corners.into_iter().filter(|c| !crosses(a, *c, block)) {
        let first = (c - a).len();
        // Standing on a corner already: that isn't a step.
        if first < 1e-6 {
            continue;
        }
        let rest = if crosses(c, b, block) {
            corners.iter().filter(|d| !crosses(c, **d, block) && !crosses(**d, b, block)).map(|d| (*d - c).len() + (b - *d).len()).fold(f64::INFINITY, f64::min)
        } else {
            (b - c).len()
        };
        if first + rest < best.0 {
            best = (first + rest, c);
        }
    }
    best.1
}

fn facing(d: V2) -> f64 {
    d.x.atan2(d.z)
}

fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

impl Body {
    /// Where it waits: out of everybody's way at a corner.
    fn rest(&self, block: V2) -> V2 {
        let (x, z) = (block.x + REST, block.z + REST);
        match self.slot % MAX_BOTS {
            0 => V2::new(x, z),
            1 => V2::new(x, -z),
            _ => V2::new(-x, z),
        }
    }

    /// One tick's walk towards `to`. True once it's there.
    fn walk(&mut self, to: V2, yaw: f64, block: V2) -> bool {
        let mut left = SPEED * TICK.as_secs_f64();
        let start = self.at;
        while left > 0.0 && (to - self.at).len() > 1e-6 {
            let stop = next_stop(self.at, to, block);
            let d = (stop - self.at).len();
            self.at = if d <= left { stop } else { self.at + (stop - self.at) * (left / d) };
            left -= d;
        }
        let arrived = (to - self.at).len() <= 1e-6;
        self.face(if arrived { yaw } else { facing(self.at - start) });
        self.moved |= self.at != start;
        arrived && self.at == start
    }

    fn face(&mut self, yaw: f64) {
        if self.yaw != yaw {
            self.yaw = yaw;
            self.moved = true;
        }
    }

    fn hold(&mut self, cue: Option<[f64; 4]>) {
        if self.cue != cue {
            self.cue = cue;
            self.aim = cue.is_some();
            self.moved = true;
        }
    }

    fn take(&mut self, item: Option<Item>) {
        self.moved |= self.item != item;
        self.item = item;
    }

    fn pose(&self) -> Move {
        let c = self.cue.map(|[a, p, x, y]| [(a * 1e4).round() / 1e4, cm(p), cm(x), cm(y)]);
        let anim = if self.aim { "aim" } else { "idle" };
        Move { s: self.slot, x: cm(self.at.x), z: cm(TABLE_Z[self.table] + self.at.z), y: cm(self.yaw), a: anim.into(), i: self.item, c }
    }

    fn view(&self) -> PersonView {
        let n = self.slot % MAX_BOTS;
        let name = if n == 0 { "House bot".into() } else { format!("House bot {}", n + 1) };
        let hat = ["cap", "beanie", "fedora"][usize::from(n)];
        let avatar = Avatar { color: "#8A8F98".into(), hat: hat.into(), hat_color: "#8A8F98".into(), cue: "ebony".into(), ..Avatar::default() };
        PersonView { slot: self.slot, user: User { id: self.id, username: Some(name), avatar }, connected: true, bot: Some(self.level) }
    }
}

impl Bots {
    /// Brings in the bots that got a place, and sends off those that lost theirs. True if any did.
    pub fn sync(&mut self, tables: &[Table; TABLES]) -> bool {
        let before = self.bodies.len();
        self.bodies.retain(|b| tables[b.table].bots().any(|(id, level)| id == b.id && level == b.level));
        let mut changed = self.bodies.len() != before;
        // What they were about to throw goes with them.
        for mind in &mut self.minds {
            if mind.thrown.is_some_and(|(_, _, id)| self.bodies.iter().all(|b| b.id != id)) {
                mind.thrown = None;
            }
        }
        for (table, t) in tables.iter().enumerate() {
            for (id, level) in t.bots() {
                if self.bodies.iter().any(|b| b.id == id) {
                    continue;
                }
                let Some(n) = (0..MAX_BOTS).find(|n| bot_id(t.no, *n) == id) else { continue };
                let slot = FIRST_SLOT + t.no * MAX_BOTS + n;
                let mut body = Body { id, slot, table, level, at: V2::ZERO, yaw: 0.0, aim: false, item: None, cue: None, moved: true };
                let size = block(table, t.setup.rules);
                body.at = body.rest(size);
                body.yaw = facing(V2::ZERO - body.at);
                self.bodies.push(body);
                changed = true;
            }
        }
        changed
    }

    pub fn views(&self) -> impl Iterator<Item = PersonView> + '_ {
        self.bodies.iter().map(Body::view)
    }

    pub fn poses(&self) -> impl Iterator<Item = Move> + '_ {
        self.bodies.iter().map(Body::pose)
    }

    /// Those that changed since the last time.
    pub fn moves(&mut self) -> Vec<Move> {
        self.bodies.iter_mut().filter_map(|b| std::mem::take(&mut b.moved).then(|| b.pose())).collect()
    }

    /// Everything the bots do in one tick. Returns what has to be worked out for them.
    pub fn tick(&mut self, tables: &[Table; TABLES], now: Instant) -> Vec<Task> {
        let mut tasks = Vec::new();
        for (i, t) in tables.iter().enumerate() {
            if self.bodies.iter().any(|b| b.table == i) {
                tasks.extend(self.play(i, t, now));
                tasks.extend(self.annoy(i, t, now));
            }
        }
        tasks
    }

    fn play(&mut self, i: usize, t: &Table, now: Instant) -> Option<Task> {
        let Self { bodies, minds } = self;
        let mind = &mut minds[i];
        let size = block(i, t.setup.rules);
        if mind.seq != t.seq {
            mind.seq = t.seq;
            mind.step = Step::Idle;
        }
        let still = t.stage == Stage::Playing && !t.rolls(now) && !t.paying;
        let game = t.game.as_ref().filter(|g| still && g.phase != Phase::Over);
        let up = game.and_then(|g| t.up()[usize::from(g.turn.min(1))]);
        for b in bodies.iter_mut().filter(|b| b.table == i && up != Some(b.id)) {
            b.hold(None);
            // They stay for the end of their shot, then get out of the way.
            if !t.rolls(now) {
                let rest = b.rest(size);
                b.walk(rest, facing(V2::ZERO - rest), size);
            }
        }
        let (Some(game), Some(me)) = (game, bodies.iter_mut().find(|b| b.table == i && up == Some(b.id))) else {
            mind.step = Step::Idle;
            return None;
        };
        let slow = game.sabotage && game.phase == Phase::Play;
        match mind.step {
            Step::Idle => {
                me.hold(None);
                mind.step = Step::Think { until: now + if slow { THINK_SABOTAGE } else { THINK } };
            }
            Step::Think { until } if now >= until => {
                mind.step = Step::Busy { until: now + PLAN_TIMEOUT };
                return Some(Task::Plan { table: t.no, seq: t.seq, game: Box::new(game.clone()), level: me.level, seed: rand::thread_rng().gen() });
            }
            Step::Think { .. } => {}
            Step::Busy { until } if now >= until => mind.step = Step::Idle,
            Step::Busy { .. } => {}
            Step::Walk { shot, to, yaw } => {
                if me.walk(to, yaw, size) {
                    mind.step = Step::Aim { shot, from: shot.angle + rand::thread_rng().gen_range(-0.25..0.25), began: now };
                }
            }
            Step::Aim { shot, from, began } => {
                let time = if slow { AIM_SABOTAGE } else { AIM };
                let k = (now.saturating_duration_since(began).as_secs_f64() / time.as_secs_f64()).min(1.0);
                let ease = 1.0 - (1.0 - k) * (1.0 - k);
                let pull = ((k - 0.6) / 0.4).max(0.0) * shot.power;
                me.hold(Some([wrap(from + wrap(shot.angle - from) * ease), pull, shot.spin_x, shot.spin_y]));
                if k >= 1.0 {
                    mind.step = Step::Busy { until: now + SHOT_TIMEOUT };
                    match t.strike(me.id, shot, now) {
                        Ok(rolling) => return Some(Task::Shoot { table: t.no, seq: t.seq, rolling: Box::new(rolling) }),
                        Err(e) => {
                            tracing::warn!(error = %e, "the bot can't shoot");
                            mind.step = Step::Idle;
                        }
                    }
                }
            }
        }
        None
    }

    /// The plan for table `t` is there, and the cue ball lies where the bot wants it.
    pub fn planned(&mut self, t: &Table, mv: &BotMove) {
        let i = usize::from(t.no);
        let (mind, Some(game)) = (&mut self.minds[i], &t.game) else { return };
        if mind.seq != t.seq || !matches!(mind.step, Step::Busy { .. }) {
            return;
        }
        let shot = Shot { angle: wrap(mv.shot.angle), ..mv.shot };
        let to = stand(game.balls[CUE].pos, shot.angle, block(i, game.rules));
        mind.step = Step::Walk { shot, to, yaw: facing(V2::new(shot.angle.cos(), shot.angle.sin())) };
    }

    /// On a person's turn: one roll of the dice per shot, some seconds in.
    fn annoy(&mut self, i: usize, t: &Table, now: Instant) -> Option<Task> {
        let Self { bodies, minds } = self;
        let mind = &mut minds[i];
        let game = t.game.as_ref().filter(|g| t.stage == Stage::Playing && g.sabotage && g.phase == Phase::Play);
        let by = game.and_then(|g| {
            let side = g.turn.min(1);
            let shooter = t.up()[usize::from(side)]?;
            let person = t.bots().all(|(id, _)| id != shooter);
            bodies.iter().position(|b| b.table == i && person && t.side_of(b.id) == Some(1 - side))
        });
        let (Some(game), Some(by)) = (game, by) else {
            mind.mischief = None;
            mind.shot = None;
            drop_item(bodies, mind);
            return None;
        };
        if mind.shot != Some(game.shot_number) {
            drop_item(bodies, mind);
            mind.shot = Some(game.shot_number);
            mind.mischief = Some(t.busy_until.map_or(now, |b| b.max(now)) + Duration::from_secs_f64(rand::thread_rng().gen_range(MISCHIEF)));
        }
        if t.rolls(now) || t.paying {
            return None;
        }
        if let Some((at, item, id)) = mind.thrown {
            if now < at {
                return None;
            }
            drop_item(bodies, mind);
            return Some(Task::Item { table: t.no, seq: t.seq, by: id, game: Box::new(game.clone()), item });
        }
        if mind.mischief.is_none_or(|at| now < at) {
            return None;
        }
        mind.mischief = None;
        let me = &mut bodies[by];
        let item = pool_core::bot::choose_item(game, me.level, rand::thread_rng().gen())?;
        let shown = item.item.needs_target() && item.item != Item::Spit;
        if shown {
            me.take(Some(item.item));
        }
        mind.thrown = Some((if shown { now + SHOW } else { now }, item, me.id));
        None
    }
}

fn drop_item(bodies: &mut [Body], mind: &mut Mind) {
    if let Some((_, _, id)) = mind.thrown.take() {
        bodies.iter_mut().filter(|b| b.id == id).for_each(|b| b.take(None));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    #[test]
    fn they_should_walk_around_the_table_and_never_through_it() {
        for (table, rules) in [(0, Rules::Snooker), (1, Rules::EightBall)] {
            let size = block(table, rules);
            let spots: Vec<V2> = (0..24).map(|i| stand(V2::new(0.3, -0.2), f64::from(i) / 12.0 * PI, size)).collect();
            for &from in &spots {
                for &to in &spots {
                    let mut b = Body { id: Uuid::nil(), slot: 18, table, level: BotLevel::Easy, at: from, yaw: 0.0, aim: false, item: None, cue: None, moved: false };
                    let mut ticks = 0;
                    while !b.walk(to, 1.0, size) {
                        ticks += 1;
                        assert!(ticks < 80, "{from:?} to {to:?} takes forever");
                        let inside = b.at.x.abs() < size.x - 0.07 && b.at.z.abs() < size.z - 0.07;
                        assert!(!inside, "{from:?} to {to:?} goes through {:?}", b.at);
                    }
                    assert!(b.yaw == 1.0);
                }
            }
        }
    }
}
