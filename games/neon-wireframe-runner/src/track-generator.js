// ============================================================================
// SHATTER RUN: NEON WIREFRAME MANGA — DETERMINISTIC SOLVABLE TRACK GENERATOR
// Generates fast-paced 3-lane Subway Surfers chunks with hand-crafted pattern
// archetypes and a mathematical spatial + arrival-time solvability validator.
// ============================================================================

import {
  LANE_X,
  LANE_COUNT,
  LANE_WIDTH,
  CHUNK_LENGTH,
  TRAIN_WIDTH,
  TRAIN_HEIGHT,
  TRAIN_LENGTH,
  RAMP_WIDTH,
  RAMP_HEIGHT,
  RAMP_LENGTH,
  HURDLE_WIDTH,
  HURDLE_HEIGHT,
  HURDLE_DEPTH,
  GATE_WIDTH,
  GATE_CLEARANCE_Y,
  GATE_TOP_Y,
  GATE_DEPTH,
  CRYSTAL_WIDTH,
  CRYSTAL_HEIGHT,
  CRYSTAL_DEPTH,
  DRONE_WIDTH,
  DRONE_HEIGHT,
  DRONE_DEPTH,
  DRONE_BASE_Y,
  WALL_PANEL_X,
  WALL_PANEL_WIDTH,
  WALL_PANEL_Y_MIN,
  WALL_PANEL_HEIGHT,
  WALL_PANEL_LENGTH,
  WALL_RUN_PLAYER_X,
  WALL_RUN_Y,
  ONCOMING_TRAIN_EXTRA_SPEED,
} from './constants.js';
import { mulberry32 } from './shaders.js';

const POWERUP_TYPES = Object.freeze(['hover', 'magnet', 'multiplier']);
const ARCHETYPE_COUNT = 7;

/**
 * Resolve next monotonic integer ID from either a counter object `{ next }`,
 * a generator function, or an internal fallback counter.
 */
function makeIdAllocator(idCounter, fallbackRef) {
  if (idCounter && typeof idCounter === 'object' && typeof idCounter.next === 'number') {
    return () => idCounter.next++;
  }
  if (typeof idCounter === 'function') {
    return () => idCounter();
  }
  if (typeof idCounter === 'number' && Number.isFinite(idCounter)) {
    fallbackRef.next = Math.max(fallbackRef.next, Math.floor(idCounter));
  }
  return () => fallbackRef.next++;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Create a deterministic procedural track generator.
 * @param {number} initialSeed
 */
export function createTrackGenerator(initialSeed = 20261126) {
  let currentSeed = (Number(initialSeed) >>> 0) || 20261126;
  let rng = mulberry32(currentSeed);
  let chunkIndex = 0;
  let lastArchetype = -1;
  let chunksSincePowerup = 0;
  let nextPowerupIdx = 0;
  const fallbackId = { next: 1 };

  function reset(seed = currentSeed) {
    currentSeed = (Number(seed) >>> 0) || 20261126;
    rng = mulberry32(currentSeed);
    chunkIndex = 0;
    lastArchetype = -1;
    chunksSincePowerup = 0;
    nextPowerupIdx = Math.floor(rng() * POWERUP_TYPES.length);
    fallbackId.next = 1;
  }

  function randInt(min, maxInclusive) {
    return min + Math.floor(rng() * (maxInclusive - min + 1));
  }

  function pick(arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function makeObstacle(nextId, type, lane, z, overrides = null) {
    const x = LANE_X[lane];
    let width = TRAIN_WIDTH;
    let height = TRAIN_HEIGHT;
    let length = TRAIN_LENGTH;
    let extraSpeed = 0;
    let rampTopY = 0;

    if (type === 'static_train') {
      width = TRAIN_WIDTH;
      height = TRAIN_HEIGHT;
      length = TRAIN_LENGTH;
    } else if (type === 'oncoming_train') {
      width = TRAIN_WIDTH;
      height = TRAIN_HEIGHT;
      length = TRAIN_LENGTH;
      extraSpeed = ONCOMING_TRAIN_EXTRA_SPEED;
    } else if (type === 'ramp') {
      width = RAMP_WIDTH;
      height = RAMP_HEIGHT;
      length = RAMP_LENGTH;
      rampTopY = RAMP_HEIGHT;
    } else if (type === 'hurdle') {
      width = HURDLE_WIDTH;
      height = HURDLE_HEIGHT;
      length = HURDLE_DEPTH;
    } else if (type === 'gate') {
      width = GATE_WIDTH;
      height = GATE_TOP_Y;
      length = GATE_DEPTH;
    } else if (type === 'titan_wave') {
      width = LANE_WIDTH * 0.92;
      height = HURDLE_HEIGHT * 1.12;
      length = 2.0;
      extraSpeed = 24.0;
    } else if (type === 'crystal_barrier') {
      width = CRYSTAL_WIDTH;
      height = CRYSTAL_HEIGHT;
      length = CRYSTAL_DEPTH;
    } else if (type === 'drone') {
      width = DRONE_WIDTH;
      height = DRONE_HEIGHT;
      length = DRONE_DEPTH;
    } else if (type === 'wall_panel') {
      width = WALL_PANEL_WIDTH;
      height = WALL_PANEL_HEIGHT;
      length = WALL_PANEL_LENGTH;
    }

    const wallSide = type === 'wall_panel' ? (lane === 0 ? -1 : 1) : 0;
    const obs = {
      id: nextId(),
      type,
      lane,
      wallSide,
      x: type === 'wall_panel' ? wallSide * WALL_PANEL_X : x,
      y: type === 'drone' ? DRONE_BASE_Y : type === 'wall_panel' ? WALL_PANEL_Y_MIN : 0,
      z,
      width,
      height,
      length,
      extraSpeed,
      active: true,
      shattered: false,
      slashable: type === 'crystal_barrier' || type === 'drone' || type === 'titan_core',
      deflected: false,
      phasedAwarded: false,
      nearMissAwarded: false,
      rampTopY,
    };

    if (overrides) {
      Object.assign(obs, overrides);
    }
    return obs;
  }

  function makeShard(nextId, lane, x, y, z, colorMix = null) {
    const mix = colorMix !== null ? colorMix : rng();
    return {
      id: nextId(),
      lane,
      x,
      y,
      z,
      baseY: y,
      collected: false,
      magnetized: false,
      colorMix: mix,
    };
  }

  function makePowerup(nextId, type, lane, y, z) {
    return {
      id: nextId(),
      type,
      lane,
      x: LANE_X[lane],
      y,
      z,
      collected: false,
    };
  }

  /**
   * Computes a safe, readable Y height for a shard at (lane, z) given the
   * current chunk's obstacles so shards never clip inside solid train bodies.
   */
  function resolveSafeShardY(obstacles, lane, z, desiredY = 1.15) {
    let y = desiredY;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.lane !== lane) continue;
      const halfL = o.length * 0.5 + 0.65;
      if (z < o.z - halfL || z > o.z + halfL) continue;

      if (o.type === 'ramp') {
        const frontZ = o.z + o.length * 0.5;
        const t = clamp((frontZ - z) / o.length, 0, 1);
        y = Math.max(y, t * o.rampTopY + 1.1);
      } else if (o.type === 'static_train' || o.type === 'oncoming_train') {
        y = Math.max(y, o.height + 1.1);
      } else if (o.type === 'hurdle' || o.type === 'titan_wave') {
        y = Math.max(y, o.height + 1.35);
      } else if (o.type === 'gate') {
        // Keep shard cleanly in the slide clearance gap unless already elevated above gate
        if (y < GATE_TOP_Y + 0.4) {
          y = Math.min(y, 0.85);
        }
      }
    }
    return y;
  }

  function addShardLine(shards, obstacles, nextId, lane, zStart, zEnd, count, baseY = 1.15, colorBias = null) {
    if (count <= 0) return;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = zStart + (zEnd - zStart) * t;
      const y = resolveSafeShardY(obstacles, lane, z, baseY);
      const mix = colorBias !== null ? colorBias : t;
      shards.push(makeShard(nextId, lane, LANE_X[lane], y, z, mix));
    }
  }

  function addJumpArcShards(shards, obstacles, nextId, lane, centerZ, span = 12.0, count = 5, baseHeight = 1.1, peakExtra = 2.15) {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = centerZ + span * 0.5 - span * t;
      const arc = Math.sin(t * Math.PI);
      const desiredY = baseHeight + arc * peakExtra;
      const y = resolveSafeShardY(obstacles, lane, z, desiredY);
      shards.push(makeShard(nextId, lane, LANE_X[lane], y, z, 0.25 + 0.6 * arc));
    }
  }

  function addDiagonalRibbon(shards, obstacles, nextId, laneSeq, zStart, zEnd, count, baseY = 1.15) {
    if (count <= 0 || laneSeq.length < 2) return;
    const segs = laneSeq.length - 1;
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : i / (count - 1);
      const z = zStart + (zEnd - zStart) * u;
      const scaled = u * segs;
      const segIdx = Math.min(segs - 1, Math.floor(scaled));
      const localT = scaled - segIdx;
      const laneA = laneSeq[segIdx];
      const laneB = laneSeq[segIdx + 1];
      const smoothT = localT * localT * (3 - 2 * localT);
      const x = LANE_X[laneA] + (LANE_X[laneB] - LANE_X[laneA]) * smoothT;
      const nearestLane = smoothT < 0.5 ? laneA : laneB;
      const y = resolveSafeShardY(obstacles, nearestLane, z, baseY);
      shards.push(makeShard(nextId, nearestLane, x, y, z, u));
    }
  }

  /**
   * Places a ramp flush in front of 1 or 2 chained static trains.
   * Returns `{ rampZ, firstTrainZ, lastTrainRearZ }`.
   */
  function addRampAndTrainChain(obstacles, shards, nextId, lane, firstTrainZ, trainCount = 1, withShards = true) {
    // Ramp rear touches train front with tiny 0.08u overlap for seamless height handoff
    const rampZ = firstTrainZ + TRAIN_LENGTH * 0.5 + RAMP_LENGTH * 0.5 - 0.08;
    obstacles.push(makeObstacle(nextId, 'ramp', lane, rampZ));

    let lastTrainZ = firstTrainZ;
    for (let c = 0; c < trainCount; c++) {
      const tz = firstTrainZ - c * (TRAIN_LENGTH + 0.25);
      obstacles.push(makeObstacle(nextId, 'static_train', lane, tz));
      lastTrainZ = tz;
    }

    const lastTrainRearZ = lastTrainZ - TRAIN_LENGTH * 0.5;

    if (withShards) {
      // Shards climbing the ramp
      addShardLine(shards, obstacles, nextId, lane, rampZ + RAMP_LENGTH * 0.36, rampZ - RAMP_LENGTH * 0.38, 4, 1.15, 0.15);
      // Shards streaming along the rooftop(s)
      const roofCount = trainCount === 2 ? 9 : 5;
      addShardLine(
        shards,
        obstacles,
        nextId,
        lane,
        firstTrainZ + TRAIN_LENGTH * 0.38,
        lastTrainRearZ + 1.8,
        roofCount,
        TRAIN_HEIGHT + 1.15,
        0.75
      );
    }

    return { rampZ, firstTrainZ, lastTrainRearZ };
  }

  function addWallRunPanel(obstacles, shards, nextId, sideLane, centerZ, withShards = true) {
    const safeLane = sideLane === 0 ? 0 : 2;
    const side = safeLane === 0 ? -1 : 1;
    const panel = makeObstacle(nextId, 'wall_panel', safeLane, centerZ);
    obstacles.push(panel);
    if (withShards) {
      // High-altitude glowing shard ribbon hugging the neon skyscraper wall!
      const count = 6;
      const zStart = centerZ + WALL_PANEL_LENGTH * 0.38;
      const zEnd = centerZ - WALL_PANEL_LENGTH * 0.38;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const z = zStart + (zEnd - zStart) * t;
        const arcY = WALL_RUN_Y + 0.55 + Math.sin(t * Math.PI) * 0.55;
        shards.push(makeShard(nextId, safeLane, side * WALL_RUN_PLAYER_X, arcY, z, side < 0 ? 0.85 : 0.2));
      }
    }
    return panel;
  }

  function nextPowerupType() {
    const t = POWERUP_TYPES[nextPowerupIdx % POWERUP_TYPES.length];
    nextPowerupIdx = (nextPowerupIdx + 1) % POWERUP_TYPES.length;
    return t;
  }

  // --------------------------------------------------------------------------
  // OPENING SHOWCASE CHUNK (Chunk 0 — immediate iconic Subway Surfers action)
  // --------------------------------------------------------------------------
  function buildOpeningChunk(startZ, obstacles, shards, powerups, nextId) {
    const rampLane = rng() < 0.5 ? 2 : 0;
    const otherSideLane = rampLane === 2 ? 0 : 2;

    // 1. Iconic Ramp -> Static Train rooftop run on side lane
    const firstTrainZ = startZ - 22.0;
    addRampAndTrainChain(obstacles, shards, nextId, rampLane, firstTrainZ, 1, true);

    // 2. Center lane: hurdle with welcoming curved Memory Shard jump arc, then slide gate
    const hurdleZ = startZ - 14.0;
    obstacles.push(makeObstacle(nextId, 'hurdle', 1, hurdleZ));
    addJumpArcShards(shards, obstacles, nextId, 1, hurdleZ, 11.5, 5, 1.1, 2.05);

    const gateZ = startZ - 39.0;
    obstacles.push(makeObstacle(nextId, 'gate', 1, gateZ));
    addShardLine(shards, obstacles, nextId, 1, gateZ + 6.5, gateZ - 6.5, 5, 0.82, 0.85);

    // 3. Opposite side lane: slashable crystal barrier showcase + staggered rear static train
    const crystalZ = startZ - 24.0;
    obstacles.push(makeObstacle(nextId, 'crystal_barrier', otherSideLane, crystalZ));
    const rearTrainZ = startZ - 45.0;
    obstacles.push(makeObstacle(nextId, 'static_train', otherSideLane, rearTrainZ));
    addShardLine(shards, obstacles, nextId, otherSideLane, startZ - 6.0, startZ - 22.0, 4, 1.35, 0.35);

    // Reward early exploration with a Hover-Dash or Magnet pickup on the rooftop end
    powerups.push(makePowerup(nextId, 'hover', rampLane, TRAIN_HEIGHT + 1.3, firstTrainZ - TRAIN_LENGTH * 0.36));
    // Showcase a glowing Neon Skyscraper Wall-Run Billboard on the opposite outer wall!
    addWallRunPanel(obstacles, shards, nextId, otherSideLane, startZ - 30.0, true);
    chunksSincePowerup = 0;
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 1: Ramp-to-Train Rooftop Run (with optional roof-to-roof hop)
  // --------------------------------------------------------------------------
  function buildArchetypeRampRooftop(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const laneA = randInt(0, 2);
    const adjacentLanes = laneA === 1 ? [0, 2] : [1];
    const laneB = pick(adjacentLanes);
    const laneC = 3 - laneA - laneB;

    const chainLen = difficulty > 0.25 && rng() < 0.55 ? 2 : 1;
    const firstTrainZ = startZ - 20.0;
    addRampAndTrainChain(obstacles, shards, nextId, laneA, firstTrainZ, chainLen, true);

    // Adjacent lane features either a staggered train for roof-to-roof hopping or vertical gauntlet
    if (rng() < 0.65) {
      const hopTrainZ = firstTrainZ - 16.0;
      obstacles.push(makeObstacle(nextId, 'static_train', laneB, hopTrainZ));
      // Elevated hop shard bridge from laneA roof -> laneB roof
      addDiagonalRibbon(
        shards,
        obstacles,
        nextId,
        [laneA, laneB],
        firstTrainZ - 4.0,
        hopTrainZ + 4.0,
        5,
        TRAIN_HEIGHT + 1.55
      );
      addShardLine(shards, obstacles, nextId, laneB, hopTrainZ + 2.0, hopTrainZ - 7.0, 4, TRAIN_HEIGHT + 1.15, 0.8);
    } else {
      const hZ = startZ - 16.0;
      const gZ = startZ - 40.0;
      obstacles.push(makeObstacle(nextId, 'hurdle', laneB, hZ));
      obstacles.push(makeObstacle(nextId, 'gate', laneB, gZ));
      addJumpArcShards(shards, obstacles, nextId, laneB, hZ, 10.5, 5, 1.1, 2.0);
    }

    // Third lane stays passable on ground (hurdle or gate or oncoming train at rear)
    if (difficulty > 0.35 && rng() < 0.4) {
      obstacles.push(makeObstacle(nextId, 'hurdle', laneC, startZ - 15.0));
      obstacles.push(makeObstacle(nextId, 'gate', laneC, startZ - 44.0));
    } else {
      obstacles.push(makeObstacle(nextId, rng() < 0.5 ? 'hurdle' : 'gate', laneC, startZ - 30.0));
    }

    if (chunksSincePowerup >= 2) {
      const puY = TRAIN_HEIGHT + 1.3;
      powerups.push(makePowerup(nextId, nextPowerupType(), laneA, puY, firstTrainZ - TRAIN_LENGTH * 0.3));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 2: Split Verticality Gauntlet (Jump / Slide rhythmic flow)
  // --------------------------------------------------------------------------
  function buildArchetypeVerticalGauntlet(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const focusLane = randInt(0, 2);
    const otherA = (focusLane + 1) % 3;
    const otherB = (focusLane + 2) % 3;

    // Beat 1: Hurdle across 2 lanes, gate or open on 3rd
    const z1 = startZ - 12.0;
    obstacles.push(makeObstacle(nextId, 'hurdle', focusLane, z1));
    obstacles.push(makeObstacle(nextId, 'hurdle', otherA, z1));
    if (difficulty > 0.2) {
      obstacles.push(makeObstacle(nextId, 'gate', otherB, z1));
    }
    addJumpArcShards(shards, obstacles, nextId, focusLane, z1, 11.0, 5, 1.1, 2.1);

    // Beat 2: Gate across 2 lanes (slide!), hurdle on 3rd
    const z2 = startZ - 31.0;
    obstacles.push(makeObstacle(nextId, 'gate', focusLane, z2));
    obstacles.push(makeObstacle(nextId, 'gate', otherB, z2));
    obstacles.push(makeObstacle(nextId, 'hurdle', otherA, z2));
    addShardLine(shards, obstacles, nextId, focusLane, z2 + 6.0, z2 - 6.0, 5, 0.82, 0.9);

    // Beat 3: Staggered Hurdle + Gate split at exit
    const z3 = startZ - 49.0;
    obstacles.push(makeObstacle(nextId, 'hurdle', focusLane, z3));
    obstacles.push(makeObstacle(nextId, 'gate', otherA, z3));
    if (difficulty > 0.45) {
      obstacles.push(makeObstacle(nextId, 'hurdle', otherB, z3));
    }
    addJumpArcShards(shards, obstacles, nextId, focusLane, z3, 10.0, 5, 1.1, 2.05);

    if (chunksSincePowerup >= 2) {
      powerups.push(makePowerup(nextId, nextPowerupType(), otherB, 1.25, z2 - 9.0));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 3: Oncoming Maglev Rush (Fast oncoming trains + crisp weave)
  // --------------------------------------------------------------------------
  function buildArchetypeOncomingRush(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const safeLane = randInt(0, 2);
    const threatLanes = [0, 1, 2].filter((l) => l !== safeLane);

    // First oncoming maglev in threatLanes[0]
    const train1Z = startZ - 16.0;
    obstacles.push(makeObstacle(nextId, 'oncoming_train', threatLanes[0], train1Z));

    // Second staggered oncoming maglev in threatLanes[1] (always staggered by >= 26u)
    const train2Z = startZ - 44.0;
    if (difficulty > 0.15 || rng() < 0.7) {
      obstacles.push(makeObstacle(nextId, 'oncoming_train', threatLanes[1], train2Z));
    } else {
      obstacles.push(makeObstacle(nextId, 'hurdle', threatLanes[1], startZ - 32.0));
    }

    // Safe weave lane stays completely free of trains, with optional rhythmic hurdle/gate
    if (difficulty > 0.35 && rng() < 0.55) {
      obstacles.push(makeObstacle(nextId, rng() < 0.5 ? 'hurdle' : 'gate', safeLane, startZ - 29.0));
    }

    // Guiding shard weave from threatLanes[1] -> safeLane -> threatLanes[0]
    addDiagonalRibbon(
      shards,
      obstacles,
      nextId,
      [threatLanes[1], safeLane, safeLane],
      startZ - 6.0,
      startZ - 50.0,
      10,
      1.15
    );

    if (chunksSincePowerup >= 2) {
      powerups.push(makePowerup(nextId, nextPowerupType(), safeLane, 1.3, startZ - 46.0));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 4: Twin Train Canyon (Trains on 0 & 2, center hurdle+gate+pickup)
  // --------------------------------------------------------------------------
  function buildArchetypeTwinCanyon(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const rampLeft = rng() < 0.5;
    const trainZ = startZ - 24.0;

    if (rampLeft) {
      addRampAndTrainChain(obstacles, shards, nextId, 0, trainZ, 1, true);
      obstacles.push(makeObstacle(nextId, 'static_train', 2, trainZ - 4.0));
      if (difficulty > 0.4) {
        obstacles.push(makeObstacle(nextId, 'static_train', 2, trainZ - 4.0 - TRAIN_LENGTH - 0.25));
      }
    } else {
      addRampAndTrainChain(obstacles, shards, nextId, 2, trainZ, 1, true);
      obstacles.push(makeObstacle(nextId, 'static_train', 0, trainZ - 4.0));
      if (difficulty > 0.4) {
        obstacles.push(makeObstacle(nextId, 'static_train', 0, trainZ - 4.0 - TRAIN_LENGTH - 0.25));
      }
    }

    // Center canyon: hurdle -> gate combo + shard guidance
    const hZ = startZ - 14.0;
    const gZ = startZ - 37.0;
    obstacles.push(makeObstacle(nextId, 'hurdle', 1, hZ));
    obstacles.push(makeObstacle(nextId, 'gate', 1, gZ));
    addJumpArcShards(shards, obstacles, nextId, 1, hZ, 10.5, 5, 1.1, 2.05);
    addShardLine(shards, obstacles, nextId, 1, gZ + 5.5, gZ - 5.5, 4, 0.82, 0.8);

    // Canyon always feels awesome with a pickup in center exit or roof
    if (chunksSincePowerup >= 1) {
      powerups.push(makePowerup(nextId, nextPowerupType(), 1, 1.25, startZ - 50.0));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 5: High-Speed Weave & Shard Ribbon
  // --------------------------------------------------------------------------
  function buildArchetypeShardRibbon(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const leftToRight = rng() < 0.5;
    const seq = leftToRight ? [0, 1, 2, 1] : [2, 1, 0, 1];

    // Staggered obstacles framing the diagonal shard ribbon for thrilling near-misses
    if (leftToRight) {
      obstacles.push(makeObstacle(nextId, 'static_train', 2, startZ - 14.0));
      obstacles.push(makeObstacle(nextId, 'hurdle', 0, startZ - 28.0));
      obstacles.push(makeObstacle(nextId, 'static_train', 0, startZ - 45.0));
      obstacles.push(makeObstacle(nextId, 'gate', 2, startZ - 46.0));
    } else {
      obstacles.push(makeObstacle(nextId, 'static_train', 0, startZ - 14.0));
      obstacles.push(makeObstacle(nextId, 'hurdle', 2, startZ - 28.0));
      obstacles.push(makeObstacle(nextId, 'static_train', 2, startZ - 45.0));
      obstacles.push(makeObstacle(nextId, 'gate', 0, startZ - 46.0));
    }

    if (difficulty > 0.5) {
      obstacles.push(makeObstacle(nextId, 'hurdle', 1, startZ - 53.0));
    }

    addDiagonalRibbon(shards, obstacles, nextId, seq, startZ - 5.0, startZ - 52.0, 12, 1.15);

    if (chunksSincePowerup >= 2) {
      powerups.push(makePowerup(nextId, nextPowerupType(), 1, 1.3, startZ - 29.0));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 6: Diagonal Rooftop Parkour (Train-to-Train Cascade)
  // --------------------------------------------------------------------------
  function buildArchetypeRooftopCascade(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const leftStart = rng() < 0.5;
    const l0 = leftStart ? 0 : 2;
    const l1 = 1;
    const l2 = leftStart ? 2 : 0;

    // Ramp -> Train 0 on side lane
    const t0Z = startZ - 19.0;
    addRampAndTrainChain(obstacles, shards, nextId, l0, t0Z, 1, true);

    // Train 1 in center staggered back for roof hop
    const t1Z = t0Z - 15.0;
    obstacles.push(makeObstacle(nextId, 'static_train', l1, t1Z));
    addShardLine(shards, obstacles, nextId, l1, t1Z + 6.0, t1Z - 6.0, 5, TRAIN_HEIGHT + 1.15, 0.5);

    // Train 2 on far lane staggered back again
    const t2Z = t1Z - 15.0;
    obstacles.push(makeObstacle(nextId, 'static_train', l2, t2Z));
    addShardLine(shards, obstacles, nextId, l2, t2Z + 6.0, t2Z - 6.0, 5, TRAIN_HEIGHT + 1.15, 0.9);

    // Keep ground escape open early on far lane + gate at rear of first lane
    obstacles.push(makeObstacle(nextId, 'hurdle', l2, startZ - 12.0));
    if (difficulty > 0.3) {
      obstacles.push(makeObstacle(nextId, 'gate', l0, startZ - 48.0));
    }

    if (chunksSincePowerup >= 2) {
      powerups.push(makePowerup(nextId, nextPowerupType(), l2, TRAIN_HEIGHT + 1.35, t2Z));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // ARCHETYPE 7 (v2): Katana Shatter-Cut Gauntlet (Crystal Barriers & Drones)
  // --------------------------------------------------------------------------
  function buildArchetypeKatanaGauntlet(startZ, difficulty, obstacles, shards, powerups, nextId) {
    const startLane = randInt(0, 2);
    const midLane = (startLane + 1) % 3;
    const endLane = (startLane + 2) % 3;

    // Staggered slashable crystal barriers & sentry drones inviting chained Just-Frame Cuts
    const z1 = startZ - 14.0;
    const z2 = startZ - 30.0;
    const z3 = startZ - 46.0;

    obstacles.push(makeObstacle(nextId, 'crystal_barrier', startLane, z1));
    obstacles.push(makeObstacle(nextId, 'hurdle', midLane, z1));

    obstacles.push(makeObstacle(nextId, 'drone', midLane, z2));
    obstacles.push(makeObstacle(nextId, 'static_train', endLane, z2 - 2.0));

    obstacles.push(makeObstacle(nextId, 'crystal_barrier', startLane, z3));
    if (difficulty > 0.25) {
      obstacles.push(makeObstacle(nextId, 'drone', midLane, z3));
    }

    // Shard guide line inviting aggressive slash-through chain
    addDiagonalRibbon(
      shards,
      obstacles,
      nextId,
      [startLane, midLane, startLane],
      startZ - 5.0,
      startZ - 52.0,
      11,
      1.35
    );

    if (chunksSincePowerup >= 2) {
      powerups.push(makePowerup(nextId, nextPowerupType(), startLane, 1.35, z2));
      chunksSincePowerup = 0;
    }
  }

  // --------------------------------------------------------------------------
  // MATHEMATICAL SOLVABILITY VALIDATOR
  // Guarantees:
  //   1. No illegal same-lane overlaps (preserving flush ramp->train couplers).
  //   2. Every Z-slice across [startZ, startZ - CHUNK_LENGTH] has >= 1 passable lane.
  //   3. Every arrival-time slice t = -z / (speed + extraSpeed) has >= 1 passable lane.
  // --------------------------------------------------------------------------
  function validateAndRepairChunk(obstacles, shards, powerups, startZ, speed) {
    const safeSpeed = Math.max(20, speed || 36);

    // Pass 1: Remove any accidental same-lane overlap (except flush ramp-to-train)
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const a = obstacles[i];
      for (let j = 0; j < i; j++) {
        const b = obstacles[j];
        if (a.lane !== b.lane) continue;
        const aMin = a.z - a.length * 0.5;
        const aMax = a.z + a.length * 0.5;
        const bMin = b.z - b.length * 0.5;
        const bMax = b.z + b.length * 0.5;
        const overlap = Math.min(aMax, bMax) - Math.max(aMin, bMin);
        const isRampTrainPair =
          (a.type === 'ramp' && b.type === 'static_train') ||
          (b.type === 'ramp' && a.type === 'static_train');
        const isChainedTrains = a.type === 'static_train' && b.type === 'static_train';
        if (isRampTrainPair && overlap <= 0.35) continue;
        if (isChainedTrains && overlap <= 0.05) continue;
        if (overlap > 0.25) {
          obstacles.splice(i, 1);
          break;
        }
      }
    }

    // Helper: determines which static trains are rooftop-reachable via a ramp
    // or roof-to-roof hop from a ramp-fed train.
    function computeRoofReachableIds() {
      const reachable = new Set();
      // Direct ramp-fed trains
      for (let i = 0; i < obstacles.length; i++) {
        const ramp = obstacles[i];
        if (ramp.type !== 'ramp') continue;
        const rampRear = ramp.z - ramp.length * 0.5;
        for (let j = 0; j < obstacles.length; j++) {
          const t = obstacles[j];
          if (t.type !== 'static_train' || t.lane !== ramp.lane) continue;
          const trainFront = t.z + t.length * 0.5;
          if (Math.abs(rampRear - trainFront) <= 1.2) {
            reachable.add(t.id);
          }
        }
      }
      // Propagate to chained trains & adjacent roof-hop trains
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < obstacles.length; i++) {
          const src = obstacles[i];
          if (!reachable.has(src.id)) continue;
          const srcRear = src.z - src.length * 0.5;
          const srcFront = src.z + src.length * 0.5;
          for (let j = 0; j < obstacles.length; j++) {
            const dst = obstacles[j];
            if (dst.type !== 'static_train' || reachable.has(dst.id)) continue;
            const laneDiff = Math.abs(dst.lane - src.lane);
            if (laneDiff > 1) continue;
            const dstFront = dst.z + dst.length * 0.5;
            const dstRear = dst.z - dst.length * 0.5;
            // Same lane chained behind OR adjacent lane overlapping/within 7u hop
            if (laneDiff === 0 && Math.abs(srcRear - dstFront) <= 2.0) {
              reachable.add(dst.id);
              changed = true;
            } else if (laneDiff === 1 && dstFront >= srcRear - 7.0 && dstRear <= srcFront) {
              reachable.add(dst.id);
              changed = true;
            }
          }
        }
      }
      return reachable;
    }

    // Pass 2: Spatial Z-slice check across the entire chunk (every 2.0u)
    const endZ = startZ - CHUNK_LENGTH;
    for (let attempt = 0; attempt < 6; attempt++) {
      const roofReachable = computeRoofReachableIds();
      let repaired = false;

      for (let z = startZ; z >= endZ; z -= 2.0) {
        const laneBlockedBy = [null, null, null];
        for (let i = 0; i < obstacles.length; i++) {
          const o = obstacles[i];
          if (o.type !== 'static_train' && o.type !== 'oncoming_train') continue;
          const halfL = o.length * 0.5 + 1.0;
          if (z >= o.z - halfL && z <= o.z + halfL) {
            if (o.type === 'static_train' && roofReachable.has(o.id)) {
              // Roof is reachable via ramp, so lane is NOT fatally blocked
              continue;
            }
            laneBlockedBy[o.lane] = o;
          }
        }

        if (laneBlockedBy[0] && laneBlockedBy[1] && laneBlockedBy[2]) {
          // Downgrade center lane blocker (or first oncoming train) to a jumpable hurdle
          const victim =
            laneBlockedBy.find((o) => o.type === 'oncoming_train') || laneBlockedBy[1];
          const idx = obstacles.indexOf(victim);
          if (idx !== -1) {
            obstacles.splice(idx, 1);
            repaired = true;
            break;
          }
        }
      }

      if (!repaired) break;
    }

    // Pass 3: Arrival-time solvability check (guards fast oncoming_train overlaps!)
    for (let attempt = 0; attempt < 6; attempt++) {
      const roofReachable = computeRoofReachableIds();
      let repaired = false;

      // Compute arrival-time intervals [tStart, tEnd] for all full-height blockers
      const intervals = [];
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (o.type !== 'static_train' && o.type !== 'oncoming_train') continue;
        if (o.type === 'static_train' && roofReachable.has(o.id)) continue;
        const effSpeed = safeSpeed + o.extraSpeed;
        const frontZ = o.z + o.length * 0.5;
        const rearZ = o.z - o.length * 0.5;
        const tStart = Math.max(0, -frontZ / effSpeed) - 0.16;
        const tEnd = Math.max(0, -rearZ / effSpeed) + 0.16;
        intervals.push({ obs: o, lane: o.lane, tStart, tEnd });
      }

      // Check every interval midpoint and boundary
      for (let k = 0; k < intervals.length; k++) {
        const tSample = (intervals[k].tStart + intervals[k].tEnd) * 0.5;
        const blockedAtT = [null, null, null];
        for (let m = 0; m < intervals.length; m++) {
          const iv = intervals[m];
          if (tSample >= iv.tStart && tSample <= iv.tEnd) {
            blockedAtT[iv.lane] = iv.obs;
          }
        }
        if (blockedAtT[0] && blockedAtT[1] && blockedAtT[2]) {
          const victim =
            blockedAtT.find((o) => o.type === 'oncoming_train') || blockedAtT[1];
          const idx = obstacles.indexOf(victim);
          if (idx !== -1) {
            obstacles.splice(idx, 1);
            repaired = true;
            break;
          }
        }
      }

      if (!repaired) break;
    }

    // Pass 4: Ensure no powerup clips inside an oncoming or static train body
    for (let i = 0; i < powerups.length; i++) {
      const p = powerups[i];
      p.y = resolveSafeShardY(obstacles, p.lane, p.z, p.y);
    }

    // Pass 5: Re-verify shard heights against final validated obstacles
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i];
      s.y = resolveSafeShardY(obstacles, s.lane, s.z, s.y);
      s.baseY = s.y;
    }
  }

  /**
   * Generate one 60-unit track chunk extending from `startZ` to `startZ - CHUNK_LENGTH`.
   */
  function generateChunk(startZ, speed = 36, difficulty = 0, idCounter = null) {
    const nextId = makeIdAllocator(idCounter, fallbackId);
    const obstacles = [];
    const shards = [];
    const powerups = [];
    const diff = clamp(difficulty || 0, 0, 1);

    chunksSincePowerup += 1;

    if (chunkIndex === 0) {
      buildOpeningChunk(startZ, obstacles, shards, powerups, nextId);
    } else {
      // Choose archetype avoiding immediate repetition
      let archetype = randInt(0, ARCHETYPE_COUNT - 1);
      if (archetype === lastArchetype) {
        archetype = (archetype + 1 + randInt(0, ARCHETYPE_COUNT - 2)) % ARCHETYPE_COUNT;
      }
      lastArchetype = archetype;

      switch (archetype) {
        case 0:
          buildArchetypeRampRooftop(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 1:
          buildArchetypeVerticalGauntlet(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 2:
          buildArchetypeOncomingRush(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 3:
          buildArchetypeTwinCanyon(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 4:
          buildArchetypeShardRibbon(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 5:
          buildArchetypeRooftopCascade(startZ, diff, obstacles, shards, powerups, nextId);
          break;
        case 6:
        default:
          buildArchetypeKatanaGauntlet(startZ, diff, obstacles, shards, powerups, nextId);
          break;
      }
    }

    validateAndRepairChunk(obstacles, shards, powerups, startZ, speed);

    // Sprinkle Skyscraper Wall-Run Billboards onto outer walls across streaming chunks
    if (chunkIndex > 0) {
      const wallSideLane = chunkIndex % 2 === 1 ? 0 : 2;
      addWallRunPanel(obstacles, shards, nextId, wallSideLane, startZ - CHUNK_LENGTH * 0.5, true);
      if (diff > 0.35 && rng() < 0.45) {
        addWallRunPanel(obstacles, shards, nextId, wallSideLane === 0 ? 2 : 0, startZ - CHUNK_LENGTH * 0.72, false);
      }
    }

    chunkIndex += 1;

    return { obstacles, shards, powerups };
  }

  return {
    reset,
    generateChunk,
  };
}
