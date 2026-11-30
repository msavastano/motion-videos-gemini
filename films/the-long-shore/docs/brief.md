# The Long Shore: brief

Everything here is a number or a rule. Every shot follows it.

## The film
- **Logline**: After a tall man in an espresso coat rows out into luminous coastal mist from beneath a solitary crooked willow, a young girl in a muted slate-blue dress returns along the long embankment across girlhood, autumn gusts, twilight rain, stark winter snow, and bent old age—until the sea recedes into a vast glassy tidal flat where she finds his half-buried rowboat and memory reunites them in the pale light.
- **The takeaway (one line)**: Quiet devotion outlasts the turning seasons along an endless shore until the sea recedes and memory reunites two silhouettes in the light.
- **Audience and where it plays**: Adult/all-ages festival and quiet showcase audience (16:9 widescreen, wordless 100% pure-code 2D ink animation).

## Frame
- **Size**: 1920 × 1080 (16:9; draft 960 × 540), **24 fps** (with deterministic 12 fps hand-drawn ink/paper boil), **120.0 s** (`2,880` frames). Loops: no.
- **Language / dialogue**: Wordless — zero narration, zero dialogue, zero lyrics. Only the minimalist serif end title `THE LONG SHORE` appears in code during the Coda (`106.0–120.0 s`).
- **Lens and camera language**: Contemplative horizontal widescreen compositions with gentle lateral pans and slow contemplative camera drifts (35–50 mm feel); 75–85% vast unbroken negative space (sky, glassy bay, tidal flat, winter snowfield) deliberately dwarfing tiny human silhouettes; transitions via calm dissolves and warm `#EFECE4` archival paper breaths.

## World
- **Palette (hex)**:
  - Warm off-white archival paper ground: `#EFECE4`
  - Earthy sepia washes & timber: `#8C735B`, `#6B5344`
  - Deep espresso brown (man's coat, willow bark, rowboat): `#2B1E17`
  - Stark inky black (calligraphic linework, winter water, shadows): `#14100E`
  - Misty pale blue (vast open sky, winter air, mist): `#C8D6DE`
  - **Single muted accent**: Slate-blue `#5A7385` — **strictly ONLY on the girl/woman's dress** (vibrant-yet-muted in childhood/youth, faded beneath a dark shawl/coat in middle and old age, glowing quietly inside the stranded rowboat).
- **Light**: Diffused overcast coastal light filtering through luminous mist; soft pale sky luminescence; delicate stippled charcoal shadow smudges and wet mirror reflections.
- **Materials and texture**: Faded, hand-tinted memory; minimalist tactile 2D ink-and-charcoal wash animation on textured warm off-white archival paper (`#EFECE4`) — boiled calligraphic Bezier ink strokes (12 fps), stippled brush washes (never flat solid polygons), feathered charcoal smudges, and cached 12 fps cotton paper texture.
- **Grade (applied in code over everything)**: Cached 3-variant 12 fps archival paper texture boil (`multiply`), soft espresso-sepia edge vignette, deterministic fine grain (`mulberry32`), and warm `#EFECE4` archival paper opening/closing fades.

## Type
- **Display face**: `Instrument Serif` (Regular 400; `assets/fonts/InstrumentSerif-Regular.woff2`, OFL). Used **exclusively** in code for the minimalist end title `THE LONG SHORE` placed off-center in negative sky space during the Coda (`110.5–118.2 s`).
- **UI face**: `IBM Plex Mono` (500; `assets/fonts/PlexMono-500.woff2`, OFL) bundled offline; zero UI text appears on screen.
- **Title rule**: 3 words (`THE LONG SHORE`), held >= 6.5 s (well past `(words / 3) + 0.5 s`), drawn strictly in code.

## Makers
- **100% Pure-Code 2D Canvas (`method: "code"`)**: Zero AI-generated images, zero AI-generated video clips (`$0.00` picture generation).
  - `src/ink.js`: Boiled calligraphic Bezier ink strokes (`12 fps`), stippled/watercolor wash fills, charcoal smudge shadows, sky washes, mirror reflections with ripple displacement, and 12 fps archival cotton paper grade.
  - `src/world.js`: Parameterized embankment spline (`dikeY`), crooked wind-sculpted willow across seasons, tidal flat & reeds, rain + ripples, winter snow, migrating birds, footprints, and autumn leaves.
  - `src/figures.js`: Articulated silhouette rigs (`drawMan`, `drawWoman` across `age 0.0 -> 1.0`, physics-driven `#5A7385` dress cloth, `drawBicycle`, `drawRowboat`).
  - `src/film.js`: Pure `window.seek(t)` 8-scene choreography (`0.0–120.0 s`), camera motion, transitions, and Coda typography.
- **Music & Sound (`music_prompt.json` / `docs/sound_plan.md`)**: Sparse solo felt piano + expressive solo cello (`lyria-3-pro-preview` 4-take spec or `$0.00` procedural `score.py` fallback) + deterministic coastal foley (`audio.py`) with deliberate *ma* silence pockets, mixed to `-14 LUFS`.

## Sound
- **Voice**: None (completely wordless).
- **Music**: Sparse intimate solo felt piano + expressive solo cello (~66–70 BPM slow waltz/rubato, `"Instrumental, no vocals"`), progressing from sparse piano (Act I) → cello ache & wind (Act II) → warm harmonic swell (Act III) → fading single notes (Coda).
- **Effects**: Gentle bay water lapping, wind gusts, rhythmic oar strokes & drips, bicycle spoke/gravel hum, fine ink rain patter, muffled winter footsteps, creaking stranded boat hull, single leaf drop ripple in Coda, deliberate *ma* silence pockets.
- **Loudness**: `-14 LUFS` integrated, `-1 dBTP` true peak.

## Budget
- **Paid generation cap**: `$1.00` (`$0.00` picture generation; optional few cents for Lyria takes if approved, or `$0.00` with procedural `score.py`).
- **Render time cap**: `2.0 h` (`--sub 1`, ~4 min estimated at 1080p).

## Eight-Beat List (`0.0–120.0 s`)
1. **0.0–14.0 s — `s01` The Two Silhouettes & The Willow**: Extreme wide embankment under vast pale sky and glassy water; tall man in espresso coat kneels to touch little girl in muted `#5A7385` dress beneath a crooked willow and unties the wooden rowboat.
2. **14.0–28.0 s — `s02` Departure into Mist**: She stands tiny beneath the willow as he rows away into luminous sepia mist with rhythmic oar strokes, mirror reflections, and concentric ripples that gradually flatten back to glass.
3. **28.0–42.0 s — `s03` Autumn Headwind**: Sweeping sepia leaves and bending willow fronds; an older girl in a fluttering `#5A7385` dress pedals her minimalist ink bicycle uphill along the embankment and stops by the willow to watch the empty sea.
4. **42.0–56.0 s — `s04` Rain & Glassy Dusk**: Deep sepia twilight wash, fine diagonal ink rain pricking rings on the mirror bay; young woman in longer `#5A7385` dress stands beside her parked bicycle under the willow as distant ink birds cross high sky.
5. **56.0–70.0 s — `s05` Stark Winter Snow**: Stark `#EFECE4` snowfield against deep `#14100E` inky water and immense `#C8D6DE` sky; multi-plane drifting snow; middle-aged woman wrapped in a dark shawl over faded `#5A7385` dress hem pushes her bike through snow leaving dark footprints to the snow-crusted willow.
6. **70.0–84.0 s — `s06` Spring Thaw & Aging**: Mist lifts off melting shore ice; frail white-haired elderly woman stooped in dark coat over faded `#5A7385` dress walks slowly with a wooden cane toward the gnarled willow as the tide pulls far back.
7. **84.0–106.0 s — `s07` The Receded Sea & Reunion**: Tide vanished into a boundless glassy wet-silt tidal flat with swaying reeds; she walks out, finds the weathered rowboat half-buried in silt, rests her hand on the bow, climbs inside and curls down (`#5A7385` dress glowing quietly); mist swirls, the man walks out of pale horizon light, she rises young again, runs into his arms, and both walk together into the luminous pale sky.
8. **106.0–120.0 s — `s08` Coda & Title**: Empty embankment and crooked willow over mirror water; one dark leaf drifts down to touch the water sending a single fading concentric ripple; off-center `Instrument Serif` title `THE LONG SHORE` appears in negative sky space and fades softly to warm `#EFECE4` archival paper grain.

## Always banned
- `CLAUDE.md` defaults: centered title on a gradient; everything fading in; corner labels and frame borders; glow on UI chrome; generic particle bursts; linear easing on anything the eye follows; things scaling up from zero; invented quotes, numbers, or product screens.
- **Zero AI images or AI video**: strictly `$0.00` picture generation — 100% pure deterministic HTML5 Canvas 2D code (`window.seek(t)`, `mulberry32`, zero `Math.random()`, zero CSS transitions/timers).
- **Strict single-accent color discipline**: `#5A7385` slate-blue appears **ONLY** on the girl/woman's dress; ban all other bright, neon, or extra accent colors.
- **No flat geometric look**: no sterile untextured polygon fills or stick-figure lines; every stroke, shadow, sky, water plane, and silhouette must feel hand-drawn in boiled ink and charcoal wash on cotton paper.
- **Zero narration or vocals**: strictly wordless visual poem.
