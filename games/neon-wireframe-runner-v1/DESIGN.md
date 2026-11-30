# SHATTER RUN: NEON WIREFRAME MANGA — Architecture & Module Contract

## 1. Visual & Technical Invariants
- Pure `#000000` void with dark-core hidden-line occlusion (`USE_DARK_CORE`) on all 3D wireframe geometry.
- Exact palette from `films/neon-wireframe-manga/`: Cyan (`#00f5ff`), Magenta (`#ff00aa`), Crimson (`#ff2a2a`), Neon Green (`#39ff14`), Amber (`#ff9900`), Act II Glitch Silver-White (`#e0e8ff`).
- Tight post-processing (`EffectComposer` -> `RenderPass` -> `UnrealBloomPass(strength ~0.36, radius 0.24, threshold 0.72..0.82)` -> `ImpactPostShader` -> `OutputPass`, `ACESFilmicToneMapping`, exposure `0.95`). Zero bloom whitewash.
- Parametric organic sculpted meshes for Hero (`hero-runner.js`) and 4-Armed Oni Titan (`titan-boss.js`) — ZERO boxy primitives for characters.
- Coordinate convention:
  - Hero runs at fixed `z = PLAYER_Z (0.0)`, facing `-Z`.
  - Lanes are `LANE_X = [-3.6, 0.0, +3.6]` (`laneIndex` in `{0, 1, 2}`).
  - World, obstacles, trains, ramps, shards, and power-ups spawn at `z = SPAWN_Z (-195)` and stream toward `+Z` at `worldSpeed` (`oncoming_train` adds `+18 u/s`), despawning at `z > DESPAWN_Z (+26)`.
  - Camera chases behind hero at `z = +9.2` (pulls to `+11.4` during Stumble Chase so the crouched pursuing Titan at `z = +2.8` is clearly visible without blocking the 3 lanes ahead).
- Deterministic PRNG (`mulberry32`) seeded via `?seed=<int>` (default `20261126`). Never use `Math.random()`.
- Zero external fonts, textures, or audio files. Bundled by `build.mjs` into single self-contained `games/neon-wireframe-runner/index.html`.
- Anti-cliché UI: monochrome `#000000` translucent glass, crisp 1px neon borders, monospace typography, diagonal manga accents. No slate/purple SaaS cards, no eyebrow badges, no em-dashes in UI copy.

## 2. File Ownership Map (Strict — Zero Overlap)

| File | Owner | Role |
|---|---|---|
| `src/constants.js`, `DESIGN.md` | Coordinator (Neon) | Shared constants, palette, event names |
| `src/shaders.js`, `src/world-environment.js`, `src/obstacles.js` | `shaders-and-world` (Hydrogen) | Wireframe/particle shaders, streaming infinite cyberpunk world, pooled 3D obstacle/train/ramp/shard/powerup visuals |
| `src/hero-runner.js`, `src/titan-boss.js` | `hero-and-titan` (Neon) | Sculpted runner hero rig + hover-board + memory shards + embers; sculpted 4-armed Oni Titan pursuer/boss + GPU shatter |
| `src/track-generator.js`, `src/game-engine.js` | `gameplay-engine` (Neon) | Solvable pattern generator, fixed-timestep physics, collisions, scoring, state machine, `window.__GAME__` API |
| `src/manga-fx.js`, `src/audio-engine.js`, `src/hud-ui.js` | `manga-fx-audio-ui` (Hydrogen) | Camera-space manga framing & 3D katakana popups, reactive Web Audio synth/SFX, DOM HUD/Title/Pause/GameOver overlays |
| `src/main.js`, `build.mjs`, `README.md` | Coordinator (Neon) | Three.js app integration, post-processing, camera, keyboard/touch controls, bundler |
| `verify.mjs` | `qa-verifier` (Neon) | Headless Playwright verification & 6-frame visual audit |

## 3. Exact Module Export Signatures

### `src/shaders.js`
Exports (ported & extended from `films/neon-wireframe-manga/src/shaders.js`):
- `mulberry32(seed)`
- `prepareShatterGeometry(geometry, rng, origin)`
- `createQuadWireframeMaterial(options)`
- `createMemoryShardMaterial()`
- `createTitanShatterMaterial()`
- `createHeroEmberMaterial()`
- `createEnergyCoreMaterial(options)`
- `createShockwaveRingMaterial(options)`

### `src/world-environment.js`
Exports:
- `createWorldEnvironment(scene, seed = 20261126)` -> `{ group, update(gameState) }`
  - Renders infinite perspective speed-line quad-grid floor (`y = 0`) with explicit 3-lane rail highlights at `x = ±1.8, ±5.4, ±10.0, ±18.0`, scrolling with `gameState.distance` (`uScroll = gameState.distance`).
  - Object-pooled/wrapping cyberpunk wireframe skyscraper canyon (`|x| >= 20`), twin magenta/green suspension bridges, elevated viaduct arches, streaking neon airship fleet, and subtle upper sky speed-rays.
  - Reacts to `gameState.speed`, `gameState.impactFlash`, `gameState.agingAmount`, `gameState.climaxProgress`, `gameState.shatterAmount`, `gameState.playerX`, `gameState.playerY`, `gameState.titanActive`, `gameState.titanZ`.

### `src/obstacles.js`
Exports:
- `createObstacleRenderer(scene)` -> `{ group, sync(obstacles, shards, powerups, gameState), spawnShatterBurst(x, y, z, colorHex) }`
  - Maintains pooled Three.js wireframe dark-core meshes (zero runtime `new THREE.Geometry` allocations during gameplay!):
    - `'static_train'` & `'oncoming_train'`: sleek dark-core neon maglev train cars (`TRAIN_WIDTH x TRAIN_HEIGHT x TRAIN_LENGTH`) with glowing top-deck grid rails (clearly signaling runnable roofs), cyan/magenta/crimson edge trim, and for `'oncoming_train'` glowing lane warning strip ahead + twin headlight beams!
    - `'ramp'`: angled neon holo-ramp (`RAMP_WIDTH x RAMP_HEIGHT x RAMP_LENGTH`, cyan/green ascending chevron grid) leading cleanly onto train roof height.
    - `'hurdle'`: low neon magenta/crimson wireframe barrier (`HURDLE_WIDTH x HURDLE_HEIGHT x HURDLE_DEPTH`) with striped warning bars.
    - `'gate'`: high overhead viaduct laser gate (`GATE_WIDTH`, pillars on lane edges, overhead beam spanning `y = GATE_CLEARANCE_Y..GATE_TOP_Y` with pulsing crimson/amber warning grid so slide clearance underneath is unmistakable).
    - `'titan_wave'`: crimson ground shockwave lane barrier launched by Boss Titan (jumpable or lane-dodgeable).
    - Shards: floating spinning glowing Amber/Magenta octahedron-wireframe Memory Shards.
    - Power-ups: distinct glowing wireframe pickups (`'hover'` cyan katana-board glyph, `'magnet'` magenta vortex ring, `'multiplier'` neon-green `2X` prism).
  - Also manages lightweight pooled burst particles when obstacles shatter during Revenge Climax or Shield Break.

### `src/hero-runner.js`
Exports:
- `createHeroRunner(scene)` -> `{ group, fistWorldPos, update(gameState) }`
  - Preserves the full parametric organic sculpted anime hero from `films/neon-wireframe-manga/src/hero.js` (32 curved hair locks, open jacket, amber shirt, glowing cyan katana, clenched fist, sneakers, aging morph targets, 1,850 memory shards, rising embers, fist singularity core).
  - Runner animation states driven cleanly by `gameState`:
    - `playerX`, `playerY`, `laneBank` (`-1..+1` lean tilt into lane switches), `speed` (scales biomechanical sprint cadence smoothly)
    - `isAirborne`, `vy`, `isFastFalling` (tucked athletic jump pose / sharp downward dive)
    - `isSliding`, `slideProgress` (low sleek katana dash-slide pose, torso low & tilted, katana swept)
    - `hoverActive` (displays glowing cyan wireframe Katana Hover-Board beneath feet + surfing stance!)
    - `agingAmount`, `glitchIntensity` (Act II brittle silver-white morph + vertex jitter on stumble)
    - `climaxPhase` (`'none' | 'implosion' | 'impact' | 'active'`), `implosionAmount`, `impactFlash`, `shatterAmount`, `emberAmount` (on Game Over dissolve).
    - Keeps `fistWorldPos` updated accurately every frame.

### `src/titan-boss.js`
Exports:
- `createTitanBoss(scene)` -> `{ group, update(gameState) }`
  - Preserves the full parametric sculpted 4-armed crimson/magenta/amber Oni Titan from `films/neon-wireframe-manga/src/titan.js` (including GPU triangle shatter, 4,800-particle shatter cloud, triple shockwave rings, impact core).
  - Supports 3 live gameplay modes driven by `gameState`:
    1. **Hidden / Distant**: `titanMode === 'hidden'` (invisible or far silhouette, zero draw cost).
    2. **Stumble Pursuer (`titanMode === 'chase'`)**: Positioned behind hero at `(gameState.playerX * 0.65, -0.3, +2.85)`, scaled to `0.36` (~5.6u tall), crouched menacingly facing `-Z` (rotated `Math.PI` so claws reach forward toward hero's back!).
    3. **Milestone Boss Surge (`titanMode === 'boss'`)**: Full scale (`1.0`) at `(0, 0, TITAN_BOSS_Z)` facing `+Z` toward hero, slamming alternating lanes (`gameState.titanSlamLane`) and visibly cracking/shattering when `gameState.titanShatterAmount > 0`!

### `src/track-generator.js`
Exports:
- `createTrackGenerator(seed)` -> `{ reset(seed), generateChunk(startZ, speed, difficulty, idCounter) }`
  - Returns `{ obstacles: ObstacleData[], shards: ShardData[], powerups: PowerupData[] }`.
  - Every entity has plain numeric fields for fast zero-GC updates:
    - `ObstacleData`: `{ id, type, lane, x, y, z, width, height, length, extraSpeed, active, shattered, nearMissAwarded, rampTopY }`
    - `ShardData`: `{ id, lane, x, y, z, baseY, collected, magnetized, colorMix }`
    - `PowerupData`: `{ id, type, lane, x, y, z, collected }`
  - **Solvability Guarantee**: Every chunk runs an explicit lane-passability check verifying that at every Z-slice there is at least one valid safe state (open lane, ramp->roof transition, jumpable hurdle, or slideable gate).

### `src/game-engine.js`
Exports:
- `createGameEngine(options = {})` -> engine API:
  - `on(eventName, handler)` / `off(eventName, handler)` (simple synchronous event bus using `EVENTS`)
  - `start()`, `pause()`, `resume()`, `restart()`, `setSeed(seed)`
  - `sendInput(action)` where `action` is `'left' | 'right' | 'jump' | 'down' | 'hover' | 'climax' | 'pause'`
  - `stepFixed(dt)` — advances simulation deterministically by `dt` (typically `FIXED_DT`)
  - `update(realDt)` — accumulator loop calling `stepFixed(FIXED_DT)` (handles hit-stop freeze frames cleanly!)
  - `triggerClimax(force = false)` — triggers Revenge Climax (if `force === true` fills gauge to 100 first for QA)
  - `triggerStumble()` — QA/gameplay helper to trigger Act II stumble & Titan chase
  - `spawnBossEncounter()` — QA/gameplay helper to summon Milestone Titan Boss immediately
  - `forceGameOver()` — transitions cleanly to Game Over
  - `getState()` — returns full plain-object snapshot consumed by all renderers, HUD, audio, and `window.__GAME__`
  - `getEntities()` — returns `{ obstacles, shards, powerups }` arrays for `obstacles.js`
  - `getStats()` — returns `{ score, highScore, distance, shards, combo, maxCombo, nearMisses, titansShattered, sector, seed }`

### `src/manga-fx.js`
Exports:
- `createMangaFX(scene, camera)` -> `{ group, triggerPopup(kind), update(gameState, cameraMomentum) }`
  - `kind`: `'zubaa'` (`ズバァッ!` on near-miss / fast lane snap), `'baa'` (`バァッ!` on jump / fast-fall slam / shield break), `'zugogo'` (`ズゴゴ` during Titan chase / boss surge), `'exclaim'` (`!!!` on Revenge Climax / Titan shatter).
  - Outer perimeter diagonal manga frame bars stay pushed cleanly to screen corners (`|ax| >= 0.42`) so the 3-lane corridor is 100% unobstructed.

### `src/audio-engine.js`
Exports:
- `createGameAudioEngine()` -> `{ setEnabled(bool), isEnabled(), unlock(), onEvent(eventName, payload), update(gameState), dispose() }`
  - Zero-asset procedural Web Audio synthwave engine (136..158 BPM dynamic tempo scaling with `gameState.speed`), plus crisp gameplay SFX mapped to `EVENTS`. Strictly silent until user unlocks/enables.

### `src/hud-ui.js`
Exports:
- `createHudUI(rootEl, callbacks)` -> `{ update(gameState, audioEnabled), showNotice(text, colorHex) }`
  - `callbacks`: `{ onStart, onPauseToggle, onRestart, onClimax, onHover, onAudioToggle }`
  - Renders sharp neon wireframe manga Title Screen, minimal in-run HUD (top-left Score/Multiplier/Distance/Sector, top-right Shards/Power-ups/Audio/Pause, bottom-center slim Revenge Climax bar + `[SHIFT]` prompt when ready), Pause Overlay, and Game Over screen with stats & instant `[SPACE / ENTER]` retry.
  - Strict anti-cliché discipline: pure `#000000` translucent surfaces, 1px neon borders, monospace fonts, ZERO em-dashes, ZERO eyebrow badges, ZERO 50/50 SaaS cards.

## 4. `window.__GAME__` Deterministic QA Harness (Exposed in `src/main.js`)
```js
window.__GAME__ = {
  getState: () => engine.getState(),
  getStats: () => engine.getStats(),
  getEntities: () => engine.getEntities(),
  start: () => engine.start(),
  pause: () => engine.pause(),
  resume: () => engine.resume(),
  restart: () => engine.restart(),
  setSeed: (n) => engine.setSeed(n),
  sendInput: (action) => engine.sendInput(action),
  step: (frames = 1) => { /* runs `frames` fixed steps + renders immediately */ },
  triggerClimax: () => engine.triggerClimax(true),
  triggerStumble: () => engine.triggerStumble(),
  spawnBoss: () => engine.spawnBossEncounter(),
  forceGameOver: () => engine.forceGameOver(),
  isReady: () => true,
};
```
