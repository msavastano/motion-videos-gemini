# Hearthwing

*An ancient volcanic forge-dragon wakes on a frozen crater rim, fights through a winter blizzard squall, and summons three younger dragons to relight the mountain beacon-shrines before midnight.*

- **Format:** 60.0 s · 1920×1080 · 24 fps · H.264 / AAC 192 kbps
- **Audio loudness:** `-14.0 LUFS` integrated, `-4.0 dBTP` true peak (with true digital silence across the Dusk hard cut at `42.50–45.10 s`)
- **Pipeline:** Option A Studio Hybrid (**Blender 5.3 EEVEE + Nano Banana 2.1 Gouache Matte Paintings + Lyria 3 Pro / Python Spatial SFX + Deterministic JS Canvas Compositor**)

---

## The Film by Time

| Movement / Shot | Time | Maker | Description |
| :--- | :---: | :---: | :--- |
| **I. Dawn: The Waking** (`s01_dawn`) | `0.0–13.0 s` | `blender+image+code` | Continuous 13 s crane pullback on a frozen crater rim beside an unlit stone shrine; Kagutsu wakes, unfurls stained-glass crimson wings, and launches into golden first light. |
| **II-A. Morning: The High Pass** (`s02_valley`) | `13.0–19.5 s` | `blender+image+code` | Sweeping aerial banking flight across a hand-painted gouache alpine valley toward a looming cumulus storm bank. |
| **II-B. Into the Wall** (`s03_cloud_entry`) | `19.5–25.0 s` | `blender+image+code` | Tight tracking shot plunging left-to-right into a sculpted 3D storm cloud bank with real Z-buffer occlusion. |
| **III-A. Storm: The Squall** (`s04_squall`) | `25.0–32.0 s` | `blender+image+code` | Diagonal battle flight through dark stratified storm clouds and slashing snow streaks; 3 real Blender lightning point-lights carve backlit white cel rims (`26.8`, `29.1`, `30.8 s`). |
| **III-B. Breakthrough** (`s05_breakthrough`) | `32.0–37.0 s` | `blender+image+code` | Steep upward burst tearing through parting peach-gold cloud tops into sunlight with a billowing tracked cel flame plume. |
| **IV-A. Dusk: The Call** (`s06_dusk_call`) | `37.0–42.5 s` | `blender+image+code` | Regal cliff perch beside the temple stone lantern; Kagutsu ignites the first brazier, lifts its antlered head to call across the chasm, and holds 1.5 s of *ma* stillness. |
| **IV-B. Hard Cut on Silence** (`s07_dusk_wide`) | `42.5–47.0 s` | `image+code` | Frame-exact hard cut on true digital silence (`42.50–45.10 s`) to an extreme lonely twilight panorama; one tiny peak beacon glows until three distant sparks answer on the horizon. |
| **V. Night: Flight of Lanterns** (`s08_night_flight`) | `47.0–60.0 s` | `blender+image+code` | Moonlit indigo cloud sea; Gale (slate-silver), Bramble (jade-copper serpent), and Spark (vermilion fledgling) rise to join Kagutsu, igniting a winding constellation of mountain shrines toward the full moon. |

---

## How Each Maker Was Used & Why

- **Blender 5.3 EEVEE (`blender/build_scene.py`, `export_tracks.py`, `render_frames.py`):** Renders all four on-model 3D dragons, stone lantern, volcanic crag, and sculpted multi-lobe 3D cloud banks with transparent RGBA film. Stripping hidden `Cloth`, level-2 `Subsurf`, and `WeightedNormal` modifiers from the base dragon rig and pre-baking inverted-hull outline meshes reduced GTX 1050 (3 GB VRAM) 1080p EEVEE render time from ~39 s/frame down to **~0.5–0.8 s/frame** (**16m 51s** for all 1,332 full-HD frames!). Custom scene-adaptive 3-band `Shader to RGB` cel materials + fast local AO crease ink give flicker-free theatrical anime shading that inherits real lightning, hearth fire, sunrise, and moonlight hues.
- **Nano Banana 2.1 (`shots.json` → `assets/gen/images/`):** Painted 6 static 2K Studio Ghibli-style gouache background plates (`bg_dawn`, `bg_valley`, `bg_storm`, `bg_storm_break`, `bg_dusk_wide`, `bg_night`) under one shared style prompt — rich authentic brushwork with zero frame-to-frame AI flicker. *(Generated images carry an invisible SynthID watermark.)*
- **Lyria 3 Pro + Python Spatial SFX (`music_prompt.json`, `audio.py`, `mix.json`):** Selected `take2_intimate` (whose natural dynamic contour matches Dawn → Pass → Storm crest at 34 s → Dusk dip → Night finale), carved exact digital silence at `42.50–45.10 s`, and layered bespoke seeded NumPy/FFT spatial sound design (leather wingbeats, volcanic rumble, crackling forge fire, thunder synced to lightning frames, resonant D-pentatonic dragon calls) mixed to `-14.0 LUFS`. *(Generated music carries an invisible SynthID watermark.)*
- **Deterministic Code Compositor (`src/film.js` via `render.mjs`):** Composites Blender 1080p RGBA sequences over camera-matched 2.5D parallax gouache plates, pins multi-layered billowing cel fire plumes, shrine lantern glows, and 4-dragon ember trails to Blender's `world_to_camera_view` tracks (`prep/tracks.json`), and finishes every frame with atmospheric snow, mountain beacon ignitions, subtle vignette, 24 Hz seeded film grain, and the `Hearthwing` title card.

---

## Generation Cost & Local Render Time

- **Gemini API spend:** **~\$0.35 total** (`6 × 2K Nano Banana 2.1` plates ≈ \$0.30 + `3 × Lyria 3 Pro` takes ≈ a few cents; \$0 spent on `generate_3d`).
- **Local GPU render (NVIDIA GTX 1050, 3 GB VRAM):**
  - Initial 1,332-frame 1920×1080 RGBA EEVEE pass: **16m 51s** (~0.65 s/frame)
  - Targeted Round 1 & Round 2 critique re-renders (~820 frames total): **~8m 15s**
  - Final parallel 1080p PNG Chromium composite + H.264 encode: **18m 22s** (bit-identical SHA256 determinism check passed)

---

## Assets & Credits

- **3D Models (BlenderKit Free Library):**
  - *Golden five claw chinese dragon* by **Hung Ming Chan** (72,255-face Spline-IK rigged dragon base customized into Kagutsu, Gale, Bramble, and Spark)
  - *Classic Dragon Wing* by **Hossein Hatami** (decimated & rooted to shoulder spine bone)
  - *Japanese Temple - Stone Lantern* by **Digi Motion Studio by Viet Luan Tran**
- **Fonts (OFL Licensed, local woff2):** `Fraunces` (display), `Space Grotesk` (UI)
- **Generated Media (SynthID watermarked):** 6× 2K gouache background plates via `gemini-nano-banana-2.1`; orchestral music take via `lyria-3-pro-preview`.

---

## Rebuild Steps

```powershell
# 1. Build Blender scene, export 3D tracks, and render 1,332 1080p RGBA frames (resumable)
$B = "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
$F = (Resolve-Path films/hearthwing).Path
& $B -b --factory-startup --python-exit-code 1 --python "$F\blender\build_scene.py" -- "$F\blender\scene.blend"
& $B -b --factory-startup --python-exit-code 1 "$F\blender\scene.blend" --python "$F\blender\export_tracks.py"
& $B -b --factory-startup --python-exit-code 1 "$F\blender\scene.blend" --python "$F\blender\render_frames.py" -- final "$F\prep\frames_1080" --samples 6 --transparent

# 2. (If regenerating cached media) Generate gouache plates & music takes
cd films/hearthwing
python ../../tools/image_nanobanana.py shots.json --out-dir assets/gen/images
python ../../tools/music_lyria.py music_prompt.json
cd ../..

# 3. Mix audio, composite final 1920x1080 MP4, and export contact sheet + poster
python "$env:USERPROFILE\.gemini\config\skills\film-studio\scripts\build.py" films/hearthwing final --jobs 3 --sub 1 --img png
python "$env:USERPROFILE\.gemini\config\skills\film-studio\scripts\build.py" films/hearthwing sheet
```

## What We Would Improve Next
- Add subtle 3D fluttering cloth temple ribbons trailing cleanly behind Kagutsu's antlers (baked cloth simulation or backward-oriented curve ribbons).
- Add a multi-layer depth-separated foreground mountain silhouette cut-out on `bg_valley` and `bg_night` for even deeper 2.5D parallax on wide pans.
- Layer real public-domain foley recordings (leather snaps, distant thunder, cello harmonics) alongside the procedural NumPy sound design for extra acoustic texture.
