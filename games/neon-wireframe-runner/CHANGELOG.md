# Changelog · SHATTER RUN: NEON WIREFRAME MANGA

## Rollback / Version Switching
The verified v1.0.0 baseline is frozen intact at `games/neon-wireframe-runner-v1/`.
- Play v1.0.0 side-by-side: `npx serve games/neon-wireframe-runner-v1`
- Play v2.0.0 (current): `npx serve games/neon-wireframe-runner`
- Revert active folder to v1.0.0 (PowerShell):
  ```powershell
  Copy-Item -Recurse -Force games/neon-wireframe-runner-v1/* games/neon-wireframe-runner/
  ```

---

## v2.1.0 (`v2.1-wallrun-rules-ui`) — 2026-11-26
- **Skyscraper Wall-Runs**: Added glowing magenta/cyan (Left) and neon-green/amber (Right) skyscraper wall-run billboards along the outer corridor with vertical shard ribbons. Press `Left` while airborne in Lane 0 (or `Right` while airborne in Lane 2) to latch sideways at `+18%` speed with a `20°` camera tilt, and press `Jump` or inward for an explosive **Wall-Kick Flip** (`+180`).
- **In-Game Controls & Rules Modal (`H` / `?`)**: Added `[ ? RULES & KEYS ]` access on the Title screen, Pause overlay, and top-right HUD (`[?]`) with automatic pause/resume during active runs.
- **QA**: Extended `verify.mjs` to 14 automated Playwright gates and 11 rendered `1280x720` screenshots.

## v2.0.0 (`v2-katana-phase-duel`) — 2026-11-26
Distinguishes SHATTER RUN from dodge-only runners with 3 interlocking anime sword-action rules:
1. **Katana Shatter-Cut (`J` / `Z` / Left-Click)**:
   - Added slashable **Crystal Barriers** (magenta/cyan dark-core walls with glowing fault seams) and hovering **Sentry Drones** plus a new 7th track archetype (`buildArchetypeKatanaGauntlet`).
   - Close-range **Just-Frame Cut** triggers a crisp 3-frame anime hit-stop, instant slash cooldown refund (enabling multi-slash chains), `+450` base score, `+14` Climax charge, and cools Aging Integrity by `-14%`.
   - Slashing during **Glass Cannon Mode** unleashes a forward-traveling cyan/silver **Energy Slash Wave** (`24u` range).
2. **Wireframe Phase-Blink (`Q` / `X` / Right-Click) + Act II Glass Cannon Stance**:
   - Momentarily drops dark-core solid collision for `0.28s` with ghost x-ray wireframe rendering (`depthTest = false`) to phase straight through oncoming maglev trains and solid hazards.
   - Costs `+34%` **Aging Integrity** per blink, activating **Glass Cannon Mode** (`x2` score multiplier up to `x16`, `3x` near-miss Climax gain, ranged Katana Slash Waves, flanking Crimson Titan pursuit, 1-hit lethal stakes; reaching `100%` without cooling triggers Phase Overload).
3. **Playable Oni Titan Boss Duel (Parry-Return -> Stagger -> Finisher Ramp)**:
   - Milestone Oni Titan Boss alternates lane shockwaves with parryable **Crimson Energy Cores**.
   - Katana-slashing an incoming core **deflects it screaming back into the Titan's chest** (`CORE PARRIED`), cracking its armor (`1/3 -> 3/3`).
   - Landing 3 deflected cores **staggers** the Titan into a kneeling pose and spawns a glowing **Center-Lane Finisher Holo-Ramp** that launches straight into an explosive 4,800-shard **Revenge Climax Finisher** (`+3000` bonus + clears Aging/Glitch).
4. **QA & Tooling**:
   - Extended `verify.mjs` to 13 automated Playwright gates (10 v1 regression gates + 3 v2 rule gates) and 9 rendered `1280x720` screenshots.

## v1.0.0 (`v1-baseline`) — 2026-11-26
- Frozen snapshot at `games/neon-wireframe-runner-v1/`.
- Core 3-lane Subway Surfers endless runner adapted from `films/neon-wireframe-manga/` with sculpted cyan Hero, 4-armed Oni Titan, quad-grid speed-line floor, pooled maglev trains/ramps/hurdles/gates, 3D extruded katakana framing, procedural Web Audio synthwave, and 10-gate Playwright QA verification.
