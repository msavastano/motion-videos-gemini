import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createEnvironment } from './environment.js';
import { createMangaFraming } from './manga-framing.js';
import { createHero } from './hero.js';
import { createTitan } from './titan.js';
import { createWebAudioEngine } from './web-audio.js';

const DURATION = 18.0;
const TITAN_POS = new THREE.Vector3(0, 0, -32);
const JUMP_CUT_TIMES = [2.10, 4.20, 10.80, 13.42, 14.32];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// ============================================================================
// CUSTOM GLSL POST-PROCESSING: CHROMATIC ABERRATION + IMPACT SHOCKWAVE + VIGNETTE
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

      // Radial shockwave displacement during Act III impact
      vec2 uv = vUv;
      float ringGlow = 0.0;
      if (uShockwave > 0.001) {
        float ringDelta = dist - uShockRadius;
        float ringWidth = 0.065;
        float ring = exp(-(ringDelta * ringDelta) / (ringWidth * ringWidth));
        float waveDisp = sin(ringDelta * 44.0) * ring * uShockwave * 0.024;
        uv += dir * waveDisp;
        ringGlow = ring * uShockwave;
      }

      // Directional + radial chromatic aberration (spikes dramatically on hit-stop impact)
      float edgeFactor = mix(0.35, 1.45, smoothstep(0.05, 0.85, dist));
      vec2 caVec = dir * (uAberration * edgeFactor);
      if (uHitStop > 0.5) {
        // Extra crisp diagonal anime split during hit-stop freeze frames
        caVec += vec2(0.0085, -0.0045) * uImpactFlash;
      }

      vec2 uvR = clamp(uv + caVec, vec2(0.001), vec2(0.999));
      vec2 uvG = clamp(uv, vec2(0.001), vec2(0.999));
      vec2 uvB = clamp(uv - caVec, vec2(0.001), vec2(0.999));

      float r = texture2D(tDiffuse, uvR).r;
      float g = texture2D(tDiffuse, uvG).g;
      float b = texture2D(tDiffuse, uvB).b;
      vec3 col = vec3(r, g, b);

      // Selective impact contrast punch & shockwave ring glow (preserves pure #000000 void & crisp wireframes)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (uImpactFlash > 0.001) {
        // Subtle crisp neon edge punch without blowing out dense additive sculpted wireframes
        col += col * (uImpactFlash * 0.04 * smoothstep(0.14, 0.72, luma));
        // Subtle radial manga speed-burst sheen on bright edges only
        float angle = atan(aspectCentered.y, aspectCentered.x);
        float rays = pow(0.5 + 0.5 * sin(angle * 28.0 + uTime * 3.0), 6.0);
        float rayMask = smoothstep(0.38, 0.90, dist) * uImpactFlash * 0.04;
        col += vec3(0.0, 0.92, 1.0) * rays * rayMask * smoothstep(0.04, 0.25, luma + ringGlow);
      }

      if (ringGlow > 0.001) {
        vec3 shockCol = mix(vec3(0.0, 0.96, 1.0), vec3(1.0, 0.18, 0.38), smoothstep(0.1, 0.7, uShockRadius));
        col += shockCol * ringGlow * 0.14;
      }

      // Subtle manga vignette darkening extreme corners cleanly to #000000
      float vig = 1.0 - smoothstep(0.58, 1.28, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};

// ============================================================================
// DETERMINISTIC 18.0-SECOND NARRATIVE TIMELINE
// ============================================================================
function computeSimTimeAndHitStop(t) {
  // 3 crisp deterministic anime hit-stop freeze frames across 13.58s - 14.08s
  // Checkpoint t = 13.85s lands squarely inside Hold #2!
  if (t < 13.58) {
    return { simTime: t, hitStopActive: false, holdIndex: 0 };
  }
  if (t < 13.72) {
    return { simTime: 13.58, hitStopActive: true, holdIndex: 1 };
  }
  if (t < 13.76) {
    const p = (t - 13.72) / 0.04;
    return { simTime: lerp(13.58, 13.76, p), hitStopActive: false, holdIndex: 1 };
  }
  if (t < 13.92) {
    return { simTime: 13.76, hitStopActive: true, holdIndex: 2 };
  }
  if (t < 13.96) {
    const p = (t - 13.92) / 0.04;
    return { simTime: lerp(13.76, 13.96, p), hitStopActive: false, holdIndex: 2 };
  }
  if (t < 14.08) {
    return { simTime: 13.96, hitStopActive: true, holdIndex: 3 };
  }
  if (t < 14.30) {
    const p = smoothstep(14.08, 14.30, t);
    return { simTime: lerp(13.96, 14.30, p), hitStopActive: false, holdIndex: 3 };
  }
  return { simTime: t, hitStopActive: false, holdIndex: 0 };
}

function computeHeroZ(simTime) {
  if (simTime < 4.0) {
    // Act I: Hero sprints energetically from z = +32 -> +12
    const p = clamp(simTime / 4.0, 0, 1);
    return lerp(32.0, 12.0, p);
  }
  if (simTime < 11.0) {
    // Act II: Sprints & struggles against accelerated aging from z = +12 -> -18
    const p = clamp((simTime - 4.0) / 7.0, 0, 1);
    const curved = p * 0.86 + Math.sin(p * Math.PI * 0.5) * 0.14;
    return lerp(12.0, -18.0, curved);
  }
  if (simTime < 13.55) {
    // Act IIIa: Coiled lunge accelerating forward from z = -18 -> -24.5
    const p = clamp((simTime - 11.0) / 2.55, 0, 1);
    const lunge = p * p * 0.65 + p * 0.35;
    return lerp(-18.0, -24.5, lunge);
  }
  return -24.5;
}

function evaluateTimeline(t) {
  const { simTime, hitStopActive } = computeSimTimeAndHitStop(t);

  let act = 1;
  let actProgress = 0;
  if (t < 4.0) {
    act = 1;
    actProgress = clamp(t / 4.0, 0, 1);
  } else if (t < 11.0) {
    act = 2;
    actProgress = clamp((t - 4.0) / 7.0, 0, 1);
  } else {
    act = 3;
    actProgress = clamp((t - 11.0) / 7.0, 0, 1);
  }

  const heroZ = computeHeroZ(simTime);
  const heroPos = new THREE.Vector3(0, 0, heroZ);

  // Act I: Memory shedding ramps 0.2 -> 1.0; persists through Act II and implosion, fades after impact
  let shedAmount = 0;
  if (t < 4.0) {
    shedAmount = 0.2 + 0.8 * smoothstep(0.0, 3.2, t);
  } else if (t < 14.0) {
    shedAmount = 1.0;
  } else {
    shedAmount = 1.0 - smoothstep(14.0, 15.1, t);
  }

  // Act II: Accelerated aging ramps 0.0 -> 1.0 across 4.0s - 10.6s, persists into Act III
  const agingAmount = t < 4.0 ? 0.0 : smoothstep(4.0, 10.6, t);

  // Act IIIa: Violent reverse-gravity recall into fist across 11.0s - 13.55s
  let implosionAmount = 0.0;
  if (t >= 11.0 && t <= 14.35) {
    const rampIn = smoothstep(11.0, 13.45, t);
    const release = 1.0 - smoothstep(13.95, 14.35, t);
    implosionAmount = rampIn * release;
  }

  // Act IIIb: Impact flash spikes sharply across hit-stop impact frames (13.55s - 14.55s)
  let impactFlash = 0.0;
  if (t >= 13.52 && t <= 14.65) {
    const attack = smoothstep(13.52, 13.59, t);
    const decay = 1.0 - smoothstep(13.98, 14.65, t);
    const strobe = hitStopActive ? 0.92 + 0.08 * Math.sin(t * 95.0) : 0.78;
    impactFlash = clamp(attack * decay * (t < 14.08 ? strobe : 1.0), 0, 1);
  }

  // Act IIIc: Crimson Titan GPU shatter explosion (13.70s - 18.0s)
  let shatterAmount = 0.0;
  if (t > 13.70) {
    const p = clamp((t - 13.70) / 4.30, 0, 1);
    shatterAmount = 1.0 - Math.pow(1.0 - p, 2.15);
  }

  // Act IIIc: Hero peaceful rising embers (15.0s - 18.0s)
  const emberAmount = smoothstep(15.0, 17.85, t);

  return {
    t,
    simTime,
    act,
    actProgress,
    heroPos,
    titanPos: TITAN_POS.clone(),
    shedAmount,
    agingAmount,
    implosionAmount,
    impactFlash,
    hitStopActive,
    shatterAmount,
    emberAmount,
  };
}

// ============================================================================
// CINEMATIC AUTO-DIRECTOR CAMERA CHOREOGRAPHY (PURE DETERMINISTIC FUNCTION OF t)
// 7-Shot Anime/Manga Jump-Cut Architecture + Signature Act II Sweeping 3D Orbit
// ============================================================================
const _camMatrix = new THREE.Matrix4();
const _camUp = new THREE.Vector3(0, 1, 0);
const _rollQuat = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

const SHOT_BOUNDS = [
  { start: 0.0, end: 2.10, name: 'act1-track' },
  { start: 2.10, end: 4.20, name: 'act1-front-cut' },
  { start: 4.20, end: 10.80, name: 'act2-orbit-3d' },
  { start: 10.80, end: 13.42, name: 'act3a-implosion' },
  { start: 13.42, end: 14.32, name: 'act3b-hitstop-dutch' },
  { start: 14.32, end: 15.85, name: 'act3c-shatter-wide' },
  { start: 15.85, end: 18.01, name: 'act3d-rising-embers' },
];

function getShotInfo(t) {
  for (let i = 0; i < SHOT_BOUNDS.length; i++) {
    if (t < SHOT_BOUNDS[i].end) return { index: i, ...SHOT_BOUNDS[i] };
  }
  const last = SHOT_BOUNDS.length - 1;
  return { index: last, ...SHOT_BOUNDS[last] };
}

function evaluateDirectorCamera(t, heroPos) {
  const hz = heroPos.z;
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();
  let fov = 54;
  let rollDeg = 0;

  if (t < 2.10) {
    // SHOT 1 (0.00s - 2.10s, Act I — Tracking Sprint):
    // Dynamic low rear-3/4 tracking shot showing sculpted cyan Hero sprinting forward (-Z)
    // in left-third toward towering Crimson Titan, twin neon suspension bridges & skyline!
    const p = smootherstep(0.0, 2.10, t);
    const bob = Math.sin(t * 8.2) * 0.045;
    pos.set(
      lerp(5.25, 4.72, p),
      lerp(1.78, 1.96, p) + bob,
      hz + lerp(4.85, 5.20, p)
    );
    target.set(
      lerp(-2.15, -1.75, p),
      lerp(2.55, 2.82, p),
      hz - lerp(12.2, 13.4, p)
    );
    fov = lerp(55.0, 53.5, p);
    rollDeg = lerp(-2.8, -1.3, p);
  } else if (t < 4.20) {
    // HARD JUMP CUT at 2.10s -> SHOT 2 (2.10s - 4.20s, Act I — Front-3/4 Hero Action Cut):
    // Punchy low front-right-3/4 angle revealing Hero's sculpted anime face, sweeping hair,
    // billowing open jacket, glowing katana, and amber/magenta memory shards peeling furiously behind!
    const p = smootherstep(2.10, 4.20, t);
    const bob = Math.sin(t * 9.6) * 0.04;
    pos.set(
      lerp(2.72, 2.28, p),
      lerp(1.44, 1.66, p) + bob,
      hz - lerp(3.65, 3.22, p)
    );
    target.set(
      lerp(0.16, -0.06, p),
      lerp(1.62, 1.76, p),
      hz + lerp(0.55, 0.98, p)
    );
    fov = lerp(49.5, 46.5, p);
    rollDeg = lerp(5.8, 3.4, p);
  } else if (t < 10.80) {
    // HARD JUMP CUT at 4.20s -> SHOT 3 (4.20s - 10.80s, Act II — Signature Sweeping 3D Orbit Shot!):
    // Dramatic continuous 250° 3D camera orbit centered around the aging Hero:
    //   t=4.20s: front-left (-142°) -> t=5.2s: left profile (-111°, Angle A)
    //   -> t=7.6s: rear hero looking straight at towering sculpted Titan & twin bridges (-12°, Angle B)
    //   -> t=9.8s: opposite right flank (+78°, Angle C) -> t=10.80s: right-front (+108°).
    // Tightens radius and lifts/dips elevation smoothly as Hero stoops, glitches & turns silver-white!
    const rawP = clamp((t - 4.20) / 6.60, 0, 1);
    const angleP = lerp(rawP, smootherstep(0.0, 1.0, rawP), 0.32);

    const startTheta = THREE.MathUtils.degToRad(-142);
    const endTheta = THREE.MathUtils.degToRad(108); // 250° grand 3D sweep!
    const theta = lerp(startTheta, endTheta, angleP);

    // rearFactor peaks smoothly to 1.0 as camera sweeps behind Hero facing the towering Titan (-Z)
    const rearFactor = Math.pow(Math.max(0, Math.cos(theta)), 1.35);

    const radius =
      lerp(6.15, 4.95, smoothstep(0.0, 0.92, rawP)) +
      rearFactor * 1.45;

    const camY =
      lerp(1.72, 1.82, rawP) +
      Math.sin(rawP * Math.PI) * 0.68 +
      rearFactor * 0.25 +
      Math.sin(t * 4.4) * 0.03;

    pos.set(
      Math.sin(theta) * radius,
      camY,
      hz + Math.cos(theta) * radius
    );

    // Keep Hero solidly anchored while opening up vertically toward Titan & twin bridges when behind him
    target.set(
      -Math.sin(theta) * 0.22,
      lerp(1.68, 2.95, rearFactor) - smoothstep(0.25, 0.95, rawP) * 0.14 * (1 - rearFactor),
      hz - rearFactor * 2.55
    );

    fov = lerp(54.0, 52.5, rawP) + rearFactor * 3.0;
    rollDeg = Math.sin(theta) * 3.8;
  } else if (t < 13.42) {
    // HARD JUMP CUT at 10.80s -> SHOT 4 (10.80s - 13.42s, Act IIIa — Implosion Build):
    // Dramatic low wide left-flank staging as 1,850 memory shards violently reverse-gravity
    // implode into aged Hero's glowing left fist beneath the looming four-armed Titan!
    const p = smootherstep(10.80, 13.42, t);
    const pullZ = lerp(6.75, 9.25, Math.sin(p * Math.PI * 0.72));
    pos.set(
      lerp(-6.15, -5.58, p),
      lerp(2.28, 2.68, p),
      hz + pullZ
    );
    target.set(
      lerp(0.0, -0.1, p),
      lerp(3.02, 3.45, p),
      lerp(hz - 12.2, -26.2, p)
    );
    fov = lerp(56.0, 60.5, p);
    rollDeg = lerp(-3.5, -8.8, p);
  } else if (t < 14.32) {
    // HARD JUMP CUT at 13.42s -> SHOT 5 (13.42s - 14.32s, Act IIIb — +22° Dutch-Angle Hit-Stop Impact):
    // Tight explosive Dutch-angle close-up with hit-stop freeze frames, micro-shake & chromatic shockwave!
    const p = clamp((t - 13.42) / 0.90, 0, 1);
    const pushIn = smoothstep(0.0, 0.22, p);
    pos.set(
      lerp(-7.1, -6.65, pushIn),
      lerp(2.55, 2.75, p),
      lerp(-15.9, -16.6, pushIn)
    );
    target.set(
      lerp(-0.1, -0.15, p),
      lerp(5.15, 5.5, p),
      lerp(-28.4, -29.2, p)
    );
    const impactKick = smoothstep(13.55, 13.65, t) * (1.0 - smoothstep(13.98, 14.30, t));
    fov = 50.0 + impactKick * 5.5;
    rollDeg = 22.0 + Math.sin(t * 38.0) * 1.2 * impactKick;

    // Deterministic high-frequency impact micro-shake during hit-stop & shockwave
    const shakeAmp =
      (t >= 13.54 && t <= 14.22 ? 0.18 * (1.0 - smoothstep(13.95, 14.25, t)) : 0.0) +
      0.03;
    pos.x += Math.sin(t * 147.0) * shakeAmp;
    pos.y += Math.cos(t * 183.0) * shakeAmp * 0.8;
    pos.z += Math.sin(t * 119.0) * shakeAmp * 0.5;
  } else if (t < 15.85) {
    // HARD JUMP CUT at 14.32s -> SHOT 6 (14.32s - 15.85s, Act IIIc — Titan Shatter Wide):
    // Opposite-side low heroic pullback capturing the Crimson Titan shattering into 4,800 GPU shards!
    const p = smootherstep(14.32, 15.85, t);
    pos.set(
      lerp(5.35, 2.55, p),
      lerp(2.15, 4.35, p),
      lerp(-14.2, -10.8, p)
    );
    target.set(
      lerp(0.0, 0.0, p),
      lerp(5.75, 5.25, p),
      lerp(-30.4, -29.2, p)
    );
    fov = lerp(58.5, 56.0, p);
    rollDeg = lerp(-4.5, 0.0, p);
  } else {
    // SHOT 7 (15.85s - 18.00s, Act IIId — Peaceful Rising Embers):
    // Serene slow upward arc/drift watching Hero dissolve into rising embers against twin bridges & skyline
    const p = smootherstep(15.85, 18.0, t);
    pos.set(
      lerp(2.55, -1.15, p),
      lerp(4.35, 8.65, p),
      lerp(-10.8, -9.6, p)
    );
    target.set(
      lerp(0.0, 0.0, p),
      lerp(5.25, 9.65, p),
      lerp(-29.2, -30.5, p)
    );
    fov = lerp(56.0, 53.5, p);
    rollDeg = 0.0;
  }

  _camMatrix.lookAt(pos, target, _camUp);
  const quat = new THREE.Quaternion().setFromRotationMatrix(_camMatrix);
  if (Math.abs(rollDeg) > 0.0001) {
    _rollQuat.setFromAxisAngle(_zAxis, THREE.MathUtils.degToRad(rollDeg));
    quat.multiply(_rollQuat);
  }

  return { position: pos, target, quaternion: quat, fov, rollDeg };
}

// ============================================================================
// MAIN APPLICATION BOOTSTRAP
// ============================================================================
export function initApp() {
  // Detect deterministic render mode (?render=1 or ?hud=0) for headless MP4 frame capture
  const urlParams = new URLSearchParams(window.location.search);
  const isRenderMode =
    urlParams.get('render') === '1' ||
    urlParams.get('render') === 'true' ||
    urlParams.get('hud') === '0';

  const hudEl = document.getElementById('hud');
  if (isRenderMode) {
    document.documentElement.classList.add('render-mode');
    if (hudEl) hudEl.style.display = 'none';
  }

  const container = document.getElementById('canvas-container') || document.body;

  // 1. Renderer & Pure #000000 Scene
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x000000, 1.0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(
    54,
    window.innerWidth / window.innerHeight,
    0.1,
    420
  );
  // Add camera to scene so camera-attached 3D manga framing renders cleanly
  scene.add(camera);

  // Subtle fill lighting in case any standard/lambert materials exist
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
  scene.add(ambientLight);

  // 2. OrbitControls (active only in Free Orbit mode)
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxDistance = 140;
  controls.minDistance = 2.2;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.enabled = false;

  // 3. Post-Processing Pipeline: RenderPass -> UnrealBloomPass -> ImpactPostShader -> OutputPass
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.36, // strength: crisp neon glow without washing out fine quad-grid lines
    0.25, // radius
    0.72  // threshold: keeps #000000 void pure black and prevents HDR milk whitewash
  );
  composer.addPass(bloomPass);

  const impactPass = new ShaderPass(ImpactPostShader);
  impactPass.uniforms.uAspect.value = window.innerWidth / window.innerHeight;
  composer.addPass(impactPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // 4. Instantiate World Modules & Standalone Web Audio Synth Engine
  const environment = createEnvironment(scene);
  const hero = createHero(scene);
  const titan = createTitan(scene);
  const mangaFraming = createMangaFraming(scene, camera);
  const webAudio = createWebAudioEngine({ renderMode: isRenderMode });

  // 5. Playback, Camera & Momentum State
  let currentTime = 0.0;
  let isPlaying = !isRenderMode;
  let isFreeOrbit = false;
  let lastWallTime = performance.now();

  const cameraMomentum = {
    vel: new THREE.Vector3(),
    angularVel: new THREE.Vector3(),
    shock: 0,
  };

  // Previous camera transform for Free Orbit momentum tracking
  const prevOrbitPos = new THREE.Vector3();
  const prevOrbitQuat = new THREE.Quaternion();
  let hasPrevOrbit = false;
  const _tmpQuat = new THREE.Quaternion();
  const _tmpAxis = new THREE.Vector3();
  const _prevDirTarget = new THREE.Vector3();

  // 6. HUD Elements
  const btnPlay = document.getElementById('btn-play');
  const btnCamera = document.getElementById('btn-camera');
  const btnAudio = document.getElementById('btn-audio');
  const btnClimax = document.getElementById('btn-climax');
  const scrubber = document.getElementById('timeline-scrubber');
  const actLabel = document.getElementById('hud-act-label');
  const timeLabel = document.getElementById('hud-time-label');
  const hitStopBadge = document.getElementById('hud-hitstop-badge');
  const orbitHint = document.getElementById('hud-orbit-hint');

  const ACT_META = {
    1: { text: 'ACT I · MEMORY SHEDDING', cls: 'act-1' },
    2: { text: 'ACT II · ACCELERATED AGING', cls: 'act-2' },
    3: { text: 'ACT III · REVENGE & SHATTER', cls: 'act-3' },
  };

  function syncHudControls() {
    if (btnPlay) {
      btnPlay.textContent = isPlaying ? '❚❚ PAUSE' : '▶ PLAY';
      btnPlay.setAttribute('aria-pressed', String(!isPlaying));
    }
    if (btnCamera) {
      btnCamera.textContent = isFreeOrbit ? 'CAM: FREE ORBIT' : 'CAM: AUTO-DIRECTOR';
      btnCamera.classList.toggle('is-orbit', isFreeOrbit);
    }
    if (btnAudio) {
      const audioOn = webAudio.isEnabled();
      btnAudio.textContent = audioOn ? 'AUDIO: ON' : 'AUDIO: OFF';
      btnAudio.classList.toggle('is-audio-on', audioOn);
      btnAudio.setAttribute('aria-pressed', String(audioOn));
    }
    if (orbitHint) {
      orbitHint.classList.toggle('visible', isFreeOrbit);
    }
  }

  function syncHudTimeline(state) {
    if (scrubber && document.activeElement !== scrubber) {
      scrubber.value = state.t.toFixed(2);
    }
    if (timeLabel) {
      timeLabel.textContent = `${state.t.toFixed(1).padStart(4, '0')}s / ${DURATION.toFixed(1)}s`;
    }
    if (actLabel) {
      const meta = ACT_META[state.act] || ACT_META[1];
      if (actLabel.textContent !== meta.text) {
        actLabel.textContent = meta.text;
        actLabel.className = `hud-act-pill ${meta.cls}`;
      }
    }
    if (hitStopBadge) {
      hitStopBadge.classList.toggle('active', Boolean(state.hitStopActive));
    }
  }

  function computeAngularVelocity(qPrev, qCurr, dt, outVec) {
    // qDelta = qCurr * inverse(qPrev)
    _tmpQuat.copy(qPrev).invert().premultiply(qCurr);
    if (_tmpQuat.w < 0) {
      _tmpQuat.set(-_tmpQuat.x, -_tmpQuat.y, -_tmpQuat.z, -_tmpQuat.w);
    }
    const w = clamp(_tmpQuat.w, -1, 1);
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s < 1e-5 || angle < 1e-5 || dt <= 1e-5) {
      outVec.set(0, 0, 0);
      return outVec;
    }
    _tmpAxis.set(_tmpQuat.x / s, _tmpQuat.y / s, _tmpQuat.z / s);
    const mag = Math.min(angle / dt, 18.0);
    outVec.copy(_tmpAxis).multiplyScalar(mag);
    return outVec;
  }

  function updateCameraAndMomentum(state, dt) {
    if (!isFreeOrbit) {
      const curr = evaluateDirectorCamera(state.t, state.heroPos);
      camera.position.copy(curr.position);
      camera.quaternion.copy(curr.quaternion);
      if (Math.abs(camera.fov - curr.fov) > 0.01) {
        camera.fov = curr.fov;
        camera.updateProjectionMatrix();
      }
      _prevDirTarget.copy(curr.target);

      // Finite-difference momentum computed strictly WITHIN the active shot so jump cuts
      // never create velocity spikes, plus crisp decaying shock impulses on every jump cut!
      const eps = 1 / 60;
      const shot = getShotInfo(state.t);
      let tA;
      let tB;
      if (state.t - eps >= shot.start) {
        tA = state.t - eps;
        tB = state.t;
      } else {
        tA = state.t;
        tB = Math.min(shot.end - 1e-4, state.t + eps);
      }

      const tlA = tA === state.t ? state : evaluateTimeline(tA);
      const tlB = tB === state.t ? state : evaluateTimeline(tB);
      const camA = tA === state.t ? curr : evaluateDirectorCamera(tA, tlA.heroPos);
      const camB = tB === state.t ? curr : evaluateDirectorCamera(tB, tlB.heroPos);
      const effDt = Math.max(tB - tA, 1 / 120);

      cameraMomentum.vel
        .subVectors(camB.position, camA.position)
        .divideScalar(effDt)
        .clampLength(0, 28);
      computeAngularVelocity(camA.quaternion, camB.quaternion, effDt, cameraMomentum.angularVel);

      // Crisp manga panel snap/tilt impulse right after every jump cut (decaying over ~0.35s)
      let cutShock = 0.0;
      let cutSnapZ = 0.0;
      let cutSnapY = 0.0;
      for (let i = 0; i < JUMP_CUT_TIMES.length; i++) {
        const cutT = JUMP_CUT_TIMES[i];
        const dtCut = state.t - cutT;
        if (dtCut >= 0.0 && dtCut < 0.42) {
          const decay = Math.exp(-dtCut / 0.11);
          const weight = cutT >= 13.4 ? 0.85 : 0.62;
          const dirSign = i % 2 === 0 ? 1 : -1;
          cutShock = Math.max(cutShock, decay * weight);
          cutSnapZ += dirSign * decay * (cutT >= 13.4 ? 4.8 : 2.8);
          cutSnapY += -dirSign * decay * 1.9;
        }
      }
      cameraMomentum.angularVel.z = clamp(cameraMomentum.angularVel.z + cutSnapZ, -10, 10);
      cameraMomentum.angularVel.y = clamp(cameraMomentum.angularVel.y + cutSnapY, -10, 10);

      cameraMomentum.shock = clamp(
        state.impactFlash * 1.15 +
          (state.hitStopActive ? 0.55 : 0) +
          cutShock +
          state.implosionAmount * 0.25,
        0,
        1.5
      );
      hasPrevOrbit = false;
    } else {
      controls.update();
      if (hasPrevOrbit && dt > 1e-4) {
        cameraMomentum.vel
          .subVectors(camera.position, prevOrbitPos)
          .divideScalar(dt)
          .clampLength(0, 20);
        computeAngularVelocity(prevOrbitQuat, camera.quaternion, dt, cameraMomentum.angularVel);
      } else {
        cameraMomentum.vel.set(0, 0, 0);
        cameraMomentum.angularVel.set(0, 0, 0);
      }
      prevOrbitPos.copy(camera.position);
      prevOrbitQuat.copy(camera.quaternion);
      hasPrevOrbit = true;
      cameraMomentum.shock = clamp(state.impactFlash + (state.hitStopActive ? 0.4 : 0), 0, 1.2);
    }

    camera.updateMatrixWorld(true);
  }

  function updatePostProcessing(state) {
    // Tight UnrealBloomPass tuning: razor-sharp saturated neon wireframes on pure #000000
    // Keep threshold high & strength tight during Act IIIb impact so 25k-tri Titan + shatter + fist core never whiteout
    const normalStrength = clamp(
      0.36 + state.implosionAmount * 0.05 + state.emberAmount * 0.06,
      0.34,
      0.44
    );
    bloomPass.strength = lerp(normalStrength, 0.32, state.impactFlash);
    bloomPass.radius = lerp(0.24, 0.21, state.impactFlash);
    bloomPass.threshold = lerp(0.72, 0.82, state.impactFlash);

    // Chromatic aberration spikes sharply during Act III hit-stop impact frames & Act II glitch
    const act2Glitch =
      state.act === 2
        ? state.agingAmount * Math.pow(Math.max(0, Math.sin(state.t * 19.3) * Math.sin(state.t * 7.7)), 3.0)
        : 0.0;
    const aberration =
      0.0014 +
      act2Glitch * 0.0045 +
      state.implosionAmount * 0.0042 +
      state.impactFlash * 0.0185 +
      (state.hitStopActive ? 0.0065 : 0.0);

    // Radial shockwave ring expands outward across 13.55s -> 14.55s
    let shockwave = 0.0;
    let shockRadius = 0.0;
    if (state.t >= 13.55 && state.t <= 14.65) {
      const sp = clamp((state.t - 13.55) / 1.10, 0, 1);
      shockRadius = lerp(0.06, 1.25, 1.0 - Math.pow(1.0 - sp, 1.8));
      shockwave = (1.0 - sp) * (0.65 + 0.35 * state.impactFlash);
    }

    impactPass.uniforms.uTime.value = state.t;
    impactPass.uniforms.uAberration.value = aberration;
    impactPass.uniforms.uShockwave.value = shockwave;
    impactPass.uniforms.uShockRadius.value = shockRadius;
    impactPass.uniforms.uImpactFlash.value = state.impactFlash;
    impactPass.uniforms.uHitStop.value = state.hitStopActive ? 1.0 : 0.0;
    impactPass.uniforms.uVignette.value = lerp(0.24, 0.34, state.impactFlash);
  }

  function renderAtTime(t, dt) {
    const base = evaluateTimeline(t);
    const state = {
      ...base,
      dt,
      camera,
      cameraMomentum,
      isFreeOrbit,
      fistWorldPos: hero.fistWorldPos,
    };

    updateCameraAndMomentum(state, dt);

    // Update Hero first so fistWorldPos is accurate for this frame
    hero.update(state);
    state.fistWorldPos = hero.fistWorldPos;

    titan.update(state);
    environment.update(state);
    mangaFraming.update(state);

    updatePostProcessing(state);
    if (!isRenderMode) {
      syncHudTimeline(state);
      webAudio.update(state, isPlaying);
    }

    composer.render();

    const shotInfo = getShotInfo(state.t);
    window.__APP_STATE__ = {
      t: state.t,
      simTime: state.simTime,
      act: state.act,
      actProgress: state.actProgress,
      shot: shotInfo.name,
      heroZ: state.heroPos.z,
      shedAmount: state.shedAmount,
      agingAmount: state.agingAmount,
      implosionAmount: state.implosionAmount,
      impactFlash: state.impactFlash,
      hitStopActive: state.hitStopActive,
      shatterAmount: state.shatterAmount,
      emberAmount: state.emberAmount,
      isPlaying,
      isFreeOrbit,
      isRenderMode,
      audioEnabled: webAudio.isEnabled(),
      cameraPosition: [camera.position.x, camera.position.y, camera.position.z],
      cameraTarget: isFreeOrbit
        ? [controls.target.x, controls.target.y, controls.target.z]
        : [_prevDirTarget.x, _prevDirTarget.y, _prevDirTarget.z],
    };
  }

  // 7. Camera & Audio Mode Switchers
  function setCameraMode(mode) {
    if (isRenderMode) {
      isFreeOrbit = false;
      controls.enabled = false;
      return;
    }
    const wantOrbit = mode === 'orbit';
    if (wantOrbit === isFreeOrbit) {
      syncHudControls();
      return;
    }
    isFreeOrbit = wantOrbit;
    if (isFreeOrbit) {
      // Transition cleanly from current camera pose without jarring jump, removing Dutch roll
      const tl = evaluateTimeline(currentTime);
      camera.up.set(0, 1, 0);
      controls.target.set(
        0,
        lerp(2.4, 5.2, smoothstep(10.0, 15.0, currentTime)),
        lerp(tl.heroPos.z, TITAN_POS.z, 0.32)
      );
      controls.enabled = true;
      controls.update();
      prevOrbitPos.copy(camera.position);
      prevOrbitQuat.copy(camera.quaternion);
      hasPrevOrbit = true;
    } else {
      controls.enabled = false;
      hasPrevOrbit = false;
    }
    syncHudControls();
    renderAtTime(currentTime, 0);
  }

  function toggleAudio(forceState) {
    if (isRenderMode) return false;
    const next = typeof forceState === 'boolean' ? forceState : !webAudio.isEnabled();
    webAudio.setEnabled(next);
    if (next) {
      webAudio.onSeek(currentTime);
    }
    syncHudControls();
    return webAudio.isEnabled();
  }

  function play() {
    isPlaying = true;
    lastWallTime = performance.now();
    webAudio.onSeek(currentTime);
    syncHudControls();
  }

  function pause() {
    isPlaying = false;
    webAudio.update(evaluateTimeline(currentTime), false);
    syncHudControls();
  }

  function seek(t) {
    const num = Number(t);
    const safeT = Number.isFinite(num) ? clamp(num, 0, DURATION) : 0;
    isPlaying = false;
    currentTime = safeT;
    webAudio.onSeek(safeT);
    syncHudControls();
    if (scrubber) scrubber.value = safeT.toFixed(2);
    renderAtTime(currentTime, 0);
  }

  function triggerClimax() {
    currentTime = 11.2;
    isPlaying = true;
    lastWallTime = performance.now();
    if (isFreeOrbit) {
      isFreeOrbit = false;
      controls.enabled = false;
      hasPrevOrbit = false;
    }
    webAudio.onSeek(currentTime);
    syncHudControls();
    if (scrubber) scrubber.value = currentTime.toFixed(2);
    if (btnClimax) {
      btnClimax.classList.remove('pulse');
      void btnClimax.offsetWidth;
      btnClimax.classList.add('pulse');
    }
    renderAtTime(currentTime, 0);
  }

  // 8. Wire Up Minimal HUD Listeners
  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      if (isPlaying) pause();
      else play();
    });
  }

  if (btnCamera) {
    btnCamera.addEventListener('click', () => {
      setCameraMode(isFreeOrbit ? 'auto' : 'orbit');
    });
  }

  if (btnAudio) {
    btnAudio.addEventListener('click', () => {
      toggleAudio();
    });
  }

  if (btnClimax) {
    btnClimax.addEventListener('click', () => {
      triggerClimax();
    });
  }

  if (scrubber) {
    const onScrub = () => {
      const val = clamp(parseFloat(scrubber.value) || 0, 0, DURATION);
      currentTime = val;
      webAudio.onSeek(val);
      renderAtTime(currentTime, 1 / 60);
    };
    scrubber.addEventListener('input', onScrub);
    scrubber.addEventListener('change', onScrub);
  }

  // Keyboard shortcuts (Space = Play/Pause, C = Camera Toggle, M = Audio Toggle, R = Trigger Revenge Climax)
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (isPlaying) pause();
      else play();
    } else if (e.code === 'KeyC') {
      setCameraMode(isFreeOrbit ? 'auto' : 'orbit');
    } else if (e.code === 'KeyM') {
      toggleAudio();
    } else if (e.code === 'KeyR') {
      triggerClimax();
    }
  });

  // 9. Resize Handler
  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    impactPass.uniforms.uAspect.value = w / h;
    renderAtTime(currentTime, 1 / 60);
  }
  window.addEventListener('resize', onResize);

  // 10. Expose Global Verification, Render & Inspection API
  window.seek = seek;
  window.play = play;
  window.pause = pause;
  window.setCameraMode = setCameraMode;
  window.toggleAudio = toggleAudio;
  window.triggerClimax = triggerClimax;

  // Initial synchronous frame render before marking ready (render.mjs waits for window.__ready === true)
  syncHudControls();
  renderAtTime(0.0, 1 / 60);
  window.__APP_READY__ = true;
  window.__ready = true;

  // 11. Main Animation Loop
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = clamp((now - lastWallTime) / 1000, 0.001, 0.08);
    lastWallTime = now;

    if (isPlaying) {
      currentTime = (currentTime + dt) % DURATION;
      renderAtTime(currentTime, dt);
    } else if (isFreeOrbit) {
      // Keep rendering smoothly while user orbits a paused frame
      renderAtTime(currentTime, dt);
    }
  }
  requestAnimationFrame(animate);
}

// Auto-boot when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initApp());
} else {
  initApp();
}
