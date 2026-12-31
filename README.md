# Chalkhouse

8-ball pool with your friends, in the browser. You walk your player around a real table in a
third-person pool hall, step up to the cue ball, and shoot. Play solo against the house bot,
practice alone, or invite friends online.

- **Frontend**: Next.js 16 + React Three Fiber (`web/`). Every control is a custom component from `web/src/ui`.
- **Backend**: Rust, axum + sqlx + lettre (`server/`)
- **Game core**: Rust physics and 8-ball rules (`crates/pool-core/`). The server runs it natively for
  authoritative online games, and the browser runs the same code compiled to WebAssembly.
- **Database**: Neon Postgres (free plan, no credit card)
- **Login**: email one-time code over SMTP. No passwords.

## Run it locally

You need Node 20.9+, Rust (stable), and a Neon database.

1. **Database.** Create a free project at [neon.tech](https://neon.tech) and copy the connection string
   (Dashboard → Connect, with **connection pooling turned off**: the host must not contain `-pooler`).
   It looks like `postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
   All tables go into their own schema (`DB_SCHEMA`, default `chalkhouse`), so the database can be
   shared with other projects: the `public` schema is never touched.
2. **Server config.** `cp server/.env.example server/.env`, then set `DATABASE_URL`. SMTP is optional in
   development: without it, login codes are printed in the server log.
3. **Start the server.** Migrations run on startup.
   ```sh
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
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Brevo SMTP login, SMTP key, verified sender |

Free Render instances block SMTP ports 465 and 587, so the blueprint uses Brevo on port 2525.
Free instances also sleep after 15 minutes idle; the first request after that takes about a minute.

**2. Vercel (web).** Import the repo, set **Root Directory** to `web`, and add:

| Variable | Value |
|---|---|
| `API_URL` | `https://<your-service>.onrender.com` |
| `NEXT_PUBLIC_WS_URL` | `wss://<your-service>.onrender.com/ws` |

Both are read at build time, so redeploy after changing them. Then put the final Vercel URL in
Render's `WEB_ORIGIN`.

## Email (SMTP)

Any SMTP provider works. Free options with no credit card:

| Provider | Host / port | Notes |
|---|---|---|
| Gmail | `smtp.gmail.com` / 587 | Needs 2-step verification and an [app password](https://myaccount.google.com/apppasswords) |
| Brevo | `smtp-relay.brevo.com` / 587 or 2525 | 300 emails a day on the free plan. Use 2525 on Render's free plan |

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` in `server/.env`.

## Storage

Neon is Postgres only and has no file storage. Chalkhouse doesn't need any: avatars are built from presets
(a color, a hat and a cue) and stored as JSON on the user row.

## Controls

| Walking | |
|---|---|
| W A S D | Walk (Shift to jog) |
| Mouse | Look around (click the game to capture the mouse) |
| E | Step up to the shot when it's your turn and you're at the table |
| Tab | View from above |
| Esc | Menu |

| At the table | |
|---|---|
| Mouse left/right | Aim (Shift or right button for fine aim) |
| Mouse up/down | Raise or lower the view |
| Hold left button, draw the mouse back, release | Shoot. The further you draw back, the harder the shot. |
| Arrow keys, or the cue ball widget | Spin (follow, draw, english) |
| Power slider + Shoot button | Shoot without the mouse stroke |
| Esc | Stand back up |

Where you walk to matters: stepping up aims the cue from where you're standing.

## Rules

WPA-style 8-ball without calling pockets. The table stays open after the break. Your group is set by the first
ball you pocket legally. A scratch, hitting nothing, hitting the wrong group first, or no ball reaching a rail after
contact is a foul, and your opponent gets ball in hand anywhere. Pocket the 8 after clearing your group to win.
Pocketing it early, or on a foul, loses.

## Development

```sh
cargo test -p pool-core           # physics + rules tests
cargo clippy --workspace -- -D warnings
./build-wasm.sh                   # rebuild the WASM engine after changing crates/pool-core
cd web && npx tsc --noEmit && npm run lint
```

`PLAN.md` has the architecture, the protocol, and the agent skills used to build this.
