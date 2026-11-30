# Still Water: review log

One entry per critique round: what was reviewed, scores (1–10), the three worst problems with
timestamps, and the fixes. Stop when every score is 8 or more.

| round | reviewed | hook | clarity | composition | light | motion | continuity | type | sound | technical |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 (stills) | 14 NB stills + 3 code-composited 1080p stills (`3.00`, `53.00`, `115.50`) + `take3_measured_pulse.mp3` / `beats.json` | 9 | 9 | 9 | 9 | n/a | 9 | 10 | n/a | 9 |
| 2 (draft v1) | `out/draft.mp4` (`960x540`), `contact.png`, `phone.png`, `strip_{7.50,36.00,95.00}.png`, `prep/look/*`, `out/wave.png` | 9 | 9 | 9 | 8 | 8 | 7 | 9 | 9 | 7 |
| 3 (draft v2) | `out/draft.mp4` (`960x540`), `contact.png`, `phone.png`, `strip_{21.80,90.60,98.60,109.60}.png` | 9 | 9 | 9 | 9 | 9 | 8 | 9 | 9 | 9 |

## Round 1 (stills)
- **Reviewed:**
  - All 14 Nano Banana 2K stills (`assets/gen/images/s01_jetty_wide.jpg` .. `s14_coda_paper_boat.jpg`; 0 re-rolls).
  - Rendered 1920x1080 code-composited stills: `out/still_3.00.png`, `out/still_53.00.png`, `out/still_115.50.png` (plus verification frames at `36.00 s` and `63.00 s`).
  - Music beat grid: `beats.json` / `audio/music/take3_measured_pulse.mp3`.
- **Selected key stills:**
  1. `assets/gen/images/s01_jetty_wide.jpg` — Hook 9, Clarity 9, Composition 9, Light 9, Continuity 10, Technical 10 (world/costume anchor, vast `#C8D6DE`/`#EFECE4` negative space, `#5A7385` strictly on dress).
  2. `assets/gen/images/s12_reunion_mist.jpg` — Clarity 9, Composition 9, Light 9, Continuity 9, Technical 9 (stranded rowboat continuity, muted slate-blue dress heartbeat, espresso coat silhouette emergence).
  3. `out/still_115.50.png` — Clarity 9, Composition 10, Light 9, Continuity 10, Type 10, Technical 9 (`Instrument Serif` `STILL WATER` off-center in upper-left sky balancing code-inked paper boat on open right mirror water, 12 fps paper boil & sepia vignette).
- **Pre-handoff compositor polish already applied & verified (`src/film.js`):**
  1. Replaced circular blotches in `paperBoil()` with pixel-level warm cotton tooth + hair-fine micro-fibers (`3.00`, `53.00`, `115.50`).
  2. Repositioned Coda paper boat (`110.2–118.4 s`) onto unobstructed open mirror water right of the jetty tip and set `STILL WATER` off-center in upper-left sky space (`115.50`).
  3. Replaced flat leaf ellipses with pointed hand-inked sepia leaves (`36.00`), brightened winter snowflakes against pale sky (`53.00`), and enlarged spring geese wingspan for 360 px legibility (`63.00`).
- **Worst three (Gate 3 / Stage 4 forward watch items; all Round 1 scores >= 9):**
  1. **32.0–41.0 s (`s05`):** Verify `coverPoint` lantern glow stays pixel-locked to the resting lantern on `s05_autumn_lantern_wide.jpg` across draft motion frames.
  2. **92.5–100.5 s (`c07_reunion_rise`):** Inspect first/middle/last frames and motion strip in Gate 3 to ensure smooth aging reversal from curled figure to young silhouette without morphing artifacts.
  3. **0.0–120.0 s (beat sync):** Snap Act I/Coda visual & foley cues to `beats.json.hits` (`0.53–118.41 s`) and Act II–III cuts/cues to `beats.json.beats` (`27.53–110.32 s`).
- **Fixes:** No Gate 2 re-rolls required (every score >= 9). Proceed to Gate 3 video generation, `prep.py` clip extraction, and beat-grid alignment once approved.

## Round 2 (draft v1)
- **Reviewed:** `out/draft.mp4` (120.00 s, 960x540, 24 fps), `out/review/contact.png`, `out/review/phone.png`, `out/review/strip_7.50.png`, `out/review/strip_36.00.png`, `out/review/strip_95.00.png`, `prep/look/*.png`, `prep/clips/*`, `out/wave.png`.
- **Worst three:**
  1. **98.75–100.5 s (`s12` `c07_reunion_rise`):** Frames `f150–f174` introduce a double-exposure ghost inside her dress (`f155`) and transparent hull ghost (`f165`) before snapping to `s13`.
  2. **90.6–93.1 s (`s11` `c06_boat_rest`):** Starting around `f150` (`90.75 s`), grey/blue brush tendrils appear in the upper sky, and `91.9–93.1 s` transitions abruptly from upright sitting to curled sleep.
  3. **108.5–111.0 s (`s13->s14`) & 21.5–24.0 s (`s03`):** `109.4–110.6 s` ghost-dissolves the dark jetty over `c08` watercolor cloud blobs (`paperDip` bloom peaked at `0.52`), and `s03` (`21.5–24.0 s`) leaves the faint skiff frozen on the right (`mistVeil` reached only `0.24`).
- **Fixes (applied in `src/film.js`):**
  1. Capped `c07_reunion_rise` at `maxFrame: 147` (`98.625 s`, `1.00 -> 1.02` gentle push) and moved `T.dissolves.s12_s13` to `[98.4, 100.5]` with a soft `#EFECE4` veil so `f150–f174` never appear.
  2. Capped `c06_boat_rest` at `maxFrame: 144` (`90.50 s`, `1.00 -> 1.02` hold), added a clean `#EFECE4`/`#C8D6DE` upper-sky gradient wash (`y < 0.48`, `90.0–92.8 s`), and widened `T.dissolves.s11_s12` to `[90.2, 92.8]`.
  3. Capped `c08_together_horizon` at `maxFrame: 168` (`107.5 s`), removed the `s13->s14` cross-dissolve in favor of a full warm `#EFECE4` archival paper breath (`0 -> 0.98` across `108.0–109.6 s`, holding through the `110.0 s` cut, easing `0.98 -> 0` across `110.2–111.4 s`), and ramped `s03` right-side mist (`x = 0.50..1.00`) up to `0.90` by `23.5 s` as `drawWaterRipples` settles to mirror-glass.

## Round 3 (draft v2)
- **Reviewed:** `out/draft.mp4` (120.00 s, 960x540, 24 fps, `-14.0 LUFS`), `out/review/contact.png`, `out/review/phone.png`, `out/review/strip_21.80.png`, `out/review/strip_90.60.png`, `out/review/strip_98.60.png`, `out/review/strip_109.60.png`.
- **Verified fixes:**
  1. `strip_98.60.png`: Capping `c07_reunion_rise` at `f147` (`98.625 s`) + `[98.4, 100.5]` dissolve eliminates the `f150–f174` double-exposure dress/hull ghosting and jump cut.
  2. `strip_90.60.png`: Capping `c06_boat_rest` at `f144` (`90.50 s`) + upper-sky wash + `[90.2, 92.8]` memory dissolve removes sky brush tendrils and smooths the upright-to-curled transition.
  3. `strip_109.60.png` & `strip_21.80.png`: Full warm `#EFECE4` archival paper breath (`108.0–111.4 s`) eliminates `s13->s14` cloud/jetty ghosting, and `s03` right-side mist ramp (`0.90` by `23.5 s`) cleanly dissolves the receding skiff while ripples settle to mirror-glass.
- **Worst three:** None blocking — minor residual double-exposure translucency during the deliberate memory cross-dissolves (`~92.0 s`, `~100.0 s`) fits the hand-tinted memory transition aesthetic.
- **Fixes:** Every score is `>= 8` across `3` logged rounds (`1` stills + `2` draft rounds); ready for Gate 3 approval and 1080p final build.
