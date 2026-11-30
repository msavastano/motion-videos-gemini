// ============================================================================
// SHATTER RUN: NEON WIREFRAME MANGA — SHARED CONSTANTS & EVENT CONTRACT
// Single source of truth imported by all game modules.
// ============================================================================

export const FIXED_DT = 1 / 60;

// 3-Lane Subway Surfers Corridor (Hero runs at PLAYER_Z = 0 facing -Z; world streams +Z)
export const LANE_X = Object.freeze([-3.6, 0.0, 3.6]);
export const LANE_COUNT = 3;
export const LANE_WIDTH = 3.4;
export const CORRIDOR_HALF_W = 5.4;
export const PLAYER_Z = 0.0;

// Player Physics & Hurtbox Dimensions
export const PLAYER_HALF_W = 0.55;
export const PLAYER_HALF_D = 0.55;
export const PLAYER_STAND_H = 2.6;
export const PLAYER_SLIDE_H = 1.15;

export const GRAVITY = 68.0;
export const JUMP_VEL = 22.8;        // Apex ~3.82u (clears TRAIN_HEIGHT = 3.2u)
export const FAST_FALL_VEL = -46.0;
export const COYOTE_TIME = 0.11;
export const JUMP_BUFFER_TIME = 0.13;
export const SLIDE_DURATION = 0.58;
export const LANE_SWITCH_STIFFNESS = 26.0;

// World Speed & Sector Pacing
export const BASE_SPEED = 36.0;
export const MAX_SPEED = 68.0;
export const SPEED_ACCEL_PER_METER = 0.0125;
export const ONCOMING_TRAIN_EXTRA_SPEED = 18.0;

export const SECTORS = Object.freeze([
  { id: 1, name: 'SECTOR 01 · NEON AVENUE', minDist: 0, speedBonus: 0 },
  { id: 2, name: 'SECTOR 02 · MAGLEV CORRIDOR', minDist: 400, speedBonus: 3 },
  { id: 3, name: 'SECTOR 03 · VIADUCT RUSH', minDist: 900, speedBonus: 6 },
  { id: 4, name: 'SECTOR 04 · TITAN TERRITORY', minDist: 1500, speedBonus: 9 },
  { id: 5, name: 'OVERDRIVE · SHATTER VELOCITY', minDist: 2200, speedBonus: 12 },
]);

// Track Streaming & Obstacle Geometry Constants
export const CHUNK_LENGTH = 60.0;
export const SPAWN_Z = -195.0;
export const DESPAWN_Z = 26.0;

export const TRAIN_WIDTH = 2.85;
export const TRAIN_HEIGHT = 3.2;
export const TRAIN_LENGTH = 18.0;

export const RAMP_WIDTH = 2.85;
export const RAMP_HEIGHT = 3.2;
export const RAMP_LENGTH = 9.5;

export const HURDLE_WIDTH = 2.9;
export const HURDLE_HEIGHT = 1.48;
export const HURDLE_DEPTH = 1.1;

export const GATE_WIDTH = 3.0;
export const GATE_CLEARANCE_Y = 1.68;
export const GATE_TOP_Y = 3.85;
export const GATE_DEPTH = 1.25;

// v2 Rule 1: Katana Shatter-Cut & Slashable Obstacles
export const CRYSTAL_WIDTH = 2.95;
export const CRYSTAL_HEIGHT = 2.85;
export const CRYSTAL_DEPTH = 1.25;

export const DRONE_WIDTH = 2.1;
export const DRONE_HEIGHT = 1.45;
export const DRONE_DEPTH = 1.6;
export const DRONE_BASE_Y = 1.35;

export const SLASH_DURATION = 0.24;
export const SLASH_COOLDOWN = 0.44;
export const SLASH_RANGE_Z = 7.4;
export const JUST_CUT_RANGE_Z = 4.4;
export const JUST_CUT_HITSTOP = 0.055;
export const SLASH_WAVE_SPEED = 78.0;
export const SLASH_WAVE_RANGE = 24.0;

// v2 Rule 2: Wireframe Phase-Blink & Glass Cannon Aging Stance
export const PHASE_DURATION = 0.28;
export const PHASE_COOLDOWN = 0.52;
export const PHASE_AGING_COST = 0.34;
export const AGING_OVERLOAD_MAX = 1.0;
export const AGING_COOL_PER_CUT = 0.14;
export const GLASS_CANNON_THRESHOLD = 0.30;

// v2 Rule 3: Playable Oni Titan Boss Duel (Parry-Return -> Finisher Ramp)
export const TITAN_CORE_EXTRA_SPEED = 20.0;
export const TITAN_CORE_RETURN_SPEED = -76.0;
export const TITAN_CORE_RADIUS = 1.15;
export const TITAN_PARRY_HITS_TO_STAGGER = 3;
export const TITAN_STAGGER_DURATION = 6.0;
export const FINISHER_RAMP_LENGTH = 13.0;
export const FINISHER_RAMP_HEIGHT = 3.8;

// v2.1 Rule 4: Skyscraper Wall-Runs (Left from Lane 0 / Right from Lane 2 while airborne)
export const WALL_PANEL_X = 6.15;
export const WALL_RUN_PLAYER_X = 5.62;
export const WALL_PANEL_WIDTH = 0.65;
export const WALL_PANEL_Y_MIN = 1.5;
export const WALL_PANEL_HEIGHT = 4.8;
export const WALL_PANEL_LENGTH = 26.0;
export const WALL_RUN_Y = 3.4;
export const WALL_RUN_SPEED_MULT = 1.18;
export const WALL_KICK_JUMP_VEL = 24.4;

export const SHARD_PICKUP_RADIUS = 1.45;
export const MAGNET_RADIUS = 15.0;
export const NEAR_MISS_MARGIN_X = 1.35;
export const NEAR_MISS_Z_WINDOW = 2.2;

// Power-Ups, Stumble & Revenge Climax
export const STUMBLE_DURATION = 6.0;
export const HOVER_DURATION = 10.0;
export const MAGNET_DURATION = 10.0;
export const MULTIPLIER_DURATION = 10.0;
export const INVULN_AFTER_SHIELD = 1.35;

export const CLIMAX_MAX = 100.0;
export const CLIMAX_SHARD_GAIN = 5.0;
export const CLIMAX_NEAR_MISS_GAIN = 8.0;
export const CLIMAX_IMPLOSION_DUR = 0.55;
export const CLIMAX_HITSTOP_DUR = 0.14;
export const CLIMAX_ACTIVE_DUR = 4.2;

export const TITAN_MILESTONE_INTERVAL = 650.0;
export const TITAN_BOSS_Z = -36.0;
export const TITAN_BOSS_DURATION = 11.0;

// Exact Neon Wireframe Manga Palette (matches films/neon-wireframe-manga)
export const COLORS = Object.freeze({
  VOID: 0x000000,
  CYAN: 0x00f5ff,
  CYAN_DEEP: 0x00a8ff,
  MAGENTA: 0xff00aa,
  VIOLET: 0xd900ff,
  CRIMSON: 0xff2a2a,
  GREEN: 0x39ff14,
  EMERALD: 0x00ff9d,
  AMBER: 0xff9900,
  SILVER_AGE: 0xe0e8ff,
  WHITE: 0xffffff,
});

// Game Modes
export const GAME_MODE = Object.freeze({
  TITLE: 'title',
  PLAYING: 'playing',
  PAUSED: 'paused',
  GAMEOVER: 'gameover',
});

// Event Bus Names
export const EVENTS = Object.freeze({
  START: 'onStart',
  LANE_CHANGE: 'onLaneChange',
  JUMP: 'onJump',
  FAST_FALL: 'onFastFall',
  SLIDE: 'onSlide',
  LAND: 'onLand',
  SHARD_COLLECT: 'onShardCollect',
  POWERUP_COLLECT: 'onPowerupCollect',
  NEAR_MISS: 'onNearMiss',
  STUMBLE: 'onStumble',
  STUMBLE_RECOVER: 'onStumbleRecover',
  SHIELD_BREAK: 'onShieldBreak',
  CLIMAX: 'onClimax',
  CLIMAX_IMPACT: 'onClimaxImpact',
  TITAN_SURGE: 'onTitanSurge',
  TITAN_SHOCKWAVE: 'onTitanShockwave',
  TITAN_SHATTER: 'onTitanShatter',
  KATANA_SLASH: 'onKatanaSlash',
  SHATTER_CUT: 'onShatterCut',
  PHASE_BLINK: 'onPhaseBlink',
  GLASS_CANNON_ON: 'onGlassCannonOn',
  TITAN_CORE_LAUNCH: 'onTitanCoreLaunch',
  TITAN_CORE_PARRY: 'onTitanCoreParry',
  TITAN_CORE_HIT_BOSS: 'onTitanCoreHitBoss',
  TITAN_STAGGER: 'onTitanStagger',
  TITAN_FINISHER: 'onTitanFinisher',
  WALL_RUN_START: 'onWallRunStart',
  WALL_RUN_KICK: 'onWallRunKick',
  PAUSE: 'onPause',
  RESUME: 'onResume',
  GAMEOVER: 'onGameOver',
  RESTART: 'onRestart',
});
