# Chalkhouse

8-ball, 9-ball and snooker with your friends, in the browser. You walk your player around a real table in a
first-person pool hall, step up to the cue ball, and shoot. Play solo against the house bot,
practice alone, or meet up to 15 others in a room with three tables.

- **Frontend**: Next.js 16 + React Three Fiber (`web/`). Every control is a custom component from `web/src/ui`.
- **Backend**: Rust, axum + sqlx (`server/`)
- **Game core**: Rust physics and the rules of each game (`crates/pool-core/`). The server runs it natively for
  authoritative online games, and the browser runs the same code compiled to WebAssembly.
- **Database**: Neon Postgres (free plan, no credit card)
- **Login**: email one-time code, sent by a Google Apps Script. No passwords.

## Run it locally

You need Node 20.9+, Rust (stable), and a Neon database.

1. **Database.** Create a free project at [neon.tech](https://neon.tech) and copy the connection string
   (Dashboard → Connect, with **connection pooling turned off**: the host must not contain `-pooler`).
   It looks like `postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
   All tables go into their own schema (`DB_SCHEMA`, default `chalkhouse`), so the database can be
   shared with other projects: the `public` schema is never touched.
2. **Server config.** `cp server/.env.example server/.env`, then set `DATABASE_URL`. Email is optional in
   development: without it, login codes are printed in the server log.
3. **Start the server.** Run it from `server/`, where it finds `.env`. Migrations run on startup.
   ```sh
   cd server
   cargo run -p chalkhouse-server
   ```
4. **Start the web app.**
   ```sh
   cd web
   npm install
   npm run dev
   ```
5. Open http://localhost:3000. Solo play works without an account at `/play/solo`.

## Deploy: API on Render, web app on Vercel

The two run on different domains. REST calls still go through the web app (`/api/*` is rewritten to
Render), so the login cookie stays first-party and works in every browser, Safari included. The
WebSocket connects straight to Render with a one-time ticket from `POST /api/ws-ticket`, because
browsers don't send cookies to another site.

**1. Render (API).** New → Blueprint → pick this repo. `render.yaml` sets up the Rust service. Fill in:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon direct connection string |
| `WEB_ORIGIN` | Your Vercel URL, e.g. `https://chalkhouse.vercel.app` (comma-separate several) |
| `MAIL_SCRIPT_URL`, `MAIL_SCRIPT_SECRET` | From the mail script, see [Email](#email) |
| `TURNIX_API_TOKEN` | Voice chat relay, see [Voice chat](#voice-chat) |

Free instances sleep after 15 minutes idle; the first request after that takes about a minute.

**2. Vercel (web).** Import the repo, set **Root Directory** to `web`, and add:

| Variable | Value |
|---|---|
| `API_URL` | `https://<your-service>.onrender.com` |
| `NEXT_PUBLIC_WS_URL` | `wss://<your-service>.onrender.com/ws` |

Both are read at build time, so redeploy after changing them. Then put the final Vercel URL in
Render's `WEB_ORIGIN`.

## Email

Login codes are sent by `server/mail-script.gs`, a small Google Apps Script running in your Google
account. The server calls it over HTTPS, so it works on Render's free plan, which blocks SMTP.

1. Go to https://script.google.com, create a project, and paste in `server/mail-script.gs`.
2. Pick `setup` in the toolbar, click **Run** and authorize it. The log shows `MAIL_SCRIPT_SECRET`.
3. **Deploy → New deployment → Web app**, with *Execute as* **Me** and *Who has access* **Anyone**.
   Copy the URL ending in `/exec`: that is `MAIL_SCRIPT_URL`.

"Anyone" lets the server call it without a Google login. Requests without the secret are refused.
After editing the script, use **Manage deployments → Edit → New version** to keep the same URL.

Google limits this to 100 recipients a day on a personal account, 1,500 on paid Google Workspace.

To use an SMTP server instead, leave the `MAIL_SCRIPT_*` variables empty and set `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM`.

## Rooms

Create a room on the home page and give it a name. Every room has three tables: one for snooker and two for 8-ball or
9-ball. Up to 16 people can be in it, walk around and watch.

- **Private** rooms open with their code, their link or an invite. **Public** rooms are listed on the home page and any
  signed-in player can walk in. The host can switch between the two at any time.
- Walk up to a free table and press E: pick the game, sabotage on or off, and who plays: alone, 1 vs 1 or
  2 vs 2, with or without bots. The sign above each table says what's going on there.
- At a table that waits for players, take a free place on either side. If somebody practices there, ask to join; they
  have to accept, and then a new rack starts. During a rack you can watch, or wait in line for the next one.
- After a rack, play again, change the game or leave the table. The next rack starts after 25 seconds, or as soon as
  everybody is ready, and people waiting in line get the free places.
- In 2 vs 2, teammates take turns at the table and share the four attacks. If one of them drops out the other plays on.
  A side loses the rack once everyone on it has been gone for two minutes.
- Practicing alone pays nothing. Playing somebody does.
- In public rooms a shot takes at most 60 seconds (90 in snooker), only players can pick things up, and there's no voice
  chat. The host can kick or ban people, and anyone can mute somebody for themselves.
- Whoever made the room is its host. If they leave, it's whoever has been there longest. A room closes after ten empty
  minutes.

**Bots.** The house bot plays in rooms too: 1 vs 1 against you, or on any free place in 2 vs 2, next to you or against you, in
three levels. Everybody in the room sees it walk, aim and shoot. Add one while a table waits, or let bots fill every free
place when you open it. Bots give their place to people: in 2 vs 2 anybody in the
room can walk up and take over from one in the middle of a rack, its turn included, and somebody who waits in line gets a place in the next rack. They don't count
towards the 16 people and never keep a table once the last person has left it. A rack that began with a bot pays like a solo bot game,
by the lowest level at the table. It isn't in your history, and it is lost if the server restarts.

## Voice chat

In private rooms everyone can talk with everyone, whether they play or not. It's off until a player presses V or turns it on in Settings, Voice. Voices
get quieter with distance, down to a tenth, never silent.

The audio goes straight from browser to browser (WebRTC), so it costs the servers nothing. Some networks block that;
those calls go through a relay by [Turnix](https://turnix.io) (free plan: 10 GB a month, no credit card). Create a
project there, then an API token, and set it as `TURNIX_API_TOKEN` on the server. Without it, or once the month's traffic
is used up, direct connections still work. Browsers only allow the microphone on HTTPS or localhost.

## Storage

Neon is Postgres only and has no file storage. Chalkhouse doesn't need any: avatars are built from presets
(a character, clothes and their colors, a cue and a cloth) and stored as JSON on the user row. What each color changes is in
`web/src/lib/dyes.ts`.

## Install as an app

Players can install Chalkhouse on a phone or computer. The offer is on the home page, in Settings and at the bottom of
the landing page, and only where the browser can do it:

- **Chrome, Edge, Samsung Internet**: an Install button.
- **iPhone and iPad, Safari on a Mac**: the steps, because Apple only allows it from the browser's own menu.

**Updates.** Every deploy of the web app reaches players by itself, installed or not. Loading a page always gets the
deployed version. An app that stays open checks `/version` and reloads when the player opens another page or comes back
after half an hour; if they stay on one page, it shows an Update button. It never reloads during a game. See `web/src/lib/update.ts`.

**Offline.** The bot and practice work without a connection; friends, online games and the shop don't. For signed-in players,
in the installed app and for anyone who has opened a bot or practice game, `web/public/sw.js` saves the game in the background
(about 10 MB) after each deploy. That copy is only used when the network fails. Offline racks pay no chips to signed-in
players, and only the free spit is in their pockets, because the server keeps both.

It needs HTTPS or localhost, and `npm run dev` doesn't use the service worker. The name, colors and icons are in `web/src/app/manifest.ts`.

## Versions

Every push to `main` is a release with its own version. `web/scripts/version.mjs` works it out from the commits since 1.0.0,
so there is no number to edit. A merged pull request is one release, and counts as the biggest change in it:

| Commit message starts with | Version | In "What's new" |
|---|---|---|
| `feat:` or `Add` | 1.4.2 → 1.5.0 | New |
| `fix:` or `Fix` | 1.4.2 → 1.4.3 | Fixed |
| `feat!:`, or `BREAKING CHANGE:` in the text | 1.4.2 → 2.0.0 | New |
| anything else, like `chore:` | 1.4.2 → 1.4.3 | not shown |

Players see the version and "What's new" at the bottom of Settings. `.github/workflows/release.yml` tags each one on GitHub and
writes its release notes. To undo a bad release, use Instant Rollback on Vercel, or revert the commit, which makes a new version.

## Controls

| Walking | |
|---|---|
| W A S D | Walk (Shift to jog) |
| C | Hold to crouch: see the balls from low over the rail, or duck under a flying bottle |
| Mouse | Look around (click the game to capture the mouse) |
| 1 to 5 | Take out a sabotage item, at any time. Click to throw it. 1 is spit, 2 to 5 are your pockets |
| F | Pick up what you look at. Click or F again throws it (hold for more power), G drops it |
| V | Voice chat in a private room: turn it on, then mute and unmute, or hold to talk |
| R | Use what you hold: chalk your cue (there's a chalk on the drink rail and one at the cue rack), drink from a bottle, or shake the magic 8-ball |
| Q | Hold for the gesture wheel: move the mouse to one and let go. Tap to repeat the last one. Needs an empty right hand |
| E | Step up to the shot when it's your turn and you're at the table, or open the panel of the table you're at |
| T | Chat with the room |
| Esc | Menu |

| At the table | |
|---|---|
| Mouse left/right | Aim (hold the right button for fine aim) |
| Mouse up/down | Stand taller or get down on the shot |
| Mouse wheel | Lean closer to the ball or back |
| Ball in hand | Look at the cloth and click to place the cue ball. E picks it up again until you shoot |
| Hold left button, draw the mouse back, release | Shoot. The further you draw back, the harder the shot. |
| Shift + mouse, arrow keys, or the cue ball widget | Spin (follow, draw, english) |
| Power slider + Shoot button | Shoot without the mouse stroke |
| Esc | Stand back up |

On a phone or tablet the game shows its own controls as soon as you touch it. Sideways gives the widest view, upright works too.

| Touch | |
|---|---|
| Go to the table | Walks you there and gets you down on the shot. The stick or a drag stops it |
| Left stick | Walk (all the way to jog) |
| Button above the stick | Crouch, and stand up again |
| Drag on the view | Look around, or aim at the table: slowly for fine aim, a quick swipe to turn far. Up and down changes how low you are |
| Fine aim | Drag the wheel sideways for the last bit |
| Two fingers on the view | At the table: spread to lean in, pinch to lean back |
| Tap the cloth | Place the cue ball, or throw the item you picked from the bar |
| Pull bar | Drag down and let go to shoot. Back to the top cancels |
| Spin | Opens the cue ball: drag the dot |
| Buttons on the right | Pick up, throw (hold for more power), drop, drink, chalk, gestures |

Settings has more for phones. Under Controls: the size of the buttons, a left-handed layout and vibration (Android).
Under Display: text size, full screen (Android) and keeping the screen on.

Where you walk to matters: stepping up aims the cue from where you're standing.

## Rules

Pick the game in the bot panel on the home page. It applies to bot games and practice; in a room you pick it at the table. The game shows the rules
before the break and which ball to hit on your turn; **Show game instructions** in Settings, Controls turns that off. Rules are in
`crates/pool-core/src/rules.rs` and `snooker.rs`.

The first break at a table in a room is drawn at random; against the bot it is yours. After that the players take turns to
break, whoever won the last rack.

### 8-ball

WPA-style, without calling pockets. The table stays open after the break. Your group is set by the first
ball you pocket legally. A scratch, hitting nothing, hitting the wrong group first, or no ball reaching a rail after
contact is a foul, and your opponent gets ball in hand anywhere. Pocket the 8 after clearing your group to win.
Pocketing it early, or on a foul, loses.

### 9-ball

Balls 1 to 9 in a diamond. Hit the lowest ball on the table first, on the break too; any ball that drops then counts.
Whoever legally pockets the 9 wins, even early by a combination. After a foul your opponent gets ball in hand anywhere,
and a 9 pocketed on a foul comes back up. There is no push-out and no loss after three fouls in a row.

### Snooker

15 reds (1 point), or 10 or 6 for a shorter frame, and the yellow, green, brown, blue, pink and black (2 to 7). Pot a red, then a color, and so on; colors
come back up until the reds are gone, then go down in order. Most points wins, and a tie is settled on a respotted black.
Any color you hit first counts as the one you chose. A foul gives your opponent at least 4 points, and a free ball if it
leaves them snookered. After a scratch the cue ball is placed in the D. There is no miss rule, no making your
opponent play again, and no conceding.

### Tables

Both are real size, and `pool-core` has tests that hold them to the official figures. They live in
`crates/pool-core/src/table.rs`; `web/src/game/core/tables.ts` repeats the sizes the 3D room needs.

| | 8-ball and 9-ball | Snooker |
|---|---|---|
| Standard | WPA equipment specifications, 9-foot table | WPBSA rules, full-size table |
| Playing surface | 2540 × 1270 mm | 3569 × 1778 mm |
| Balls | 57.15 mm | 52.5 mm |
| Height | cloth at 762 mm | top of the rail at 864 mm |
| Corner / middle pockets | 116 / 129 mm between the points | 83 / 85 mm at the narrowest, rounded jaws |
| Marks | foot spot | baulk line at 737 mm, D of 292 mm, black 324 mm from the top cushion |

The WPBSA rules give no pocket sizes (fitters use templates), so those follow a table measured for
[pooltool](https://github.com/ekiefl/pooltool) and the sizes fitters quote.

## Sabotage, chips and XP

You can throw the TV on the table, spit on the cloth, cut the lights and worse, at any time and on either player's
turn. What you use while the balls roll goes off when they stop, and using something at the table makes you stand up
from the shot. You get four attacks per rack, and each item has its own limit per rack. The TV and spit are free. Everything else is bought in the shop (`/shop`) and carried in one of four pockets. A towel wipes a mess off the
cloth and a bouncer stops the next attack. Turn **Sabotage** off on the home page for a clean game.

Things in the room can be picked up and thrown too: bottles, darts (from the board, and they stick back in it), house
cues, tapes, magazines, coasters, cans and more. They bounce off the other player, and one that hits a **rolling** ball sends
it another way. That works on every shot, your own included; in a clean game the balls stay on course. It costs nothing and earns nothing.

On the coffee table there are two dice, which tell everyone what you rolled, and a magic 8-ball: pick it up and press R
for an answer. The bar has a bell to ring and a pyramid of cans to knock over.

Chalk is for your cue: pick one up and press R. The tip turns bright blue and wears off over a few shots. Your
opponent sees it, and it doesn't change how the cue ball behaves.

A bottle holds three drinks. Finish two whole bottles and you're tipsy for a minute: your view sways and your cue drifts
while you aim. The ball still goes exactly where the cue points, and fine aim halves the drift. Empty bottles are
replaced at the bar.

Gestures, cigarettes included, are only for show. Press X to take a drag, which burns the cigarette down faster. The bot uses a few too. Settings, Controls can hide the other
player's.

Finished racks pay chips and XP: more for a win, for potted balls and for sabotage that worked, less against an easier
bot. Racks with a bot, alone or in a room, pay at most 10 times a day. Levels unlock more items, characters, clothes, hats, glasses, cues and cloths. The everyday characters are free; the
best ones are bought, and bring a top, a bottom and shoes that any character can wear. Cosmetics never
change how the game plays. Guests have the same progress saved in their browser; it isn't moved to an account.

Prices and levels are in `web/src/lib/catalog.json` (also compiled into the server), rewards in
`crates/pool-core/src/economy.rs`, item rules in `crates/pool-core/src/sabotage.rs`.

| Endpoint | |
|---|---|
| `GET /api/profile` | Chips, XP, inventory, pockets, cosmetics |
| `POST /api/profile/loadout` | `{loadout: [id]}` |
| `POST /api/profile/consume` | `{item}`: spend one in a bot game |
| `POST /api/shop/buy` | `{kind, id, qty?}` |
| `POST /api/rewards/solo` | `{level, game}`: claim a bot rack |
| `GET /api/rooms` | Public rooms with somebody in them |
| `POST /api/rooms` | `{name?, public?}`: create a room |
| `POST /api/rooms/join/{code}` | Come in with a code |
| `POST /api/voice/ice` | `{room_id}`: servers for a voice connection |

## Development

```sh
cargo test -p pool-core           # physics + rules tests
cargo clippy --workspace -- -D warnings
./build-wasm.sh                   # rebuild the WASM engine after changing crates/pool-core
cd web && npx tsc --noEmit && npm run lint
```

`PLAN.md` has the architecture, the protocol, and the agent skills used to build this.
