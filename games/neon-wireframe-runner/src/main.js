import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  FIXED_DT,
  BASE_SPEED,
  MAX_SPEED,
  PLAYER_Z,
  TITAN_BOSS_Z,
  COLORS,
  GAME_MODE,
  EVENTS,
} from './constants.js';
import { createWorldEnvironment } from './world-environment.js';
import { createObstacleRenderer } from './obstacles.js';
import { createHeroRunner } from './hero-runner.js';
import { createTitanBoss } from './titan-boss.js';
import { createGameEngine } from './game-engine.js';
import { createMangaFX } from './manga-fx.js';
import { createGameAudioEngine } from './audio-engine.js';
import { createHudUI } from './hud-ui.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// ============================================================================
// CUSTOM GLSL POST-PROCESSING: CHROMATIC ABERRATION + SHOCKWAVE + HIT-STOP
// Preserves pure #000000 void & crisp neon lines with zero whitewash.
// ============================================================================
const ImpactPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0.0014 },
    uShockwave: { value: 0 },
    uShockRadius: { value: 0 },
    uImpactFlash: { value: 0 },
    uHitStop: { value: 0 },
    uVignette: { value: 0.24 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uShockwave;
    uniform float uShockRadius;
    uniform float uImpactFlash;
    uniform float uHitStop;
    uniform float uVignette;
    uniform float uAspect;

    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      vec2 aspectCentered = vec2(centered.x * uAspect, centered.y);
      float dist = length(aspectCentered);
      vec2 dir = dist > 0.0001 ? normalize(centered) : vec2(0.0);

      vec2 uv = vUv;
      float ringGlow = 0.0;
      if (uShockwave > 0.001) {
        float ringDelta = dist - uShockRadius;
        float ringWidth = 0.055;
        float ring = exp(-(ringDelta * ringDelta) / (ringWidth * ringWidth));
        float waveDisp = sin(ringDelta * 44.0) * ring * uShockwave * 0.011;
        uv += dir * waveDisp;
        ringGlow = ring * uShockwave;
      }

      float edgeFactor = mix(0.35, 1.45, smoothstep(0.05, 0.85, dist));
      vec2 caVec = dir * (uAberration * edgeFactor);
      if (uHitStop > 0.5) {
        caVec += vec2(0.0085, -0.0045) * max(0.35, uImpactFlash);
      }

      vec2 uvR = clamp(uv + caVec, vec2(0.001), vec2(0.999));
      vec2 uvG = clamp(uv, vec2(0.001), vec2(0.999));
      vec2 uvB = clamp(uv - caVec, vec2(0.001), vec2(0.999));

      float r = texture2D(tDiffuse, uvR).r;
      float g = texture2D(tDiffuse, uvG).g;
      float b = texture2D(tDiffuse, uvB).b;
      vec3 col = vec3(r, g, b);

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (uImpactFlash > 0.001) {
        col += col * (uImpactFlash * 0.04 * smoothstep(0.14, 0.72, luma));
        float angle = atan(aspectCentered.y, aspectCentered.x);
        float rays = pow(0.5 + 0.5 * sin(angle * 28.0 + uTime * 3.0), 6.0);
        float rayMask = smoothstep(0.38, 0.90, dist) * uImpactFlash * 0.04;
        col += vec3(0.0, 0.92, 1.0) * rays * rayMask * smoothstep(0.04, 0.25, luma + ringGlow);
      }

      if (ringGlow > 0.001) {
        vec3 shockCol = mix(vec3(0.0, 0.96, 1.0), vec3(1.0, 0.18, 0.38), smoothstep(0.1, 0.7, uShockRadius));
        col += shockCol * ringGlow * 0.07;
      }

      float vig = 1.0 - smoothstep(0.58, 1.28, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};

export function initGame() {
  const urlParams = new URLSearchParams(window.location.search);
  const seedParam = parseInt(urlParams.get('seed') || '', 10);
  const initialSeed = Number.isFinite(seedParam) ? seedParam >>> 0 : 20261126;
  const startMuted = urlParams.get('mute') === '1';

  const container = document.getElementById('canvas-container') || document.body;
  const hudRoot = document.getElementById('hud-root') || document.body;

  // 1. Renderer & Pure #000000 Scene
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(COLORS.VOID, 1.0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.VOID);

  const camera = new THREE.PerspectiveCamera(
    56,
    window.innerWidth / window.innerHeight,
    0.1,
    380
  );
  scene.add(camera);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
  scene.add(ambientLight);

  // 2. Post-Processing Pipeline (Tight Non-Whitewashing Bloom + ImpactPostShader)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.36, // strength: razor-sharp neon glow without washing out quad grids
    0.24, // radius
    0.72  // threshold: preserves pure #000000 void
  );
  composer.addPass(bloomPass);

  const impactPass = new ShaderPass(ImpactPostShader);
  impactPass.uniforms.uAspect.value = window.innerWidth / window.innerHeight;
  composer.addPass(impactPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // 3. Instantiate World, Rigs, Engine, Manga FX, Audio & HUD
  const engine = createGameEngine({ seed: initialSeed });
  const worldEnv = createWorldEnvironment(scene, initialSeed);
  const obstacleRenderer = createObstacleRenderer(scene);
  const heroRunner = createHeroRunner(scene);
  const titanBoss = createTitanBoss(scene);
  const mangaFx = createMangaFX(scene, camera);
  const audio = createGameAudioEngine();

  let userAudioPref = !startMuted;

  function ensureAudioUnlocked() {
    if (userAudioPref && !audio.isEnabled()) {
      audio.unlock();
    }
  }

  function toggleAudio() {
    const next = !audio.isEnabled();
    userAudioPref = next;
    audio.setEnabled(next);
  }

  let pausedByRules = false;

  const hud = createHudUI(hudRoot, {
    onStart: () => {
      ensureAudioUnlocked();
      engine.start();
    },
    onPauseToggle: () => {
      engine.sendInput('pause');
    },
    onRestart: () => {
      ensureAudioUnlocked();
      engine.restart();
    },
    onClimax: () => {
      ensureAudioUnlocked();
      engine.sendInput('climax');
    },
    onHover: () => {
      ensureAudioUnlocked();
      engine.sendInput('hover');
    },
    onAudioToggle: () => {
      toggleAudio();
    },
    onRulesToggle: (isOpen) => {
      if (isOpen) {
        if (engine.getState().mode === GAME_MODE.PLAYING) {
          pausedByRules = true;
          engine.pause();
        }
      } else if (pausedByRules) {
        pausedByRules = false;
        if (engine.getState().mode === GAME_MODE.PAUSED) {
          engine.resume();
        }
      }
      renderFrame(0);
    },
  });

  // 4. Camera, Shockwave & Momentum State
  const camPos = new THREE.Vector3(0, 4.6, 9.6);
  const camTarget = new THREE.Vector3(0, 2.0, -14.0);
  const prevCamPos = camPos.clone();
  const prevCamQuat = new THREE.Quaternion();
  const _camMatrix = new THREE.Matrix4();
  const _camUp = new THREE.Vector3(0, 1, 0);
  const _rollQuat = new THREE.Quaternion();
  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _tmpQuat = new THREE.Quaternion();
  const _tmpAxis = new THREE.Vector3();

  let camRollDeg = 0;
  let shockTimer = -1;
  let shockStrength = 0;

  const cameraMomentum = {
    vel: new THREE.Vector3(),
    angularVel: new THREE.Vector3(),
    shock: 0,
  };

  function triggerShockwave(strength = 1.0) {
    shockTimer = 0;
    shockStrength = Math.max(shockStrength, strength);
  }

  // Track obstacle shatter IDs so newly shattered obstacles burst once
  const burstedObstacleIds = new Set();

  function spawnBurstsForShattered() {
    const { obstacles } = engine.getEntities();
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.shattered && !burstedObstacleIds.has(o.id)) {
        burstedObstacleIds.add(o.id);
        const col =
          o.type === 'static_train' || o.type === 'oncoming_train'
            ? COLORS.MAGENTA
            : o.type === 'titan_wave'
              ? COLORS.CRIMSON
              : o.type === 'gate'
                ? COLORS.AMBER
                : COLORS.CYAN;
        obstacleRenderer.spawnShatterBurst(o.x, (o.y || 0) + (o.height || 1.8) * 0.5, o.z, col);
      }
    }
    if (burstedObstacleIds.size > 200) {
      burstedObstacleIds.clear();
    }
  }

  // 5. Wire Game Engine Events -> Audio, Manga FX, Shatter Bursts & HUD Notices
  const ALL_EVENT_NAMES = Object.values(EVENTS);
  for (let i = 0; i < ALL_EVENT_NAMES.length; i++) {
    const evName = ALL_EVENT_NAMES[i];
    engine.on(evName, (payload) => {
      audio.onEvent(evName, payload);
    });
  }

  engine.on(EVENTS.START, () => {
    burstedObstacleIds.clear();
    shockTimer = -1;
    shockStrength = 0;
    mangaFx.triggerPopup('zubaa');
  });

  engine.on(EVENTS.RESTART, () => {
    burstedObstacleIds.clear();
    shockTimer = -1;
    shockStrength = 0;
    mangaFx.triggerPopup('zubaa');
  });

  engine.on(EVENTS.LANE_CHANGE, () => {
    const st = engine.getState();
    if (st.combo >= 3 || st.climaxActive) {
      mangaFx.triggerPopup('zubaa');
    }
  });

  engine.on(EVENTS.JUMP, () => {
    mangaFx.triggerPopup('baa');
  });

  engine.on(EVENTS.FAST_FALL, () => {
    mangaFx.triggerPopup('baa');
  });

  engine.on(EVENTS.NEAR_MISS, (payload) => {
    mangaFx.triggerPopup('zubaa');
    const c = payload && payload.combo ? payload.combo : 1;
    hud.showNotice(`NEAR MISS · COMBO x${c}`, COLORS.CYAN);
  });

  engine.on(EVENTS.POWERUP_COLLECT, (payload) => {
    const kind = payload && payload.type ? String(payload.type).toUpperCase() : 'BOOST';
    const col =
      kind === 'HOVER'
        ? COLORS.CYAN
        : kind === 'MAGNET'
          ? COLORS.MAGENTA
          : COLORS.GREEN;
    hud.showNotice(`${kind} ONLINE`, col);
    mangaFx.triggerPopup('baa');
  });

  engine.on(EVENTS.STUMBLE, () => {
    mangaFx.triggerPopup('zugogo');
    hud.showNotice('ACT II · GLITCH WARNING', COLORS.CRIMSON);
    triggerShockwave(0.45);
  });

  engine.on(EVENTS.SHIELD_BREAK, () => {
    mangaFx.triggerPopup('baa');
    hud.showNotice('HOVER SHIELD SHATTERED', COLORS.CYAN);
    triggerShockwave(0.85);
    spawnBurstsForShattered();
  });

  engine.on(EVENTS.TITAN_SURGE, () => {
    mangaFx.triggerPopup('zugogo');
    hud.showNotice('CRIMSON TITAN SURGE', COLORS.CRIMSON);
    triggerShockwave(0.6);
  });

  engine.on(EVENTS.TITAN_SHOCKWAVE, () => {
    mangaFx.triggerPopup('zugogo');
  });

  engine.on(EVENTS.CLIMAX, () => {
    mangaFx.triggerPopup('exclaim');
    hud.showNotice('REVENGE CLIMAX · IMPLOSION', COLORS.CYAN);
  });

  engine.on(EVENTS.CLIMAX_IMPACT, (payload) => {
    mangaFx.triggerPopup('exclaim');
    triggerShockwave(1.15);
    spawnBurstsForShattered();
    if (payload && payload.titanShattered) {
      hud.showNotice('TITAN SHATTERED +1500', COLORS.CRIMSON);
    } else {
      hud.showNotice('OVERDRIVE SHATTER', COLORS.CYAN);
    }
  });

  engine.on(EVENTS.TITAN_SHATTER, () => {
    mangaFx.triggerPopup('exclaim');
    triggerShockwave(1.3);
  });

  engine.on(EVENTS.SHATTER_CUT, (payload) => {
    mangaFx.triggerPopup('zubaa');
    if (payload) {
      obstacleRenderer.spawnShatterBurst(
        payload.x ?? 0,
        payload.y ?? 1.4,
        payload.z ?? -2,
        payload.justFrame ? COLORS.CYAN : COLORS.MAGENTA
      );
    }
    if (payload && payload.justFrame) {
      triggerShockwave(0.42);
      hud.showNotice('JUST-FRAME CUT · +450', COLORS.CYAN);
    } else {
      hud.showNotice('SHATTER CUT', COLORS.MAGENTA);
    }
  });

  engine.on(EVENTS.PHASE_BLINK, (payload) => {
    mangaFx.triggerPopup('baa');
    triggerShockwave(0.32);
    if (payload && payload.isGlassCannon) {
      hud.showNotice('PHASE BLINK · GLASS CANNON x2', COLORS.SILVER_AGE);
    } else {
      hud.showNotice('WIREFRAME PHASE BLINK', COLORS.CYAN);
    }
  });

  engine.on(EVENTS.GLASS_CANNON_ON, () => {
    hud.showNotice('GLASS CANNON x2 ACTIVE', COLORS.SILVER_AGE);
  });

  engine.on(EVENTS.TITAN_CORE_PARRY, (payload) => {
    mangaFx.triggerPopup('baa');
    triggerShockwave(0.62);
    if (payload) {
      obstacleRenderer.spawnShatterBurst(payload.x ?? 0, payload.y ?? 1.4, payload.z ?? -2, COLORS.CYAN);
    }
    hud.showNotice('CORE PARRIED · RETURN FIRE!', COLORS.CYAN);
  });

  engine.on(EVENTS.TITAN_CORE_HIT_BOSS, (payload) => {
    mangaFx.triggerPopup('exclaim');
    triggerShockwave(0.78);
    obstacleRenderer.spawnShatterBurst(0, 4.6, TITAN_BOSS_Z + 3.0, COLORS.CYAN);
    const hits = payload ? payload.hits : 1;
    const needed = payload ? payload.needed : 3;
    hud.showNotice(`TITAN CRACKED · ${hits}/${needed}`, COLORS.CRIMSON);
  });

  engine.on(EVENTS.TITAN_STAGGER, () => {
    mangaFx.triggerPopup('exclaim');
    triggerShockwave(0.95);
    hud.showNotice('TITAN STAGGERED · HIT CENTER RAMP!', COLORS.CYAN);
  });

  engine.on(EVENTS.TITAN_FINISHER, () => {
    mangaFx.triggerPopup('exclaim');
    triggerShockwave(1.35);
    hud.showNotice('TITAN DUEL FINISHER +3000', COLORS.CRIMSON);
  });

  engine.on(EVENTS.WALL_RUN_START, (payload) => {
    mangaFx.triggerPopup('zubaa');
    const sideLabel = payload && payload.side < 0 ? 'LEFT' : 'RIGHT';
    hud.showNotice(`SKYSCRAPER WALL-RUN (${sideLabel}) · +18% SPEED`, COLORS.CYAN);
  });

  engine.on(EVENTS.WALL_RUN_KICK, () => {
    mangaFx.triggerPopup('baa');
    hud.showNotice('WALL-KICK FLIP · +180', COLORS.GREEN);
  });

  engine.on(EVENTS.GAMEOVER, () => {
    mangaFx.triggerPopup('zugogo');
    triggerShockwave(0.9);
  });

  // 6. Camera & Momentum Computation
  function computeAngularVelocity(qPrev, qCurr, dt, outVec) {
    _tmpQuat.copy(qPrev).invert().premultiply(qCurr);
    if (_tmpQuat.w < 0) {
      _tmpQuat.set(-_tmpQuat.x, -_tmpQuat.y, -_tmpQuat.z, -_tmpQuat.w);
    }
    const w = clamp(_tmpQuat.w, -1, 1);
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s < 1e-5 || angle < 1e-5 || dt <= 1e-5) {
      outVec.set(0, 0, 0);
      return;
    }
    _tmpAxis.set(_tmpQuat.x / s, _tmpQuat.y / s, _tmpQuat.z / s);
    outVec.copy(_tmpAxis).multiplyScalar(Math.min(angle / dt, 18.0));
  }

  function updateCamera(state, dt) {
    const smoothAlpha = dt > 0 ? 1 - Math.exp(-10.5 * dt) : 1.0;

    let desiredX = 0;
    let desiredY = 4.5;
    let desiredZ = 9.4;
    let targetX = 0;
    let targetY = 2.0;
    let targetZ = -14.5;
    let desiredFov = 56.0;
    let desiredRoll = 0.0;

    if (state.mode === GAME_MODE.TITLE) {
      // Sweeping heroic rear-3/4 showcase keeping Hero cleanly above bottom START button
      const sway = Math.sin(state.time * 0.45);
      desiredX = 2.85 + sway * 1.3;
      desiredY = 3.55 + Math.cos(state.time * 0.35) * 0.25;
      desiredZ = 8.45 + Math.sin(state.time * 0.3) * 0.65;
      targetX = -0.35;
      targetY = 1.45;
      targetZ = -18.0;
      desiredFov = 54.0;
      desiredRoll = -2.0 + sway * 1.1;
    } else if (state.mode === GAME_MODE.GAMEOVER) {
      const orbitT = Math.min(state.time * 0.45, 2.0);
      desiredX = state.playerX * 0.6 + Math.sin(orbitT) * 3.8;
      desiredY = state.playerY + 4.2 + Math.min(state.emberAmount * 2.4, 2.4);
      desiredZ = 9.8 + state.emberAmount * 2.5;
      targetX = state.playerX * 0.5;
      targetY = state.playerY + 2.1 + state.emberAmount * 1.2;
      targetZ = -8.0;
      desiredFov = 53.0;
      desiredRoll = 0;
    } else {
      const speedNorm = clamp((state.speed - BASE_SPEED) / Math.max(1, MAX_SPEED - BASE_SPEED), 0, 1.3);
      const isChase = state.titanMode === 'chase';
      const isBoss = state.titanMode === 'boss';
      const isClimaxImpact = state.climaxPhase === 'impact' || state.isHitStop;
      const isClimaxActive = state.climaxPhase === 'active';
      const isImplosion = state.climaxPhase === 'implosion';

      // Pull camera higher & wider on Stumble Chase so BOTH the shoulder-offset crouched Titan
      // AND the silver-white glitching hero + all 3 lanes stay 100% readable!
      const baseZ = isChase ? 12.15 : isImplosion ? 8.3 : 9.25;
      const baseY = isChase ? 5.75 : isImplosion ? 3.85 : 4.35;

      desiredX = state.isWallRunning
        ? state.playerX * 0.62 - state.wallRunSide * 0.95
        : state.playerX * 0.55;
      desiredY = state.playerY * 0.68 + baseY - (state.isSliding ? 0.42 : 0) + (state.isWallRunning ? 0.45 : 0);
      desiredZ = baseZ + (isClimaxActive ? 0.55 : 0) + (state.isWallRunning ? 0.65 : 0);

      targetX = state.isWallRunning ? state.playerX * 0.45 : state.playerX * 0.34;
      targetY = state.playerY * 0.62 + (isBoss ? 3.05 : isChase ? 1.85 : 1.95);
      targetZ = isBoss ? -26.0 : -14.5;

      desiredFov =
        54.5 +
        speedNorm * 10.5 +
        (state.isWallRunning ? 5.0 : 0) +
        (isClimaxActive ? 4.5 : 0) +
        (isClimaxImpact ? 5.5 : 0) +
        (isImplosion ? -2.5 : 0);

      desiredRoll = state.isWallRunning ? state.wallRunSide * 20.0 : -state.laneBank * 2.8;
      if (isImplosion) {
        desiredRoll += -5.5 * state.implosionAmount;
      } else if (isClimaxImpact) {
        desiredRoll = 14.5;
      } else if (state.impactFlash > 0.25 && state.titanShatterAmount > 0) {
        desiredRoll = lerp(0, 12.0, state.impactFlash);
      }
    }

    if (dt === 0) {
      camPos.set(desiredX, desiredY, desiredZ);
      camTarget.set(targetX, targetY, targetZ);
      camRollDeg = desiredRoll;
    } else {
      camPos.x = lerp(camPos.x, desiredX, smoothAlpha);
      camPos.y = lerp(camPos.y, desiredY, smoothAlpha);
      camPos.z = lerp(camPos.z, desiredZ, smoothAlpha);
      camTarget.x = lerp(camTarget.x, targetX, smoothAlpha);
      camTarget.y = lerp(camTarget.y, targetY, smoothAlpha);
      camTarget.z = lerp(camTarget.z, targetZ, smoothAlpha);
      camRollDeg = lerp(camRollDeg, desiredRoll, Math.min(1, dt * 12.0));
    }

    // Deterministic impact micro-shake
    const shakeAmp = state.cameraShake * 0.22 + (state.isHitStop ? 0.14 : 0);
    const sx = shakeAmp > 0.001 ? Math.sin(state.time * 149.0) * shakeAmp : 0;
    const sy = shakeAmp > 0.001 ? Math.cos(state.time * 181.0) * shakeAmp * 0.78 : 0;
    const sz = shakeAmp > 0.001 ? Math.sin(state.time * 117.0) * shakeAmp * 0.45 : 0;

    camera.position.set(camPos.x + sx, camPos.y + sy, camPos.z + sz);
    _camMatrix.lookAt(camera.position, camTarget, _camUp);
    camera.quaternion.setFromRotationMatrix(_camMatrix);

    if (Math.abs(camRollDeg) > 0.005) {
      _rollQuat.setFromAxisAngle(_zAxis, THREE.MathUtils.degToRad(camRollDeg));
      camera.quaternion.multiply(_rollQuat);
    }

    const nextFov = lerp(camera.fov, desiredFov, smoothAlpha);
    if (Math.abs(camera.fov - nextFov) > 0.02) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    if (dt > 1e-4) {
      cameraMomentum.vel
        .subVectors(camera.position, prevCamPos)
        .divideScalar(dt)
        .clampLength(0, 28);
      computeAngularVelocity(prevCamQuat, camera.quaternion, dt, cameraMomentum.angularVel);
    } else {
      cameraMomentum.vel.set(0, 0, 0);
      cameraMomentum.angularVel.set(0, 0, 0);
    }
    cameraMomentum.shock = clamp(
      state.impactFlash * 1.1 +
        (state.isHitStop ? 0.55 : 0) +
        state.cameraShake * 0.7 +
        state.implosionAmount * 0.25,
      0,
      1.5
    );

    prevCamPos.copy(camera.position);
    prevCamQuat.copy(camera.quaternion);
    camera.updateMatrixWorld(true);
  }

  // 7. Post-Processing Uniforms
  function updatePostProcessing(state, dt) {
    if (shockTimer >= 0) {
      shockTimer += dt;
      if (shockTimer > 0.95) {
        shockTimer = -1;
        shockStrength = 0;
      }
    }

    // Tight bloom prevents HDR milk whitewash during Climax Impact & Titan Shatter
    const normalStrength = clamp(
      0.36 + state.implosionAmount * 0.04 + state.emberAmount * 0.05,
      0.33,
      0.42
    );
    bloomPass.strength = lerp(normalStrength, 0.31, state.impactFlash);
    bloomPass.radius = lerp(0.24, 0.20, state.impactFlash);
    bloomPass.threshold = lerp(0.72, 0.82, state.impactFlash);

    const aberration =
      0.0014 +
      state.glitchIntensity * 0.0055 +
      state.implosionAmount * 0.0042 +
      state.impactFlash * 0.0175 +
      (state.isHitStop ? 0.0065 : 0);

    let shockwave = 0;
    let shockRadius = 0;
    if (shockTimer >= 0) {
      const sp = clamp(shockTimer / 0.95, 0, 1);
      shockRadius = lerp(0.06, 1.28, 1.0 - Math.pow(1.0 - sp, 1.8));
      shockwave = (1.0 - sp) * shockStrength * 0.85;
    }

    impactPass.uniforms.uTime.value = state.time;
    impactPass.uniforms.uAberration.value = aberration;
    impactPass.uniforms.uShockwave.value = shockwave;
    impactPass.uniforms.uShockRadius.value = shockRadius;
    impactPass.uniforms.uImpactFlash.value = state.impactFlash;
    impactPass.uniforms.uHitStop.value = state.isHitStop ? 1.0 : 0.0;
    impactPass.uniforms.uVignette.value = lerp(0.24, 0.34, state.impactFlash);
  }

  // 8. Unified Frame Sync & Render
  function renderFrame(dt) {
    const baseState = engine.getState();
    const renderState = {
      ...baseState,
      dt,
      camera,
      fistWorldPos: heroRunner.fistWorldPos,
    };

    updateCamera(renderState, dt);
    heroRunner.update(renderState);
    renderState.fistWorldPos = heroRunner.fistWorldPos;

    titanBoss.update(renderState);
    worldEnv.update(renderState);

    const entities = engine.getEntities();
    obstacleRenderer.sync(
      entities.obstacles,
      entities.shards,
      entities.powerups,
      renderState,
      entities.slashWaves
    );
    mangaFx.update(renderState, cameraMomentum);
    updatePostProcessing(renderState, dt);

    hud.update(renderState, audio.isEnabled());
    audio.update(renderState);

    composer.render();
    return renderState;
  }

  // 9. Keyboard & Touch Swipe Controls
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const code = e.code;

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    const mode = engine.getState().mode;

    if (code === 'KeyM') {
      toggleAudio();
      return;
    }

    if (code === 'KeyH' || (code === 'Slash' && e.shiftKey)) {
      hud.toggleRules();
      return;
    }

    if (hud.isRulesOpen()) {
      if (code === 'Escape') {
        hud.setRulesOpen(false);
      }
      return;
    }

    if (mode === GAME_MODE.TITLE) {
      if (code === 'Space' || code === 'Enter') {
        ensureAudioUnlocked();
        engine.start();
      }
      return;
    }

    if (mode === GAME_MODE.GAMEOVER) {
      if (code === 'Space' || code === 'Enter' || code === 'KeyR') {
        ensureAudioUnlocked();
        engine.restart();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      engine.sendInput('pause');
      return;
    }

    if (mode !== GAME_MODE.PLAYING) return;
    if (e.repeat) return;

    ensureAudioUnlocked();

    if (code === 'ArrowLeft' || code === 'KeyA') {
      engine.sendInput('left');
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      engine.sendInput('right');
    } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      engine.sendInput('jump');
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      engine.sendInput('down');
    } else if (code === 'KeyF') {
      engine.sendInput('hover');
    } else if (code === 'KeyJ' || code === 'KeyZ') {
      engine.sendInput('slash');
    } else if (code === 'KeyQ' || code === 'KeyX') {
      engine.sendInput('phase');
    } else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE') {
      engine.sendInput('climax');
    }
  });

  // Mouse controls on canvas: Left-Click = Katana Shatter-Cut, Right-Click = Wireframe Phase-Blink
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (engine.getState().mode !== GAME_MODE.PLAYING) return;
    ensureAudioUnlocked();
    if (e.button === 0) {
      engine.sendInput('slash');
    } else if (e.button === 2) {
      engine.sendInput('phase');
    }
  });

  // Touch Swipe + Double-Tap Climax Support
  let touchStartX = 0;
  let touchStartY = 0;
  let touchHandled = false;
  let lastTapTime = 0;

  renderer.domElement.addEventListener(
    'touchstart',
    (e) => {
      if (!e.touches || e.touches.length === 0) return;
      ensureAudioUnlocked();
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchHandled = false;

      const now = performance.now();
      if (now - lastTapTime < 280 && engine.getState().mode === GAME_MODE.PLAYING) {
        engine.sendInput('climax');
        touchHandled = true;
      }
      lastTapTime = now;
    },
    { passive: true }
  );

  renderer.domElement.addEventListener(
    'touchmove',
    (e) => {
      if (touchHandled || !e.touches || e.touches.length === 0) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      if (Math.hypot(dx, dy) < 28) return;

      touchHandled = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        engine.sendInput(dx < 0 ? 'left' : 'right');
      } else {
        engine.sendInput(dy < 0 ? 'jump' : 'down');
      }
    },
    { passive: true }
  );

  // 10. Resize Handler
  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    impactPass.uniforms.uAspect.value = w / h;
    renderFrame(0);
  }
  window.addEventListener('resize', onResize);

  // 11. Expose Deterministic QA Harness on window.__GAME__
  let manualStepping = false;

  window.__GAME__ = {
    getState: () => engine.getState(),
    getStats: () => engine.getStats(),
    getEntities: () => engine.getEntities(),
    start: () => {
      engine.start();
      return renderFrame(0);
    },
    pause: () => {
      engine.pause();
      return renderFrame(0);
    },
    resume: () => {
      engine.resume();
      return renderFrame(0);
    },
    restart: () => {
      engine.restart();
      return renderFrame(0);
    },
    setSeed: (n) => {
      engine.setSeed(n);
      return renderFrame(0);
    },
    sendInput: (action) => {
      engine.sendInput(action);
      return renderFrame(0);
    },
    step: (frames = 1) => {
      manualStepping = true;
      const count = Math.max(1, Math.floor(frames));
      for (let i = 0; i < count; i++) {
        engine.stepFixed(FIXED_DT);
      }
      return renderFrame(FIXED_DT);
    },
    setAutoLoop: (enabled) => {
      manualStepping = !enabled;
    },
    triggerClimax: () => {
      const ok = engine.triggerClimax(true);
      renderFrame(0);
      return ok;
    },
    triggerStumble: () => {
      const ok = engine.triggerStumble();
      renderFrame(0);
      return ok;
    },
    spawnBoss: () => {
      const ok = engine.spawnBossEncounter();
      renderFrame(0);
      return ok;
    },
    spawnTarget: (type, lane = 1, z = -18.0) => {
      const t = engine.spawnTarget(type, lane, z);
      renderFrame(0);
      return t;
    },
    forceGameOver: () => {
      engine.forceGameOver();
      return renderFrame(0);
    },
    triggerPopup: (kind) => {
      mangaFx.triggerPopup(kind);
      return renderFrame(0);
    },
    toggleRules: (forceOpen) => {
      const open = typeof forceOpen === 'boolean' ? hud.setRulesOpen(forceOpen) : hud.toggleRules();
      renderFrame(0);
      return open;
    },
    isReady: () => true,
  };

  // Initial synchronous frame render
  renderFrame(0);
  window.__GAME_READY__ = true;

  // 12. Real-Time 60fps Animation Loop
  let lastWallTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = clamp((now - lastWallTime) / 1000, 0.001, 0.05);
    lastWallTime = now;

    if (!manualStepping) {
      engine.update(dt);
      renderFrame(dt);
    }
  }
  requestAnimationFrame(animate);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initGame());
} else {
  initGame();
}
