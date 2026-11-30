# The Long Shore: review log

One entry per critique round: what was reviewed, scores (1–10), the three worst problems with
timestamps, and the fixes. Stop when every score is 8 or more.

| round | reviewed | hook | clarity | composition | light | motion | continuity | type | sound | technical |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 8x 1080p stills (`6.00..115.50 s`, pre-fix) | - | <8 | <8 | <8 | - | - | - | - (Gate 3) | <8 |
| 2 | 8x 1080p stills (`6.00..115.50 s`, post-fix) | 9.0 | 8.5–9.5 | 8.5–9.5 | 8.5–9.5 | 8.5–9.0 | 9.0–9.5 | 9.5 | - (Gate 3) | 9.0–9.5 |
| 3 | `out/draft.mp4` v1 (`960x540`), `wave.png`, sheets/strips (`18,33,98 s`) | 9.0 | 8.0 | 7.0 | 8.5 | 7.0 | 7.5 | 9.0 | 9.0 | 7.5 |
| 4 | `out/draft.mp4` v2 (`960x540`), `wave.png`, sheets/strips (`13.6,18,33,98 s`) | 9.0 | 9.0 | 9.0 | 9.0 | 8.8 | 9.0 | 9.5 | 9.0 | 9.0 |

## Round 1 (stills)
- Reviewed (`1920x1080` pure-code stills): `out/still_6.00.png`, `out/still_20.00.png`, `out/still_35.00.png`, `out/still_49.00.png`, `out/still_63.00.png`, `out/still_77.00.png`, `out/still_96.00.png`, `out/still_115.50.png` (flagged < 8/10 across several stills prior to fixes).
- Worst three:
  1. `0:06–1:17` (`still_6.00`, `still_63.00`): Giant diagonal embankment wedge (`shoreEdgeX` dropping to `320, 1140`) crowded lower-half bay reflections, plus thick `22–48 px` dark winter edge stripe & left-horizon strip in `still_63.00`.
  2. `0:06–1:36` (`still_77.00`, `still_6.00`, `still_49.00`, `still_96.00`): Bright oval snow-sausage ribbons and outlined water ice-floe ovals in `still_77.00`; single localized left-crown willow grey halo in `still_6.00`/`20.00`; sparse ~12 needle-like rain streaks in `still_49.00`; stray lone right-edge reed sticks (`x = 1750..1940`) in `still_96.00`.
  3. `1:36–1:55` (`still_96.00`, `still_115.50`): Thin-leg trouser outline halo & overly bright `#DDD5C7` faces in `drawMan` (`still_96.00`); sparse Coda willow (`leafDensity: 0.28`) and dot-like Coda falling leaf whose outer ripple grazed the spit tip (`still_115.50`).
- Fixes:
  - `src/world.js` (`@ink-artist`): Replaced diagonal wedge with horizontal coastal spit (`shoreBottomY` `y ≈ 786..744` tapering to `1262, 708`) opening mirror reflections across the lower bay; layered internal bank charcoal/sepia wash contours; replaced winter thick edge stripe with delicate `3–5 px` broken ink/earth waterline; swapped `still_77.00` oval thaw stickers for ragged low-contrast feathered snow-melt washes + translucent water shimmer wisps; distributed willow crown wash across `x: -12..+138` (`alpha: 0.08–0.105`); upgraded twilight rain to ~185 fine 3-plane ink strokes + soft open-water impact rings; tightened `drawTidalReeds` into grounded clustered coastal tufts.
  - `src/figures.js` (`@animator`): Deepened `drawMan` trouser wash with fuller thigh/shin taper (`edgeBloom: 0.04`, soft `alpha: 0.44–0.48`) and unified faces/hands to muted warm sepia-paper `#CEC3B1`.
  - `src/film.js` (`@director`): Removed right-side `drawTidalReeds` call in `s07`; set Coda willow `leafDensity: 0.46`; reshaped `drawCodaLeaf()` into a slender 12 px curved willow leaf landing cleanly in open water (`1388, WATER_Y+18`) with concentric ripple clear of the spit tip.

## Round 2 (stills + Gate 2 determinism/budget check)
- Reviewed: Re-rendered all 8 `1920x1080` stills via `tools/still.mjs`, `plan.py` (exit 0), `music_lyria.py --dry-run` (exit 0), determinism audit (`Math.random` = 0, webdriver-guarded `requestAnimationFrame`), and `$0.00` spent (`shots.json` absent, `audio/` & `assets/gen/` empty, `#5A7385` strictly on dress).
- Per-still Round 2 scores (all `>= 8/10`, Gate 2 passed):
  - `out/still_6.00.png` (s01): `9.0/10` (`hook:9, composition:9, clarity:9, light:9, continuity:9, technical:9`) — standout
  - `out/still_20.00.png` (s02): `9.0/10` (`composition:9, clarity:9, light:9, motion:9, continuity:9, technical:9`)
  - `out/still_35.00.png` (s03): `9.0/10` (`composition:9, clarity:9, light:9, motion:9, continuity:9, technical:9`)
  - `out/still_49.00.png` (s04): `8.8/10` (`composition:8.5, clarity:8.5, light:9, motion:8.5, continuity:9, technical:9`)
  - `out/still_63.00.png` (s05): `8.9/10` (`composition:9, clarity:9, light:9, motion:8.5, continuity:9, technical:9`) — standout
  - `out/still_77.00.png` (s06): `8.7/10` (`composition:8.5, clarity:8.5, light:8.5, motion:8.5, continuity:9, technical:9`)
  - `out/still_96.00.png` (s07): `9.3/10` (`composition:9.5, clarity:9, light:9.5, motion:9, continuity:9, technical:9.5`) — standout
  - `out/still_115.50.png` (s08): `9.5/10` (`composition:9.5, clarity:9.5, light:9.5, type:9.5, continuity:9.5, technical:9.5`) — standout
- Worst three: None below `8/10` (all remaining refinements are optional Gate 3 motion/grade polish).
- Fixes: Ready for Gate 3 (480p motion draft + Lyria score/foley mix + video review rounds).

## Round 3 (`out/draft.mp4` v1 + mixed audio)
- Reviewed: `out/draft.mp4` (`960x540`, `24 fps`, `2880 frames`, `120.00 s`, `-14.0 LUFS`, `LRA 7.2 LU`, `-1.8 dBFS` true peak), `out/wave.png`, `out/review/contact.png`, `out/review/phone.png`, `out/review/strip_18.00.png`, `out/review/strip_33.00.png`, `out/review/strip_98.00.png`.
- Worst three:
  1. `98.00–105.90 s` (`contact.png [4,1] 102.0 s`, `phone.png [2,2] 100.0 s`): `s07` pan pushed `camCx` to `1375` (`right edge ≈ 2298 px`), exceeding `skyWash`, `drawSkyAndBay`, and `mistBand` width and exposing a vertical blank paper bar on the right margin.
  2. `28.0, 42.0, 56.0, 70.0, 84.0, 106.0 s` (`contact.png [1,4]`, `[2,5]`, `[4,2]`, `phone.png [0,3]`, `[2,0]`): Heavy `seamBreath` (`peak: 0.84–0.96`, `halfWin: 0.55–0.75 s`) created >1 s blank paper flashes at every cut.
  3. `13.96–14.00 s` (`s01->s02` boarding teleport) & `98.00–98.60 s` (`strip_98.00.png` hull-exit snap): Man teleported 74 px from embankment (`1252`, `alpha: 0.6`) into boat thwart (`1326`) at `14.00 s`; `inHull = u < 0.45` snapped dress front-of-hull mid-strip while `dir` flipped `-1 -> +1` (`s07`).
- Fixes:
  - `src/ink.js` & `src/world.js` (`@ink-artist`, #77): Extended X-overscan to `[-450, DESIGN_W + 650]` across `skyWash`, `mistBand`, `drawMirrorReflection`, `drawSkyAndBay`, and `drawEmbankment`.
  - `src/figures.js` (`@animator`, #76): Added `drawMan` `pose: 'board'` (`phase: 0..1`) settling pixel-identical to `pose: 'row', phase: 0`; refined `riseYoung` for consistent `dir: 1` inside hull until `phase = 0.58` and stepping cleanly over stern rim; enabled `walkTogether` leg stride in `drawWoman`.
  - `src/film.js` (`@director`, #80): Eased `s07` `camCx` pan (`+130 -> +65`), dialed `seamBreath` to whisper/mist (`0.32/0.28` seasonal, `0.42/0.44` transitions), wired `s01` boarding (`pose: 'board'`) + tether untie (`11.4–12.55 s`), and fixed `s07` `riseYoung` (`dir: 1`, `inHull = u < 0.58`, stern gunwale lift arc onto silt `1256`).

## Round 4 (`out/draft.mp4` v2 + sheets/strips)
- Reviewed: Rebuilt `out/draft.mp4` (`960x540`, `24 fps`, `2880 frames`, `120.00 s`, `-14.0 LUFS`, `LRA 7.2 LU`, `-1.8 dBFS` true peak), `out/wave.png`, `out/review/contact.png`, `out/review/phone.png`, `out/review/strip_13.60.png`, `out/review/strip_18.00.png`, `out/review/strip_33.00.png`, `out/review/strip_98.00.png`.
- Scores (all `>= 8/10`, Gate 3 passed): `hook: 9.0`, `clarity: 9.0`, `composition: 9.0`, `light: 9.0`, `motion: 8.8`, `continuity: 9.0`, `type: 9.5`, `sound: 9.0`, `technical: 9.0`.
- Worst three: None below `8/10` (all 3 Round 3 defects cleanly resolved with zero audio drift).
- Fixes: Gate 3 Motion Draft & Critique complete; ready for Gate 4 (`1080p` `final.mp4` render) upon user approval.
