# Chalkhouse progress (2026-12-31)

## Done and verified
- pool-core (Rust): physics, rules, aim prediction, bot. 11 tests, including a full bot-vs-bot game. Built to WASM (`build-wasm.sh`).
- Server (Rust): email-code auth, friends, invites, matches, WebSocket rooms with server-authoritative shots. 58 unit tests; 61-check smoke test against Postgres.
- Web: design system (`web/src/ui`, no native controls), all pages, logo kit, 3D game (hall, table, avatars, cue, aim guide, procedural audio, HUD).
- Browser playtests (Playwright, real input):
  - Solo: walk → E → ball in hand → aim → break → bot turns.
  - Mouse stroke: hold, draw back, release fires the shot.
  - Online: two browsers log in through the UI (email code from the server log), friend request + accept, invite delivered live, join by link, 3 shots with bit-identical game state on both clients.
- `next build`, `tsc`, eslint (0 errors), `cargo clippy --workspace -D warnings` all pass.

## Open
- Neon project not created yet: waiting on the user's Neon sign-in or a connection string → `server/.env` `DATABASE_URL`.
- SMTP credentials not set (dev mode prints codes to the server log).
- Deploy: web and API must share a site (Next rewrite or subdomains) because the session cookie is SameSite=Lax.
- Nice-to-haves: chat UI in game, mobile touch controls, rigged/generated character models.
