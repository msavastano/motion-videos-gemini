import * as THREE from 'three';

// Deterministic PRNG (Mulberry32) — never uses Math.random()
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Analytical sprint scroll distance over t in [0..18] so seeking to any t is 100% deterministic
// and wraps cleanly across integer grid multiples (grid size = 4.0) every 18s loop.
function computeFloorScroll(timeSec) {
  const loopDur = 18.0;
  const cycles = Math.floor(timeSec / loopDur);
  const t = ((timeSec % loopDur) + loopDur) % loopDur;

  // Piecewise speed profile:
  // Act I  (0..4s):  blistering sprint speed (~44 u/s)
  // Act II (4..11s): heavy dread surge (~20 u/s)
  // Act III (11..18s): impact shock deceleration then eerie drift (~8 u/s)
  // Total distance per 18s cycle: 4*44 + 7*20 + 7*8 = 176 + 140 + 56 = 372 (exact multiple of 4.0!)
  let dist = 0;
  if (t <= 4.0) {
    dist = t * 44.0;
  } else if (t <= 11.0) {
    dist = 176.0 + (t - 4.0) * 20.0;
  } else {
    dist = 316.0 + (t - 11.0) * 8.0;
  }
  return cycles * 372.0 + dist;
}

// ============================================================================
// 1. INFINITE PERSPECTIVE SPEED-LINE FLOOR (y = 0)
// ============================================================================
function createSpeedFloor() {
  const geo = new THREE.PlaneGeometry(380, 380, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uSpeedIntensity: { value: 1.0 },
    uImpactFlash: { value: 0.0 },
    uAgingAmount: { value: 0.0 },
    uImplosionAmount: { value: 0.0 },
    uShatterAmount: { value: 0.0 },
    uAct: { value: 1.0 },
    uActProgress: { value: 0.0 },
    uHeroPos: { value: new THREE.Vector3(0, 0, 20) },
    uTitanPos: { value: new THREE.Vector3(0, 0, -32) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uScroll;
      uniform float uSpeedIntensity;
      uniform float uImpactFlash;
      uniform float uAgingAmount;
      uniform float uImplosionAmount;
      uniform float uShatterAmount;
      uniform float uAct;
      uniform float uActProgress;
      uniform vec3 uHeroPos;
      uniform vec3 uTitanPos;

      varying vec3 vWorldPos;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float gridLine(float coord, float lineWidth) {
        float w = max(fwidth(coord), 0.0005);
        float d = abs(fract(coord - 0.5) - 0.5) / w;
        return 1.0 - smoothstep(lineWidth - 0.6, lineWidth + 0.6, d);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float distFromCenter = length(p - vec2(0.0, -20.0));

        // Distance fade so horizon merges cleanly into #000000
        float horizonFade = 1.0 - smoothstep(85.0, 178.0, distFromCenter);
        if (horizonFade <= 0.001) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }

        // Act III shockwave ripple distortion originating near Titan/impact point
        vec2 impactOrigin = vec2(0.0, -24.0);
        float dImpact = length(p - impactOrigin);
        float rippleWave = 0.0;
        float shockRing = 0.0;
        if (uShatterAmount > 0.001 || uImpactFlash > 0.001 || uAct > 2.5) {
          float ringRadius = 6.0 + uActProgress * 125.0;
          float ringDist = abs(dImpact - ringRadius);
          shockRing = exp(-ringDist * 0.22) * (0.65 + uImpactFlash * 1.8) * step(2.5, uAct);
          float secondRing = exp(-abs(dImpact - max(0.0, ringRadius - 22.0)) * 0.30) * 0.55 * step(2.5, uAct);
          shockRing += secondRing;
          rippleWave = sin(dImpact * 0.55 - uTime * 14.0) * exp(-dImpact * 0.025) * (uShatterAmount * 0.6 + uImpactFlash * 0.5);
        }

        // Perspective quad-grid coordinates (scrolling along +Z)
        vec2 gp = p;
        gp.y -= uScroll;
        gp.x += rippleWave * 0.45;

        // Primary 4-unit quad grid + fine 1-unit sub-grid near corridor
        float majorX = gridLine(gp.x / 4.0, 1.25);
        float majorZ = gridLine(gp.y / 4.0, 1.25);
        float majorGrid = max(majorX, majorZ);

        float subFade = 1.0 - smoothstep(28.0, 82.0, distFromCenter);
        float minorX = gridLine(gp.x / 1.3333, 0.72);
        float minorZ = gridLine(gp.y / 1.3333, 0.72);
        float minorGrid = max(minorX, minorZ) * 0.35 * subFade;

        // Crisp center sprint avenue guide rails (|x| = 4, 10, 18)
        float rail4 = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.0, 0.14), abs(abs(p.x) - 4.0));
        float rail10 = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.2, 0.16), abs(abs(p.x) - 10.0));
        float rail18 = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.2, 0.18), abs(abs(p.x) - 18.0));

        // High-speed streaming parallax speed-lines scrolling along +Z
        float laneId = floor(p.x * 1.25);
        float laneLocal = fract(p.x * 1.25) - 0.5;
        float laneRand = hash12(vec2(laneId, 13.7));
        float streakSpeed = mix(1.35, 2.6, laneRand);
        float zStream = (p.y - uScroll * streakSpeed) * 0.055 + laneRand * 20.0;
        float segId = floor(zStream);
        float segFrac = fract(zStream);
        float segActive = step(0.58 - uSpeedIntensity * 0.16, hash12(vec2(laneId, segId)));
        float segShape = smoothstep(0.0, 0.12, segFrac) * (1.0 - smoothstep(0.55, 0.95, segFrac));
        float lineCore = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 1.3, 0.055), abs(laneLocal));
        float speedLines = segActive * segShape * lineCore * (0.45 + 0.95 * uSpeedIntensity);

        // Secondary ultra-fast fine manga streaks
        float lane2Id = floor(p.x * 3.1 + 7.0);
        float lane2Local = fract(p.x * 3.1 + 7.0) - 0.5;
        float lane2Rand = hash12(vec2(lane2Id, 41.2));
        float zStream2 = (p.y - uScroll * (2.4 + lane2Rand * 1.8)) * 0.032 + lane2Rand * 37.0;
        float seg2Active = step(0.76 - uSpeedIntensity * 0.14, hash12(vec2(lane2Id, floor(zStream2))));
        float seg2Shape = smoothstep(0.0, 0.08, fract(zStream2)) * (1.0 - smoothstep(0.38, 0.85, fract(zStream2)));
        float fineCore = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.4, 0.06), abs(lane2Local));
        float fineStreaks = seg2Active * seg2Shape * fineCore * (0.35 + 0.85 * uSpeedIntensity);

        // Radial manga speed-lines converging toward Titan vanishing point (0, -60)
        vec2 toVanish = p - vec2(0.0, -58.0);
        float ang = atan(toVanish.x, toVanish.y);
        float rayBucket = floor(ang * 42.0);
        float rayFrac = abs(fract(ang * 42.0) - 0.5);
        float rayRand = hash12(vec2(rayBucket, 9.3));
        float radialPulse = smoothstep(0.42, 0.5, fract(length(toVanish) * 0.03 - uScroll * 0.025 + rayRand));
        float radialRays = (1.0 - smoothstep(0.0, 0.07, rayFrac)) * step(0.62, rayRand) * (0.35 + radialPulse * 0.65);
        radialRays *= smoothstep(6.0, 26.0, length(toVanish)) * (0.28 + 0.65 * uSpeedIntensity + uImplosionAmount * 0.85);

        // Palette zones across X matching the reference:
        // Center corridor: Cyan #00f5ff -> Left: Magenta #ff00aa / Crimson #ff2a2a -> Right: Neon Green #39ff14 / Amber #ff9900
        vec3 colCyan    = vec3(0.0, 0.96, 1.0);
        vec3 colMagenta = vec3(1.0, 0.0, 0.67);
        vec3 colCrimson = vec3(1.0, 0.165, 0.165);
        vec3 colGreen   = vec3(0.224, 1.0, 0.078);
        vec3 colAmber   = vec3(1.0, 0.6, 0.0);
        vec3 colWhite   = vec3(1.0, 1.0, 1.0);

        vec3 leftCol  = mix(colMagenta, colCrimson, smoothstep(-22.0, -62.0, p.x));
        vec3 rightCol = mix(colGreen, colAmber, smoothstep(26.0, 72.0, p.x));

        float leftBlend  = smoothstep(-6.0, -24.0, p.x);
        float rightBlend = smoothstep(6.0, 24.0, p.x);
        vec3 zoneColor = colCyan;
        zoneColor = mix(zoneColor, leftCol, leftBlend);
        zoneColor = mix(zoneColor, rightCol, rightBlend);

        // Dread/crimson aura around Titan zone during Act II & implosion
        float titanDist = length(p - uTitanPos.xz);
        float titanAura = exp(-titanDist * 0.055) * (0.35 + 0.75 * uAgingAmount + 0.9 * uImplosionAmount);
        zoneColor = mix(zoneColor, colCrimson, clamp(titanAura, 0.0, 0.85));

        // Hero cyan energy wake beneath heroPos
        float heroDist = length(p - uHeroPos.xz);
        float heroWake = exp(-heroDist * 0.16) * 0.9;

        // Combine line contributions with controlled HDR levels so floor stays pitch-black #000000 between lines
        vec3 color = vec3(0.0);
        color += zoneColor * (majorGrid * 0.50 + minorGrid * 0.16);
        color += mix(colCyan, colWhite, 0.22) * rail4 * 0.65;
        color += mix(zoneColor, colMagenta, 0.45) * rail10 * 0.52;
        color += mix(zoneColor, colGreen, 0.35) * rail18 * 0.42;
        color += mix(zoneColor, colWhite, 0.28) * speedLines * 0.55;
        color += mix(zoneColor, colAmber, 0.30) * fineStreaks * 0.35;
        color += mix(colCyan, colCrimson, uImplosionAmount) * radialRays * 0.25;

        // Hero wake + Titan dread pulse + Act III shockwave ring (line-masked only, zero flat floor flood)
        color += colCyan * heroWake * (majorGrid * 0.62);
        color += mix(colCrimson, colMagenta, 0.4) * titanAura * (majorGrid * 0.55);
        color += mix(colCyan, colWhite, 0.35) * shockRing * (0.38 + majorGrid * 0.68);

        // Global impact flash surge capped cleanly on grid/speed-lines only (no flat floor wash)
        float cappedFlash = min(uImpactFlash, 0.40);
        color += mix(colCyan, colWhite, 0.35) * cappedFlash * (majorGrid * 0.95 + speedLines * 0.65);

        color *= horizonFade;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthWrite: true,
    transparent: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0, -40);
  mesh.frustumCulled = false;

  return { mesh, uniforms };
}

// ============================================================================
// 2. PROCEDURAL CYBERPUNK WIREFRAME CITY (Hidden-Line Occluded Quad-Grid)
// ============================================================================
function appendBoxToCityArrays(
  positions,
  normals,
  uvs,
  colors,
  dims,
  seeds,
  indices,
  cx,
  cy,
  cz,
  w,
  h,
  d,
  color,
  seedVal
) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;

  // 6 faces: (+X, -X, +Y, -Y, +Z, -Z) with face-local dimensions (faceW, faceH) stored in dims
  const faces = [
    // +X
    {
      n: [1, 0, 0],
      fw: d,
      fh: h,
      v: [
        [cx + hw, cy - hh, cz + hd, 0, 0],
        [cx + hw, cy - hh, cz - hd, 1, 0],
        [cx + hw, cy + hh, cz - hd, 1, 1],
        [cx + hw, cy + hh, cz + hd, 0, 1],
      ],
    },
    // -X
    {
      n: [-1, 0, 0],
      fw: d,
      fh: h,
      v: [
        [cx - hw, cy - hh, cz - hd, 0, 0],
        [cx - hw, cy - hh, cz + hd, 1, 0],
        [cx - hw, cy + hh, cz + hd, 1, 1],
        [cx - hw, cy + hh, cz - hd, 0, 1],
      ],
    },
    // +Y (roof)
    {
      n: [0, 1, 0],
      fw: w,
      fh: d,
      v: [
        [cx - hw, cy + hh, cz + hd, 0, 0],
        [cx + hw, cy + hh, cz + hd, 1, 0],
        [cx + hw, cy + hh, cz - hd, 1, 1],
        [cx - hw, cy + hh, cz - hd, 0, 1],
      ],
    },
    // +Z (front)
    {
      n: [0, 0, 1],
      fw: w,
      fh: h,
      v: [
        [cx - hw, cy - hh, cz + hd, 0, 0],
        [cx + hw, cy - hh, cz + hd, 1, 0],
        [cx + hw, cy + hh, cz + hd, 1, 1],
        [cx - hw, cy + hh, cz + hd, 0, 1],
      ],
    },
    // -Z (back)
    {
      n: [0, 0, -1],
      fw: w,
      fh: h,
      v: [
        [cx + hw, cy - hh, cz - hd, 0, 0],
        [cx - hw, cy - hh, cz - hd, 1, 0],
        [cx - hw, cy + hh, cz - hd, 1, 1],
        [cx + hw, cy + hh, cz - hd, 0, 1],
      ],
    },
  ];

  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    const baseIndex = positions.length / 3;
    for (let i = 0; i < 4; i++) {
      const vt = face.v[i];
      positions.push(vt[0], vt[1], vt[2]);
      normals.push(face.n[0], face.n[1], face.n[2]);
      uvs.push(vt[3], vt[4]);
      colors.push(color.r, color.g, color.b);
      dims.push(face.fw, face.fh);
      seeds.push(seedVal);
    }
    indices.push(baseIndex, baseIndex + 1, baseIndex + 2, baseIndex, baseIndex + 2, baseIndex + 3);
  }
}

function pushLine(arrPos, arrCol, x1, y1, z1, x2, y2, z2, c1, c2) {
  const col2 = c2 || c1;
  arrPos.push(x1, y1, z1, x2, y2, z2);
  arrCol.push(c1.r, c1.g, c1.b, col2.r, col2.g, col2.b);
}

function createCyberpunkCity(rng) {
  const cityGroup = new THREE.Group();

  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const dims = [];
  const seeds = [];
  const indices = [];

  const spirePos = [];
  const spireCol = [];

  const cMagenta = new THREE.Color(0xff00aa);
  const cViolet = new THREE.Color(0xd900ff);
  const cCrimson = new THREE.Color(0xff2a2a);
  const cGreen = new THREE.Color(0x39ff14);
  const cEmerald = new THREE.Color(0x00ff9d);
  const cAmber = new THREE.Color(0xffaa00);
  const cCyan = new THREE.Color(0x00f5ff);

  function addSkyscraper(x, z, w, d, h, baseColor, accentColor, tierStyle) {
    const seedVal = rng();
    // Base tier
    appendBoxToCityArrays(
      positions,
      normals,
      uvs,
      colors,
      dims,
      seeds,
      indices,
      x,
      h * 0.5,
      z,
      w,
      h,
      d,
      baseColor,
      seedVal
    );

    let topY = h;
    let topW = w;
    let topD = d;

    // Optional Art-Deco / Cyberpunk stepped upper setback
    if (tierStyle >= 1) {
      const h2 = h * (0.22 + rng() * 0.22);
      const w2 = w * (0.62 + rng() * 0.16);
      const d2 = d * (0.62 + rng() * 0.16);
      appendBoxToCityArrays(
        positions,
        normals,
        uvs,
        colors,
        dims,
        seeds,
        indices,
        x,
        topY + h2 * 0.5,
        z,
        w2,
        h2,
        d2,
        accentColor,
        seedVal + 0.17
      );
      topY += h2;
      topW = w2;
      topD = d2;
    }

    if (tierStyle >= 2) {
      const h3 = 4.0 + rng() * 7.5;
      const w3 = topW * 0.52;
      const d3 = topD * 0.52;
      appendBoxToCityArrays(
        positions,
        normals,
        uvs,
        colors,
        dims,
        seeds,
        indices,
        x,
        topY + h3 * 0.5,
        z,
        w3,
        h3,
        d3,
        accentColor,
        seedVal + 0.33
      );
      topY += h3;
      topW = w3;
      topD = d3;
    }

    // Rooftop antenna spires & wireframe crown trusses
    if (tierStyle >= 1 || rng() > 0.45) {
      const spireH = tierStyle >= 2 ? 12.0 + rng() * 14.0 : 4.5 + rng() * 8.0;
      pushLine(spirePos, spireCol, x, topY, z, x, topY + spireH, z, accentColor, cCyan);

      // Tapered 4-leg pyramid crown on tall hero spires
      if (tierStyle >= 2) {
        const cw = topW * 0.38;
        const cd = topD * 0.38;
        const midY = topY + spireH * 0.48;
        const corners = [
          [x - cw, z - cd],
          [x + cw, z - cd],
          [x + cw, z + cd],
          [x - cw, z + cd],
        ];
        for (let c = 0; c < 4; c++) {
          const [cx1, cz1] = corners[c];
          const [cx2, cz2] = corners[(c + 1) % 4];
          pushLine(spirePos, spireCol, cx1, topY, cz1, x, midY, z, accentColor, accentColor);
          pushLine(
            spirePos,
            spireCol,
            cx1 * 0.5 + x * 0.5,
            topY + spireH * 0.24,
            cz1 * 0.5 + z * 0.5,
            cx2 * 0.5 + x * 0.5,
            topY + spireH * 0.24,
            cz2 * 0.5 + z * 0.5,
            accentColor,
            accentColor
          );
        }
      } else {
        // Dual rooftop comms rods
        const off = topW * 0.24;
        pushLine(
          spirePos,
          spireCol,
          x - off,
          topY,
          z,
          x - off,
          topY + spireH * 0.6,
          z,
          baseColor,
          accentColor
        );
      }
    }
  }

  // --- A. ICONIC HERO SKYLINE LANDMARKS (visible between & behind the twin bridges) ---
  // Iconic center-right tall green Art-Deco needle tower (just like reference center-right)
  addSkyscraper(17, -92, 10, 10, 48, cGreen, cEmerald, 2);
  // Iconic center-right tall magenta monolith beside the green bridge
  addSkyscraper(34, -84, 13, 12, 54, cMagenta, cViolet, 1);
  // Iconic center-left tall Tokyo-style cyber spire
  addSkyscraper(-16, -96, 9, 9, 44, cMagenta, cCyan, 2);
  // Towering far-right gold/green corner megatowers (matching reference top-right)
  addSkyscraper(68, -68, 15, 14, 58, cGreen, cAmber, 1);
  addSkyscraper(86, -56, 17, 16, 66, cAmber, cGreen, 1);
  // Towering left magenta skyscrapers behind left suspension bridge
  addSkyscraper(-44, -76, 14, 13, 46, cMagenta, cViolet, 1);
  addSkyscraper(-68, -70, 16, 15, 52, cMagenta, cCrimson, 1);
  addSkyscraper(-90, -60, 15, 16, 56, cMagenta, cCyan, 1);

  // --- B. FLANKING CORRIDOR TOWERS (x = ±26..±95, z = +40..-120) ---
  for (let side = -1; side <= 1; side += 2) {
    const isLeft = side < 0;
    for (let i = 0; i < 42; i++) {
      // Arrange in layered depth rows along the corridor
      const row = i % 3; // 0 = near avenue, 1 = mid, 2 = outer
      const xBase = 28 + row * 21 + rng() * 14;
      const x = side * xBase;
      const z = 38 - (i / 42) * 156 + (rng() - 0.5) * 9;

      // Avoid intersecting bridge tower footings around z = -50..-74
      if (z < -48 && z > -78 && Math.abs(x) < 38) continue;

      const w = 7.5 + rng() * 9.0;
      const d = 7.5 + rng() * 9.5;
      // Taller buildings further back and on outer tiers for dramatic canyon framing
      const depthBoost = THREE.MathUtils.clamp((-z + 20) / 110, 0, 1) * 20;
      const h = 16 + row * 9 + depthBoost + rng() * 24;

      let baseCol, accCol;
      if (isLeft) {
        const pick = rng();
        baseCol = pick < 0.72 ? cMagenta : pick < 0.9 ? cViolet : cCrimson;
        accCol = pick < 0.6 ? cMagenta : pick < 0.85 ? cCyan : cAmber;
      } else {
        const pick = rng();
        baseCol = pick < 0.7 ? cGreen : pick < 0.88 ? cEmerald : cAmber;
        accCol = pick < 0.55 ? cGreen : pick < 0.85 ? cAmber : cCyan;
      }

      const tierStyle = rng() > 0.78 ? 2 : rng() > 0.42 ? 1 : 0;
      addSkyscraper(x, z, w, d, h, baseCol, accCol, tierStyle);
    }
  }

  // --- C. DENSE HORIZON SKYLINE BEHIND TITAN (z = -58..-150, x = -130..+130) ---
  for (let i = 0; i < 68; i++) {
    const x = -128 + (i / 67) * 256 + (rng() - 0.5) * 7;
    const nearCenter = Math.abs(x) < 26;
    const z = nearCenter ? -84 - rng() * 62 : -62 - rng() * 86;

    const w = 6.5 + rng() * 11.0;
    const d = 6.5 + rng() * 11.0;
    const h = nearCenter ? 18 + rng() * 34 : 22 + rng() * 44;

    let baseCol, accCol;
    if (x < -8) {
      baseCol = rng() < 0.78 ? cMagenta : cViolet;
      accCol = rng() < 0.65 ? cMagenta : cCyan;
    } else if (x > 8) {
      const r = rng();
      baseCol = r < 0.68 ? cGreen : r < 0.88 ? cAmber : cMagenta;
      accCol = r < 0.6 ? cGreen : cAmber;
    } else {
      // Center horizon transition zone: crisp mix of cyan, magenta, green
      const r = rng();
      baseCol = r < 0.45 ? cMagenta : r < 0.82 ? cGreen : cCyan;
      accCol = cCyan;
    }

    const tierStyle = rng() > 0.8 ? 2 : rng() > 0.48 ? 1 : 0;
    addSkyscraper(x, z, w, d, h, baseCol, accCol, tierStyle);
  }

  // --- D. ELEVATED EXPRESSWAY VIADUCTS (low-mid horizon foreground ramps) ---
  // Left magenta viaduct + right green viaduct leading toward the bridges
  for (let side = -1; side <= 1; side += 2) {
    const vCol = side < 0 ? cMagenta : cGreen;
    const yDeck = 5.5;
    const segs = 14;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const x0 = side * (22 + t0 * 65);
      const z0 = -36 - t0 * 24 + Math.sin(t0 * Math.PI) * 5;
      const x1 = side * (22 + t1 * 65);
      const z1 = -36 - t1 * 24 + Math.sin(t1 * Math.PI) * 5;
      const wHalf = 1.6;
      // Parallel rails
      pushLine(spirePos, spireCol, x0, yDeck, z0 - wHalf, x1, yDeck, z1 - wHalf, vCol, vCol);
      pushLine(spirePos, spireCol, x0, yDeck, z0 + wHalf, x1, yDeck, z1 + wHalf, vCol, vCol);
      pushLine(
        spirePos,
        spireCol,
        x0,
        yDeck - 0.8,
        z0 - wHalf,
        x1,
        yDeck - 0.8,
        z1 - wHalf,
        vCol,
        vCol
      );
      pushLine(
        spirePos,
        spireCol,
        x0,
        yDeck - 0.8,
        z0 + wHalf,
        x1,
        yDeck - 0.8,
        z1 + wHalf,
        vCol,
        vCol
      );
      // Cross ties & diagonal truss
      pushLine(spirePos, spireCol, x0, yDeck, z0 - wHalf, x0, yDeck, z0 + wHalf, vCol, vCol);
      pushLine(spirePos, spireCol, x0, yDeck, z0 - wHalf, x1, yDeck - 0.8, z1 - wHalf, vCol, vCol);
      // Support piers every 3 segments
      if (s % 3 === 0) {
        pushLine(spirePos, spireCol, x0, 0, z0 - wHalf * 0.7, x0, yDeck - 0.8, z0 - wHalf * 0.7, vCol, vCol);
        pushLine(spirePos, spireCol, x0, 0, z0 + wHalf * 0.7, x0, yDeck - 0.8, z0 + wHalf * 0.7, vCol, vCol);
        pushLine(spirePos, spireCol, x0, yDeck * 0.5, z0 - wHalf * 0.7, x0, yDeck * 0.5, z0 + wHalf * 0.7, vCol, vCol);
      }
    }
  }

  // Build merged opaque hidden-line quad-grid skyscraper BufferGeometry
  const cityGeo = new THREE.BufferGeometry();
  cityGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cityGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  cityGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cityGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  cityGeo.setAttribute('aDim', new THREE.Float32BufferAttribute(dims, 2));
  cityGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  cityGeo.setIndex(indices);

  const cityUniforms = {
    uTime: { value: 0 },
    uImpactFlash: { value: 0 },
    uAgingAmount: { value: 0 },
    uShatterAmount: { value: 0 },
  };

  const cityMat = new THREE.ShaderMaterial({
    uniforms: cityUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec2 aDim;
      attribute float aSeed;

      varying vec2 vUv;
      varying vec2 vDim;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;

      void main() {
        vUv = uv;
        vDim = aDim;
        vColor = aColor;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vSeed = aSeed;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uImpactFlash;
      uniform float uAgingAmount;
      uniform float uShatterAmount;

      varying vec2 vUv;
      varying vec2 vDim;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        // Real-world scaled window grid coordinates on each building face
        float colSpacing = 1.9;
        float floorSpacing = 2.25;
        vec2 gridCoord = vec2(vUv.x * vDim.x / colSpacing, vUv.y * vDim.y / floorSpacing);

        vec2 fw = max(fwidth(gridCoord), vec2(0.001));
        vec2 cellDist = abs(fract(gridCoord - 0.5) - 0.5) / fw;
        float lineX = 1.0 - smoothstep(0.55, 1.45, cellDist.x);
        float lineY = 1.0 - smoothstep(0.55, 1.45, cellDist.y);
        float innerGrid = max(lineX, lineY);

        // Crisp glowing silhouette & corner border edges around every box face
        vec2 edgeFw = max(fwidth(vUv), vec2(0.0005));
        vec2 dEdge = min(vUv, 1.0 - vUv) / edgeFw;
        float borderLine = 1.0 - smoothstep(0.9, 2.2, min(dEdge.x, dEdge.y));

        // Roof faces get slightly calmer grid so vertical facades pop strongest
        float isRoof = step(0.5, vNormal.y);
        float gridStrength = mix(0.45, 0.24, isRoof);

        // Subtle sparse glowing cyber-window highlights & vertical data scan pulses
        vec2 cellId = floor(gridCoord);
        float winHash = hash12(cellId + vec2(vSeed * 71.0, vSeed * 19.0));
        float litWin = step(0.96, winHash) * (1.0 - isRoof) * 0.09;

        float scanWave = smoothstep(0.92, 1.0, sin(vWorldPos.y * 0.18 - uTime * 2.4 + vSeed * 18.0));
        float shatterPulse = smoothstep(0.75, 1.0, sin(vWorldPos.y * 0.45 + vWorldPos.x * 0.12 - uTime * 16.0)) * uShatterAmount;

        // Atmospheric distance attenuation (keep skyline crisp and vivid even at z = -140)
        float dist = length(vWorldPos.xz);
        float distFade = 1.0 - smoothstep(130.0, 220.0, dist);

        // Darken lower ground-skirt subtly for vertical depth gradient
        float heightGrad = mix(0.58, 0.96, clamp(vWorldPos.y / 48.0, 0.0, 1.0));

        // Slight voltage flicker during Act II aging/dread
        float flicker = 1.0 - uAgingAmount * 0.16 * step(0.82, sin(uTime * 19.0 + vSeed * 43.0));

        vec3 baseGlow = vColor * (innerGrid * gridStrength + borderLine * 0.78 + litWin);
        baseGlow += mix(vColor, vec3(1.0), 0.28) * (scanWave * innerGrid * 0.24 + shatterPulse * (borderLine + innerGrid) * 0.42);
        baseGlow += mix(vColor, vec3(1.0), 0.25) * min(uImpactFlash, 0.45) * (borderLine * 0.75 + innerGrid * 0.35);

        vec3 finalCol = baseGlow * heightGrad * distFade * flicker;
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
    depthWrite: true,
    transparent: false,
    polygonOffset: true,
    polygonOffsetFactor: 1.0,
    polygonOffsetUnits: 1.0,
  });

  const cityMesh = new THREE.Mesh(cityGeo, cityMat);
  cityMesh.frustumCulled = false;
  cityGroup.add(cityMesh);

  // Additive glowing spires, antennas & viaduct trusses
  const spireGeo = new THREE.BufferGeometry();
  spireGeo.setAttribute('position', new THREE.Float32BufferAttribute(spirePos, 3));
  spireGeo.setAttribute('color', new THREE.Float32BufferAttribute(spireCol, 3));

  const spireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const spireLines = new THREE.LineSegments(spireGeo, spireMat);
  spireLines.frustumCulled = false;
  cityGroup.add(spireLines);

  return { group: cityGroup, uniforms: cityUniforms, spireMat };
}

// ============================================================================
// 3. TWIN SUSPENSION BRIDGES (Left Magenta #ff00aa, Right Neon Green #39ff14)
// ============================================================================
function buildSuspensionBridge(startVec, endVec, primaryHex, accentHex, deckY, towerHeight) {
  const bridgeGroup = new THREE.Group();
  const cMain = new THREE.Color(primaryHex);
  const cAcc = new THREE.Color(accentHex);
  const cBright = new THREE.Color(primaryHex).lerp(new THREE.Color(0xffffff), 0.18);

  const linePos = [];
  const lineCol = [];
  const occluderMeshes = [];

  const dir = new THREE.Vector3().subVectors(endVec, startVec);
  const spanLen = dir.length();
  const dirNorm = dir.clone().normalize();
  const sideNorm = new THREE.Vector3(-dirNorm.z, 0, dirNorm.x).normalize();

  const deckHalfW = 2.6;
  const trussDepth = 1.9;
  const tTower1 = 0.29;
  const tTower2 = 0.71;

  function pointAlongSpan(u, yVal, lateralOffset) {
    const p = new THREE.Vector3().lerpVectors(startVec, endVec, u);
    p.y = yVal;
    p.addScaledVector(sideNorm, lateralOffset);
    return p;
  }

  function deckHeightAt(u) {
    // Graceful upward camber arch across center span
    return deckY + Math.sin(u * Math.PI) * 2.3;
  }

  function cableHeightAt(u) {
    const sagMain = towerHeight - (deckY + 4.4);
    if (u >= tTower1 && u <= tTower2) {
      const m = (u - (tTower1 + tTower2) * 0.5) / ((tTower2 - tTower1) * 0.5);
      return deckY + 4.4 + sagMain * m * m;
    } else if (u < tTower1) {
      const m = u / tTower1;
      const anchorY = deckY - 1.5;
      return anchorY + (towerHeight - anchorY) * (m * m * 0.72 + m * 0.28);
    } else {
      const m = (1.0 - u) / (1.0 - tTower2);
      const anchorY = deckY - 1.5;
      return anchorY + (towerHeight - anchorY) * (m * m * 0.72 + m * 0.28);
    }
  }

  // Opaque black occluder material so foreground bridge towers/deck cleanly hide background wires
  const occMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2.0,
  });

  // --- A. Road Deck Truss + Dark Occluder Slab ---
  const deckSegs = 44;
  for (let i = 0; i < deckSegs; i++) {
    const u0 = i / deckSegs;
    const u1 = (i + 1) / deckSegs;
    const y0 = deckHeightAt(u0);
    const y1 = deckHeightAt(u1);

    for (let s = -1; s <= 1; s += 2) {
      const lat = s * deckHalfW;
      const pTop0 = pointAlongSpan(u0, y0, lat);
      const pTop1 = pointAlongSpan(u1, y1, lat);
      const pBot0 = pointAlongSpan(u0, y0 - trussDepth, lat);
      const pBot1 = pointAlongSpan(u1, y1 - trussDepth, lat);

      // Top & bottom chords
      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pTop1.x, pTop1.y, pTop1.z, cBright, cBright);
      pushLine(linePos, lineCol, pBot0.x, pBot0.y, pBot0.z, pBot1.x, pBot1.y, pBot1.z, cMain, cMain);
      // Vertical post & Warren diagonal X-bracing
      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pBot0.x, pBot0.y, pBot0.z, cMain, cMain);
      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pBot1.x, pBot1.y, pBot1.z, cMain, cMain);
      pushLine(linePos, lineCol, pBot0.x, pBot0.y, pBot0.z, pTop1.x, pTop1.y, pTop1.z, cMain, cMain);
    }

    // Center road lane divider & deck cross-girders
    const pC0 = pointAlongSpan(u0, y0 + 0.05, 0);
    const pC1 = pointAlongSpan(u1, y1 + 0.05, 0);
    if (i % 2 === 0) {
      pushLine(linePos, lineCol, pC0.x, pC0.y, pC0.z, pC1.x, pC1.y, pC1.z, cAcc, cAcc);
    }
    const pL0 = pointAlongSpan(u0, y0, -deckHalfW);
    const pR0 = pointAlongSpan(u0, y0, deckHalfW);
    pushLine(linePos, lineCol, pL0.x, pL0.y, pL0.z, pR0.x, pR0.y, pR0.z, cMain, cMain);
  }

  // Dark occluder deck ribbon (approximated with 8 segments following camber)
  const occDeckSegs = 8;
  for (let i = 0; i < occDeckSegs; i++) {
    const u0 = i / occDeckSegs;
    const u1 = (i + 1) / occDeckSegs;
    const p0 = pointAlongSpan(u0, deckHeightAt(u0) - trussDepth * 0.5, 0);
    const p1 = pointAlongSpan(u1, deckHeightAt(u1) - trussDepth * 0.5, 0);
    const segLen = p0.distanceTo(p1);
    const segGeo = new THREE.BoxGeometry(deckHalfW * 1.9, trussDepth * 0.85, segLen);
    const segMesh = new THREE.Mesh(segGeo, occMat);
    segMesh.position.lerpVectors(p0, p1, 0.5);
    segMesh.lookAt(p1);
    occluderMeshes.push(segMesh);
  }

  // --- B. Twin Gothic/Steel Wireframe Towers ---
  const towerUs = [tTower1, tTower2];
  const legW = 1.65;
  const legD = 2.1;

  for (let ti = 0; ti < towerUs.length; ti++) {
    const tu = towerUs[ti];
    const towerCenter = pointAlongSpan(tu, 0, 0);
    const towerRotY = Math.atan2(dirNorm.x, dirNorm.z);

    // Local helper in tower coordinate frame
    const cosR = Math.cos(towerRotY);
    const sinR = Math.sin(towerRotY);
    const toWorld = (lx, ly, lz) => {
      // lx = lateral across bridge, lz = along bridge span
      return new THREE.Vector3(
        towerCenter.x + lx * cosR + lz * sinR,
        ly,
        towerCenter.z - lx * sinR + lz * cosR
      );
    };

    // Two tapered vertical pylon legs (left & right of road deck)
    for (let s = -1; s <= 1; s += 2) {
      const baseLat = s * (deckHalfW + 1.05);
      const topLat = s * (deckHalfW + 0.35);

      // Black occluder core for the pylon leg
      const legGeo = new THREE.BoxGeometry(legW * 0.9, towerHeight, legD * 0.9);
      const legMesh = new THREE.Mesh(legGeo, occMat);
      const legMid = toWorld((baseLat + topLat) * 0.5, towerHeight * 0.5, 0);
      legMesh.position.copy(legMid);
      legMesh.rotation.y = towerRotY;
      occluderMeshes.push(legMesh);

      const levels = 11;
      for (let lv = 0; lv < levels; lv++) {
        const f0 = lv / levels;
        const f1 = (lv + 1) / levels;
        const y0 = f0 * towerHeight;
        const y1 = f1 * towerHeight;
        const lat0 = THREE.MathUtils.lerp(baseLat, topLat, f0);
        const lat1 = THREE.MathUtils.lerp(baseLat, topLat, f1);
        const w0 = legW * (1.0 - f0 * 0.28) * 0.5;
        const w1 = legW * (1.0 - f1 * 0.28) * 0.5;
        const d0 = legD * (1.0 - f0 * 0.28) * 0.5;
        const d1 = legD * (1.0 - f1 * 0.28) * 0.5;

        const c0 = [
          toWorld(lat0 - w0, y0, -d0),
          toWorld(lat0 + w0, y0, -d0),
          toWorld(lat0 + w0, y0, d0),
          toWorld(lat0 - w0, y0, d0),
        ];
        const c1 = [
          toWorld(lat1 - w1, y1, -d1),
          toWorld(lat1 + w1, y1, -d1),
          toWorld(lat1 + w1, y1, d1),
          toWorld(lat1 - w1, y1, d1),
        ];

        for (let k = 0; k < 4; k++) {
          const kn = (k + 1) % 4;
          // Vertical corner rails
          pushLine(linePos, lineCol, c0[k].x, c0[k].y, c0[k].z, c1[k].x, c1[k].y, c1[k].z, cBright, cBright);
          // Horizontal bay rings
          pushLine(linePos, lineCol, c1[k].x, c1[k].y, c1[k].z, c1[kn].x, c1[kn].y, c1[kn].z, cMain, cMain);
          // Diagonal steel X-bracing on outer faces
          pushLine(linePos, lineCol, c0[k].x, c0[k].y, c0[k].z, c1[kn].x, c1[kn].y, c1[kn].z, cMain, cMain);
        }
      }

      // Spire finial atop each pylon leg
      const pTop = toWorld(topLat, towerHeight, 0);
      const pTip = toWorld(topLat, towerHeight + 3.2, 0);
      pushLine(linePos, lineCol, pTop.x, pTop.y, pTop.z, pTip.x, pTip.y, pTip.z, cAcc, cBright);
    }

    // Cross-portal beams + Gothic pointed arch portal between the two legs
    const portalYs = [deckY - 2.4, towerHeight * 0.62, towerHeight * 0.84, towerHeight - 0.6];
    for (let pi = 0; pi < portalYs.length; pi++) {
      const py = portalYs[pi];
      const f = py / towerHeight;
      const lat = THREE.MathUtils.lerp(deckHalfW + 1.05, deckHalfW + 0.35, f);
      const beamH = pi === portalYs.length - 1 ? 1.8 : 1.3;
      const pL1 = toWorld(-lat, py, -0.6);
      const pR1 = toWorld(lat, py, -0.6);
      const pL2 = toWorld(-lat, py, 0.6);
      const pR2 = toWorld(lat, py, 0.6);
      const pL1b = toWorld(-lat, py - beamH, -0.6);
      const pR1b = toWorld(lat, py - beamH, -0.6);
      const pL2b = toWorld(-lat, py - beamH, 0.6);
      const pR2b = toWorld(lat, py - beamH, 0.6);

      pushLine(linePos, lineCol, pL1.x, pL1.y, pL1.z, pR1.x, pR1.y, pR1.z, cBright, cBright);
      pushLine(linePos, lineCol, pL2.x, pL2.y, pL2.z, pR2.x, pR2.y, pR2.z, cBright, cBright);
      pushLine(linePos, lineCol, pL1b.x, pL1b.y, pL1b.z, pR1b.x, pR1b.y, pR1b.z, cMain, cMain);
      pushLine(linePos, lineCol, pL2b.x, pL2b.y, pL2b.z, pR2b.x, pR2b.y, pR2b.z, cMain, cMain);
      // Cross-X truss between upper portal beams
      if (pi >= 1 && pi < portalYs.length - 1) {
        const nextY = portalYs[pi + 1] - 1.3;
        const pMidL = toWorld(-lat, py, 0);
        const pMidR = toWorld(lat, py, 0);
        const pTopL = toWorld(-lat, nextY, 0);
        const pTopR = toWorld(lat, nextY, 0);
        pushLine(linePos, lineCol, pMidL.x, pMidL.y, pMidL.z, pTopR.x, pTopR.y, pTopR.z, cMain, cMain);
        pushLine(linePos, lineCol, pMidR.x, pMidR.y, pMidR.z, pTopL.x, pTopL.y, pTopL.z, cMain, cMain);
      }
    }

    // Gothic arch curves above the roadway opening
    const archSegs = 8;
    const archBaseY = deckY + 2.5;
    const archPeakY = towerHeight * 0.56;
    const archHalfW = deckHalfW + 0.4;
    for (let s = -1; s <= 1; s += 2) {
      let prevP = null;
      for (let a = 0; a <= archSegs; a++) {
        const af = a / archSegs;
        const lx = s * archHalfW * (1.0 - af);
        const ly = archBaseY + (archPeakY - archBaseY) * Math.sin(af * Math.PI * 0.5);
        const curP = toWorld(lx, ly, 0);
        if (prevP) {
          pushLine(linePos, lineCol, prevP.x, prevP.y, prevP.z, curP.x, curP.y, curP.z, cAcc, cBright);
        }
        prevP = curP;
      }
    }
  }

  // --- C. Parabolic Catenary Main Cables + Dense Vertical Suspender Wires ---
  const cableSegs = 64;
  for (let s = -1; s <= 1; s += 2) {
    const latBase = s * (deckHalfW + 0.35);
    // Double parallel cable strands for bold manga stroke thickness
    for (let strand = 0; strand < 2; strand++) {
      const yOff = strand * 0.32;
      let prev = null;
      for (let i = 0; i <= cableSegs; i++) {
        const u = i / cableSegs;
        const p = pointAlongSpan(u, cableHeightAt(u) + yOff, latBase);
        if (prev) {
          pushLine(
            linePos,
            lineCol,
            prev.x,
            prev.y,
            prev.z,
            p.x,
            p.y,
            p.z,
            strand === 0 ? cBright : cMain,
            strand === 0 ? cBright : cMain
          );
        }
        prev = p;
      }
    }

    // Dense vertical suspender wires connecting main catenary cables down to deck
    const suspenderCount = Math.floor(spanLen / 2.4);
    for (let i = 2; i < suspenderCount - 1; i++) {
      const u = i / suspenderCount;
      // Skip right inside tower pillars
      if (Math.abs(u - tTower1) < 0.025 || Math.abs(u - tTower2) < 0.025) continue;
      const cy = cableHeightAt(u);
      const dy = deckHeightAt(u);
      if (cy > dy + 0.4) {
        const pTop = pointAlongSpan(u, cy, latBase);
        const pBot = pointAlongSpan(u, dy, s * deckHalfW);
        pushLine(linePos, lineCol, pTop.x, pTop.y, pTop.z, pBot.x, pBot.y, pBot.z, cMain, cMain);
      }
    }
  }

  for (let m = 0; m < occluderMeshes.length; m++) {
    bridgeGroup.add(occluderMeshes[m]);
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  wireGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));

  const wireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });

  const wireLines = new THREE.LineSegments(wireGeo, wireMat);
  wireLines.frustumCulled = false;
  bridgeGroup.add(wireLines);

  // Animated energy light-streamers racing along the road deck (zero allocations in update)
  const pulseCount = 8;
  const pulsePos = new Float32Array(pulseCount * 2 * 3);
  const pulseCol = new Float32Array(pulseCount * 2 * 3);
  const pulseGeo = new THREE.BufferGeometry();
  pulseGeo.setAttribute('position', new THREE.BufferAttribute(pulsePos, 3));
  pulseGeo.setAttribute('color', new THREE.BufferAttribute(pulseCol, 3));
  const pulseMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
  });
  const pulseLines = new THREE.LineSegments(pulseGeo, pulseMat);
  pulseLines.frustumCulled = false;
  bridgeGroup.add(pulseLines);

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  function updateBridge(simTime, impactFlash) {
    wireMat.opacity = Math.min(0.95, 0.84 + impactFlash * 0.12);
    for (let i = 0; i < pulseCount; i++) {
      const dirSign = i % 2 === 0 ? 1 : -1;
      const laneLat = dirSign * 1.15;
      const rawU = (simTime * 0.16 * dirSign + i / pulseCount) % 1.0;
      const u0 = rawU < 0 ? rawU + 1.0 : rawU;
      const u1 = Math.min(0.995, Math.max(0.005, u0 + dirSign * 0.045));

      tmpA.lerpVectors(startVec, endVec, u0);
      tmpA.y = deckHeightAt(u0) + 0.3;
      tmpA.addScaledVector(sideNorm, laneLat);

      tmpB.lerpVectors(startVec, endVec, u1);
      tmpB.y = deckHeightAt(u1) + 0.3;
      tmpB.addScaledVector(sideNorm, laneLat);

      const idx = i * 6;
      pulsePos[idx] = tmpA.x;
      pulsePos[idx + 1] = tmpA.y;
      pulsePos[idx + 2] = tmpA.z;
      pulsePos[idx + 3] = tmpB.x;
      pulsePos[idx + 4] = tmpB.y;
      pulsePos[idx + 5] = tmpB.z;

      const glow = 0.82 + Math.min(impactFlash, 0.5) * 0.35;
      pulseCol[idx] = cBright.r * glow;
      pulseCol[idx + 1] = cBright.g * glow;
      pulseCol[idx + 2] = cBright.b * glow;
      pulseCol[idx + 3] = cAcc.r * 0.25;
      pulseCol[idx + 4] = cAcc.g * 0.25;
      pulseCol[idx + 5] = cAcc.b * 0.25;
    }
    pulseGeo.attributes.position.needsUpdate = true;
    pulseGeo.attributes.color.needsUpdate = true;
  }

  return { group: bridgeGroup, update: updateBridge };
}

// ============================================================================
// 4. STREAKING NEON AIRSHIPS (7 Wireframe Cruisers on CatmullRomCurve3 Splines)
// ============================================================================
function createAirshipModel(colorHex, scale) {
  const ship = new THREE.Group();
  const cMain = new THREE.Color(colorHex);
  const cBright = new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.45);

  const length = 7.4 * scale;
  const rx = 1.55 * scale;
  const ry = 1.35 * scale;

  // Faceted Zeppelin occluder mesh (#000000 interior so ribs read razor-sharp)
  const hullGeo = new THREE.SphereGeometry(1, 14, 9);
  hullGeo.scale(rx, ry, length * 0.5);
  const occMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2.0,
  });
  const hullOcc = new THREE.Mesh(hullGeo, occMat);
  ship.add(hullOcc);

  // Wireframe ribs, rings, gondola, engines & swept tail fins
  const pos = [];
  const col = [];
  const rings = 9;
  const segs = 14;

  // Build ring vertices
  const ringPts = [];
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    const z = Math.cos(phi) * length * 0.5;
    const sinP = Math.sin(phi);
    const pts = [];
    for (let s = 0; s < segs; s++) {
      const theta = (s / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(theta) * rx * sinP, Math.sin(theta) * ry * sinP, z));
    }
    ringPts.push(pts);
  }

  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const p0 = ringPts[r][s];
      const p1 = ringPts[r][(s + 1) % segs];
      pushLine(pos, col, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, cMain, cMain);
    }
  }
  for (let s = 0; s < segs; s++) {
    const isSpine = s === 0 || s === segs / 2 || s === Math.floor(segs / 4);
    const lc = isSpine ? cBright : cMain;
    for (let r = 0; r < rings; r++) {
      const p0 = ringPts[r][s];
      const p1 = ringPts[r + 1][s];
      pushLine(pos, col, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, lc, lc);
    }
  }

  // Underslung gondola cabin
  const gw = rx * 0.44;
  const gh = ry * 0.42;
  const gz0 = length * 0.14;
  const gz1 = -length * 0.22;
  const gyTop = -ry * 0.85;
  const gyBot = gyTop - gh;
  const gCorners = [
    [-gw, gyTop, gz0],
    [gw, gyTop, gz0],
    [gw, gyBot, gz0 * 0.8],
    [-gw, gyBot, gz0 * 0.8],
    [-gw, gyTop, gz1],
    [gw, gyTop, gz1],
    [gw, gyBot, gz1 * 0.85],
    [-gw, gyBot, gz1 * 0.85],
  ];
  const gEdges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (let i = 0; i < gEdges.length; i++) {
    const a = gCorners[gEdges[i][0]];
    const b = gCorners[gEdges[i][1]];
    pushLine(pos, col, a[0], a[1], a[2], b[0], b[1], b[2], cBright, cMain);
  }

  // Swept cruciform tail stabilizer fins (at -Z tail)
  const zFinFront = -length * 0.18;
  const zFinBack = -length * 0.52;
  const finSpan = rx * 1.45;
  const fins = [
    [0, ry * 0.65, 0, ry * 1.55], // dorsal fin
    [0, -ry * 0.65, 0, -ry * 1.35], // ventral fin
    [rx * 0.65, 0, finSpan, 0], // starboard fin
    [-rx * 0.65, 0, -finSpan, 0], // port fin
  ];
  for (let f = 0; f < fins.length; f++) {
    const [ix, iy, ox, oy] = fins[f];
    pushLine(pos, col, ix, iy, zFinFront, ox, oy, zFinBack * 0.88, cBright, cBright);
    pushLine(pos, col, ox, oy, zFinBack * 0.88, ox * 0.82, oy * 0.82, zFinBack, cMain, cMain);
    pushLine(pos, col, ox * 0.82, oy * 0.82, zFinBack, ix * 0.45, iy * 0.45, zFinBack * 0.94, cMain, cMain);
    // Mid fin rib
    pushLine(
      pos,
      col,
      ix * 0.8,
      iy * 0.8,
      (zFinFront + zFinBack) * 0.5,
      ox * 0.88,
      oy * 0.88,
      zFinBack * 0.92,
      cMain,
      cMain
    );
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wireGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

  const wireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });

  const wire = new THREE.LineSegments(wireGeo, wireMat);
  ship.add(wire);

  return ship;
}

function createAirshipFleet() {
  const fleetGroup = new THREE.Group();

  // 7 distinct sleek airships on smooth closed CatmullRomCurve3 sky orbits
  // Periods divide 18.0s cleanly (18s or 9s) so the 18-second animation loops seamlessly!
  const configs = [
    {
      // Hero large neon-green zeppelin streaking across upper-center sky (matching reference!)
      color: 0x39ff14,
      scale: 1.35,
      period: 18.0,
      phase: 0.08,
      trailLen: 0.14,
      points: [
        new THREE.Vector3(-42, 42, -74),
        new THREE.Vector3(-6, 46, -66),
        new THREE.Vector3(34, 49, -62),
        new THREE.Vector3(78, 45, -78),
        new THREE.Vector3(48, 38, -108),
        new THREE.Vector3(-18, 36, -112),
        new THREE.Vector3(-76, 39, -96),
      ],
    },
    {
      // Mid-upper magenta cruiser streaking beneath the green zeppelin
      color: 0xff00aa,
      scale: 0.95,
      period: 18.0,
      phase: 0.34,
      trailLen: 0.13,
      points: [
        new THREE.Vector3(-56, 34, -84),
        new THREE.Vector3(-14, 37, -76),
        new THREE.Vector3(24, 39, -74),
        new THREE.Vector3(64, 36, -92),
        new THREE.Vector3(28, 31, -114),
        new THREE.Vector3(-34, 30, -108),
      ],
    },
    {
      // Warm amber/gold right-sky cruiser (matching upper-right reference ship)
      color: 0xffaa00,
      scale: 1.05,
      period: 18.0,
      phase: 0.62,
      trailLen: 0.12,
      points: [
        new THREE.Vector3(12, 44, -70),
        new THREE.Vector3(52, 47, -64),
        new THREE.Vector3(84, 42, -52),
        new THREE.Vector3(70, 35, -96),
        new THREE.Vector3(22, 37, -104),
        new THREE.Vector3(-12, 41, -86),
      ],
    },
    {
      // Fast neon-green interceptor weaving across mid-altitude corridor
      color: 0x39ff14,
      scale: 0.72,
      period: 9.0,
      phase: 0.22,
      trailLen: 0.16,
      points: [
        new THREE.Vector3(-68, 28, -56),
        new THREE.Vector3(-24, 31, -48),
        new THREE.Vector3(28, 29, -54),
        new THREE.Vector3(72, 26, -68),
        new THREE.Vector3(32, 24, -92),
        new THREE.Vector3(-36, 25, -88),
      ],
    },
    {
      // High cyan/magenta cruiser patrolling upper left sky
      color: 0xff00aa,
      scale: 1.15,
      period: 18.0,
      phase: 0.78,
      trailLen: 0.14,
      points: [
        new THREE.Vector3(-82, 50, -58),
        new THREE.Vector3(-38, 53, -52),
        new THREE.Vector3(14, 54, -64),
        new THREE.Vector3(56, 51, -88),
        new THREE.Vector3(4, 48, -112),
        new THREE.Vector3(-64, 47, -94),
      ],
    },
    {
      // Distant cyan scout gliding high above the horizon skyline
      color: 0x00f5ff,
      scale: 0.8,
      period: 9.0,
      phase: 0.55,
      trailLen: 0.15,
      points: [
        new THREE.Vector3(-48, 52, -96),
        new THREE.Vector3(0, 55, -92),
        new THREE.Vector3(54, 53, -98),
        new THREE.Vector3(26, 49, -115),
        new THREE.Vector3(-28, 48, -114),
      ],
    },
    {
      // Low right-flank amber/green patrol cruiser above the right bridge
      color: 0xffaa00,
      scale: 0.85,
      period: 18.0,
      phase: 0.15,
      trailLen: 0.13,
      points: [
        new THREE.Vector3(8, 24, -42),
        new THREE.Vector3(46, 27, -36),
        new THREE.Vector3(76, 30, -54),
        new THREE.Vector3(58, 28, -86),
        new THREE.Vector3(16, 25, -84),
        new THREE.Vector3(-18, 23, -62),
      ],
    },
  ];

  const trailSegs = 22;
  const ships = [];

  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const curve = new THREE.CatmullRomCurve3(cfg.points, true, 'catmullrom', 0.5);
    const model = createAirshipModel(cfg.color, cfg.scale);
    fleetGroup.add(model);

    // Additive glowing ribbon speed-trail (triangle strip ribbon + crisp center speed-line)
    const ribbonVerts = new Float32Array((trailSegs + 1) * 2 * 3);
    const ribbonCols = new Float32Array((trailSegs + 1) * 2 * 3);
    const ribbonIdx = [];
    for (let s = 0; s < trailSegs; s++) {
      const a = s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      ribbonIdx.push(a, b, c, b, d, c);
    }

    const ribbonGeo = new THREE.BufferGeometry();
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonVerts, 3));
    ribbonGeo.setAttribute('color', new THREE.BufferAttribute(ribbonCols, 3));
    ribbonGeo.setIndex(ribbonIdx);

    const ribbonMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    fleetGroup.add(ribbonMesh);

    // Twin outer manga streak lines flanking the ribbon
    const streakVerts = new Float32Array(trailSegs * 2 * 2 * 3);
    const streakCols = new Float32Array(trailSegs * 2 * 2 * 3);
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakVerts, 3));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(streakCols, 3));
    const streakMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const streakLines = new THREE.LineSegments(streakGeo, streakMat);
    streakLines.frustumCulled = false;
    fleetGroup.add(streakLines);

    ships.push({
      cfg,
      curve,
      model,
      ribbonGeo,
      ribbonVerts,
      ribbonCols,
      streakGeo,
      streakVerts,
      streakCols,
      baseColor: new THREE.Color(cfg.color),
      brightColor: new THREE.Color(cfg.color).lerp(new THREE.Color(0xffffff), 0.28),
    });
  }

  // Reusable scratch vectors (zero per-frame allocations)
  const pCur = new THREE.Vector3();
  const pAhead = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const pSample = new THREE.Vector3();
  const pPrevLeft = new THREE.Vector3();
  const pPrevRight = new THREE.Vector3();

  function updateFleet(simTime, impactFlash) {
    for (let i = 0; i < ships.length; i++) {
      const sh = ships[i];
      const { cfg, curve, model, ribbonGeo, ribbonVerts, ribbonCols, streakGeo, streakVerts, streakCols } = sh;

      const uRaw = (simTime / cfg.period + cfg.phase) % 1.0;
      const u = uRaw < 0 ? uRaw + 1.0 : uRaw;

      curve.getPointAt(u, pCur);
      const uNext = (u + 0.005) % 1.0;
      curve.getPointAt(uNext, pAhead);

      model.position.copy(pCur);
      model.lookAt(pAhead);

      const halfWidthBase = 0.85 * cfg.scale;
      const glowMult = 0.78 + Math.min(impactFlash, 0.5) * 0.28;

      // Sample trail backwards along the closed spline
      let streakPtr = 0;
      for (let s = 0; s <= trailSegs; s++) {
        const frac = s / trailSegs; // 0 = engine tail, 1 = far end
        let uSample = (u - 0.008 - frac * cfg.trailLen) % 1.0;
        if (uSample < 0) uSample += 1.0;

        curve.getPointAt(uSample, pSample);
        curve.getTangentAt(uSample, tangent);
        side.crossVectors(tangent, upVec);
        if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
        else side.normalize();

        const taper = 1.0 - frac;
        const fade = taper * taper;
        const hw = halfWidthBase * (0.25 + 0.75 * taper);

        const lx = pSample.x - side.x * hw;
        const ly = pSample.y - side.y * hw;
        const lz = pSample.z - side.z * hw;
        const rx = pSample.x + side.x * hw;
        const ry = pSample.y + side.y * hw;
        const rz = pSample.z + side.z * hw;

        const vi = s * 6;
        ribbonVerts[vi] = lx;
        ribbonVerts[vi + 1] = ly;
        ribbonVerts[vi + 2] = lz;
        ribbonVerts[vi + 3] = rx;
        ribbonVerts[vi + 4] = ry;
        ribbonVerts[vi + 5] = rz;

        const rCol = (sh.baseColor.r * (1.0 - taper * 0.4) + sh.brightColor.r * taper * 0.4) * fade * glowMult;
        const gCol = (sh.baseColor.g * (1.0 - taper * 0.4) + sh.brightColor.g * taper * 0.4) * fade * glowMult;
        const bCol = (sh.baseColor.b * (1.0 - taper * 0.4) + sh.brightColor.b * taper * 0.4) * fade * glowMult;

        ribbonCols[vi] = rCol;
        ribbonCols[vi + 1] = gCol;
        ribbonCols[vi + 2] = bCol;
        ribbonCols[vi + 3] = rCol;
        ribbonCols[vi + 4] = gCol;
        ribbonCols[vi + 5] = bCol;

        // Outer twin speed-lines
        if (s > 0) {
          // Left streak segment
          streakVerts[streakPtr] = pPrevLeft.x;
          streakVerts[streakPtr + 1] = pPrevLeft.y;
          streakVerts[streakPtr + 2] = pPrevLeft.z;
          streakVerts[streakPtr + 3] = lx;
          streakVerts[streakPtr + 4] = ly;
          streakVerts[streakPtr + 5] = lz;

          streakCols[streakPtr] = rCol * 1.4;
          streakCols[streakPtr + 1] = gCol * 1.4;
          streakCols[streakPtr + 2] = bCol * 1.4;
          streakCols[streakPtr + 3] = rCol * 1.1;
          streakCols[streakPtr + 4] = gCol * 1.1;
          streakCols[streakPtr + 5] = bCol * 1.1;
          streakPtr += 6;

          // Right streak segment
          streakVerts[streakPtr] = pPrevRight.x;
          streakVerts[streakPtr + 1] = pPrevRight.y;
          streakVerts[streakPtr + 2] = pPrevRight.z;
          streakVerts[streakPtr + 3] = rx;
          streakVerts[streakPtr + 4] = ry;
          streakVerts[streakPtr + 5] = rz;

          streakCols[streakPtr] = rCol * 1.4;
          streakCols[streakPtr + 1] = gCol * 1.4;
          streakCols[streakPtr + 2] = bCol * 1.4;
          streakCols[streakPtr + 3] = rCol * 1.1;
          streakCols[streakPtr + 4] = gCol * 1.1;
          streakCols[streakPtr + 5] = bCol * 1.1;
          streakPtr += 6;
        }
        pPrevLeft.set(lx, ly, lz);
        pPrevRight.set(rx, ry, rz);
      }

      ribbonGeo.attributes.position.needsUpdate = true;
      ribbonGeo.attributes.color.needsUpdate = true;
      streakGeo.attributes.position.needsUpdate = true;
      streakGeo.attributes.color.needsUpdate = true;
    }
  }

  return { group: fleetGroup, update: updateFleet };
}

// ============================================================================
// 5. SUBTLE HORIZON MANGA RADIAL SPEED-RAYS (Upper Sky Accent)
// ============================================================================
function createSkySpeedRays(rng) {
  const pos = [];
  const col = [];
  const cMagenta = new THREE.Color(0xff00aa);
  const cGreen = new THREE.Color(0x39ff14);
  const cCyan = new THREE.Color(0x00f5ff);
  const cCrimson = new THREE.Color(0xff2a2a);

  const originX = 0;
  const originY = 12;
  const originZ = -138;

  const rayCount = 44;
  for (let i = 0; i < rayCount; i++) {
    const angle = (i / (rayCount - 1)) * Math.PI; // upper hemisphere fan
    const jitter = (rng() - 0.5) * 0.035;
    const a = angle + jitter;
    const r0 = 26 + rng() * 34;
    const r1 = 105 + rng() * 65;

    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const x0 = originX + dx * r0;
    const y0 = originY + dy * r0;
    const x1 = originX + dx * r1;
    const y1 = originY + dy * r1;

    const baseCol = dx < -0.25 ? cMagenta : dx > 0.25 ? cGreen : rng() > 0.5 ? cCyan : cCrimson;
    const innerCol = baseCol.clone().multiplyScalar(0.18);
    const outerCol = baseCol.clone().multiplyScalar(0.75);
    pushLine(pos, col, x0, y0, originZ, x1, y1, originZ + 12, innerCol, outerCol);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  return { lines, mat };
}

// ============================================================================
// PUBLIC EXPORT: createEnvironment(scene)
// ============================================================================
export function createEnvironment(scene) {
  const rng = mulberry32(20261126);
  const group = new THREE.Group();
  group.name = 'NeonWireframeEnvironment';

  // 1. Infinite Perspective Speed-Line Floor
  const floor = createSpeedFloor();
  group.add(floor.mesh);

  // 2. Procedural Cyberpunk Wireframe City
  const city = createCyberpunkCity(rng);
  group.add(city.group);

  // 3. Twin Suspension Bridges across mid-background cityscape (z = -46..-90)
  // Left Magenta Bridge (#ff00aa)
  const leftBridge = buildSuspensionBridge(
    new THREE.Vector3(-106, 0, -48),
    new THREE.Vector3(-11, 0, -78),
    0xff00aa,
    0x00f5ff,
    11.5,
    34.5
  );
  group.add(leftBridge.group);

  // Right Neon Green Bridge (#39ff14)
  const rightBridge = buildSuspensionBridge(
    new THREE.Vector3(11, 0, -76),
    new THREE.Vector3(106, 0, -46),
    0x39ff14,
    0xffaa00,
    12.0,
    35.5
  );
  group.add(rightBridge.group);

  // 4. Streaking Neon Airships on CatmullRomCurve3 splines
  const fleet = createAirshipFleet();
  group.add(fleet.group);

  // 5. Upper Sky Manga Speed-Rays
  const skyRays = createSkySpeedRays(rng);
  group.add(skyRays.lines);

  if (scene) {
    scene.add(group);
  }

  function update(state) {
    const t = state && typeof state.t === 'number' ? state.t : 0;
    const simTime = state && typeof state.simTime === 'number' ? state.simTime : t;
    const act = state && typeof state.act === 'number' ? state.act : t < 4 ? 1 : t < 11 ? 2 : 3;
    const actProgress = state && typeof state.actProgress === 'number' ? state.actProgress : 0;
    const impactFlash = state && typeof state.impactFlash === 'number' ? state.impactFlash : 0;
    const agingAmount = state && typeof state.agingAmount === 'number' ? state.agingAmount : 0;
    const implosionAmount = state && typeof state.implosionAmount === 'number' ? state.implosionAmount : 0;
    const shatterAmount = state && typeof state.shatterAmount === 'number' ? state.shatterAmount : 0;

    // Deterministic floor scroll & speed intensity
    const scrollDist = computeFloorScroll(simTime);
    const speedIntensity = act === 1 ? 1.15 : act === 2 ? 0.65 + implosionAmount * 0.45 : 0.35 + impactFlash * 1.1;

    floor.uniforms.uTime.value = simTime;
    floor.uniforms.uScroll.value = scrollDist;
    floor.uniforms.uSpeedIntensity.value = speedIntensity;
    floor.uniforms.uImpactFlash.value = impactFlash;
    floor.uniforms.uAgingAmount.value = agingAmount;
    floor.uniforms.uImplosionAmount.value = implosionAmount;
    floor.uniforms.uShatterAmount.value = shatterAmount;
    floor.uniforms.uAct.value = act;
    floor.uniforms.uActProgress.value = actProgress;

    if (state && state.heroPos) {
      floor.uniforms.uHeroPos.value.copy(state.heroPos);
    }
    if (state && state.titanPos) {
      floor.uniforms.uTitanPos.value.copy(state.titanPos);
    }

    // Update city shader uniforms
    city.uniforms.uTime.value = simTime;
    city.uniforms.uImpactFlash.value = impactFlash;
    city.uniforms.uAgingAmount.value = agingAmount;
    city.uniforms.uShatterAmount.value = shatterAmount;
    city.spireMat.opacity = Math.min(0.88, 0.72 + impactFlash * 0.16);

    // Update bridges
    leftBridge.update(simTime, impactFlash);
    rightBridge.update(simTime, impactFlash);

    // Update airship fleet & trails
    fleet.update(simTime, impactFlash);

    // Subtle sky radial manga burst pulse (kept dark so sky stays pure #000000)
    skyRays.mat.opacity = Math.min(
      0.38,
      0.11 + (act === 1 ? 0.08 : 0.02) + implosionAmount * 0.14 + impactFlash * 0.18 + shatterAmount * 0.10
    );
  }

  // Initialize deterministic t = 0 state immediately
  update({ t: 0, simTime: 0, act: 1, actProgress: 0 });

  return { group, update };
}
