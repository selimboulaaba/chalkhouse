# Chalkhouse — 8-ball with friends, in the browser

A third-person pool hall: you walk your avatar around a real table, step up to the cue ball, and shoot.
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
| Backend | Rust: axum 0.8 (REST + WebSocket), tokio, sqlx (Postgres, runtime queries + migrations), lettre (SMTP) |
| Shared logic | `crates/pool-core`: physics + 8-ball rules in Rust. The server runs it natively, and the browser runs the same code compiled to WASM. |
| DB | **Neon Postgres, free plan** (no credit card, 0.5 GB). |
| Storage | **Neon has no object storage**, so there are no file uploads. Avatars are built from presets (color + cue + hat), and no storage bucket is needed. |
| Email | Any SMTP server (Gmail app password, Brevo free 300/day, Resend SMTP…). In dev, if SMTP is unset, codes print to the server log. |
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

**Space.** One pool hall room (≈12×9 m), a 9-ft table in the center under a lamp, walls, bar back, a cue rack. The avatar walks freely (collides with the table and walls). The camera is a third-person follow camera behind the shoulder.

**Controls.**
- Walk: WASD / arrows, mouse to look (drag), Shift to jog.
- `E` or click near the table: step up to the shot (only on your turn). The camera blends to the shooting camera behind the cue ball.
- Aim: mouse X rotates the cue around the cue ball. Hold right mouse or Ctrl for fine aim.
- Power: press and hold, pull back, release (the pull distance sets the power). There is also a custom power slider.
- Spin: custom cue-ball spin widget (click a point on the ball).
- `Esc`: stand up and walk again. `Tab`: top-down table view.
- Ball in hand: drag the cue ball on the cloth (top-down camera).

**Rules (WPA-style 8-ball, simplified):** rack with the 8 in the center and the apex on the foot spot. Open table until the first legal pocket after the break. Fouls: scratch, no ball hit, wrong group first, no rail after contact, cue ball off the table. A foul gives ball-in-hand anywhere. 8 pocketed before your group is cleared, or with a foul, loses. 8 legally pocketed after your group is cleared wins. No call-shot.

---

## 5. pool-core contract

Units: meters, seconds, kg. 9-ft table: playing surface 2.54 × 1.27 m, ball radius 0.028575 m.
Coordinate system: table plane is **x (long axis) / z**, y up. The table center is the origin.
Physics: fixed step `1/1200 s`. States are sliding → rolling → spinning → stationary. Cue-tip impulse with
offset (side + vertical spin), ball–ball elastic collisions with throw-free friction, cushion collision with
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
POST /api/matches             -> {match_id, code}          (create a room; share /join/{code})
POST /api/matches/join/{code} -> {match_id}
POST /api/invites             {friend_id, match_id}
GET  /api/invites             POST /api/invites/{id}/accept | /decline
GET  /api/matches/history
WS   /ws                      (auth by cookie)
```
WebSocket messages (`{"t": "...", ...}`):
- Client→server: `join_room{match_id}`, `leave_room`, `avatar{x,z,yaw,anim}` (≤15 Hz), `aim{angle,power,spin_x,spin_y}` (≤15 Hz, shown to the opponent), `shoot{shot}`, `place_cue{x,z}`, `chat{text}`, `ping`.
- Server→client: `presence{user_id,online}`, `invite{invite}`, `friend_request{..}`, `room_state{players, game, your_seat}`, `avatar{user_id,...}`, `aim{...}`, `shot{shot, seq}` (every client simulates it locally with the same WASM), `shot_result{state, outcome, seq}` (authoritative, clients snap to it), `game_over{winner}`, `chat`, `error{msg}`.
- The server validates the turn, ball-in-hand position and shot bounds, and runs `pool-core` natively. Clients never send positions of balls.

DB (migrations): `users(id uuid, email citext unique, username unique, avatar jsonb, created_at)`,
`login_codes(email, code_hash, expires_at, attempts)`, `sessions(token_hash, user_id, expires_at)`,
`friendships(requester, addressee, status, created_at)`, `matches(id, code, status, p1, p2, winner, created_at, ended_at)`,
`invites(id, from_user, to_user, match_id, status, created_at)`.

---

## 7. Design system (frontend-design token plan)

Subject: a friends' pool hall at night: tournament-blue cloth, walnut rails, brass fittings, chalk.
Avoided defaults: cream+terracotta, black+acid green, SaaS card kit, all-caps eyebrows.

| Token | Hex | Role |
|---|---|---|
| `--cloth` | `#1D4E8F` | Primary: tournament blue cloth |
| `--cloth-deep` | `#0F2D57` | App background (the room in shadow) |
| `--chalk` | `#9CC3EE` | Focus, highlights, links: the color of a chalk cube |
| `--walnut` | `#4A2E1C` | Panels and rails (wood surfaces) |
| `--brass` | `#C9A04E` | Primary action, accents, active states |
| `--ivory` | `#F3EEE2` | Text on dark, the cue ball |
| `--felt-ink` | `#071A33` | Deepest surface |
| `--solid-red` `#B8322B`, `--stripe-gold` `#E2B33C` | | Group indicators (from the ball set) |

Type: **Big Shoulders Display** (display, pool-hall signage), **Instrument Sans** (UI/body). Scale 1.25.
Shape: panels have a 14px radius with a 1px brass hairline inset ("rail"). Buttons are pill-shaped, "cue-tip" style. Inputs look like inset slate.
Motion: one entrance on the menu (rack break). Everything else is user-triggered. Respects `prefers-reduced-motion`.

**Custom component inventory (`web/src/ui`)**: Button, IconButton, TextField, OtpInput, Select (listbox),
Toggle, Checkbox, Slider, Tabs, Dialog, Toast, Tooltip, Avatar, Badge, Panel, Spinner, Menu, SegmentedControl,
ColorSwatchPicker, ScrollArea, Kbd. Native `<select>`, `<input type=checkbox|range>` and browser default styling
are not used anywhere. Text entry uses a fully restyled field.

---

## 8. Build phases and acceptance

1. **pool-core**: unit tests for break, collisions, pocketing, the rules state machine. Native run and wasm build succeed.
2. **Server**: auth by code works end to end (code logged in dev), friends and invites, WS room plays a full game between two browsers.
3. **UI kit + pages**: landing, login, onboarding (username + avatar), home hub (play solo, play online, friends, invites), match lobby.
4. **3D game**: the hall, the table, the avatar walks, step up to shoot, aim/power/spin, balls simulate from WASM, rules HUD, bot, online sync.
5. **QA**: production build of web, `cargo clippy`, `cargo test`, browser check of solo play.

Progress log: `artifacts/game-progress.md`.
