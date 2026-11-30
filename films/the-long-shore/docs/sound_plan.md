# The Long Shore — Sound Plan & Mix Architecture

- **Film:** `the-long-shore` (120.0 s, 24 fps, 2,880 frames, 1920×1080, 100% pure-code 2D ink-and-charcoal animation)
- **Dialogue / Narration:** None (completely wordless; zero TTS, zero vocals)
- **Target Loudness:** `-14.0 LUFS` integrated (`±0.3 LU`), `-1.0 dBTP` true peak ceiling (`scripts/mix.py`)
- **Sample Rate / Format:** 48,000 Hz stereo 16-bit PCM WAV (`out/mix.wav`)

---

## 1. Sonic Philosophy

*The Long Shore* lives in 75–85% unbroken negative space—vast pale skies, mirror bays, stark snowfields, and a boundless receded tidal flat—dwarfed only by a solitary crooked willow and tiny ink silhouettes. Its soundtrack mirrors that visual *ma*: **uncluttered acoustic intimacy**, warm rolled-off coastal textures matching `#EFECE4` archival paper, and **five deliberate breathing pockets of near-silence** so small tactile sounds (an oar blade dripping into mirror water, bicycle spokes clicking uphill into headwind, diagonal ink rain pricking the bay, snow crunch, a stranded wooden hull creaking, and one single leaf drop in the Coda) carry poetic weight.

- **Timbral discipline:** Close-mic felt hammer piano, warm gut-string solo cello, natural wooden room tone, and band-limited organic foley (`> 5.5 kHz` gently sloped so wind/rain read like soft charcoal wash, never sterile digital hiss).
- **Determinism:** Every procedural sound script (`score.py` and `audio.py`) uses strictly seeded PRNGs (`numpy.random.default_rng` / `mulberry32`) with zero non-deterministic randomness.

---

## 2. Dual Score Architecture (Lyria 3 Pro vs `$0.00` Procedural `score.py`)

Because *The Long Shore* has a `$0.00` picture budget (`budget_usd: 1.0`), this plan supports **both** a few-cent Lyria 3 Pro acoustic score (preferred if approved at Gate 1) and a **100% free `$0.00` bespoke procedural score** (`score.py`) if the user prefers zero paid API calls across the entire film. Both pathways produce a compatible `beats.json` grid and integrate identically into `mix.json`.

### 2.1 Option A — Lyria 3 Pro (`music_prompt.json`, Preferred if Gate 1 Approves Paid Music)
`films/the-long-shore/music_prompt.json` specifies `"model": "lyria-3-pro-preview"` with **4 instrumental takes** (`"Instrumental, no vocals, no drums, no percussion."`) around **66–70 BPM** in a meditative slow 3/4 waltz / rubato pulse:

| Take ID | Tempo / Meter | Key & Arc | Audition Emphasis |
|---|---|---|---|
| `take1_willow_waltz` | 68 BPM slow 3/4 | D minor -> D major | Balanced felt piano opening (`0–28 s`), lyrical cello autumn lift (`28–56 s`), austere winter (`56–84 s`), warm D major reunion (`94–106 s`), clean fade by `119 s` |
| `take2_embankment_cycle` | 70 BPM steady 3/4 | E minor -> E major | Stronger cycling arpeggio pulse for `s03` bicycle uphill motion and crisp `beats.py` tracking |
| `take3_rubato_cello` | 66 BPM rubato 3/4 | A minor -> A major | Deeper breath-like rubato phrasing and low, aching cello presence |
| `take4_winter_echo` | 67 BPM sparse 3/4 | C minor -> C major | Maximum negative space (`s01` and `s05` stark stillness) with clean unison bloom at reunion |

**Phase 3 Audition & Take Selection Results (`music_lyria.py` + `beats.py` + `vis_take*.png`):**
All 4 `lyria-3-pro-preview` takes were generated, measured via `tools/beats.py`, checked for harmonic-to-percussive purity (`librosa.effects.hpss`), audited per-scene (`s01`–`s08`), and visually inspected on waveform + log-spectrogram sheets (`prep/vis_take*.png`):

| Take ID | Duration (Active) | `beats.py` BPM | Beats / Hits | H/P Ratio | Per-Scene RMS Profile (`s01 -> s02 -> s03 -> s04 -> s05 -> s06 -> s07a -> s07b -> s08`) | Verdict |
|---|---|---|---|---|---|---|
| `take1_willow_waltz` | `117.76 s` (`1.25–117.75 s`) | `132.51` | `185 / 105` | `5.45` | `-18.8 -> -17.2 -> -17.9 -> -15.8 -> -14.0 -> -14.4 -> -14.2 -> -11.5 -> -20.7` | Runner-up: great `s07b` swell, but cello entry delays until ~`56 s` (`0` beats tracked in `s01` and `s08`) |
| `take2_embankment_cycle` | `117.55 s` (`1.09–117.54 s`) | `147.66` (`73.8` half) | `272 / 236` | `6.04` | `-18.8 -> -17.3 -> -14.2 -> -13.3 -> -13.7 -> -15.1 -> -14.8 -> -14.3 -> -23.0` | Rejected: peaks earlier in `s04` Rain (`-13.3 dBFS`) than Reunion (`-14.3 dBFS`) |
| **`take3_rubato_cello`** | **`117.39 s` (`0.80–117.38 s`)** | **`136.0` (`68.0` half-time)** | **`253 / 158`** | **`6.96`** | **`-21.5 -> -19.9 -> -14.3 -> -13.8 -> -14.3 -> -12.8 -> -13.8 -> -13.9 -> -20.8`** | **WINNER** |
| `take4_winter_echo` | `114.86 s` (`1.34–114.86 s`) | `117.45` | `202 / 149` | `6.18` | `-19.8 -> -16.5 -> -15.8 -> -12.7 -> -12.8 -> -13.9 -> -15.2 -> -15.9 -> -27.8` | Rejected: ends `5.14 s` early; `s07b` fades quieter than `s04`/`s05` |

**Why `audio/music/take3_rubato_cello.mp3` won:**
1. **Exact `68.0 BPM` half-time (`136.0 BPM` reported by `beats.py`):** Matches the `66–70 BPM` brief directly with `253` continuous beats (`3.74–107.96 s`) and `158` onset `hits` (`0.82–115.84 s`).
2. **Highest acoustic purity (`H/P = 6.96`):** Pure close-mic solo felt piano + expressive bowed cello with zero drum kit or percussive artifacts.
3. **Cleanest 8-scene architectural alignment:** Solo felt piano opens delicately in `s01`–`s02` (`-21.5 -> -19.9 dBFS`) with a quiet pause right at `28 s`; expressive solo cello enters cleanly at `28.0 s` (`+5.6 dB` shift into `s03` Autumn); natural breath dips fall at `56 s`, `68 s`, `83–84 s`, and `95–96 s` (`Pocket 4` stillness inside the hull before the warm reunion swell); and `s08` Coda strips back cleanly (`-20.8 dBFS`, peak `-5.8 dBFS`) with a gentle piano hit at `111.421 s` right alongside `T.codaLeafTouch = 111.50 s`, tapering smoothly down to `-42.7 dBFS` at `117.39 s` (`mix.json` `fade_out: 2.0` pads exact digital silence through `120.0 s`).
4. **Tightest cut sync:** Every scene boundary (`14.0, 28.0, 42.0, 56.0, 70.0, 84.0, 94.0, 100.0, 106.0 s`) sits within `0.036–0.214 s` of a measured `beats.json` beat (`105.9643 s` on `106.0`, `13.8971 s` on `14.0`, `28.1194 s` on `28.0`, `84.1839 s` on `84.0`).

### 2.2 Option B — `$0.00` Procedural Felt Piano + Solo Cello (`score.py`, Zero-Spend Fallback)
If the user requests strictly `$0.00` total API spend, `films/the-long-shore/score.py` synthesizes `audio/score_procedural.wav` (`120.0 s`, `48 kHz` stereo, seeded `numpy` DSP) locked directly to an exact **`68 BPM` 3/4 waltz grid**:

1. **Clock & `beats.json`:** `python ../../tools/beats.py --bpm 68 --dur 120 --out beats.json` (beat period `0.8824 s`, 3/4 bar = `2.6471 s`, or `beats.json` emitted directly by `score.py` with exact 3-beat `downbeats` every `2.6471 s`).
2. **Felt Piano Synthesizer:**
   - Modal additive synthesis (`f0` + stretched partials `k=1..5` with `1/k^1.8` brightness scaling) damped with a gentle low-pass hammer envelope (`fc` decaying `1,400 Hz -> 420 Hz` over `180 ms`) so attacks sound soft, felt-muffled, and woody—never harpsichord-bright.
   - Subtle close-mic room impulse (`0.9 s` warm wooden decay, `LP 1.8 kHz`) + quiet vinyl/room noise floor (`-54 dBFS` pink noise with gentle `tanh` analog warmth).
3. **Expressive Solo Cello Synthesizer:**
   - Band-shaped sawtooth harmonic stack (`k=1..12`) sculpted through three cello wood-body resonances (`135 Hz`, `260 Hz`, `520 Hz`) + faint bow-rosin pink noise (`650–2,200 Hz`, `8%` mix) + natural vibrato (`4.8 Hz`, `±9 cents` delayed onset after `220 ms` of bow draw) and smooth portamento glides between held chord tones.
   - Sul-tasto mode in `s05` winter (`LP 680 Hz`, fewer upper harmonics, breathier bow air); rich cantabile mode in `s07` reunion (`94–106 s`, D major chordal swell).
4. **Exact 8-Scene Score Map (shared across Options A & B):**
   - `s01`–`s02` (`0.0–28.0 s`): Solo felt piano only (`D minor`), delicate open spacing; fades smoothly down across `24.5–28.0 s` as the rowboat disappears into mist.
   - `s03`–`s04` (`28.0–56.0 s`): Cello enters at `28.0 s` with wind-like motion supporting a gentle 3/4 piano cycling figure (`s03` uphill bike), settling into wistful twilight intervals under rain (`s04`).
   - `s05`–`s06` (`56.0–84.0 s`): Texture thins to stark exposed winter piano notes and fragile sul-tasto cello (`s05`), dropping into slow hesitant low cello sighs (`s06` aging & tide pulling back).
   - `s07` (`84.0–106.0 s`): Sparse suspended hold (`84–93.5 s`) -> **Pocket 4 hush (`93.5–96.8 s`)** -> warm D major reunion bloom (`96.8–106.0 s`).
   - `s08` (`106.0–120.0 s`): Cello exits cleanly; solitary single piano notes answer the single leaf drop (`~109.8 s`) and decay completely to `0.0` before `118.5 s`.

---

## 3. Procedural Coastal Foley & Ambience (`audio.py` -> `audio/ambient_foley.wav`)

All foley and atmospheric beds are generated deterministically at `48 kHz` stereo in `films/the-long-shore/audio.py` (`numpy.random.default_rng(20261125)` + optional `tools/sfx.mjs` cues if helpful), snapped to `beats.json` within **±1 frame (`±41.7 ms`)**.

| Sound Element | Synthesis Design & Frequency Profile | Placement & Stereo Pan |
|---|---|---|
| **Gentle bay water lapping** | Slow-modulated low-pass pink noise (`65–620 Hz` irregular `0.32–0.55 Hz` swells) + sparse delicate shoreline droplets/slaps (`200–850 Hz` damped splash + soft decaying bubble gliss `260->480 Hz`), rolled off above `2.2 kHz`. | Present in `s01`–`s06` (darker `LP 1.1 kHz` in `s05` winter); **fades out cleanly across `s06` (`70–84 s`) as the sea recedes**, absent during dry/silt `s07` (`84–100 s`), gentle shallow horizon shimmer (`100–105.5 s`), returning calmly in `s08` (`106–118 s`) |
| **Coastal wind gusts & willow foliage** | Decorrelated L/R pink noise through slow dynamic bandpass sweeps (`85–950 Hz`). Includes soft willow-frond rustle bursts (`900–2,600 Hz` airy swell) and dry autumn leaf skitters (`1,400–4,800 Hz` granular bursts). | Calm mist in `s01`–`s02`; strong sweeping headwind gusts + panning leaves (`-0.65 -> +0.65`) in `s03` (`28–42 s`); thin icy wind in `s05` (`56–70 s`); vast open tidal-flat air room tone in `s07` |
| **Oar strokes & trailing drips (`s01`–`s02`)** | Mooring rope/wood hull rock (`s01` `~10.5–13.5 s`), then rhythmic `~3.1 s` oar cycles in `s02` (`14.5–24.0 s`): muted wooden oarlock clack (`280–900 Hz`) + smooth water pull (`95–1,350 Hz`) + **trailing blade water drips** (`900–2,100 Hz` 3–4 glistening micro-drops per stroke). Progressive LP cutoff & reverb depth (`distance 0.1 -> 0.85`) as he fades into mist. | Center (`0.0`) drifting slightly right (`+0.18`) into mist |
| **Bicycle spoke whirr & gravel hum (`s03`–`s05`)** | `s03` uphill pedaling (`28–38.5 s`): continuous band-passed coastal gravel tire hum (`150–840 Hz` modulated by uphill velocity curve) + soft rhythmic spoke/chain clicks (`950–2,300 Hz` delicate metallic ticks synced to wheel rotation, slowing smoothly to a stop at the willow `~38.5 s`). `s04` (`~42.5 s`): subtle parked bicycle tick. `s05` (`56–67 s`): muted tire-push compression in snow (`100–420 Hz`). | Tracks bicycle screen `x` (`pan -0.55 -> +0.12` arriving at `WILLOW_X`) |
| **Fine ink rain patter (`s04`, `42.0–56.0 s`)** | Dual-layer twilight rain: (1) diffuse soft curtain of seeded micro-arrivals (`950–4,500 Hz`, gentle `LP 5.2 kHz`, zero harsh white hiss); (2) discrete close **water-surface raindrop rings** (`520–1,350 Hz` short resonant *plip* droplets in coastal verb) timed to `world.js` ring spawns + distant soft ink-bird wing/call flutter (`~49–53 s`). | Wide stereo rain field (`L/R` decorrelated), close plips panned `-0.45` to `+0.45` |
| **Muffled winter snow footsteps (`s05`) & elder cane taps (`s06`)** | `s05` (`56–67 s`): cushioned heel thud (`75–230 Hz`) + muted crystalline snow crush (`1,000–2,300 Hz` LP-damped) synced to footprints toward the willow. `s06` (`70–82 s`): slow frail boot step + **weathered wooden cane taps** (`320–1,450 Hz` dry oak click + damp earth thump) + delicate spring-thaw ice drips (`850–1,800 Hz`). | Tracks figure `x` (`pan -0.45 -> +0.12`) |
| **Creaking stranded boat hull & silt steps (`s07`)** | Soft damp wet-silt footsteps (`130–720 Hz`, zero water splash) across `84.5–90.0 s`; warm weathered bow wood touch (`~90.5 s`); **hollow creaking stranded boat hull** (`65–185 Hz` stick-slip wood groan + dry hull body resonance) as she climbs in and curls down (`91.0–94.0 s`); soft cloth rise (`~98.5 s`) & shared horizon walk shimmer (`100.5–105.5 s`). | Center-right (`pan +0.05` to `+0.15`) matching stranded rowboat |
| **Single leaf water drop (`s08`, `106–120 s`)** | Delicate dry-leaf air whisper (`108.4 s`) -> **one solitary resonant water drop & mirror ripple chime** (`111.50 s`, exact 0-frame lock to `T.codaLeafTouch = 111.5` in `src/film.js` and `111.421 s` piano hit in `beats.json`), followed by quiet mirror bay fade to digital silence (`118.2–120.0 s`). | Centered gently rightward (`pan +0.28`) over `xLand = 1388` ripple |

---

## 4. Eight-Scene Cue Sheet (`s01`–`s08`, `0.0–120.0 s`)

| Shot | Window (s) | Visual Action | Score State | Beat-Locked Foley & *Ma* Pocket |
|---|---|---|---|---|
| `s01` | `0.0–14.0` | Wide embankment, crooked willow, man kneels to little girl, unties boat | Sparse solo felt piano enters (`0.6 s` fade-in) | Calm bay water lap, soft mist air, mooring rope/hull wood knock (`~10.8–13.2 s`) |
| `s02` | `14.0–28.0` | Rows into sepia mist with rhythmic oars; ripples flatten to mirror-glass | Piano thins (`22–28 s`), trailing cleanly into hush | Rhythmic oar strokes + blade drips (`14.8–23.5 s`), progressive LP + mist verb. **Pocket 1 (`24.5–28.0 s`)**: ripples flatten to near-silence (`-48 dBFS` air floor) |
| `s03` | `28.0–42.0` | Autumn headwind, sweeping leaves, older girl pedals bike uphill to willow | Solo cello enters (`28.0 s`) with wind-like urgency over cycling piano | Gusting coastal wind, panning dry autumn leaves, bike spoke ticks + gravel hum decelerating to stop at willow (`~38.5 s`), bay lap |
| `s04` | `42.0–56.0` | Rain & glassy dusk, parked bike, longer dress, distant ink birds | Cello shifts to wistful legato twilight chords | Fine ink rain patter + bay surface *plip* rings, faint bird shimmer (`~50 s`). **Pocket 2 (`53.5–56.5 s`)**: rain eases into pre-winter stillness |
| `s05` | `56.0–70.0` | Stark winter snowfield, inky water, middle-aged woman pushes bike leaving footprints | Exposed single winter piano notes + fragile sul-tasto cello harmonics | Thin icy wind, muffled snow footsteps + slow tire snow drag (`57–67 s`). **Pocket 3 (`67.5–70.2 s`)**: stark winter hush |
| `s06` | `70.0–84.0` | Spring thaw, frail white-haired elder walks with cane; sea tide pulls back | Low hesitant cello sighs + soft sparse piano pulse | Melting ice drips, slow frail footsteps + oak cane taps (`71–82 s`), bay water lap receding steadily to silence by `84.0 s` |
| `s07` | `84.0–106.0` | Receded tidal flat, stranded hull curl, man from light, young reunion walk | Quiet hold (`84–94 s`) -> **warm major reunion swell (`96–106 s`)** | Wet-silt steps (`84.5–90 s`), bow touch & creaking stranded hull (`90.5–94 s`). **Pocket 4 (`93.5–96.8 s`)**: hushed stillness inside hull before mist swirl, cloth rise & shallow horizon shimmer (`100–105.5 s`) |
| `s08` | `106.0–120.0` | Empty embankment & willow, single leaf water drop, `THE LONG SHORE`, `#EFECE4` fade | Cello exits; solitary felt piano notes decay cleanly to silence by `117.4 s` | Calm bay water returns (`106–118 s`), leaf whisper (`108.4 s`) -> single resonant leaf water drop (`111.50 s`, locked to `T.codaLeafTouch`). **Pocket 5 (`118.2–120.0 s`)**: exact digital `0.0` silence |

---

## 5. Mix Architecture & `-14 LUFS` Target (`mix.json` + `scripts/mix.py`)

### 5.1 Implemented `mix.json` (Lyria 3 Pro Winner + Procedural Foley)
```json
{
  "duration": 120,
  "loudness": -14,
  "true_peak": -1,
  "out": "out/mix.wav",
  "stems": [
    {
      "id": "music",
      "file": "audio/music/take3_rubato_cello.mp3",
      "from": 0,
      "dur": 120,
      "gain_db": -2.5,
      "fade_in": 0.4,
      "fade_out": 2.0
    },
    {
      "id": "ambient_foley",
      "file": "audio/ambient_foley.wav",
      "gain_db": 2.0
    }
  ]
}
```

### 5.2 Option B `mix.json` (`$0.00` Procedural `score.py` + `audio.py`)
```json
{
  "duration": 120,
  "loudness": -14,
  "true_peak": -1,
  "out": "out/mix.wav",
  "stems": [
    {
      "id": "music",
      "file": "audio/score_procedural.wav",
      "gain_db": -1.5,
      "fade_in": 0.5,
      "fade_out": 1.6
    },
    {
      "id": "ambient_foley",
      "file": "audio/ambient_foley.wav",
      "gain_db": 2.0
    }
  ]
}
```
*(In Option B, `plan.json` `"prebuild"` sets `["python score.py", "python audio.py"]` so `build.py` rebuilds both stems deterministically at `$0.00`.)*

### 5.3 Mastering Calibration & Verification Checklist
- **Gain headroom:** Pre-calibrate `ambient_foley.wav` around `-24 to -22 dBFS` RMS (peaks `~ -6 dBFS`) and score around `-17 to -15 LUFS` integrated so `scripts/mix.py` hits **`-14.0 ± 0.3 LUFS`** and **`<= -1.0 dBTP`** with global gain between `-2 dB` and `+3 dB` (avoiding the `> +12 dB` limiter squash warning).
- **Avoid sidechain pumping:** Do not chain `"duck": "ambient_foley"` onto the continuous music stem (threshold `-30.5 dBFS` would pump wind/rain gusts); carve score space musically instead (`audio.py` / `score.py`).
- **Verification gates:**
  - [x] **Gate 1 dry-run & zero paid calls:** Verified `music_prompt.json` ONLY via `python ../../tools/music_lyria.py music_prompt.json --dry-run` and JSON schema check (`audio/` remained empty).
  - [x] **Phase 3 score & `beats.json`:** Generated all 4 Lyria 3 Pro takes, selected `audio/music/take3_rubato_cello.mp3` (`117.39 s`, `136.0 BPM` / `68.0 BPM` half-time, `253` beats, `158` hits), saved `beats.json`, synthesized `audio/ambient_foley.wav` (`-24.0 dBFS` RMS, `-6.6 dBFS` peak), and configured `mix.json`.
  - [x] **Loudness & waveform check:** `mix.py mix.json` produced `out/mix.wav` at **`-14.0 LUFS`**, **`-1.9 dBTP` true peak**, **`-0.9 dB` global gain** (`2` stems, `120 s`, zero limiter squashing); rendered `out/wave.png` (`1600x240`, `split_channels=1`) and inspected visually via `read_file` confirming clean dynamic shape, all 5 *ma* dips (`Pocket 5` at `-180.0 dBFS` exact digital silence), and 0-frame alignment with `src/film.js`.
  - [ ] **1-frame motion strip sync check (Gate 3 draft review):** Verify oar strokes (`18.0 s`), bike ride (`33.0 s`), reunion (`98.0 s`), and Coda leaf drop (`111.50 s`) against `out/draft.mp4` review sheets/strips.
