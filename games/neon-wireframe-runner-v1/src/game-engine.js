// ============================================================================
// SHATTER RUN: NEON WIREFRAME MANGA — DETERMINISTIC CORE GAME ENGINE
// Fixed-timestep Subway Surfers physics, ramp/rooftop support, stumble chase,
// Hover-Dash shield, Magnet/2X powerups, Revenge Climax, and Titan Boss surge.
// ============================================================================

import {
  FIXED_DT,
  LANE_X,
  LANE_COUNT,
  LANE_WIDTH,
  PLAYER_Z,
  PLAYER_HALF_W,
  PLAYER_HALF_D,
  PLAYER_STAND_H,
  PLAYER_SLIDE_H,
  GRAVITY,
  JUMP_VEL,
  FAST_FALL_VEL,
  COYOTE_TIME,
  JUMP_BUFFER_TIME,
  SLIDE_DURATION,
  LANE_SWITCH_STIFFNESS,
  BASE_SPEED,
  MAX_SPEED,
  SPEED_ACCEL_PER_METER,
  SECTORS,
  CHUNK_LENGTH,
  SPAWN_Z,
  DESPAWN_Z,
  TRAIN_HEIGHT,
  RAMP_HEIGHT,
  HURDLE_HEIGHT,
  GATE_CLEARANCE_Y,
  GATE_TOP_Y,
  SHARD_PICKUP_RADIUS,
  MAGNET_RADIUS,
  NEAR_MISS_MARGIN_X,
  NEAR_MISS_Z_WINDOW,
  STUMBLE_DURATION,
  HOVER_DURATION,
  MAGNET_DURATION,
  MULTIPLIER_DURATION,
  INVULN_AFTER_SHIELD,
  CLIMAX_MAX,
  CLIMAX_SHARD_GAIN,
  CLIMAX_NEAR_MISS_GAIN,
  CLIMAX_IMPLOSION_DUR,
  CLIMAX_HITSTOP_DUR,
  CLIMAX_ACTIVE_DUR,
  TITAN_MILESTONE_INTERVAL,
  TITAN_BOSS_Z,
  TITAN_BOSS_DURATION,
  GAME_MODE,
  EVENTS,
} from './constants.js';
import { mulberry32 } from './shaders.js';
import { createTrackGenerator } from './track-generator.js';

const HIGH_SCORE_STORAGE_KEY = 'shatter_run_neon_wireframe_high_score_v1';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function loadHighScore() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      const raw = globalThis.localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Ignore storage access errors in private/sandboxed environments
  }
  return 0;
}

function saveHighScore(val) {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(Math.floor(val)));
    }
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Create the deterministic SHATTER RUN game engine.
 * @param {{ seed?: number }} options
 */
export function createGameEngine(options = {}) {
  let seed = (Number(options.seed ?? 20261126) >>> 0) || 20261126;
  let bossRng = mulberry32(seed ^ 0x9e3779b9);
  const trackGen = createTrackGenerator(seed);
  const listeners = new Map();

  let highScore = loadHighScore();
  let accumulator = 0;

  // Entity pools/lists
  let obstacles = [];
  let shards = [];
  let powerups = [];
  const idCounter = { next: 1 };
  let farthestSpawnZ = -45.0;

  // Core state fields
  let mode = GAME_MODE.TITLE;
  let time = 0;
  let runTime = 0;
  let gameOverTimer = 0;

  let speed = BASE_SPEED;
  let distance = 0;
  let scoreFloat = 0;
  let score = 0;
  let shardCount = 0;
  let combo = 0;
  let maxCombo = 0;
  let comboDecayTimer = 0;
  let multiplier = 1;
  let nearMisses = 0;
  let titansShattered = 0;
  let sectorIndex = 0;

  // Player kinematics
  let targetLane = 1;
  let prevLane = 1;
  let playerX = LANE_X[1];
  let playerY = 0;
  let vy = 0;
  let groundY = 0;
  let laneBank = 0;
  let laneSwitchTimer = 0;
  let isGrounded = true;
  let isAirborne = false;
  let isFastFalling = false;
  let pendingLandingSlide = false;
  let coyoteTimer = 0;
  let jumpBufferTimer = 0;
  let isSliding = false;
  let slideTimer = 0;
  let slideDuration = SLIDE_DURATION;
  let onTrainRoof = false;
  let onRamp = false;

  // Power-ups & invulnerability
  let hoverActive = false;
  let hoverTimer = 0;
  let hoverCharges = 1;
  let magnetTimer = 0;
  let multiplierTimer = 0;
  let invulnTimer = 0;

  // Act II stumble / aging / glitch
  let stumbleTimer = 0;
  let agingAmount = 0;
  let glitchIntensity = 0;

  // Act III Revenge Climax
  let climaxGauge = 0;
  let climaxPhase = 'none'; // 'none' | 'implosion' | 'impact' | 'active'
  let climaxTimer = 0;
  let climaxProgress = 0;
  let implosionAmount = 0;
  let impactFlash = 0;
  let shatterAmount = 0;
  let hitStopTimer = 0;

  // Oni Titan state
  let titanMode = 'hidden'; // 'hidden' | 'chase' | 'boss'
  let titanZ = -180.0;
  let titanTimer = 0;
  let titanAttackCooldown = 0;
  let titanSlamLane = -1;
  let titanSlamProgress = 0;
  let titanShatterAmount = 0;
  let titanShatterHold = 0;
  let nextTitanMilestone = TITAN_MILESTONE_INTERVAL;

  // Visual FX scalars
  let emberAmount = 0;
  let cameraShake = 0;
  let deathCause = '';

  // --------------------------------------------------------------------------
  // EVENT BUS
  // --------------------------------------------------------------------------
  function on(eventName, handler) {
    if (typeof handler !== 'function') return () => {};
    let set = listeners.get(eventName);
    if (!set) {
      set = new Set();
      listeners.set(eventName, set);
    }
    set.add(handler);
    return () => off(eventName, handler);
  }

  function off(eventName, handler) {
    const set = listeners.get(eventName);
    if (set) {
      set.delete(handler);
    }
  }

  function emit(eventName, payload = {}) {
    const set = listeners.get(eventName);
    if (!set || set.size === 0) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch {
        // Keep simulation resilient even if an external listener throws
      }
    }
  }

  // --------------------------------------------------------------------------
  // WORLD TRACK STREAMING HELPERS
  // --------------------------------------------------------------------------
  function appendChunk(startZ) {
    const difficulty = clamp(distance / 2400, 0, 1);
    const chunk = trackGen.generateChunk(startZ, speed, difficulty, idCounter);
    for (let i = 0; i < chunk.obstacles.length; i++) obstacles.push(chunk.obstacles[i]);
    for (let i = 0; i < chunk.shards.length; i++) shards.push(chunk.shards[i]);
    for (let i = 0; i < chunk.powerups.length; i++) powerups.push(chunk.powerups[i]);
  }

  function populateInitialTrack() {
    obstacles = [];
    shards = [];
    powerups = [];
    idCounter.next = 1;
    trackGen.reset(seed);
    bossRng = mulberry32(seed ^ 0x9e3779b9);

    farthestSpawnZ = -45.0;
    while (farthestSpawnZ > SPAWN_Z - CHUNK_LENGTH * 0.5) {
      appendChunk(farthestSpawnZ);
      farthestSpawnZ -= CHUNK_LENGTH;
    }
  }

  function resetRunState(targetMode) {
    mode = targetMode;
    accumulator = 0;
    runTime = 0;
    gameOverTimer = 0;

    speed = BASE_SPEED;
    distance = 0;
    scoreFloat = 0;
    score = 0;
    shardCount = 0;
    combo = 0;
    maxCombo = 0;
    comboDecayTimer = 0;
    multiplier = 1;
    nearMisses = 0;
    titansShattered = 0;
    sectorIndex = 0;

    targetLane = 1;
    prevLane = 1;
    playerX = LANE_X[1];
    playerY = 0;
    vy = 0;
    groundY = 0;
    laneBank = 0;
    laneSwitchTimer = 0;
    isGrounded = true;
    isAirborne = false;
    isFastFalling = false;
    pendingLandingSlide = false;
    coyoteTimer = 0;
    jumpBufferTimer = 0;
    isSliding = false;
    slideTimer = 0;
    slideDuration = SLIDE_DURATION;
    onTrainRoof = false;
    onRamp = false;

    hoverActive = false;
    hoverTimer = 0;
    hoverCharges = 1;
    magnetTimer = 0;
    multiplierTimer = 0;
    invulnTimer = 0;

    stumbleTimer = 0;
    agingAmount = 0;
    glitchIntensity = 0;

    climaxGauge = 0;
    climaxPhase = 'none';
    climaxTimer = 0;
    climaxProgress = 0;
    implosionAmount = 0;
    impactFlash = 0;
    shatterAmount = 0;
    hitStopTimer = 0;

    titanMode = 'hidden';
    titanZ = -180.0;
    titanTimer = 0;
    titanAttackCooldown = 0;
    titanSlamLane = -1;
    titanSlamProgress = 0;
    titanShatterAmount = 0;
    titanShatterHold = 0;
    nextTitanMilestone = TITAN_MILESTONE_INTERVAL;

    emberAmount = 0;
    cameraShake = 0;
    deathCause = '';

    populateInitialTrack();
  }

  // Initialize title scene deterministically on creation
  resetRunState(GAME_MODE.TITLE);

  // --------------------------------------------------------------------------
  // INTERNAL GAMEPLAY HELPERS
  // --------------------------------------------------------------------------
  function executeJump() {
    vy = JUMP_VEL;
    isGrounded = false;
    isAirborne = true;
    coyoteTimer = 0;
    jumpBufferTimer = 0;
    isSliding = false;
    slideTimer = 0;
    isFastFalling = false;
    pendingLandingSlide = false;
    emit(EVENTS.JUMP, { lane: targetLane, y: playerY, onTrainRoof });
  }

  function applyStumble(obstacleId = null) {
    stumbleTimer = STUMBLE_DURATION;
    agingAmount = Math.max(agingAmount, 0.45);
    glitchIntensity = 0.92;
    cameraShake = Math.max(cameraShake, 0.65);
    combo = 0;
    if (titanMode !== 'boss') {
      titanMode = 'chase';
      titanZ = 2.85;
      titanShatterAmount = 0;
    }
    emit(EVENTS.STUMBLE, { lane: targetLane, obstacleId, stumbleTimer });
  }

  function triggerShieldBreak() {
    hoverActive = false;
    hoverTimer = 0;
    invulnTimer = INVULN_AFTER_SHIELD;
    cameraShake = Math.max(cameraShake, 0.78);
    impactFlash = Math.max(impactFlash, 0.55);

    let cleared = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (!o.active || o.shattered) continue;
      if (Math.abs(o.z - PLAYER_Z) <= 22.0) {
        o.shattered = true;
        o.active = false;
        cleared += 1;
      }
    }

    emit(EVENTS.SHIELD_BREAK, { x: playerX, y: playerY, z: PLAYER_Z, cleared });
  }

  function enterGameOver(cause = 'collision') {
    if (mode === GAME_MODE.GAMEOVER) return;
    mode = GAME_MODE.GAMEOVER;
    deathCause = cause;
    gameOverTimer = 0;
    emberAmount = 0.02;
    cameraShake = Math.max(cameraShake, 0.85);
    impactFlash = Math.max(impactFlash, 0.45);
    hitStopTimer = 0;

    if (score > highScore) {
      highScore = score;
      saveHighScore(highScore);
    }

    emit(EVENTS.GAMEOVER, { cause, stats: getStats() });
  }

  function computeMultiplier() {
    const comboStep = Math.min(4, 1 + Math.floor(combo / 5));
    const bonus = multiplierTimer > 0 ? 2 : 1;
    return clamp(comboStep * bonus, 1, 8);
  }

  function spawnTitanShockwaves() {
    // Always keep at least 1 safe lane!
    const safeLane = Math.floor(bossRng() * LANE_COUNT);
    const attackCount = sectorIndex >= 2 || bossRng() < 0.55 ? 2 : 1;
    const attackLanes = [];
    for (let l = 0; l < LANE_COUNT; l++) {
      if (l !== safeLane) attackLanes.push(l);
    }
    if (attackCount === 1 && attackLanes.length > 1) {
      const keepIdx = bossRng() < 0.5 ? 0 : 1;
      attackLanes.splice(1 - keepIdx, 1);
    }

    for (let i = 0; i < attackLanes.length; i++) {
      const lane = attackLanes[i];
      obstacles.push({
        id: idCounter.next++,
        type: 'titan_wave',
        lane,
        x: LANE_X[lane],
        y: 0,
        z: TITAN_BOSS_Z + 4.0,
        width: LANE_WIDTH * 0.92,
        height: HURDLE_HEIGHT * 1.12,
        length: 2.0,
        extraSpeed: 24.0,
        active: true,
        shattered: false,
        nearMissAwarded: false,
        rampTopY: 0,
      });
    }

    titanSlamLane = attackLanes[0] ?? 1;
    titanSlamProgress = 1.0;
    cameraShake = Math.max(cameraShake, 0.38);
    emit(EVENTS.TITAN_SHOCKWAVE, { lanes: attackLanes, safeLane });
  }

  function executeClimaxImpact() {
    climaxPhase = 'impact';
    hitStopTimer = CLIMAX_HITSTOP_DUR;
    impactFlash = 1.0;
    cameraShake = 1.0;
    implosionAmount = 0;
    shatterAmount = 1.0;

    let shatteredCount = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (!o.active || o.shattered) continue;
      if (o.z >= -95.0 && o.z <= 18.0) {
        o.shattered = true;
        o.active = false;
        shatteredCount += 1;
      }
    }

    if (shatteredCount > 0) {
      scoreFloat += shatteredCount * 120 * multiplier;
    }

    let didShatterTitan = false;
    if (titanMode === 'boss' || titanMode === 'chase') {
      didShatterTitan = true;
      titanShatterAmount = 0.08;
      titanShatterHold = 0;
      titansShattered += 1;
      scoreFloat += 1500 * multiplier;
      if (titanMode === 'chase') {
        stumbleTimer = 0;
      }
      emit(EVENTS.TITAN_SHATTER, { titansShattered, previousMode: titanMode });
    }

    score = Math.floor(scoreFloat);
    if (score > highScore) {
      highScore = score;
      saveHighScore(highScore);
    }

    emit(EVENTS.CLIMAX_IMPACT, { shatteredCount, titanShattered: didShatterTitan });
  }

  // --------------------------------------------------------------------------
  // PUBLIC LIFECYCLE & CONTROL API
  // --------------------------------------------------------------------------
  function start() {
    resetRunState(GAME_MODE.PLAYING);
    emit(EVENTS.START, { seed });
  }

  function pause() {
    if (mode !== GAME_MODE.PLAYING) return;
    mode = GAME_MODE.PAUSED;
    emit(EVENTS.PAUSE, { distance, score });
  }

  function resume() {
    if (mode !== GAME_MODE.PAUSED) return;
    mode = GAME_MODE.PLAYING;
    accumulator = 0;
    emit(EVENTS.RESUME, { distance, score });
  }

  function restart() {
    resetRunState(GAME_MODE.PLAYING);
    emit(EVENTS.RESTART, { seed });
  }

  function setSeed(newSeed) {
    seed = (Number(newSeed) >>> 0) || 20261126;
    trackGen.reset(seed);
    bossRng = mulberry32(seed ^ 0x9e3779b9);
    if (mode === GAME_MODE.TITLE) {
      populateInitialTrack();
    }
  }

  function triggerClimax(force = false) {
    if (mode !== GAME_MODE.PLAYING) return false;
    if (climaxPhase !== 'none') return false;
    if (force) {
      climaxGauge = CLIMAX_MAX;
    }
    if (climaxGauge < CLIMAX_MAX) return false;

    climaxGauge = CLIMAX_MAX;
    climaxPhase = 'implosion';
    climaxTimer = CLIMAX_IMPLOSION_DUR;
    climaxProgress = 0;
    implosionAmount = 0.02;
    cameraShake = Math.max(cameraShake, 0.35);
    emit(EVENTS.CLIMAX, { phase: 'implosion', force });
    return true;
  }

  function triggerStumble() {
    if (mode !== GAME_MODE.PLAYING) return false;
    applyStumble(null);
    return true;
  }

  function spawnBossEncounter() {
    if (mode !== GAME_MODE.PLAYING) return false;
    titanMode = 'boss';
    titanZ = TITAN_BOSS_Z;
    titanTimer = TITAN_BOSS_DURATION;
    titanAttackCooldown = 1.05;
    titanSlamLane = -1;
    titanSlamProgress = 0;
    titanShatterAmount = 0;
    titanShatterHold = 0;
    cameraShake = Math.max(cameraShake, 0.55);
    emit(EVENTS.TITAN_SURGE, { distance, sector: SECTORS[sectorIndex].id });
    return true;
  }

  function forceGameOver() {
    enterGameOver('forced');
  }

  function sendInput(action) {
    if (action === 'pause') {
      if (mode === GAME_MODE.PLAYING) pause();
      else if (mode === GAME_MODE.PAUSED) resume();
      return;
    }

    if (mode !== GAME_MODE.PLAYING) return;

    switch (action) {
      case 'left': {
        if (targetLane > 0) {
          prevLane = targetLane;
          targetLane -= 1;
          laneSwitchTimer = 0.25;
          emit(EVENTS.LANE_CHANGE, { from: prevLane, to: targetLane, dir: -1 });
        }
        break;
      }
      case 'right': {
        if (targetLane < LANE_COUNT - 1) {
          prevLane = targetLane;
          targetLane += 1;
          laneSwitchTimer = 0.25;
          emit(EVENTS.LANE_CHANGE, { from: prevLane, to: targetLane, dir: 1 });
        }
        break;
      }
      case 'jump': {
        jumpBufferTimer = JUMP_BUFFER_TIME;
        if (isGrounded || coyoteTimer > 0) {
          executeJump();
        }
        break;
      }
      case 'down': {
        if (!isGrounded) {
          vy = Math.min(vy, FAST_FALL_VEL);
          isFastFalling = true;
          pendingLandingSlide = true;
          emit(EVENTS.FAST_FALL, { lane: targetLane, y: playerY });
        } else {
          isSliding = true;
          slideTimer = SLIDE_DURATION;
          slideDuration = SLIDE_DURATION;
          emit(EVENTS.SLIDE, { lane: targetLane, y: playerY, fromFastFall: false });
        }
        break;
      }
      case 'hover': {
        if (!hoverActive && hoverCharges > 0) {
          hoverCharges -= 1;
          hoverActive = true;
          hoverTimer = HOVER_DURATION;
          emit(EVENTS.POWERUP_COLLECT, { type: 'hover', activatedByInput: true, x: playerX, y: playerY, z: PLAYER_Z });
        }
        break;
      }
      case 'climax': {
        triggerClimax(false);
        break;
      }
      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // FIXED-TIMESTEP SIMULATION STEP
  // --------------------------------------------------------------------------
  function stepFixed(dt = FIXED_DT) {
    if (mode === GAME_MODE.PAUSED) return;

    time += dt;

    if (mode === GAME_MODE.TITLE) {
      // Gentle idle animation clock only; track preview remains poised ahead
      return;
    }

    if (mode === GAME_MODE.GAMEOVER) {
      gameOverTimer += dt;
      emberAmount = clamp(gameOverTimer / 2.2, 0.02, 1.0);
      cameraShake = Math.max(0, cameraShake - dt * 2.2);
      impactFlash = Math.max(0, impactFlash - dt * 2.0);
      glitchIntensity = Math.max(0, glitchIntensity - dt * 1.5);
      return;
    }

    // --- HIT-STOP FREEZE FRAMES (Revenge Climax Impact) ---
    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - dt);
      impactFlash = Math.max(0.65, impactFlash - dt * 1.5);
      if (hitStopTimer <= 0 && climaxPhase === 'impact') {
        climaxPhase = 'active';
        climaxTimer = CLIMAX_ACTIVE_DUR;
      }
      return;
    }

    // --- SECTOR & SPEED COMPUTATION ---
    let newSectorIdx = 0;
    for (let i = SECTORS.length - 1; i >= 0; i--) {
      if (distance >= SECTORS[i].minDist) {
        newSectorIdx = i;
        break;
      }
    }
    sectorIndex = newSectorIdx;
    const sectorBonus = SECTORS[sectorIndex].speedBonus;

    let targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + distance * SPEED_ACCEL_PER_METER + sectorBonus);
    if (climaxPhase === 'implosion') {
      targetSpeed *= 0.8;
    } else if (climaxPhase === 'active') {
      targetSpeed = Math.min(MAX_SPEED + 12.0, targetSpeed + 13.0);
    }
    speed += (targetSpeed - speed) * Math.min(1, dt * 6.0);

    // --- DISTANCE, COMBO & SCORE ---
    const dz = speed * dt;
    distance += dz;
    runTime += dt;

    if (comboDecayTimer > 0) {
      comboDecayTimer = Math.max(0, comboDecayTimer - dt);
      if (comboDecayTimer <= 0) {
        combo = 0;
      }
    }
    multiplier = computeMultiplier();

    scoreFloat += dz * 1.5 * multiplier;
    score = Math.floor(scoreFloat);
    if (score > highScore) {
      highScore = score;
    }

    // --- TIMERS & STATUS EFFECTS ---
    laneSwitchTimer = Math.max(0, laneSwitchTimer - dt);
    coyoteTimer = Math.max(0, coyoteTimer - dt);
    jumpBufferTimer = Math.max(0, jumpBufferTimer - dt);
    invulnTimer = Math.max(0, invulnTimer - dt);
    cameraShake = Math.max(0, cameraShake - dt * 2.5);
    impactFlash = Math.max(0, impactFlash - dt * 2.1);

    if (hoverActive) {
      hoverTimer = Math.max(0, hoverTimer - dt);
      if (hoverTimer <= 0) {
        hoverActive = false;
      }
    }
    if (magnetTimer > 0) {
      magnetTimer = Math.max(0, magnetTimer - dt);
    }
    if (multiplierTimer > 0) {
      multiplierTimer = Math.max(0, multiplierTimer - dt);
    }

    // Act II Stumble / Aging / Pursuer Titan
    if (stumbleTimer > 0) {
      stumbleTimer = Math.max(0, stumbleTimer - dt);
      agingAmount += (0.85 - agingAmount) * Math.min(1, dt * 7.5);
      const ratio = stumbleTimer / STUMBLE_DURATION;
      glitchIntensity = 0.18 + 0.42 * ratio + 0.12 * Math.abs(Math.sin(time * 28.0));
      if (titanMode !== 'boss') {
        titanMode = 'chase';
        titanZ += (2.85 - titanZ) * Math.min(1, dt * 8.0);
      }
      if (stumbleTimer <= 0) {
        emit(EVENTS.STUMBLE_RECOVER, { distance });
        if (titanMode === 'chase' && titanShatterAmount <= 0) {
          titanMode = 'hidden';
          titanZ = -180.0;
        }
      }
    } else {
      agingAmount = Math.max(0, agingAmount - dt * 2.0);
      glitchIntensity = Math.max(0, glitchIntensity - dt * 3.2);
    }

    // Act III Revenge Climax state machine
    if (climaxPhase === 'implosion') {
      climaxTimer = Math.max(0, climaxTimer - dt);
      implosionAmount = clamp(1 - climaxTimer / CLIMAX_IMPLOSION_DUR, 0, 1);
      climaxProgress = implosionAmount * 0.2;
      if (climaxTimer <= 0) {
        executeClimaxImpact();
        return; // Freeze begins immediately on impact frame
      }
    } else if (climaxPhase === 'active') {
      climaxTimer = Math.max(0, climaxTimer - dt);
      climaxProgress = clamp(1 - climaxTimer / CLIMAX_ACTIVE_DUR, 0, 1);
      shatterAmount = Math.max(0, shatterAmount - dt * 0.85);
      climaxGauge = clamp((climaxTimer / CLIMAX_ACTIVE_DUR) * CLIMAX_MAX, 0, CLIMAX_MAX);
      if (climaxTimer <= 0) {
        climaxPhase = 'none';
        climaxGauge = 0;
        climaxProgress = 0;
        shatterAmount = 0;
        invulnTimer = Math.max(invulnTimer, 0.85);
      }
    }

    // Milestone Oni Titan Boss state machine
    if (distance >= nextTitanMilestone && titanMode !== 'boss') {
      nextTitanMilestone += TITAN_MILESTONE_INTERVAL;
      spawnBossEncounter();
    }

    if (titanMode === 'boss' || titanShatterAmount > 0) {
      if (titanShatterAmount > 0) {
        titanShatterAmount = Math.min(1.0, titanShatterAmount + dt * 0.82);
        if (titanShatterAmount >= 1.0) {
          titanShatterHold += dt;
          if (titanShatterHold >= 0.65) {
            titanMode = stumbleTimer > 0 ? 'chase' : 'hidden';
            titanZ = titanMode === 'chase' ? 2.85 : -180.0;
            titanShatterAmount = 0;
            titanShatterHold = 0;
            titanSlamLane = -1;
          }
        }
      } else if (titanMode === 'boss') {
        titanZ += (TITAN_BOSS_Z - titanZ) * Math.min(1, dt * 6.0);
        titanTimer = Math.max(0, titanTimer - dt);
        titanSlamProgress = Math.max(0, titanSlamProgress - dt * 2.2);
        titanAttackCooldown -= dt;
        if (titanAttackCooldown <= 0 && titanTimer > 1.2) {
          spawnTitanShockwaves();
          titanAttackCooldown = Math.max(1.15, 1.75 - sectorIndex * 0.12);
        }
        if (titanTimer <= 0) {
          titanMode = stumbleTimer > 0 ? 'chase' : 'hidden';
          titanZ = titanMode === 'chase' ? 2.85 : -180.0;
          titanSlamLane = -1;
          titanSlamProgress = 0;
        }
      }
    }

    // --- PLAYER LATERAL SPRING & LANE BANK ---
    const desiredX = LANE_X[targetLane];
    const prevX = playerX;
    const springAlpha = 1 - Math.exp(-LANE_SWITCH_STIFFNESS * dt);
    playerX += (desiredX - playerX) * springAlpha;
    if (Math.abs(desiredX - playerX) < 0.004) {
      playerX = desiredX;
    }
    const lateralVel = (playerX - prevX) / dt;
    const targetBank = clamp(-lateralVel / 22.0, -1, 1);
    laneBank += (targetBank - laneBank) * Math.min(1, dt * 16.0);

    // --- STREAM WORLD ENTITIES TOWARD +Z ---
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.z += (speed + o.extraSpeed) * dt;
      if (o.z - o.length * 0.5 > DESPAWN_Z) {
        obstacles.splice(i, 1);
      }
    }

    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      if (!s.magnetized) {
        s.z += speed * dt;
      }
      if (s.collected || s.z > DESPAWN_Z) {
        shards.splice(i, 1);
      }
    }

    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.z += speed * dt;
      if (p.collected || p.z > DESPAWN_Z) {
        powerups.splice(i, 1);
      }
    }

    farthestSpawnZ += dz;
    while (farthestSpawnZ > SPAWN_Z) {
      appendChunk(farthestSpawnZ);
      farthestSpawnZ -= CHUNK_LENGTH;
    }

    // --- SURFACE SUPPORT (FLOOR, RAMP, TRAIN ROOF) & VERTICAL PHYSICS ---
    let supportY = 0;
    let supportKind = 'floor';

    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (!o.active || o.shattered) continue;
      if (o.type !== 'ramp' && o.type !== 'static_train' && o.type !== 'oncoming_train') continue;

      const xOverlap = Math.abs(playerX - o.x) < o.width * 0.5 + PLAYER_HALF_W * 0.55;
      if (!xOverlap) continue;

      const halfL = o.length * 0.5 + PLAYER_HALF_D;
      if (PLAYER_Z < o.z - halfL || PLAYER_Z > o.z + halfL) continue;

      if (o.type === 'ramp') {
        const frontZ = o.z + o.length * 0.5;
        const t = clamp((frontZ - PLAYER_Z) / o.length, 0, 1);
        const rampSurfaceY = t * (o.rampTopY || RAMP_HEIGHT);
        if (playerY >= rampSurfaceY - 1.15 && rampSurfaceY >= supportY) {
          supportY = rampSurfaceY;
          supportKind = 'ramp';
        }
      } else {
        // Train rooftop landing & walking support
        const roofY = o.height || TRAIN_HEIGHT;
        if (playerY >= roofY - 0.58 && vy <= 1.2 && roofY >= supportY) {
          supportY = roofY;
          supportKind = 'train';
        }
      }
    }

    const wasGrounded = isGrounded;
    const prevGroundY = groundY;
    groundY = supportY;
    onRamp = supportKind === 'ramp';
    onTrainRoof = supportKind === 'train';

    if (onRamp && wasGrounded && vy <= 0) {
      // Hug ascending ramp seamlessly
      playerY = groundY;
      vy = 0;
      isGrounded = true;
      isAirborne = false;
    } else {
      if (wasGrounded && groundY < prevGroundY - 0.25 && vy <= 0) {
        // Stepped off train rooftop or ledge -> grant generous coyote time for roof-to-roof jumps
        isGrounded = false;
        isAirborne = true;
        coyoteTimer = COYOTE_TIME;
      }

      if (!isGrounded || playerY > groundY + 0.001) {
        vy -= GRAVITY * dt;
        playerY += vy * dt;
        isAirborne = true;
      }

      if (playerY <= groundY && vy <= 0) {
        playerY = groundY;
        const impactVy = vy;
        vy = 0;
        isGrounded = true;
        isAirborne = false;

        if (!wasGrounded) {
          const didFastFall = isFastFalling;
          isFastFalling = false;
          emit(EVENTS.LAND, { y: groundY, onTrainRoof, onRamp, fastFall: didFastFall, impactVy });

          if (pendingLandingSlide) {
            pendingLandingSlide = false;
            isSliding = true;
            slideDuration = SLIDE_DURATION * 0.72;
            slideTimer = slideDuration;
            cameraShake = Math.max(cameraShake, 0.26);
            emit(EVENTS.SLIDE, { lane: targetLane, y: playerY, fromFastFall: true });
          }
        }
      }
    }

    // Execute buffered jump if now eligible
    if (jumpBufferTimer > 0 && (isGrounded || coyoteTimer > 0)) {
      executeJump();
    }

    // Slide timer decay
    if (isSliding) {
      slideTimer = Math.max(0, slideTimer - dt);
      if (slideTimer <= 0) {
        isSliding = false;
      }
    }

    // --- OBSTACLE COLLISIONS & NEAR-MISS GRAZE ---
    const pMinX = playerX - PLAYER_HALF_W;
    const pMaxX = playerX + PLAYER_HALF_W;
    const pMinZ = PLAYER_Z - PLAYER_HALF_D;
    const pMaxZ = PLAYER_Z + PLAYER_HALF_D;
    const pMinY = playerY;
    const pMaxY = playerY + (isSliding ? PLAYER_SLIDE_H : PLAYER_STAND_H);

    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (!o.active || o.shattered) continue;
      if (o.type === 'ramp') continue; // Ramps are supportive geometry, never lethal

      const obsMinX = o.x - o.width * 0.5;
      const obsMaxX = o.x + o.width * 0.5;
      const obsMinZ = o.z - o.length * 0.5;
      const obsMaxZ = o.z + o.length * 0.5;

      let obsMinY = 0;
      let obsMaxY = o.height;
      if (o.type === 'static_train' || o.type === 'oncoming_train') {
        obsMinY = 0;
        obsMaxY = o.height - 0.58; // Above this is safe rooftop support
      } else if (o.type === 'hurdle' || o.type === 'titan_wave') {
        obsMinY = 0;
        obsMaxY = o.height - 0.14;
      } else if (o.type === 'gate') {
        obsMinY = GATE_CLEARANCE_Y;
        obsMaxY = GATE_TOP_Y;
      }

      const overlapX = pMaxX > obsMinX && pMinX < obsMaxX;
      const overlapZ = pMaxZ > obsMinZ && pMinZ < obsMaxZ;
      const overlapY = pMaxY > obsMinY && pMinY < obsMaxY;

      if (overlapX && overlapZ && overlapY) {
        // 1. Revenge Climax invulnerability -> shatter obstacle!
        if (climaxPhase === 'active' || climaxPhase === 'impact') {
          o.shattered = true;
          o.active = false;
          scoreFloat += 150 * multiplier;
          cameraShake = Math.max(cameraShake, 0.32);
          continue;
        }

        // 2. Post-shield grace invulnerability -> shatter cleanly
        if (invulnTimer > 0) {
          o.shattered = true;
          o.active = false;
          continue;
        }

        // 3. Side-Clip Stumble into a train while switching lanes alongside its body
        const isTrain = o.type === 'static_train' || o.type === 'oncoming_train';
        const isSideClip =
          isTrain &&
          laneSwitchTimer > 0 &&
          prevLane !== o.lane &&
          PLAYER_Z < obsMaxZ - 1.25;

        if (isSideClip) {
          // Bounce hero cleanly back to previous lane
          const bounceLane = prevLane;
          prevLane = targetLane;
          targetLane = bounceLane;
          laneSwitchTimer = 0;

          if (stumbleTimer > 0) {
            if (hoverActive) {
              triggerShieldBreak();
              continue;
            }
            enterGameOver('double_stumble');
            return;
          }
          applyStumble(o.id);
          continue;
        }

        // 4. Hover-Dash Shield Break saves from fatal head-on impact
        if (hoverActive) {
          triggerShieldBreak();
          continue;
        }

        // 5. Fatal Collision -> Game Over
        enterGameOver(o.type);
        return;
      }

      // Near-Miss Graze check (adjacent lane pass or tight jump/slide clearance)
      if (!o.nearMissAwarded) {
        const isTrain = o.type === 'static_train' || o.type === 'oncoming_train';
        const inZWindow = isTrain
          ? obsMaxZ >= 0.0 && obsMaxZ <= 4.5
          : o.z >= 0.0 && o.z <= NEAR_MISS_Z_WINDOW;

        if (inZWindow) {
          const dx = Math.abs(playerX - o.x);
          const halfCombinedW = o.width * 0.5 + PLAYER_HALF_W;
          const adjacentGraze =
            dx > halfCombinedW * 0.9 &&
            dx <= halfCombinedW + NEAR_MISS_MARGIN_X &&
            playerY < o.height + 0.5;
          const hurdleJumpGraze =
            (o.type === 'hurdle' || o.type === 'titan_wave') &&
            dx < halfCombinedW &&
            playerY >= obsMaxY &&
            playerY <= o.height + 2.1;
          const gateSlideGraze =
            o.type === 'gate' &&
            dx < halfCombinedW &&
            isSliding &&
            pMaxY <= GATE_CLEARANCE_Y;

          if (adjacentGraze || hurdleJumpGraze || gateSlideGraze) {
            o.nearMissAwarded = true;
            nearMisses += 1;
            combo += 1;
            maxCombo = Math.max(maxCombo, combo);
            comboDecayTimer = 4.5;
            multiplier = computeMultiplier();
            scoreFloat += 75 * multiplier;
            if (climaxPhase === 'none') {
              climaxGauge = Math.min(CLIMAX_MAX, climaxGauge + CLIMAX_NEAR_MISS_GAIN);
            }
            emit(EVENTS.NEAR_MISS, {
              type: o.type,
              combo,
              nearMisses,
              x: o.x,
              y: playerY + 1.0,
              z: o.z,
            });
          }
        }
      }
    }

    // --- MEMORY SHARDS COLLECTION & MAGNET ---
    const pickupY = playerY + (isSliding ? 0.7 : 1.25);
    const pickupR2 = SHARD_PICKUP_RADIUS * SHARD_PICKUP_RADIUS;

    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      if (s.collected) continue;

      const dx = playerX - s.x;
      const dy = pickupY - s.y;
      const dzS = PLAYER_Z - s.z;
      const distSq = dx * dx + dy * dy + dzS * dzS;

      if (magnetTimer > 0 && !s.magnetized && s.z > -MAGNET_RADIUS && s.z < 4.0) {
        if (distSq <= MAGNET_RADIUS * MAGNET_RADIUS) {
          s.magnetized = true;
        }
      }

      if (s.magnetized) {
        const pull = 1 - Math.exp(-18.0 * dt);
        s.x += (playerX - s.x) * pull;
        s.y += (pickupY - s.y) * pull;
        s.z += (PLAYER_Z - s.z) * pull;
      }

      const ndx = playerX - s.x;
      const ndy = pickupY - s.y;
      const ndz = PLAYER_Z - s.z;
      if (ndx * ndx + ndy * ndy + ndz * ndz <= pickupR2) {
        s.collected = true;
        shardCount += 1;
        combo += 1;
        maxCombo = Math.max(maxCombo, combo);
        comboDecayTimer = 4.5;
        multiplier = computeMultiplier();
        scoreFloat += 25 * multiplier;
        if (climaxPhase === 'none') {
          climaxGauge = Math.min(CLIMAX_MAX, climaxGauge + CLIMAX_SHARD_GAIN);
        }
        emit(EVENTS.SHARD_COLLECT, {
          shards: shardCount,
          combo,
          x: s.x,
          y: s.y,
          z: s.z,
        });
        shards.splice(i, 1);
      }
    }

    // --- POWER-UPS COLLECTION ---
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      if (p.collected) continue;

      const dx = Math.abs(playerX - p.x);
      const dy = Math.abs(pickupY - p.y);
      const dzP = Math.abs(PLAYER_Z - p.z);

      if (dx <= 1.75 && dy <= 1.85 && dzP <= 1.95) {
        p.collected = true;
        if (p.type === 'hover') {
          hoverActive = true;
          hoverTimer = HOVER_DURATION;
          hoverCharges = Math.min(3, hoverCharges + 1);
        } else if (p.type === 'magnet') {
          magnetTimer = MAGNET_DURATION;
        } else if (p.type === 'multiplier') {
          multiplierTimer = MULTIPLIER_DURATION;
          multiplier = computeMultiplier();
        }
        scoreFloat += 100 * multiplier;
        emit(EVENTS.POWERUP_COLLECT, {
          type: p.type,
          activatedByInput: false,
          x: p.x,
          y: p.y,
          z: p.z,
        });
        powerups.splice(i, 1);
      }
    }

    // Final score sync
    score = Math.floor(scoreFloat);
    if (score > highScore) {
      highScore = score;
    }
  }

  function update(realDt) {
    const dt = clamp(Number.isFinite(realDt) ? realDt : FIXED_DT, 0, 0.1);
    if (mode === GAME_MODE.PAUSED) {
      return getState();
    }
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 8) {
      stepFixed(FIXED_DT);
      accumulator -= FIXED_DT;
      steps += 1;
    }
    return getState();
  }

  // --------------------------------------------------------------------------
  // SNAPSHOT GETTERS
  // --------------------------------------------------------------------------
  function getStats() {
    const currentSector = SECTORS[sectorIndex] || SECTORS[0];
    return {
      score,
      highScore,
      distance: Math.floor(distance),
      shards: shardCount,
      combo,
      maxCombo,
      nearMisses,
      titansShattered,
      sector: currentSector.id,
      sectorName: currentSector.name,
      seed,
    };
  }

  function getEntities() {
    return { obstacles, shards, powerups };
  }

  function getState() {
    const currentSector = SECTORS[sectorIndex] || SECTORS[0];
    const slideProgress = isSliding && slideDuration > 0
      ? clamp(1 - slideTimer / slideDuration, 0, 1)
      : 0;

    return {
      mode,
      time,
      runTime,
      seed,

      // Progression & scoring
      speed,
      distance,
      score,
      highScore,
      shards: shardCount,
      combo,
      maxCombo,
      multiplier,
      nearMisses,
      titansShattered,
      sector: currentSector.id,
      sectorIndex,
      sectorName: currentSector.name,

      // Hero kinematics
      lane: targetLane,
      targetLane,
      prevLane,
      playerX,
      playerY,
      playerZ: PLAYER_Z,
      vy,
      groundY,
      laneBank,
      isGrounded,
      isAirborne,
      isFastFalling,
      isSliding,
      slideTimer,
      slideProgress,
      onTrainRoof,
      onRamp,

      // Power-ups & defense
      hoverActive,
      hoverTimer,
      hoverCharges,
      magnetActive: magnetTimer > 0,
      magnetTimer,
      multiplierActive: multiplierTimer > 0,
      multiplierTimer,
      invulnTimer,
      isInvuln: invulnTimer > 0,

      // Act II Stumble / Aging / Glitch
      stumbleTimer,
      isStumbling: stumbleTimer > 0,
      agingAmount,
      glitchIntensity,

      // Act III Revenge Climax
      climaxGauge,
      climaxMax: CLIMAX_MAX,
      climaxReady: climaxGauge >= CLIMAX_MAX && climaxPhase === 'none',
      climaxPhase,
      climaxActive: climaxPhase === 'active',
      climaxTimer,
      climaxProgress,
      implosionAmount,
      impactFlash,
      shatterAmount,
      hitStopTimer,
      isHitStop: hitStopTimer > 0,

      // Oni Titan state
      titanMode,
      titanActive: titanMode !== 'hidden',
      titanZ,
      titanTimer,
      titanSlamLane,
      titanSlamProgress,
      titanShatterAmount,

      // FX & Game Over
      emberAmount,
      cameraShake,
      deathCause,
    };
  }

  return {
    on,
    off,
    start,
    pause,
    resume,
    restart,
    setSeed,
    sendInput,
    stepFixed,
    update,
    triggerClimax,
    triggerStumble,
    spawnBossEncounter,
    forceGameOver,
    getState,
    getEntities,
    getStats,
  };
}
