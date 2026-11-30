import * as THREE from 'three';

/**
 * Deterministic 32-bit PRNG (Mulberry32). Never use Math.random().
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Converts a BufferGeometry to non-indexed and stamps per-triangle attributes
 * (aTriCenter, aTriDir, aTriRand) so the GPU vertex shader can explode every
 * wireframe triangle outward during the Titan shatter sequence.
 */
export function prepareShatterGeometry(geometry, rng, origin = null) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = geo.attributes.position;
  const count = pos.count;
  const triCenters = new Float32Array(count * 3);
  const triDirs = new Float32Array(count * 3);
  const triRands = new Float32Array(count * 3);

  const ox = origin ? origin.x : 0;
  const oy = origin ? origin.y : 0;
  const oz = origin ? origin.z : 0;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const center = new THREE.Vector3();
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i += 3) {
    vA.fromBufferAttribute(pos, i);
    vB.fromBufferAttribute(pos, i + 1);
    vC.fromBufferAttribute(pos, i + 2);

    center.copy(vA).add(vB).add(vC).multiplyScalar(1 / 3);

    dir.set(center.x - ox, center.y - oy, center.z - oz);
    if (dir.lengthSq() < 1e-5) {
      dir.set(rng() - 0.5, rng() - 0.2, rng() - 0.5);
    }
    dir.normalize();
    // Seeded scatter + slight upward lift for dramatic 3D shatter bloom
    dir.x += (rng() - 0.5) * 0.95;
    dir.y += (rng() - 0.32) * 0.85;
    dir.z += (rng() - 0.5) * 0.95;
    dir.normalize();

    const r0 = rng(); // stagger delay
    const r1 = 0.6 + rng() * 1.4; // speed multiplier
    const r2 = rng(); // spin & flicker seed

    for (let k = 0; k < 3; k++) {
      const idx = (i + k) * 3;
      triCenters[idx] = center.x;
      triCenters[idx + 1] = center.y;
      triCenters[idx + 2] = center.z;

      triDirs[idx] = dir.x;
      triDirs[idx + 1] = dir.y;
      triDirs[idx + 2] = dir.z;

      triRands[idx] = r0;
      triRands[idx + 1] = r1;
      triRands[idx + 2] = r2;
    }
  }

  geo.setAttribute('aTriCenter', new THREE.BufferAttribute(triCenters, 3));
  geo.setAttribute('aTriDir', new THREE.BufferAttribute(triDirs, 3));
  geo.setAttribute('aTriRand', new THREE.BufferAttribute(triRands, 3));
  return geo;
}

/**
 * Custom GLSL Quad-Grid Neon Wireframe Shader.
 * Renders crisp manga-style UV quad-topology neon lines with dark-core depth
 * occlusion (so overlapping 3D silhouettes read cleanly without tangled soup),
 * fresnel rim boost, full Three.js morph target support, Act II aging/thinning/
 * fracture/glitch, Act III impact crack webs, upward ember dissolve, and optional
 * GPU triangle-shatter detonation.
 */
export function createQuadWireframeMaterial(options = {}) {
  const {
    colorA = 0x00f5ff,
    colorB = 0x00a8ff,
    agingColor = 0xe0e8ff,
    crackColor = 0xd8ffff,
    gridFreq = [12, 12],
    lineWidth = 0.088,
    intensity = 1.05,
    fresnelBoost = 0.48,
    coreOpacity = 0.012,
    darkCore = true,
    additive = false,
    doubleSided = false,
    useShatter = false,
    dissolveMinY = -0.2,
    dissolveMaxY = 3.5,
    shatterScale = 18.0,
    solidFill = 0.0,
  } = options;

  const uniforms = {
    uTime: { value: 0 },
    uAging: { value: 0 },
    uGlitch: { value: 0 },
    uDissolve: { value: 0 },
    uImpactFlash: { value: 0 },
    uShatter: { value: 0 },
    uColorA: { value: new THREE.Color(colorA) },
    uColorB: { value: new THREE.Color(colorB) },
    uAgingColor: { value: new THREE.Color(agingColor) },
    uCrackColor: { value: new THREE.Color(crackColor) },
    uGridFreq: { value: new THREE.Vector2(gridFreq[0], gridFreq[1]) },
    uLineWidth: { value: lineWidth },
    uIntensity: { value: intensity },
    uFresnelBoost: { value: fresnelBoost },
    uCoreTint: { value: coreOpacity },
    uDissolveMinY: { value: dissolveMinY },
    uDissolveMaxY: { value: dissolveMaxY },
    uShatterScale: { value: shatterScale },
    uSolidFill: { value: solidFill },
  };

  const defines = {};
  if (useShatter) defines.USE_SHATTER = 1;
  if (darkCore) defines.USE_DARK_CORE = 1;

  const vertexShader = /* glsl */ `
    #include <morphtarget_pars_vertex>

    uniform float uTime;
    uniform float uAging;
    uniform float uGlitch;
    uniform float uShatter;
    uniform float uImpactFlash;
    uniform float uShatterScale;

    #ifdef USE_SHATTER
      attribute vec3 aTriCenter;
      attribute vec3 aTriDir;
      attribute vec3 aTriRand;
      varying float vShatterHeat;
      varying float vShatterAlpha;
    #endif

    varying vec2 vUv;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying float vGlitchPulse;

    float _hash11(float p) {
      p = fract(p * 0.1031);
      p *= p + 33.33;
      p *= p + p;
      return fract(p);
    }

    vec3 _rotAxis(vec3 v, vec3 axis, float angle) {
      float c = cos(angle);
      float s = sin(angle);
      return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
    }

    void main() {
      vUv = uv;
      vec3 transformed = vec3(position);
      vec3 objectNormal = vec3(normal);

      #include <morphtarget_vertex>

      vLocalPos = transformed;

      // High-frequency erratic glitch jitter in Act II (deterministic from uTime)
      float gAmt = clamp(uGlitch, 0.0, 1.5);
      float slice = floor(transformed.y * 14.0 + floor(uTime * 28.0) * 1.7);
      float h1 = _hash11(slice + floor(uTime * 22.0) * 13.17);
      float h2 = _hash11(transformed.x * 19.3 + floor(uTime * 37.0) * 7.31);
      float burst = step(0.68, _hash11(floor(uTime * 18.0) + slice * 0.37));
      float jitterX = (h1 - 0.5) * 0.24 * gAmt * (0.35 + burst * 1.45);
      float jitterZ = (h2 - 0.5) * 0.14 * gAmt * (0.35 + burst);
      float jitterY = (sin(uTime * 61.0 + transformed.y * 23.0) * 0.03) * gAmt;
      transformed += vec3(jitterX, jitterY, jitterZ);
      vGlitchPulse = burst * gAmt;

      // Subtle impact tremor
      if (uImpactFlash > 0.001) {
        float impVib = sin(uTime * 95.0 + transformed.y * 11.0) * 0.045 * uImpactFlash;
        transformed += objectNormal * impVib;
      }

      #ifdef USE_SHATTER
        vShatterHeat = 0.0;
        vShatterAlpha = 1.0;
        if (uShatter > 0.0001) {
          float delay = aTriRand.x * 0.26;
          float st = clamp((uShatter - delay) / max(0.001, 1.0 - delay), 0.0, 1.0);
          float easeOut = 1.0 - pow(1.0 - st, 2.4);

          vec3 rel = transformed - aTriCenter;
          vec3 spinAxis = normalize(vec3(
            sin(aTriRand.z * 37.1 + aTriDir.y * 5.0),
            cos(aTriRand.z * 53.7 + aTriDir.z * 5.0),
            sin(aTriRand.z * 19.3 + aTriDir.x * 5.0)
          ));
          float spinAngle = st * (4.5 + aTriRand.y * 7.5);
          rel = _rotAxis(rel, spinAxis, spinAngle);
          objectNormal = _rotAxis(objectNormal, spinAxis, spinAngle);

          // Shrink triangles slightly as explosion expands
          float triScale = mix(1.0, 0.18, smoothstep(0.18, 1.0, st));
          rel *= triScale;

          // Blast outward + curl turbulence + gentle gravity arc
          vec3 curl = vec3(
            sin(st * 8.0 + aTriRand.z * 12.0),
            cos(st * 6.5 + aTriRand.x * 15.0),
            sin(st * 7.2 + aTriRand.y * 9.0)
          ) * st * 2.2;

          vec3 blast = aTriDir * (easeOut * uShatterScale * aTriRand.y)
                     + curl
                     + vec3(0.0, -3.4 * st * st, 0.0);

          transformed = aTriCenter + rel + blast;
          vShatterHeat = exp(-st * 4.2) * step(0.001, st);
          vShatterAlpha = 1.0 - smoothstep(0.55, 1.0, st);
        }
      #endif

      vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
      vWorldPos = worldPosition.xyz;

      vec4 mvPosition = viewMatrix * worldPosition;
      vViewPos = -mvPosition.xyz;
      vNormalView = normalize(normalMatrix * objectNormal);

      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform float uAging;
    uniform float uGlitch;
    uniform float uDissolve;
    uniform float uImpactFlash;
    uniform float uShatter;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    uniform vec3 uAgingColor;
    uniform vec3 uCrackColor;
    uniform vec2 uGridFreq;
    uniform float uLineWidth;
    uniform float uIntensity;
    uniform float uFresnelBoost;
    uniform float uCoreTint;
    uniform float uDissolveMinY;
    uniform float uDissolveMaxY;
    uniform float uSolidFill;

    #ifdef USE_SHATTER
      varying float vShatterHeat;
      varying float vShatterAlpha;
    #endif

    varying vec2 vUv;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying float vGlitchPulse;

    float _hash21(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    float _noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = _hash21(i);
      float b = _hash21(i + vec2(1.0, 0.0));
      float c = _hash21(i + vec2(0.0, 1.0));
      float d = _hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    // Ridged cellular crack pattern for Act III impact spiderweb fractures
    float _crackWeb(vec3 p) {
      vec2 p1 = p.xy * 1.45 + vec2(p.z * 0.65, -p.z * 0.45);
      vec2 p2 = p.zy * 1.85 + vec2(p.x * 0.5, p.x * 0.7);
      float n1 = abs(_noise2(p1 * 2.1) - 0.5) * 2.0;
      float n2 = abs(_noise2(p2 * 2.7 + 4.3) - 0.5) * 2.0;
      float ridge1 = 1.0 - smoothstep(0.0, 0.11, n1);
      float ridge2 = 1.0 - smoothstep(0.0, 0.09, n2);
      return max(ridge1, ridge2 * 0.85);
    }

    void main() {
      #ifdef USE_SHATTER
        if (vShatterAlpha < 0.02) discard;
      #endif

      // Bottom-to-top peaceful ember dissolve in Act III (15.0 - 18.0s)
      float dissolveRim = 0.0;
      if (uDissolve > 0.001) {
        float hNorm = clamp((vWorldPos.y - uDissolveMinY) / max(0.001, uDissolveMaxY - uDissolveMinY), 0.0, 1.0);
        float dNoise = _noise2(vUv * 9.0 + vec2(vWorldPos.x * 1.8, vWorldPos.z * 1.8)) * 0.22;
        float cut = uDissolve * 1.24 - 0.08;
        float delta = (hNorm + dNoise) - cut;
        if (delta < 0.0) discard;
        dissolveRim = 1.0 - smoothstep(0.0, 0.14, delta);
      }

      // Compute antialiased UV quad-grid lines using fwidth
      vec2 gridCoord = vUv * uGridFreq;
      vec2 cellId = floor(gridCoord);
      vec2 cellUv = fract(gridCoord);
      vec2 distEdge = min(cellUv, 1.0 - cellUv);
      vec2 fw = max(fwidth(gridCoord), vec2(0.002));

      // Aging thins wireframe lines and drops out alternating / fractured cells
      float cellHash = _hash21(cellId);
      float age = clamp(uAging, 0.0, 1.0);
      float thinWidth = uLineWidth * mix(1.0, 0.52, age);

      // Primary quad grid lines
      vec2 lineAA = 1.0 - smoothstep(
        vec2(thinWidth) - fw * 0.85,
        vec2(thinWidth) + fw * 1.35,
        distEdge
      );
      float quadLine = max(lineAA.x, lineAA.y);

      // Fracture dropout in Act II: break apart alternating lines and open jagged gaps
      if (age > 0.02) {
        float fracNoise = _noise2(gridCoord * 0.65 + vec2(0.0, floor(uTime * 6.0) * 0.02));
        float holeMask = step(cellHash * 0.72 + fracNoise * 0.35, age * 0.52);
        // Keep some fractured edge rims glowing before discarding interior holes
        if (holeMask > 0.5 && quadLine < 0.35) {
          discard;
        }
        // Thin out every other interior grid line as age approaches 1
        float parity = mod(cellId.x + cellId.y, 2.0);
        float dropLine = mix(1.0, step(age * 0.85, cellHash + parity * 0.32), age);
        quadLine *= mix(0.22, 1.0, dropLine);
      }

      // Fresnel rim for iconic anime wireframe silhouette readability
      vec3 N = normalize(vNormalView);
      if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(vViewPos);
      float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
      float fresnel = pow(1.0 - ndotv, 2.35);

      // Base color gradient shifting smoothly to brittle silver-white in Act II
      vec3 baseColor = mix(uColorA, uColorB, clamp(vUv.y * 0.75 + fresnel * 0.35, 0.0, 1.0));
      baseColor = mix(baseColor, uAgingColor, smoothstep(0.05, 0.95, age));

      // Glitch chromatic scanline highlight
      if (vGlitchPulse > 0.05) {
        baseColor = mix(baseColor, vec3(1.0, 0.96, 1.0), clamp(vGlitchPulse * 0.55, 0.0, 0.8));
      }

      // Impact spiderweb fracture seams
      float cracks = 0.0;
      if (uImpactFlash > 0.001) {
        cracks = _crackWeb(vLocalPos) * uImpactFlash;
      }

      // Combine wireframe line, silhouette fresnel, solid emissive fill (e.g. eyes), cracks, dissolve rim
      float wireMask = clamp(quadLine + fresnel * uFresnelBoost * 0.52, 0.0, 1.12);
      vec3 emissive = baseColor * (wireMask * uIntensity + uCoreTint * (0.15 + fresnel * 0.65) + uSolidFill * uIntensity);

      // Subtle crisp highlight on strongest wire intersections (preserves rich neon saturation)
      float hotCenter = smoothstep(0.82, 1.0, quadLine) * (0.28 + 0.25 * (1.0 - age));
      emissive += vec3(0.92, 0.98, 1.0) * hotCenter * 0.08 * uIntensity;

      // Apply impact spiderweb fracture seams (no flat white body flood!)
      emissive += uCrackColor * cracks * 1.35;
      emissive += uCrackColor * uImpactFlash * fresnel * 0.42;

      // Apply shatter heat highlight while preserving saturated crimson/magenta/amber hue
      #ifdef USE_SHATTER
        emissive = mix(emissive, vec3(1.15, 0.72, 0.58), vShatterHeat * 0.35);
        emissive *= vShatterAlpha;
      #endif

      // Apply upward dissolve ember glow rim
      if (dissolveRim > 0.001) {
        vec3 emberEdge = mix(vec3(0.10, 0.95, 1.0), vec3(0.92, 0.97, 1.0), dissolveRim);
        emissive += emberEdge * dissolveRim * 1.35;
      }

      #ifdef USE_DARK_CORE
        gl_FragColor = vec4(emissive, 1.0);
      #else
        float alpha = clamp(wireMask + uSolidFill + cracks + dissolveRim, 0.0, 1.0);
        #ifdef USE_SHATTER
          alpha *= vShatterAlpha;
        #endif
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(emissive, alpha);
      #endif
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    defines,
    vertexShader,
    fragmentShader,
    transparent: !darkCore || additive,
    depthWrite: darkCore && !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: doubleSided || useShatter ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/**
 * Custom GLSL Memory Shard Triangles Shader (Act I trailing peel & vortex swirl ->
 * Act II heightened fracture wake -> Act III violent reverse-gravity implosion
 * streaming straight into the hero's fist!).
 */
export function createMemoryShardMaterial() {
  const uniforms = {
    uSimTime: { value: 0 },
    uShedAmount: { value: 0 },
    uAgingAmount: { value: 0 },
    uImplosionAmount: { value: 0 },
    uImpactFlash: { value: 0 },
    uEmberAmount: { value: 0 },
    uHeroPos: { value: new THREE.Vector3(0, 0, 32) },
    uFistPos: { value: new THREE.Vector3(0, 1.6, 30) },
    uColorAmber: { value: new THREE.Color(0xff9900) },
    uColorMagenta: { value: new THREE.Color(0xff00aa) },
    uColorCyan: { value: new THREE.Color(0x00f5ff) },
  };

  const vertexShader = /* glsl */ `
    attribute vec3 aOriginOffset;
    attribute vec4 aSeed;     // x: phase offset, y: speed, z: spiral radius, w: size
    attribute vec3 aCorner;   // local triangle vertex coords
    attribute float aColorMix;

    uniform float uSimTime;
    uniform float uShedAmount;
    uniform float uAgingAmount;
    uniform float uImplosionAmount;
    uniform float uImpactFlash;
    uniform float uEmberAmount;
    uniform vec3 uHeroPos;
    uniform vec3 uFistPos;

    varying vec3 vBary;
    varying float vColorMix;
    varying float vAlpha;
    varying float vImplodeGlow;

    vec3 _rotY(vec3 v, float a) {
      float c = cos(a), s = sin(a);
      return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
    }

    vec3 _rotX(vec3 v, float a) {
      float c = cos(a), s = sin(a);
      return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
    }

    void main() {
      // Encode barycentric coords from corner index using aCorner length/angle
      // Passed cleanly via aCorner; approximate triangle edge distance via vBary
      vBary = vec3(
        step(0.0, aCorner.y),
        step(0.0, aCorner.x) * step(aCorner.y, 0.0),
        step(aCorner.x, 0.0) * step(aCorner.y, 0.0)
      );
      vColorMix = aColorMix;

      float shed = clamp(uShedAmount, 0.0, 1.0);
      float implode = clamp(uImplosionAmount, 0.0, 1.0);

      // Hide gracefully once peaceful ember phase arrives
      float postFade = 1.0 - smoothstep(0.0, 0.45, uEmberAmount);

      // Continuous cyclic peel behind the sprinting hero (hero moves toward -Z, so wake trails +Z)
      float speed = 0.28 + aSeed.y * 0.42;
      float phase = fract(uSimTime * speed + aSeed.x);

      // Trailing helical vortex position in world space
      float trailDist = phase * (10.0 + aSeed.z * 14.0) * (0.7 + 0.55 * uAgingAmount);
      float helixAngle = phase * (6.5 + aSeed.y * 6.0) + aSeed.x * 6.2831853 + uSimTime * (1.8 + aSeed.y);
      float swirlRadius = (0.28 + pow(phase, 0.8) * (1.45 + aSeed.z * 2.8)) * (0.85 + 0.35 * uAgingAmount);

      vec3 spawnPos = uHeroPos + aOriginOffset;
      vec3 vortexPos = spawnPos + vec3(
        cos(helixAngle) * swirlRadius,
        sin(helixAngle * 0.85) * swirlRadius * 0.58 + phase * (1.4 + aSeed.z * 1.2),
        trailDist
      );
      // Keep above floor y = 0.08
      vortexPos.y = max(0.08, vortexPos.y);

      // Act III Reverse-Gravity Implosion: ALL scattered shards whip violently into uFistPos!
      // Stagger convergence slightly per shard so streaks stream continuously into the fist
      float stagger = aSeed.x * 0.32;
      float impLocal = clamp((implode * 1.32 - stagger) / max(0.001, 1.0 - stagger * 0.35), 0.0, 1.0);
      float impCurve = pow(impLocal, 1.75);

      vec3 toFist = uFistPos - vortexPos;
      float distFist = max(0.05, length(toFist));
      vec3 dirFist = toFist / distFist;

      // Spiraling gravitational whip arc perpendicular to dirFist
      vec3 upRef = abs(dirFist.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      vec3 perpA = normalize(cross(dirFist, upRef));
      vec3 perpB = normalize(cross(dirFist, perpA));
      float whipAngle = aSeed.x * 6.28318 + impLocal * 9.5;
      float whipRadius = sin(impLocal * 3.1415926) * (0.55 + aSeed.z * 1.35) * (1.0 - impCurve * 0.75);

      vec3 worldCenter = mix(vortexPos, uFistPos, impCurve)
                       + (perpA * cos(whipAngle) + perpB * sin(whipAngle)) * whipRadius * step(0.001, implode);

      // On impact flash, burst remaining singularity shards sharply outward
      if (uImpactFlash > 0.05 && implode > 0.85) {
        vec3 burstDir = normalize(vec3(
          cos(aSeed.x * 41.0) * sin(aSeed.y * 19.0),
          sin(aSeed.z * 31.0),
          cos(aSeed.w * 29.0)
        ));
        worldCenter += burstDir * uImpactFlash * (1.6 + aSeed.z * 2.8);
      }

      // Shard orientation & size (crisp ~50% smaller individual manga triangles)
      float baseScale = aSeed.w * (0.055 + 0.068 * (1.0 - phase * 0.45));
      // During implosion, stretch shards cleanly along dirFist into crisp luminous streaks
      vec3 localV = aCorner * baseScale;
      float tumble = uSimTime * (3.0 + aSeed.y * 5.0) + aSeed.x * 12.0;
      localV = _rotY(_rotX(localV, tumble), tumble * 0.73);

      if (implode > 0.01) {
        float stretch = 1.0 + sin(impLocal * 3.1415926) * 2.85 * implode;
        vec3 along = dirFist * dot(localV, dirFist);
        vec3 across = localV - along;
        localV = along * stretch + across * mix(1.0, 0.34, implode);
      }

      // Visibility & life envelope (shrink near fist core to prevent additive whitewash)
      float shedEnv = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.76, 1.0, phase));
      float implodeVis = mix(shedEnv * shed, 1.0 - smoothstep(0.78, 0.98, impLocal), smoothstep(0.0, 0.25, implode));

      vAlpha = implodeVis * postFade;
      vImplodeGlow = smoothstep(0.18, 0.92, impLocal) * implode;

      if (vAlpha < 0.01) {
        localV = vec3(0.0);
      }

      vec4 mvPosition = viewMatrix * vec4(worldCenter + localV, 1.0);
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform vec3 uColorAmber;
    uniform vec3 uColorMagenta;
    uniform vec3 uColorCyan;
    uniform float uAgingAmount;
    uniform float uImpactFlash;

    varying vec3 vBary;
    varying float vColorMix;
    varying float vAlpha;
    varying float vImplodeGlow;

    void main() {
      if (vAlpha < 0.015) discard;

      // Hollow crisp wireframe triangle outline with near-zero interior fill
      float minEdge = min(min(vBary.x, vBary.y), vBary.z);
      float edgeGlow = 1.0 - smoothstep(0.0, 0.16, minEdge);
      float fill = 0.05;
      float shape = clamp(fill + edgeGlow * 0.95, 0.0, 1.0);
      if (shape < 0.04) discard;

      vec3 col = mix(uColorAmber, uColorMagenta, vColorMix);
      // Slight silver-white memory fragment accent in late Act II
      col = mix(col, vec3(0.86, 0.92, 1.0), uAgingAmount * 0.20 * step(0.74, vColorMix));
      // Saturated cyan-magenta charge during reverse-gravity implosion (no whitewash)
      col = mix(col, mix(uColorCyan, vec3(0.88, 0.96, 1.0), vImplodeGlow * 0.28), vImplodeGlow * 0.68);
      col += vec3(0.45, 0.42, 0.40) * uImpactFlash * 0.45;

      float lum = (0.48 + edgeGlow * 0.26) * (0.95 + vImplodeGlow * 0.35);
      float outAlpha = vAlpha * (0.34 + edgeGlow * 0.26);
      gl_FragColor = vec4(col * lum * shape, outAlpha);
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Titan GPU Shatter Particle Cloud Shader (4,800+ glowing crimson,
 * magenta, and amber wireframe triangle shards & hot sparks exploding in 3D).
 */
export function createTitanShatterMaterial() {
  const uniforms = {
    uShatter: { value: 0 },
    uSimTime: { value: 0 },
    uImpactFlash: { value: 0 },
    uColorCrimson: { value: new THREE.Color(0xff2a2a) },
    uColorMagenta: { value: new THREE.Color(0xff00aa) },
    uColorAmber: { value: new THREE.Color(0xffaa00) },
  };

  const vertexShader = /* glsl */ `
    attribute vec3 aSpawnPos;
    attribute vec3 aBlastDir;
    attribute vec4 aSeed;    // x: delay, y: speed, z: colorPick, w: size
    attribute vec3 aCorner;

    uniform float uShatter;
    uniform float uSimTime;
    uniform float uImpactFlash;

    varying vec3 vBary;
    varying float vColorPick;
    varying float vHeat;
    varying float vAlpha;

    vec3 _rotAxis(vec3 v, vec3 axis, float a) {
      float c = cos(a);
      float s = sin(a);
      return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
    }

    void main() {
      vBary = vec3(
        step(0.0, aCorner.y),
        step(0.0, aCorner.x) * step(aCorner.y, 0.0),
        step(aCorner.x, 0.0) * step(aCorner.y, 0.0)
      );
      vColorPick = aSeed.z;

      float activeShatter = uShatter;
      if (activeShatter <= 0.001) {
        vAlpha = 0.0;
        vHeat = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      float delay = aSeed.x * 0.24;
      float st = clamp((activeShatter - delay) / max(0.001, 1.0 - delay), 0.0, 1.0);
      float ease = 1.0 - pow(1.0 - st, 2.15);

      // Tightened blast radius & suspended gravity so shards fill the mid-upper sky at t=16.5s
      float speed = (6.5 + aSeed.y * 14.5);
      vec3 curl = vec3(
        sin(st * 7.2 + aSeed.x * 23.0 + aSpawnPos.y * 0.4),
        cos(st * 5.8 + aSeed.y * 17.0 + aSpawnPos.x * 0.4),
        sin(st * 7.8 + aSeed.z * 31.0 + aSpawnPos.z * 0.4)
      ) * (st * 2.4);

      vec3 pos = aSpawnPos + aBlastDir * (ease * speed) + curl;
      pos.y -= 2.2 * st * st;

      // Floor bounce/skid near y = 0.08
      if (pos.y < 0.08) {
        pos.y = 0.08 + abs(pos.y - 0.08) * 0.28;
      }

      // Spin triangle shard rapidly
      vec3 axis = normalize(vec3(
        sin(aSeed.x * 41.0 + 0.5),
        cos(aSeed.y * 29.0 + 0.3),
        sin(aSeed.z * 53.0 + 0.7)
      ));
      float angle = st * (8.0 + aSeed.y * 14.0) + uSimTime * 2.5;
      float sz = aSeed.w * mix(1.12, 0.36, smoothstep(0.35, 1.0, st));
      vec3 localV = _rotAxis(aCorner * sz, axis, angle);

      // Elongate fast outer sparks slightly along blast direction
      if (aSeed.z > 0.72) {
        vec3 along = aBlastDir * dot(localV, aBlastDir);
        localV = along * (1.0 + (1.0 - st) * 3.2) + (localV - along) * 0.55;
      }

      // Attenuate luminance while shards are tightly packed (prevents center white glare at t=13.85s)
      float spreadAtten = mix(0.28, 0.90, smoothstep(0.05, 0.26, st));
      vHeat = exp(-st * 4.5) * (0.45 + 0.35 * uImpactFlash) * spreadAtten;
      vAlpha = smoothstep(0.05, 0.23, st) * (1.0 - smoothstep(0.84, 1.0, st)) * spreadAtten;

      vec4 mvPosition = modelViewMatrix * vec4(pos + localV, 1.0);
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform vec3 uColorCrimson;
    uniform vec3 uColorMagenta;
    uniform vec3 uColorAmber;

    varying vec3 vBary;
    varying float vColorPick;
    varying float vHeat;
    varying float vAlpha;

    void main() {
      if (vAlpha < 0.015) discard;

      // Hollow crisp crimson/magenta/amber triangle outline
      float minEdge = min(min(vBary.x, vBary.y), vBary.z);
      float edge = 1.0 - smoothstep(0.0, 0.16, minEdge);
      float shape = clamp(0.05 + edge * 0.95, 0.0, 1.0);

      vec3 col = uColorCrimson;
      if (vColorPick > 0.68) {
        col = uColorAmber;
      } else if (vColorPick > 0.36) {
        col = uColorMagenta;
      }

      // Cap white heat mix at 0.34 so crimson/magenta/amber shards stay richly saturated
      col = mix(col, vec3(1.0, 0.86, 0.82), clamp(vHeat * 0.34, 0.0, 0.35));

      float lum = (0.55 + edge * 0.30) * (0.95 + vHeat * 0.32);
      gl_FragColor = vec4(col * lum * shape, vAlpha * (0.35 + edge * 0.45));
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Hero Peaceful Embers Shader (Act III 15.0 - 18.0s).
 * Uses camera-facing billboard quads so ember glow & sizing are 100% consistent
 * across all WebGL2 drivers (no gl_PointSize clamping issues).
 */
export function createHeroEmberMaterial() {
  const uniforms = {
    uEmberAmount: { value: 0 },
    uSimTime: { value: 0 },
    uHeroPos: { value: new THREE.Vector3(0, 0, -24.5) },
    uColorCyan: { value: new THREE.Color(0x00f5ff) },
    uColorSilver: { value: new THREE.Color(0xe6f0ff) },
    uColorWarm: { value: new THREE.Color(0xfff1d6) },
  };

  const vertexShader = /* glsl */ `
    attribute vec3 aBodyOffset;
    attribute vec4 aSeed;     // x: releaseY, y: riseSpeed, z: colorMix, w: size
    attribute vec2 aQuadUv;   // -1..+1 billboard quad corners

    uniform float uEmberAmount;
    uniform float uSimTime;
    uniform vec3 uHeroPos;

    varying vec2 vQuadUv;
    varying float vColorMix;
    varying float vAlpha;
    varying float vTwinkle;

    void main() {
      vQuadUv = aQuadUv;
      vColorMix = aSeed.z;

      if (uEmberAmount <= 0.001) {
        vAlpha = 0.0;
        vTwinkle = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      // Spread vertically earlier & wider so delicate sparks drift gracefully into the sky
      float releaseAt = aSeed.x * 0.46;
      float age = clamp((uEmberAmount - releaseAt) / max(0.001, 1.0 - releaseAt * 0.55), 0.0, 1.0);

      if (age <= 0.001) {
        vAlpha = 0.0;
        vTwinkle = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      float rise = 0.28 + pow(age, 0.92) * (5.6 + aSeed.y * 9.2);
      float swayAngle = uSimTime * (1.1 + aSeed.y * 1.3) + aSeed.x * 19.0 + aSeed.z * 9.0;
      float swayAmp = (0.42 + age * 2.45) * (0.65 + aSeed.w * 0.7);

      vec3 worldCenter = uHeroPos + aBodyOffset + vec3(
        cos(swayAngle) * swayAmp,
        rise,
        sin(swayAngle * 0.82) * swayAmp * 0.95
      );

      // Billboard in view space (clearly legible delicate rising sparks: 0.044..0.119)
      vec4 mvCenter = viewMatrix * vec4(worldCenter, 1.0);
      float twinkle = 0.65 + 0.35 * sin(uSimTime * (4.5 + aSeed.y * 6.0) + aSeed.x * 37.0);
      float sz = (0.044 + aSeed.w * 0.075) * (0.78 + 0.34 * twinkle) * (1.0 - age * 0.24);

      mvCenter.xy += aQuadUv * sz;

      vTwinkle = twinkle;
      vAlpha = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.76, 1.0, age));

      gl_Position = projectionMatrix * mvCenter;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform vec3 uColorCyan;
    uniform vec3 uColorSilver;
    uniform vec3 uColorWarm;

    varying vec2 vQuadUv;
    varying float vColorMix;
    varying float vAlpha;
    varying float vTwinkle;

    void main() {
      if (vAlpha < 0.01) discard;

      // Delicate sharp diamond-star ember without foggy additive halo
      float d = length(vQuadUv);
      float diamond = abs(vQuadUv.x) + abs(vQuadUv.y);
      float core = exp(-d * d * 11.5);
      float star = (1.0 - smoothstep(0.0, 0.66, diamond)) * 0.78;
      float glow = clamp(core + star, 0.0, 1.2);
      if (glow < 0.04) discard;

      vec3 col = mix(uColorCyan, uColorSilver, smoothstep(0.15, 0.68, vColorMix));
      col = mix(col, uColorWarm, smoothstep(0.68, 1.0, vColorMix));

      gl_FragColor = vec4(col * glow * (0.82 + vTwinkle * 0.28), vAlpha * clamp(glow * 0.88, 0.0, 0.92));
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Volumetric Energy Core Shader (Revenge Fist Singularity / Impact Flare).
 */
export function createEnergyCoreMaterial(options = {}) {
  const {
    colorInner = 0xffffff,
    colorOuter = 0x00f5ff,
    colorAccent = 0xff00aa,
  } = options;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uColorInner: { value: new THREE.Color(colorInner) },
      uColorOuter: { value: new THREE.Color(colorOuter) },
      uColorAccent: { value: new THREE.Color(colorAccent) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uCharge;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        float pulse = 1.0 + sin(uTime * 26.0 + position.y * 9.0) * 0.09 * uCharge;
        vec3 pos = position * pulse;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uCharge;
      uniform vec3 uColorInner;
      uniform vec3 uColorOuter;
      uniform vec3 uColorAccent;

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        if (uCharge < 0.01) discard;
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 1.6);
        float core = pow(ndotv, 2.2);

        float bands = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 18.0 + sin(vUv.x * 16.0));
        vec3 col = mix(uColorOuter, uColorAccent, rim * 0.68 + bands * 0.25);
        col = mix(col, uColorInner, core * 0.38);

        // Mostly crisp glowing rim, minimal solid center to avoid whiteout in close-ups
        float alpha = clamp((core * 0.26 + rim * 0.78) * uCharge, 0.0, 0.85);
        gl_FragColor = vec4(col * (0.72 + uCharge * 0.78), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Expanding Shockwave Ring Shader for Act III Impact & Titan Shatter.
 */
export function createShockwaveRingMaterial(options = {}) {
  const { colorA = 0xff2a2a, colorB = 0x00f5ff } = options;

  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        if (uProgress <= 0.001 || uProgress >= 0.999) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);

        float radius = mix(0.08, 0.96, pow(uProgress, 0.68));
        float width = mix(0.085, 0.022, uProgress);
        float jagged = sin(ang * 18.0 + uTime * 14.0) * 0.02 + sin(ang * 31.0 - uTime * 9.0) * 0.012;
        float ring = 1.0 - smoothstep(0.0, width, abs(r - (radius + jagged)));
        float innerRing = 1.0 - smoothstep(0.0, width * 0.55, abs(r - (radius * 0.72 - jagged)));
        float spokes = smoothstep(0.72, 1.0, abs(sin(ang * 14.0 + uProgress * 4.0))) * ring * 0.45;

        float fade = (1.0 - smoothstep(0.5, 1.0, uProgress)) * smoothstep(0.0, 0.06, uProgress);
        float mask = clamp(ring + innerRing * 0.45 + spokes, 0.0, 1.15);
        if (mask * fade < 0.02) discard;

        vec3 col = mix(uColorB, uColorA, smoothstep(0.05, 0.6, uProgress));
        col += vec3(0.45) * smoothstep(0.85, 1.15, mask) * (1.0 - uProgress * 0.6);

        gl_FragColor = vec4(col * mask * 0.95 * fade, clamp(mask * fade * 0.85, 0.0, 0.9));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
