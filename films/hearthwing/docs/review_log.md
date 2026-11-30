# Hearthwing — Director Critique Log

## Round 1 (`out/draft.mp4` — 60.0 s, 960×540)
Reviewed `out/review/contact.png`, `phone.png`, and fast-motion strips `strip_22.80`, `strip_33.20`, `strip_42.30`, `strip_54.00`.

### Scores (1–10)
- **Hook (0–3 s):** 5.5 — Kagutsu's folded wing and leg stick awkwardly straight up out of the snow crag at 1–3 s while the head is buried low.
- **Clarity:** 8.5 — 5-movement arc (Dawn → Pass → Storm → Dusk Call → Night Flight) reads unmistakably even at 360 px phone size.
- **Composition:** 8.0 — Valley, Cloud Entry, Dusk Call, Dusk Wide, and Night 4-Dragon Flight are strong; Storm Squall (25–29 s) coils too tightly in-place.
- **Light & Material:** 8.0 — Cel shading and hand-inked scales look theatrical; lightning flash at 31 s (`f740`) blows the whole front of the dragon chalk-white instead of carving a backlit white cel rim.
- **Motion:** 7.0 — Smooth across Cloud Entry (`22.8 s`), Breakthrough (`33.2 s`), and Night (`54.0 s`), **BUT** Bezier interpolation across shot cut boundaries caused a jarring 2-frame contortion right before the Dusk hard cut (`strip_42.30.png`, frames 1019–1020!).
- **Continuity Across Makers:** 8.5 — Blender cel dragons integrate beautifully over the 6 Nano Banana gouache plates.
- **Type:** 7.5 — End title `Hearthwing` (`56–59 s`) slightly loses contrast against the lower-left cloud edge at 360 px.
- **Sound Sync:** 9.0 — `-14.0 LUFS` / `-4.0 dBTP`, true digital silence verified at `42.5–45.1 s`.
- **Technical:** 7.5 — Zero flicker within shots, clean 3D cloud occlusion, one harmless `favicon.ico` 404, plus the cut-boundary interpolation glitch.

### Worst 3 Problems Fixed in Round 1
1. **Cut-boundary spine contortion (`f1019–1020`, `strip_42.30.png` & all shot boundaries):** Keyed exact shot end frames (`312, 468, 600, 768, 888, 1020`) and forced `CONSTANT` interpolation on all dragon `Ctrl_body`, wing, mouth, and root F-curves across cuts.
2. **Weak opening hook (`0–4.5 s`):** Replaced buried Dawn start with a regal upright coiled perch cleanly on top of the snowy crater crag beside the stone lantern, rising cleanly into sunrise flight.
3. **Storm Squall pretzel coil (`25–30 s`) & blown-out front lightning (`31 s`):** Straightened `squall_path` into a strong forward diagonal battle flight and moved the lightning point-lights behind/above-side at `95,000 W` so strikes carve razor-sharp backlit white cel rims instead of washing out the chest. Also added a subtle dark atmospheric scrim behind the `Hearthwing` end title (`src/film.js`) and inline empty favicon (`index.html`).

## Round 2 (`out/draft.mp4` after Round 1 fixes)
Reviewed updated `contact.png`, `phone.png`, `strip_0.50`, `strip_28.90`, `strip_42.30`.

### Scores (1–10)
- **Hook (0–3 s):** 9.0 — Regal waking pose cleanly on top of snow crag beside temple lantern (`strip_0.50.png`).
- **Clarity:** 9.0 — Every movement reads cleanly at desktop and 360 px phone scale.
- **Composition:** 8.5 — Dawn, Valley, Cloud Entry, Breakthrough, Dusk, and Night all balanced; first ~1.5 s of Storm (`25.0–26.0 s`) and Night (`47.0 s`) show a brief clamped tail bunching at shot entry.
- **Light & Material:** 8.5 — Lightning flash at `28.9–29.3 s` now carves crisp rim light without chest blowout, though one lit background storm puff behind Kagutsu looks slightly spherical.
- **Motion:** 8.5 — Cut-boundary contortion at `42.5 s` (`strip_42.30.png`) is 100% eliminated; hard cut on silence is razor-clean.
- **Continuity Across Makers:** 9.0
- **Type:** 9.0 — `Hearthwing` title reads crisply over the lower-left dark scrim even at 360 px.
- **Sound Sync:** 9.0
- **Technical:** 9.0 — Zero console errors, zero flicker, clean 3D occlusion.

### Worst 3 Problems Fixed in Round 2 (leading to Round 3 verification)
1. **Clamped tail bunching on shot entry (`13.0 s`, `19.5 s`, `25.0 s`, `47.0 s`):** Removed `clamp()` on flight path `u` so backward arc-length sampling extrapolates smoothly before `t0`, keeping dragons fully outstretched in flight from the very first frame of every shot.
2. **Round lit storm cloud lobe (`strip_28.90.png`):** Flattened vertical aspect (`sz=0.52`) and boosted billow displacement on `CloudTunnel_S04` so lightning illuminates rugged horizontal thunderhead strata instead of a round puff.
3. **Breakthrough flame jaw lock (`34.0 s`) & end title hold (`59.0 s`):** Snugged flame origin `-12 px` deeper into `Kagutsu.mouth` and synced title fade-out smoothly with the final dip to black.

## Round 3 (`out/draft.mp4` after Round 2 fixes — READY FOR FINAL 1080p)
Reviewed `contact.png`, `strip_25.00`, `strip_28.90`, and `strip_47.00`.

### Final Scores (1–10)
- **Hook:** 9.0 — Strong regal Dawn waking pose beside stone lantern on frame 1.
- **Clarity:** 9.5 — Every movement, dragon silhouette, and emotional turn reads clearly across all 30 tiles.
- **Composition:** 9.0 — All 4 flight entries (`13.0`, `19.5`, `25.0`, `47.0 s`) enter smoothly outstretched; Night 4-dragon staging under the full moon is balanced and spacious.
- **Light & Material:** 9.0 — Stratified storm thunderheads catch silver lightning cleanly (`strip_28.90.png`) while Kagutsu holds crisp backlit cel rim highlights; 3-band sky-tinted *kage* holds across all 5 lighting worlds.
- **Motion:** 9.0 — Smooth serpentine Spline-IK swimming, asymmetric wingbeats, zero cut-boundary contortion, crisp 1-frame Dusk hard cut.
- **Continuity Across Makers:** 9.0 — Seamless blend between Blender EEVEE cel dragons, Nano Banana 2K gouache plates, and tracked 2D cel fire/ember/beacon FX.
- **Type:** 9.0 — Minimal `Hearthwing` end title crisp and balanced over the lower-left ridge scrim.
- **Sound Sync:** 9.0 — `-14.0 LUFS`, `-4.0 dBTP`, true digital silence verified at `42.50–45.10 s`.
- **Technical:** 9.5 — Zero console errors, zero flicker, clean 3D Z-buffer cloud occlusion.

All categories ≥ 9.0/10. Approved for full **1920×1080** final build and determinism verification.
