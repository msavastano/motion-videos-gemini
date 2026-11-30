# SHATTER RUN · NEON WIREFRAME MANGA

A fast-paced, 60fps 3D Subway Surfers-style endless runner built in Three.js, adapted directly from the custom GLSL quad-grid wireframe shaders, parametric organic sculpted character rigs, 3D extruded katakana framing, and procedural Web Audio synth engine of `films/neon-wireframe-manga/`.

## Quick Start

```bash
# 1. Build & syntax-verify the single self-contained index.html bundle
node games/neon-wireframe-runner/build.mjs

# 2. Play locally (serve the repo root or games/neon-wireframe-runner)
npx serve games/neon-wireframe-runner
# Then open http://localhost:3000 in any WebGL2 browser
# Optional query params: ?seed=20261126&mute=1

# 3. Run the automated 10-gate Playwright QA & 6-frame visual suite
node games/neon-wireframe-runner/verify.mjs
```

## Controls

| Action | Keyboard | Mouse / Touch |
|---|---|---|
| Switch Lane Left / Right | `A` / `D` or `Left` / `Right` | Swipe Left / Right |
| Jump (with Coyote Time & Buffer) | `W`, `Up`, or `Space` | Swipe Up |
| Mid-Air Fast-Fall Slam / Ground Katana Slide | `S` or `Down` | Swipe Down |
| Skyscraper Wall-Run & Wall-Kick Flip (v2.1) | Airborne `Left` (Lane 0) / `Right` (Lane 2), `Jump` to kick | Swipe outward while airborne |
| Katana Shatter-Cut / Core Parry (v2) | `J` or `Z` | Left-Click |
| Wireframe Phase-Blink -> Glass Cannon (v2) | `Q` or `X` | Right-Click |
| Katana Hover-Dash (1-Hit Shield) | `F` (when charged) | Automatic on pickup |
| Revenge Climax (Titan & Obstacle Shatter) | `Shift` or `E` (at 100% gauge) | Double-Tap / HUD Button |
| Controls & Rules Modal (v2.1) | `H` or `?` | `[ ? RULES & KEYS ]` / `[?]` |
| Pause / Resume | `P` or `Esc` | HUD Button |
| Toggle Procedural Audio | `M` | HUD Button |
| Start / Instant Retry | `Space` or `Enter` | Button Click |

## Versioning & Rollback
- **Current Version**: `v2.1.0` (see `VERSION.json` and `CHANGELOG.md`)
- **Frozen v1.0.0 Baseline**: `games/neon-wireframe-runner-v1/` (playable independently or restorable at any time)

## Core Gameplay Mechanics
- **3-Lane Subway Surfers Verticality**: Sprint across `LANE_X = [-3.6, 0.0, +3.6]`, launch up angled **Neon Holo-Ramps** onto **Wireframe Maglev Train** rooftops, hop train-to-train with 110ms coyote time, fast-fall slam straight into low **Katana Dash-Slides** under overhead viaduct gates, and weave past oncoming trains.
- **Act II Stumble & Crimson Titan Pursuit**: Side-clipping a train triggers brittle silver-white Act II aging/glitch shaders (`uAging`/`uGlitch`) while the four-armed **Crimson Oni Titan** stalks off your rear flank (`ズゴゴ`). Survive 6 seconds to shake the Titan; a second stumble while glitched is fatal.
- **Revenge Climax & Milestone Titan Boss**: Collect glowing Amber/Magenta **Memory Shards** and chain **Near-Miss Grazes** (`ズバァッ!`) to charge the Climax Gauge. Triggering Revenge Climax whips shards into the hero's fist via reverse-gravity implosion, fires a 3-frame anime hit-stop + Dutch-angle chromatic shockwave (`!!!`), and shatters incoming obstacles and any active **Crimson Titan Boss** into 4,800 GPU triangle shards.

## Architecture Map (`games/neon-wireframe-runner/`)

| File | Responsibility |
|---|---|
| `DESIGN.md` | Locked coordinate contract, module interfaces, and `window.__GAME__` QA API |
| `src/constants.js` | Shared physics constants, lane coordinates, palette, sector pacing, and event bus names |
| `src/shaders.js` | `mulberry32` PRNG, `createQuadWireframeMaterial` (`USE_DARK_CORE`, morphs, shatter), memory shard / Titan shatter / ember / energy-core / shockwave shaders |
| `src/world-environment.js` | Infinite scrolling quad-grid speed-line floor, 5 wrapping skyscraper chunks (`|x| >= 20`), twin suspension bridges, elevated viaducts, airship fleet, sky speed-rays |
| `src/obstacles.js` | Zero-GC object-pooled wireframe maglev trains, holo-ramps, low hurdles, overhead viaduct gates, Titan shockwaves, shards, power-ups, and shatter bursts |
| `src/hero-runner.js` | Parametric sculpted Cyan Wireframe Anime Hero (34 curved hair locks, katana, Katana Hover-Board, dash-slide ribbon, aging morphs, 1,850 shards, 1,800 embers) |
| `src/titan-boss.js` | Parametric sculpted 4-Armed Crimson Oni Titan supporting `'hidden'`, `'chase'` (flanking pursuer), and `'boss'` (milestone shockwaves + 4,800-shard GPU shatter) |
| `src/track-generator.js` | Seeded Subway Surfers chunk pattern generator with mathematical Z-slice & oncoming-arrival solvability validation |
| `src/game-engine.js` | Fixed-timestep (`1/60s`) physics, ramp/rooftop support, stumble/shield/climax/boss state machines, `localStorage` high score |
| `src/manga-fx.js` | Camera-space perimeter 3D manga panel dividers & event-driven 3D extruded katakana SFX (`ズバァッ!`, `バァッ!`, `ズゴゴ`, `!!!`) |
| `src/audio-engine.js` | Zero-asset procedural Web Audio D-minor synthwave engine (136–156 BPM speed scaling) + event-driven gameplay SFX |
| `src/hud-ui.js` | Sharp monochrome `#000000` neon wireframe manga Title, minimal In-Run HUD, Pause, and Game Over overlays |
| `src/main.js` | Three.js renderer, tight `UnrealBloomPass` + `ImpactPostShader`, dynamic chase camera, keyboard/touch input, and `window.__GAME__` harness |
| `build.mjs` | Zero-dependency ES module bundler -> self-contained `index.html` with `node --input-type=module --check` |
| `verify.mjs` | Automated 10-gate headless Playwright verification & 6-frame visual audit script |

## Engineering & WebGL Quirks Codified from QA
- **Zero Bloom Whitewash on Peak Impact**: Keep `UnrealBloomPass` tight (`strength: 0.31–0.36`, `threshold: 0.72–0.82`) and mask all floor shockwave/impact-flash contributions strictly to grid/speed lines (never add an unmasked constant fill term to the `#000000` floor fragment shader).
- **Chase Pursuer Sightline Offset**: When rendering a towering pursuer behind a third-person runner camera, offset the pursuer diagonally behind the player's shoulder (`±2.45u` lateral, `scale: 0.26`, `z: +3.25`, angled inward toward hero) and raise the chase camera (`y: 5.75, z: 12.15`) so neither the player nor the 3 lanes ahead are obscured.
- **HUD vs. 3D Framing Separation**: Anchor camera-space 3D katakana popups in the mid-left/mid-right bands (`ay <= 0.18`) so they never collide with top-corner HUD telemetry.
- **Offline Playwright QA**: `verify.mjs` intercepts `cdn.jsdelivr.net/npm/three@0.170.0/**` and maps it directly to local `node_modules/three/` for fast, deterministic offline headless verification.
