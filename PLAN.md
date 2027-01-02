# Chalkhouse — 8-ball with friends, in the browser

A first-person pool hall: you walk your avatar around a real table, step up to the cue ball, and shoot.
Solo (vs bot or practice) and online (friends, invites, share links).

---

## 1. Skill research → what was installed and why

Researched skills.sh, GitHub, claudemarketplaces, skillsdirectory (Dec 2026). Installed into `.claude/skills/`:

| Skill | Source | Installs / stars | Used for |
|---|---|---|---|
| `frontend-design` | anthropics/skills | #1 design skill (1.3M) | Design-system token plan, typography, anti-template review |
| `design-taste-frontend` | leonxlnx/taste-skill | 939K | Landing/menu art direction, plain-language copy, finish checks |
| `logo-design` | kaankiziltug/logo-design-skill | 6.9K★ | Game logo: brief → 3 concepts → SVG build → 16px tests → variants/favicon |
| `threejs-game-director` (+8 siblings) | majidmanzarpour/threejs-game-skills | top Three.js game pack | Phase routing: gameplay → graphics → UI → debug → QA |
| `threejs-gameplay-systems` | ″ | | Design brief, core loop contract, input/camera/physics feel |
| `threejs-aaa-graphics-builder` | ″ | | Table, hall, lighting, PBR, visual scorecard |
| `threejs-game-ui-designer` | ″ | | HUD, aim/power/spin UI, menus, overlays |
| `threejs-debug-profiler`, `threejs-qa-release` | ″ | | Perf + browser QA |
| `threejs-*` reference (21 skills) | cloudai-x/threejs-skills | version-verified (r188, R3F 9.8, drei 10.7) | Correct APIs: R3F, lighting, materials, shaders, interaction, audio, perf |
| `game-architecture` | playableintelligence/game-creator | 1.3K | EventBus, centralized GameState, Constants, orchestrator, restart safety |
| `multiplayer` | agent-skills-hub | | Server authority, turn-based client-server model, anti-cheat |
| `rust-best-practices` | apollographql/skills | | Idiomatic Rust, thiserror/anyhow, clippy, tests |

Skipped: generator skills that need paid API keys (Tripo 3D, ElevenLabs, Gemini). Everything is procedural, so no keys are needed.

### Integration map (which skill drives which part)

```
Phase 0  Plan + brand      frontend-design (tokens) · logo-design (mark) · design-taste (copy)
Phase 1  pool-core (Rust)  rust-best-practices · threejs-gameplay-systems/physics-engine-selection
                           (custom ball physics is the right rung for pool: fixed step, named constants)
Phase 2  Backend (Rust)    rust-best-practices · multiplayer (server authoritative, validate every shot)
Phase 3  UI kit + pages    frontend-design · design-taste · threejs-game-ui-designer (states, hierarchy)
Phase 4  3D game           threejs-game-director → gameplay-systems → aaa-graphics-builder → game-ui-designer
                           threejs-react-three-fiber · -lighting · -materials · -interaction · -audio
                           game-architecture (EventBus, GameState, Constants, orchestrator)
Phase 5  QA                threejs-debug-profiler · threejs-qa-release
```

---

## 2. Stack and the free-plan constraints

| Piece | Choice |
|---|---|
| Frontend | Next.js (App Router, TS) + React Three Fiber + drei + zustand. **No UI libraries.** Every control is a custom component from `web/src/ui`. |
| Backend | Rust: axum 0.8 (REST + WebSocket), tokio, sqlx (Postgres, runtime queries + migrations), reqwest (mail script), lettre (optional SMTP) |
| Shared logic | `crates/pool-core`: physics + 8-ball rules in Rust. The server runs it natively, and the browser runs the same code compiled to WASM. |
| DB | **Neon Postgres, free plan** (no credit card, 0.5 GB). |
| Storage | **Neon has no object storage**, so there are no file uploads. Avatars are built from presets (color + cue + hat), and no storage bucket is needed. |
| Email | Google Apps Script (`server/mail-script.gs`) called over HTTPS, or any SMTP server. In dev, with neither set, codes print to the server log. |
| Login | **Email one-time code**: enter your email, get a 6-digit code, done. No passwords and no OAuth apps to register. A username is chosen on first login. The session is an opaque token in an httpOnly cookie, hashed in the DB. |

---

## 3. Repository layout

```
Billards/
  Cargo.toml                 # workspace: crates/pool-core, server
  crates/pool-core/          # physics, table geometry, rules, bot — no I/O, deterministic
    src/{lib,consts,vec,table,physics,rules,bot,wasm}.rs
  server/
    src/{main,config,error,db,auth,mail,users,friends,invites,ws,rooms}.rs
    migrations/*.sql
  web/
    src/app/                 # routes
    src/ui/                  # design system (custom components only)
    src/game/                # 3D: core/, systems/, scene/, hud/
    src/lib/                 # api client, ws client, stores
    public/wasm/             # wasm-pack output
  brand/                     # logo SVGs + variants
```

---

## 4. Game design (threejs-gameplay-systems artifacts)

**Design brief.** Promise: *"Shoot pool with your friends like you're in the same bar."* Primary verb: shoot. Secondary verbs: walk, line up, choose spin, set power. Every 20–40 s you read the table, pick a ball and pocket, walk to the angle, and shoot. Over 5 minutes your group shrinks and position play starts to matter. You lose by sinking the 8 early, scratching on the 8, or being out-run. A better player controls the cue ball with spin and speed. The next decision is communicated through the aim line, ghost ball, object-ball path preview and the turn banner. Non-goals: tournaments, 9-ball, rankings.

**Core loop contract.** *The player walks to an angle and shoots to pocket their group while the opponent's turn and fouls create risk. Success keeps the turn and shrinks the group. Failure hands over the turn, or gives ball-in-hand on a foul.*

**Space.** One pool hall room (≈12×9 m), a 9-ft table in the center under a lamp, walls, bar back, a cue rack. The avatar walks freely (collides with the table and walls). The game is first person only: the camera is the player's eyes, with their own body, arms and cue in view.

**Controls.**
- Walk: WASD / arrows, mouse to look (drag), Shift to jog.
- `E` or click near the table: step up to the shot (only on your turn). The player leans down over the cue behind the cue ball.
- Aim: mouse X rotates the cue around the cue ball. Hold right mouse for fine aim, Shift to move the hit point.
- Power: press and hold, pull back, release (the pull distance sets the power). There is also a custom power slider.
- Spin: custom cue-ball spin widget (click a point on the ball).
- `Esc`: stand up and walk again.
- Ball in hand: look at the cloth and click to place the cue ball.

**Rules (WPA-style 8-ball, simplified):** rack with the 8 in the center and the apex on the foot spot. Open table until the first legal pocket after the break. Fouls: scratch, no ball hit, wrong group first, no rail after contact, cue ball off the table. A foul gives ball-in-hand anywhere. 8 pocketed before your group is cleared, or with a foul, loses. 8 legally pocketed after your group is cleared wins. No call-shot.

---

## 5. pool-core contract

Units: meters, seconds, kg. 9-ft table: playing surface 2.54 × 1.27 m, ball radius 0.028575 m.
Coordinate system: table plane is **x (long axis) / z**, y up. The table center is the origin.
Physics: fixed step `1/1200 s`. States are sliding → rolling → spinning → stationary. Cue-tip impulse with
offset (side + vertical spin), ball–ball collisions with restitution and friction (throw); groups of touching balls
(the break) use simultaneous Hertz contacts in micro-steps (`cluster.rs`), cushion collision with
restitution and spin transfer, pocket capture via jaw segments and pocket circles. Only `+ - * /` and `sqrt`
are used in the sim loop (deterministic across x86 and wasm). Trig is used only to build the shot vector.

```rust
pub struct Shot { pub angle: f64, pub power: f64 /*0..1*/, pub spin_x: f64, pub spin_y: f64 /*-1..1*/ }
pub struct TableState { pub balls: [Ball; 16] }       // id 0 = cue, 1–7 solids, 8, 9–15 stripes
pub struct Frame { pub t: f32, pub pos: [[f32;2];16], pub rot: [[f32;4];16] /*quat*/, pub on_table: u16 }
pub fn simulate(state:&TableState, shot:&Shot) -> SimResult { frames: Vec<Frame> (60 Hz), events: Vec<Event>, final_state }
pub struct Game { state, turn, groups, phase, ... } fn apply_shot(&mut self, shot) -> ShotOutcome
```
WASM exports (`wasm-bindgen`): `new_game()`, `game_state_json()`, `simulate_shot(json)`, `apply_shot(json)`,
`place_cue_ball(x,z)`, `predict_aim(angle)` (ghost ball + paths), `bot_shot(level)`.

---

## 6. Backend contract

REST (JSON, cookie `ch_session`):
```
POST /api/auth/request-code   {email}
POST /api/auth/verify         {email, code} -> {user, needs_username}
POST /api/auth/logout
GET  /api/me                  PATCH /api/me {username?, avatar?}
GET  /api/friends             -> {friends:[{user, online}], incoming:[..], outgoing:[..]}
POST /api/friends/request     {username}
POST /api/friends/{id}/accept | /decline | DELETE /api/friends/{id}
GET  /api/users/search?q=
GET  /api/rooms               -> public rooms with somebody in them
POST /api/rooms               {name?, public?} -> {room_id, code}   (share /join/{code})
POST /api/rooms/join/{code}   -> {room_id}
POST /api/invites             {friend_id, room_id}
GET  /api/invites             POST /api/invites/{id}/accept | /decline
GET  /api/matches/history
WS   /ws                      (auth by cookie)
```
WebSocket messages (`{"t": "...", ...}`, full list in `server/src/ws/protocol.rs`). `PROTOCOL` is the version; older tabs
are told to reload. A room has people (each with a `slot`, 0-15) and three tables (0 is snooker, 1 and 2 are pool).
- Room, client→server: `join_room{room_id, v}`, `leave_room`, `avatar{x,z,yaw,anim,item?}` (≤15 Hz; `item` is the hotbar item in their hand), `chat{text}`, and for the host `kick{user_id, ban}`, `room_public{on}`.
- Table, client→server: `table_open{table, rules, mode: alone|singles|doubles, sabotage, bots?: easy|medium|hard}` (`bots` fills the free places), `bot_add{side, level}`, `bot_remove{user_id}`, `table_sit{table, side?}` (also takes over from a bot during a 2 vs 2 rack), `table_queue{table, on}` (next rack, or asking someone who practices), `table_answer{user_id, yes}`, `table_ready`, `table_leave`, `aim{angle,power,spin_x,spin_y}` (≤15 Hz), `shoot{shot}`, `place_cue{x,z}`. The server knows the sender's table.
- Server→client: `room_state{code, name, public, host, people, you, voice}`, `table_state{table, stage: free|waiting|playing|between, ...}` per table, `moves{m}` (everyone who moved, 10 times a second), `shot{table, shot, seq, by}` (every client simulates it locally with the same WASM), `shot_result{table, state, outcome, seq, up, clock?}` (authoritative, clients snap to it), `game_over{table, winner_side}`, `kicked{ban}`, `chat`, `error{msg}`, and outside rooms `presence`, `invite`, `friend_request`.
- A rack is a row in `matches`, saved after every shot, so a restart of the server carries on. Ball positions are relative to their table; people and props are in room coordinates.
- Bots in rooms run on the server (`server/src/ws/bots.rs`): places at a table like any other, with slots from 18 on and `bot: level` in `room_state`. They move, shoot and use items through the same messages as people. Racks with a bot aren't rows in `matches`.
- The server validates the turn, ball-in-hand position and shot bounds, and runs `pool-core` natively. Clients never send positions of balls.

DB (migrations): `users(id uuid, email citext unique, username unique, avatar jsonb, created_at)`,
`login_codes(email, code_hash, expires_at, attempts)`, `sessions(token_hash, user_id, expires_at)`,
`friendships(requester, addressee, status, created_at)`, `rooms(id, code, name, is_public, host, seen_at, closed_at)`,
`room_members(room_id, user_id, banned)`, `matches(id, room_id, table_no, doubles, status, winner_side, shooters, ...)`,
`match_players(match_id, user_id, side, place)`, `invites(id, from_user, to_user, room_id, status, created_at)`.

---

## 7. Design system

See `DESIGN.md` (colors, type, surfaces, layout) and `brand/README.md` (logo).

**Custom component inventory (`web/src/ui`)**: Button, IconButton, TextField, OtpInput, Select (listbox),
Toggle, Slider, Tabs, Dialog, Toast, Tooltip, Avatar, Badge, Panel, Spinner, Menu, SegmentedControl,
ColorSwatchPicker, Kbd. Native `<select>`, `<input type=checkbox|range>` and browser default styling
are not used anywhere. Text entry uses a fully restyled field.

---

## 8. Build phases and acceptance

1. **pool-core**: unit tests for break, collisions, pocketing, the rules state machine. Native run and wasm build succeed.
2. **Server**: auth by code works end to end (code logged in dev), friends and invites, WS room plays a full game between two browsers.
3. **UI kit + pages**: landing, login, onboarding (username + avatar), home hub (play solo, play online, friends, invites), match lobby.
4. **3D game**: the hall, the table, the avatar walks, step up to shoot, aim/power/spin, balls simulate from WASM, rules HUD, bot, online sync.
5. **QA**: production build of web, `cargo clippy`, `cargo test`, browser check of solo play.

---

## 9. Sabotage, chips and XP

**Pitch.** You're never just watching: throw the TV on the table, spit on the cloth, kill the
lights. Rules are in `crates/pool-core/src/sabotage.rs` (shared by server and browser), prices in
`web/src/lib/catalog.json` (also compiled into the server), TS types in `web/src/lib/economy.ts`.

**Items.** *Shocks* move balls now (TV, rubber chicken; balls knocked into pockets are respotted). *Hazards* stay on the
cloth 2-3 shots and affect both players (spit, gum, beer, soap, magnet). *Curses* spoil the victim's next shot (smoke,
air horn, flash, blackout, butter). *Defense*: towel wipes a hazard, bouncer blocks the next attack.

**Limits.** Either player, at any time until the rack ends. The table has to be still, so the client holds an item used
while balls roll and sends it when they stop. Curses wait for the opponent's next shot. Four attacks per rack; per-item
uses per rack. In 2 vs 2 both count for the side. TV and spit are free for everyone. Everything else is a consumable: buy it, put
it in one of 4 loadout slots. A miss costs nothing. A table can be opened as a clean game (`sabotage: false`).
Practice has no sabotage. The bot fights back.

**Economy.** `economy.rs`: win 120 chips/100 XP, loss 45/50, +5/+5 per potted ball, +15/+10 per sabotage followed by a
miss or foul, +40/+20 for winning with no attacks. Racks under 6 shots pay a quarter. Bot racks pay 30/50/75 % by level. Online, each player is
paid for at most 30 racks per rolling 24 h, 10 of them against the same opponent, 90 s apart. A player who is gone for
120 s after the break while the other stays forfeits the rack, and only the one who stayed is paid.
Level L costs 100+50(L-1) XP and pays 40+10L chips. Cosmetics never change how the game plays.

**REST** (cookie session; errors `{error}` as elsewhere)
```
GET  /api/profile                                          -> Profile
POST /api/profile/loadout   {loadout: [id]}                -> Profile   max 4, no free items, no duplicates
POST /api/profile/consume   {item}                         -> Profile   solo use of an owned consumable
POST /api/shop/buy          {kind: item|hat|cue|cloth|character|top|bottom|shoes|glasses, id, qty?} -> Profile   400 unknown, 403 level, 409 chips/owned/max
POST /api/rewards/solo      {level: easy|medium|hard, game: Game} -> RewardGrant   429 when capped
```
PATCH /api/me rejects cosmetics the player doesn't own (free ones are always fine). `avatar.cloth` defaults to "blue".
`avatar.top`, `avatar.bottom` and `avatar.shoes` are named after the character they come from; empty means the character's
own. Any character can wear them. Owning a character also gives you its top, bottom and shoes.
Solo racks run in the browser, so the server can't verify them: it recomputes the payout from the submitted final state,
bounds it, and caps it to 10 racks a day, at least 60 s apart.

**WebSocket**
- Client: `use_item{item,x,z}`.
- Server to the room: `item_used{table, by, seq, use:{item,seat,x,z,seed}, state_before, state, outcome}`. Like a shot: clients load
  `state_before`, replay `use` for the frames, then snap to `state`. The server picks `seed`.
- Client: `knock{seq, knock:{step,ball,dv:{x,z}}, prop}`: something thrown hit a ball of shot `seq`, `step`/1200 s after
  the strike. Server to the room: `knocked{table, seq, by, prop, knocks, state, outcome}`. Everyone runs the shot again from
  its `state_before` with all `knocks`; the frames before the new one are identical, so playback carries on from where it
  is. Props are simulated only by the player who touched them last, so the server can't check the hit itself. It checks who and
  when, caps each push at 3 m/s and allows 8 per shot. A rack is closed and paid once its last shot stops rolling.
- Client: `props{ev:[{t,id,rev,st,p?,q?,on?,v?}]}`, up to 12 times a second: what this player did with the things in the
  room. Whoever touched a thing last simulates it and streams where it is (`held`, `move`, `rest`, `mount`, `home`,
  `gone`) and their own arm moves (`grab`, `wind`, `slack`, `throw`). `rev` goes up each time it changes hands; on a tie
  the lower slot keeps it. Server to the others: `props{slot, sync:false, ev}`, played back 0.16 s late so it moves
  smoothly. On joining you get one `props{sync:true}` per person with the last known place of everything touched.
- Client: `jukebox{on}`. Server to the room, and to whoever joins: `jukebox{on, seed, at}`. Every note follows from `seed`
  and the beat, and `at` is how many seconds in the song is, so everyone hears the same music at the same point.
- Client: `chalk`, sent on to the others as `chalk{user_id}`: they are chalking their cue. Only for looks.
- Client: `emote{name}`, sent on as `emote{user_id,name}`: `finger`, `clap`, `beckon`, `thumbs_up`, `facepalm`, `throat`, `cigarette`, `cigarette_out`, `puff` or `drink`. Only for looks; about one a second.
- Server to one player: `profile{profile}` after a consumable is spent, `rewards{grant}` when a rack ends.
- Shots and items are locked while either is still playing out (thrown items fly 0.55 s, then the shock runs).

---

## 10. Voice chat

Everybody in a private room, playing or not, so at most 16. Audio is peer to peer (WebRTC), one connection per pair, and
only the setup goes through the server. Public rooms have none: a direct connection shows strangers each other's address.
Code: `web/src/game/systems/{voice,mic,voiceStore}.ts`, `server/src/voice.rs`.

- `room_state.voice`: whether this room has voice chat.
- Client: `voice_state{on, id, muted, claim}`. `id` is random per tab and session. A player has voice on in one tab;
  `claim` (just switched on here) takes it over. Server to the room: `voice_state{slot, on, id, muted}`. A tab that sees
  another `id` on its own slot switches off.
- Client: `voice_signal{from, to, data}`, passed on when `from` and `to` are the current ids of two people in the
  room. `data` is `{sdp}`, `{ice}` or `{restart: true}`. In each pair the lower slot makes every offer; the other asks
  for a new one with `restart`.
- An unknown `id` means a new connection, and is answered with one's own `voice_state`.
- `POST /api/voice/ice {room_id}` -> `{iceServers, relay}`, people in the room only. One-hour Turnix credentials, reused
  per player and address; STUN only when Turnix refuses or `TURNIX_API_TOKEN` is unset.
- Volume: full within 2 m, then falling evenly in dB to 10 % and never below.
