# Still Water: brief

Everything here is a number or a rule. Every shot follows it.

## The film
- **Logline**: After a man folds a small paper boat into a woman's palm and rows away into luminous sepia mist, she returns to their weathered wooden jetty across turning autumn, winter, and spring seasons—until, in old age, the tide recedes into a vast glassy flat where she finds his half-buried skiff and memory reunites them in the light.
- **The takeaway (one line)**: Quiet devotion outlasts the turning of the seasons, carrying memory across still water until two lives walk back into the light together.
- **Audience and where it plays**: Adult/all-ages festival and quiet digital showcase audience (16:9 widescreen, wordless visual poem).

## Frame
- **Size**: 1920 × 1080 (16:9; draft 960 × 540), **24 fps** (with deterministic 12 fps paper-grain boil in code), **120.0 s** (`2,880` frames). Loops: no.
- **Language / dialogue**: Wordless — zero spoken narration, zero dialogue, zero lyrics. Only the end title `STILL WATER` appears in code during the Coda.
- **Lens and camera language**: Contemplative locked-off widescreen frames and ultra-slow, unhurried Ken Burns drifts (35–50 mm feel); vast unbroken negative space (pale sky, mirror water, snowfield, receded tidal flat) deliberately dwarfs tiny human silhouettes. Transitions favor quiet straight cuts between seasons/time jumps and soft luminous dissolves across memory thresholds.

## World
- **Palette (hex)**:
  - Warm off-white archival paper ground: `#EFECE4`
  - Earthy sepia mid-tones & washes: `#8C735B`, `#6B5344`
  - Deep espresso brown (man's coat, weathered timber): `#2B1E17`
  - Stark inky black (linework, shadows, deep winter water): `#14100E`
  - Misty pale blue (immense sky, coastal fog, winter light): `#C8D6DE`
  - **Single muted accent**: Slate-blue `#5A7385` — **strictly ONLY on the woman's dress** (fresh in youth, faded beneath a dark shawl/coat in middle and old age, glowing softly as the quiet heartbeat of color inside the stranded boat).
- **Light**: Diffused overcast coastal light filtering through luminous sepia-pale mist; soft low horizon luminescence; subtle charcoal smudge shadows with no harsh specular highlights. Shared across every generated still, video clip, and code overlay.
- **Materials and texture**: Faded, hand-tinted memory; minimalist tactile 2D ink-and-charcoal wash animation on textured warm off-white archival paper (`#EFECE4`), delicate dry-brush edges, and soft organic washes.
- **Grade (applied in code over everything)**: Unifying warm-paper/sepia wash tint (`soft-light` / `multiply` pass aligning Nano Banana stills and Omni clips), soft peripheral vignette, deterministic seeded 12 fps paper-grain boil (`mulberry32`), lifted espresso-inky black floor (`#14100E`), and final fade to `#EFECE4`.

## Type
- **Display face**: `Instrument Serif` (Regular 400; `assets/fonts/InstrumentSerif-Regular.woff2`, OFL). Used **exclusively** in code for the minimalist end title `STILL WATER` set off-center in the negative sky space during the Coda (`110.0–120.0 s`).
- **UI face**: `IBM Plex Mono` (500; `assets/fonts/PlexMono-500.woff2`, OFL) bundled for studio compliance; zero UI text appears on screen.
- **Title rule**: At most 2 words on screen (`STILL WATER`), held ≥ 5.5 s (well above `(words / 3) + 0.5 s`), drawn strictly in code—never generated inside any image or video clip.

## Makers
- **Nano Banana 2.1 (`image+code`)**: 14 stills at 2K (`16:9`) with character/location continuity anchored via `refs`. Owns painted atmospheric plates, vast negative-space compositions, and approved `first_frame` stills for every video clip. Animated in code with slow Ken Burns drifts, parallax mist layers, and deterministic seeded canvas leaves, snow, ripples, geese, and drifting paper boat.
- **Gemini Omni 1.1 Flash (`video+code`)**: 8 clips at 720p (`6–8 s` each, `62 s` total), each anchored by a Nano Banana `first_frame` still for organic living motion (folding the paper boat, rowing into sepia mist, wind fluttering her dress & setting the lantern, deep winter snowfall stance, elderly cane walk, curling into the stranded hull, silhouette emerging from mist as she rises young, walking together into pale light).
- **Lyria 3 (`lyria-3-pro-preview`) + procedural foley (`sfx.mjs`)**: 3–4 instrumental music takes measured via `beats.py`, paired with procedural water lapping, coastal mist wind, dry autumn leaves, muffled winter footsteps, timber creaks, paper-fold rustle, and deliberate pockets of near-silence.
- **Code compositor (`index.html`, `src/film.js`)**: Pure `window.seek(t)` time-function owning the 120.0 s assembly, seasonal pacing (something evolving every 2–4 s), unified grade, procedural atmospheric layers, and code-only end title.

## Sound
- **Voice**: None (completely wordless).
- **Music**: Lyria 3 (`lyria-3-pro-preview`), `"Instrumental, no vocals"`, sparse intimate solo felt piano + expressive solo cello, subtle room/vinyl warmth, meditative ~68 BPM slow waltz/rubato pulse evolving from delicate piano (Act I) → cello ache (Act II) → tender harmonic swell (Act III) → fading single notes (Coda).
- **Effects**: Gentle water lapping against pilings, coastal mist/wind, crisp paper-folding rustle, dry autumn leaves, muffled winter snow footsteps, weathered jetty timber creaks, and breathing pockets of near-silence; hits aligned to `beats.json`.
- **Loudness**: `-14 LUFS` integrated, `-1 dBTP` true peak.

## Budget
- **Paid generation cap**: `$10.00` (target `~$6–$8`: ~$0.71 for 14 × 2K Nano Banana stills + ~$6.20 for 62 s of 720p Omni Flash clips + a few cents for Lyria 3 takes, leaving ~$3 headroom for Gate 2/3 re-rolls).
- **Render time cap**: `2.0 h` (code capture at `--sub 1` estimated under 5 min).

## Seven-Beat List
1. **0.0–13.5 s — Act I: The Paper Boat**: Vast misty pale sky and mirror water dwarf two silhouettes on a long weathered wooden jetty (espresso coat, muted slate-blue dress); he folds a tiny off-white paper boat and places it in her palm.
2. **13.5–24.0 s — Act I: Departure into Mist**: He steps into his narrow wooden skiff and rows out into luminous sepia mist until he vanishes; concentric ripples flatten back into unbroken mirror-glass while she stands alone.
3. **24.0–41.0 s — Act II: Autumn Wind & Lantern**: Returning in autumn gusts, dry sepia leaves sweep the water as her slate-blue dress flutters in vast negative space; she sets a small lantern on a piling as twilight deepens.
4. **41.0–68.0 s — Act II: Deep Winter & Spring Thaw**: Stark off-white snow blankets the shore against dark inky water and immense pale-blue sky, her slightly stooped figure wrapped in a dark shawl over the faded slate-blue hem; spring thaw lifts mist over melting ice as tiny ink geese glide across the empty sky.
5. **68.0–92.5 s — Act III: The Receded Tide & Stranded Boat**: Years later, the elderly woman walks slowly down the empty jetty with a cane, steps onto a vast glassy tidal flat, finds the weathered rowboat half-buried in smooth wet sand, rests her hand on the bow, and curls gently inside—her slate-blue dress the single quiet heartbeat of color.
6. **92.5–110.0 s — Act III: Memory & Reunion**: Mist swirls softly around the hull; a second silhouette in an espresso-brown coat walks out of the luminous pale light; she rises young again in hand-tinted memory, and the two tiny figures walk together into the pale sky and glassy water.
7. **110.0–120.0 s — Coda: Still Water**: Wide shot of the empty jetty and vast glassy water; a single tiny paper boat drifts slowly across the mirror surface as the minimalist serif title `STILL WATER` appears off-center in the negative space (drawn in code) and fades to warm off-white paper grain (`#EFECE4`).

## Always banned
- `CLAUDE.md` defaults: centered title on a gradient; everything fading in; corner labels and frame borders; glow on UI chrome; generic particle bursts; linear easing on anything the eye follows; things scaling up from zero; invented quotes, numbers, or product screens.
- **No text in generated media**: strictly zero text, letters, numbers, logos, signatures, or watermarks inside any Nano Banana image or Gemini Omni video clip (`STILL WATER` is drawn strictly in code).
- **Strict single-accent color discipline**: slate-blue (`#5A7385`) appears **ONLY** on the woman's dress (and hem); ban bright, neon, saturated, or extra accent colors anywhere in backgrounds, props, sky, lantern glow, or costumes.
- **No narration, dialogue, or vocals**: completely wordless film and strictly instrumental score.
- **No non-deterministic animation**: strictly `window.seek(t)` and `mulberry32` seeded noise (never `Math.random()`, CSS transitions, or `requestAnimationFrame` in render mode).
- **No crowded frames**: preserve vast breathing negative space dwarfing the human figures; never render glossy 3D/photoreal textures over the hand-tinted ink-and-charcoal wash paper aesthetic.
