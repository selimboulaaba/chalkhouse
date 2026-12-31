# Chalkhouse logo: the door ball

A pool ball standing like a house. The doorway is open and the cue ball is in it. It is also the "o" of the wordmark.

- **Symbol** (`chalkhouse-symbol*.svg`): nav, avatars, app icon. Use `-small` below 24px.
- **Wordmark** (`chalkhouse-wordmark-*.svg`): `dark` for dark grounds, `red` for red, `light` for white, `black`/`white` for one color.
- Keep clear space of one cue ball (the white dot) on every side. Smallest wordmark height: 16px.
- Don't stretch, outline, tilt or shade it, and don't put the ball on a photo without a flat field behind it.
- `export/` has the favicons and app icons.

Everything, including `web/src/ui/logoPaths.ts` and the web icons, is generated: run `python brand/src/build.py`
from the repository root. Letters come from Dela Gothic One (SIL Open Font License, `src/OFL.txt`).
