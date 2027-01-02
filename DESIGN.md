# Chalkhouse design system

**The ball set is the design system.** Everything is a flat field of color, a circle or a capsule. Main
buttons are *solids*, second choices are a soft flat tint of the text color, with no outline or caps. No gradients on surfaces, no wood, no glass, no glow.

Tokens live in `web/src/app/globals.css`, components in `web/src/ui`.

## Color: Eight Ball

Black, white and one red. The balls, hats and items keep their own colors; the interface doesn't add any.

| Token | Hex | Use |
|---|---|---|
| `--ink` | `#141416` | Black: HUD plates, text on red |
| `--ink-2` | `#29292E` | A raised step on black |
| `--paper` | `#F5F5F6` | White on black |
| `--red` | `#FF5A43` | The accent: whoever's turn it is, badges, the red panels. Text on it is always `--ink` |
| `--foul` | `#C42A16` | Fouls and destructive actions, with white text |
| `--win` | `#7FE0B0` | Success and "Won" |

**Light and dark.** `<html data-theme>` is always `light` or `dark`. The setting (`theme`: system, light, dark) is in
`lib/settings.ts`; `lib/theme.ts` applies it, before the first paint. In `globals.css` only the `--t-*` values differ between themes.
The game is dark in both: its root has `on-night`.

**Surfaces.** Put `on-page`, `on-card`, `on-feature` or `on-red` on a container (or `<Panel tone>`), and it redefines
`--text`, `--text-2`, `--text-3`, `--line`, `--well`, `--solid`, `--pick`, `--danger`, `--online` and `--focus`.
`on-feature` is black on a light page and white on a dark one. `--solid` is the main action, `--pick` the chosen option.
Components use only those, so they work on any surface in both themes. Every text pair is at least 4.5:1; keep it that way.

## Type

- **Dela Gothic One** (`--font-display`): headings, names, big numbers. One weight, 400. Never bold it.
- **Onest** (`--font-ui`): everything else. Also the names on the plates of a phone, where the display font is too wide.
- On touch screens and below 860px the small sizes (`--fs-00` to `--fs-2`) go up a step: nothing under 13px. Use the tokens,
  never px: the Text size setting (`data-text` on `<html>`) scales the root font size up to 125%.

## Shape and motion

- Panels 28px, fields 16px, everything you press is a capsule or a circle. The one exception is a choice that is
  drawn (`TileChoice`, 18px tiles): a rack for a game, the spread of the aim for a bot level. Only floating things cast a shadow.
- Motion answers the player: buttons deepen on hover, balls roll. `prefers-reduced-motion` is respected.
- The landing hero and the top of the bot panel on the home page (`HeroTable.tsx`) are playable tables. On the home page
  the rack is the chosen game's, and on phones there are no balls, only the title. Mark an element `data-cushion` and balls bounce off it.

## Layout

- Signed in: ball nav in a left rail (`data-rail`); at 860px and below, a bottom tab bar.
- Signed out: a plain top bar. `data-ground="red"` on `<main>` recolors the header.
  Next keeps pages you left in the document, hidden: any `:has()` that looks at the page must skip `display: none`.
- Home: who to play on top (the bot, and the red panel with friends, your own room and a friend's code), what is going on
  below. The two top panels are as tall as each other. At 760px and below a switch shows one of the two.
- HUD: capsules along the edges, center clear. The active player's plate turns red.
- Touch: everything you press is at least 44px. Sizes of thumb controls are multiplied by `--tk` (the Button size setting),
  and `data-lefty` on the HUD swaps the two sides. Upright, nothing may cover the cue ball while aiming.

## Avoid

Small labels above headings, colored strips on card edges, gradient text, emoji as icons, native form controls.
