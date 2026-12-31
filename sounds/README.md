# Room sounds

Every hit in the room is a real recording. `build.py` cuts the takes out of their sources, matches
their loudness and packs them into `web/public/sounds/room.pack` (an MP3 by another name, because
download managers grab `.mp3` requests) and `web/src/game/systems/clips.json` (where each take is).
What plays when a thing hits a surface is decided in `web/src/game/systems/impacts.ts`.

Rebuild with `python sounds/build.py` from the repository root (needs numpy and ffmpeg). It downloads
the sources the first time and keeps them in `target/sounds`.

## Sources

All CC0 1.0 (public domain), so no credit is required. Thank you anyway:

- [BigSoundBank](https://bigsoundbank.com) by Joseph Sardin: sounds 0043, 0134, 0148, 0214, 0230, 0387, 0401, 0516, 0548, 0572, 0584, 0630, 0771, 0801, 1022, 1048, 1049, 1092, 1221, 1222, 1223, 1224, 1266, 1355, 1356, 1357, 1358, 1360, 1393, 1394, 1410, 1411, 1412, 1488, 1489, 1529, 1530, 1531, 1935, 1936, 1937, 2690, 2821, 3069.
- [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney.
- [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) and
  [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) on OpenGameArt.

From Freesound:

- [Hitting pool balls](https://freesound.org/s/709674/) by rvdw2004
- [Hitting Pool Ball](https://freesound.org/s/655354/) by jadevelloza
- [Pool_Table_Ball_Hit](https://freesound.org/s/443067/) by AmberdeMeillon
- [Pool Break](https://freesound.org/s/732672/) by LewisEmmott5
- [Billiard ball in the hole 2](https://freesound.org/s/732801/) by MaoDin204
- [pool ball falling](https://freesound.org/s/441857/) by Yarmonics
- [pool-ball-bounce-off-rail](https://freesound.org/s/42364/) by `mccarthy@bedmas.com`
- [dart hits](https://freesound.org/s/62455/) by bsumusictech
- [Darts](https://freesound.org/s/540132/) by aidansamuel
- [Big Pillow Hit](https://freesound.org/s/388021/) by saturdaysoundguy
- [Medium Pillow Hit](https://freesound.org/s/388031/) by saturdaysoundguy
- [Loud Pillow Hit 2](https://freesound.org/s/388035/) by saturdaysoundguy
- [Pillow hit](https://freesound.org/s/108521/) by bsmacbride
- [Rubberchicken](https://freesound.org/s/628157/) by Rufus.mack
- [spitting](https://freesound.org/s/364979/) by Gutek
- [Spit 2](https://freesound.org/s/452170/) by bananplyte
- [Spit 3](https://freesound.org/s/452171/) by bananplyte
