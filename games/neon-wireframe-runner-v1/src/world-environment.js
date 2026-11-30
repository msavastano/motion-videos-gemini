import * as THREE from 'three';
import { mulberry32 } from './shaders.js';
import {
  BASE_SPEED,
  MAX_SPEED,
  CHUNK_LENGTH,
  PLAYER_Z,
  COLORS,
} from './constants.js';

function pushLine(arrPos, arrCol, x1, y1, z1, x2, y2, z2, c1, c2) {
  const col2 = c2 || c1;
  arrPos.push(x1, y1, z1, x2, y2, z2);
  arrCol.push(c1.r, c1.g, c1.b, col2.r, col2.g, col2.b);
}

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

// ============================================================================
// 1. INFINITE PERSPECTIVE SPEED-LINE FLOOR (y = 0)
// ============================================================================
function createSpeedFloor() {
  const geo = new THREE.PlaneGeometry(420, 420, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uSpeedIntensity: { value: 1.0 },
    uImpactFlash: { value: 0.0 },
    uAgingAmount: { value: 0.0 },
    uImplosionAmount: { value: 0.0 },
    uShatterAmount: { value: 0.0 },
    uTitanActive: { value: 0.0 },
    uHeroPos: { value: new THREE.Vector3(0, 0, PLAYER_Z) },
    uTitanPos: { value: new THREE.Vector3(0, 0, -36) },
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
      uniform float uTitanActive;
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
        float distFromCenter = length(p - vec2(0.0, -40.0));

        // Distance fade so horizon merges cleanly into #000000
        float horizonFade = 1.0 - smoothstep(105.0, 200.0, distFromCenter);
        if (horizonFade <= 0.001) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }

        // Shockwave ripple distortion during Climax Impact / Titan Shatter
        vec2 impactOrigin = vec2(uTitanPos.x, uTitanPos.z);
        float dImpact = length(p - impactOrigin);
        float rippleWave = 0.0;
        float shockRing = 0.0;
        if (uShatterAmount > 0.001 || uImpactFlash > 0.001) {
          float ringRadius = 4.0 + uShatterAmount * 120.0;
          float ringDist = abs(dImpact - ringRadius);
          shockRing = exp(-ringDist * 0.22) * (0.45 + uImpactFlash * 1.6);
          float secondRing = exp(-abs(dImpact - max(0.0, ringRadius - 22.0)) * 0.30) * 0.45 * step(0.05, uShatterAmount);
          shockRing = min(shockRing + secondRing, 0.70);
          rippleWave = sin(dImpact * 0.55 - uTime * 14.0) * exp(-dImpact * 0.025) * (uShatterAmount * 0.6 + uImpactFlash * 0.5);
        }

        // Perspective quad-grid coordinates (scrolling along +Z as uScroll increases)
        vec2 gp = p;
        gp.y -= uScroll;
        gp.x += rippleWave * 0.42;

        // Lane-aligned quad grid: X lines sit cleanly at ±1.8, ±5.4, ±9.0, ...; Z lines every 4.0u
        float majorX = gridLine((gp.x - 1.8) / 3.6, 1.15);
        float majorZ = gridLine(gp.y / 4.0, 1.25);
        float majorGrid = max(majorX, majorZ);

        float subFade = 1.0 - smoothstep(32.0, 92.0, distFromCenter);
        float minorX = gridLine(gp.x / 1.2, 0.68);
        float minorZ = gridLine(gp.y / 1.3333, 0.68);
        float minorGrid = max(minorX, minorZ) * 0.26 * subFade;

        // Crisp 3-lane guide rails:
        // |x| = 1.8 (lane dividers), |x| = 5.4 (corridor edges), plus outer rails |x| = 10, 18
        float railLaneDiv = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 1.8, 0.085), abs(abs(p.x) - 1.8));
        float laneDash = smoothstep(0.05, 0.22, fract(gp.y * 0.125)) * (1.0 - smoothstep(0.68, 0.85, fract(gp.y * 0.125)));
        railLaneDiv *= (0.42 + 0.58 * laneDash);

        float railCorridor = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.1, 0.13), abs(abs(p.x) - 5.4));
        float rail10 = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.2, 0.14), abs(abs(p.x) - 10.0));
        float rail18 = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.2, 0.16), abs(abs(p.x) - 18.0));

        // High-speed streaming parallax speed-lines scrolling along +Z (kept outside inner corridor center for clarity)
        float laneId = floor(p.x * 1.25);
        float laneLocal = fract(p.x * 1.25) - 0.5;
        float laneRand = hash12(vec2(laneId, 13.7));
        float streakSpeed = mix(1.35, 2.55, laneRand);
        float zStream = (p.y - uScroll * streakSpeed) * 0.055 + laneRand * 20.0;
        float segId = floor(zStream);
        float segFrac = fract(zStream);
        float segActive = step(0.60 - uSpeedIntensity * 0.14, hash12(vec2(laneId, segId)));
        float segShape = smoothstep(0.0, 0.12, segFrac) * (1.0 - smoothstep(0.55, 0.95, segFrac));
        float lineCore = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 1.3, 0.055), abs(laneLocal));
        float corridorDamp = mix(0.28, 1.0, smoothstep(4.8, 8.5, abs(p.x)));
        float speedLines = segActive * segShape * lineCore * (0.42 + 0.85 * uSpeedIntensity) * corridorDamp;

        // Secondary ultra-fast fine manga streaks
        float lane2Id = floor(p.x * 3.1 + 7.0);
        float lane2Local = fract(p.x * 3.1 + 7.0) - 0.5;
        float lane2Rand = hash12(vec2(lane2Id, 41.2));
        float zStream2 = (p.y - uScroll * (2.3 + lane2Rand * 1.7)) * 0.032 + lane2Rand * 37.0;
        float seg2Active = step(0.76 - uSpeedIntensity * 0.12, hash12(vec2(lane2Id, floor(zStream2))));
        float seg2Shape = smoothstep(0.0, 0.08, fract(zStream2)) * (1.0 - smoothstep(0.38, 0.85, fract(zStream2)));
        float fineCore = 1.0 - smoothstep(0.0, max(fwidth(p.x) * 2.4, 0.055), abs(lane2Local));
        float fineStreaks = seg2Active * seg2Shape * fineCore * (0.30 + 0.78 * uSpeedIntensity) * corridorDamp;

        // Radial manga speed-lines converging toward horizon vanishing point (0, -90)
        vec2 toVanish = p - vec2(0.0, -90.0);
        float ang = atan(toVanish.x, toVanish.y);
        float rayBucket = floor(ang * 42.0);
        float rayFrac = abs(fract(ang * 42.0) - 0.5);
        float rayRand = hash12(vec2(rayBucket, 9.3));
        float radialPulse = smoothstep(0.42, 0.5, fract(length(toVanish) * 0.03 - uScroll * 0.025 + rayRand));
        float radialRays = (1.0 - smoothstep(0.0, 0.07, rayFrac)) * step(0.64, rayRand) * (0.35 + radialPulse * 0.65);
        radialRays *= smoothstep(10.0, 32.0, length(toVanish)) * (0.18 + 0.45 * uSpeedIntensity + uImplosionAmount * 0.75) * corridorDamp;

        // Exact Palette zones across X:
        // Center corridor: Cyan #00f5ff -> Left: Magenta #ff00aa / Crimson #ff2a2a -> Right: Neon Green #39ff14 / Amber #ff9900
        vec3 colCyan    = vec3(0.0, 0.96, 1.0);
        vec3 colMagenta = vec3(1.0, 0.0, 0.67);
        vec3 colCrimson = vec3(1.0, 0.165, 0.165);
        vec3 colGreen   = vec3(0.224, 1.0, 0.078);
        vec3 colAmber   = vec3(1.0, 0.6, 0.0);
        vec3 colWhite   = vec3(1.0, 1.0, 1.0);

        vec3 leftCol  = mix(colMagenta, colCrimson, smoothstep(-20.0, -64.0, p.x));
        vec3 rightCol = mix(colGreen, colAmber, smoothstep(22.0, 68.0, p.x));

        float leftBlend  = smoothstep(-5.4, -18.0, p.x);
        float rightBlend = smoothstep(5.4, 18.0, p.x);
        vec3 zoneColor = colCyan;
        zoneColor = mix(zoneColor, leftCol, leftBlend);
        zoneColor = mix(zoneColor, rightCol, rightBlend);

        // Dread/crimson aura around Titan zone during chase / boss surge / implosion
        float titanDist = length(p - uTitanPos.xz);
        float titanAura = exp(-titanDist * 0.055) * (uTitanActive * 0.65 + 0.55 * uAgingAmount + 0.75 * uImplosionAmount);
        zoneColor = mix(zoneColor, colCrimson, clamp(titanAura, 0.0, 0.85));

        // Hero cyan energy wake beneath playerX / playerY
        float heroDist = length(p - uHeroPos.xz);
        float heightAtten = 1.0 / (1.0 + max(0.0, uHeroPos.y) * 0.25);
        float heroWake = exp(-heroDist * 0.18) * 0.85 * heightAtten;

        // Combine line contributions so floor stays pitch-black #000000 between lines
        vec3 color = vec3(0.0);
        color += zoneColor * (majorGrid * 0.44 + minorGrid * 0.14);
        color += mix(colCyan, colWhite, 0.15) * railLaneDiv * 0.48;
        color += mix(colCyan, colWhite, 0.24) * railCorridor * 0.74;
        color += mix(zoneColor, colMagenta, 0.45) * rail10 * 0.52;
        color += mix(zoneColor, colGreen, 0.35) * rail18 * 0.44;
        color += mix(zoneColor, colWhite, 0.25) * speedLines * 0.52;
        color += mix(zoneColor, colAmber, 0.30) * fineStreaks * 0.32;
        color += mix(colCyan, colCrimson, uImplosionAmount) * radialRays * 0.24;

        // Hero wake + Titan dread pulse + shockwave ring (line-masked only, pitch-black void between lines)
        color += colCyan * heroWake * (majorGrid * 0.65 + railLaneDiv * 0.35);
        color += mix(colCrimson, colMagenta, 0.4) * titanAura * (majorGrid * 0.55);
        color += mix(mix(colCyan, colCrimson, 0.32), colWhite, 0.12) * shockRing * (majorGrid * 0.72 + speedLines * 0.25);

        // Global impact flash surge capped cleanly on grid/speed-lines only
        float cappedFlash = min(uImpactFlash, 0.18);
        color += mix(colCyan, colWhite, 0.15) * cappedFlash * (majorGrid * 0.42 + railCorridor * 0.25 + speedLines * 0.22);

        color *= horizonFade;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthWrite: true,
    transparent: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0, -75);
  mesh.frustumCulled = false;

  return { mesh, uniforms };
}

// ============================================================================
// 2. SHARED CITY SHADER MATERIAL (Dark-Core Quad-Grid Skyscraper Facades)
// ============================================================================
function createCityMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uImpactFlash: { value: 0 },
    uAgingAmount: { value: 0 },
    uImplosionAmount: { value: 0 },
    uShatterAmount: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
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
      uniform float uImplosionAmount;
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
        float colSpacing = 1.9;
        float floorSpacing = 2.25;
        vec2 gridCoord = vec2(vUv.x * vDim.x / colSpacing, vUv.y * vDim.y / floorSpacing);

        vec2 fw = max(fwidth(gridCoord), vec2(0.001));
        vec2 cellDist = abs(fract(gridCoord - 0.5) - 0.5) / fw;
        float lineX = 1.0 - smoothstep(0.55, 1.45, cellDist.x);
        float lineY = 1.0 - smoothstep(0.55, 1.45, cellDist.y);
        float innerGrid = max(lineX, lineY);

        vec2 edgeFw = max(fwidth(vUv), vec2(0.0005));
        vec2 dEdge = min(vUv, 1.0 - vUv) / edgeFw;
        float borderLine = 1.0 - smoothstep(0.9, 2.2, min(dEdge.x, dEdge.y));

        float isRoof = step(0.5, vNormal.y);
        float gridStrength = mix(0.45, 0.24, isRoof);

        vec2 cellId = floor(gridCoord);
        float winHash = hash12(cellId + vec2(vSeed * 71.0, vSeed * 19.0));
        float litWin = step(0.96, winHash) * (1.0 - isRoof) * 0.09;

        float scanWave = smoothstep(0.92, 1.0, sin(vWorldPos.y * 0.18 - uTime * 2.4 + vSeed * 18.0));
        float shatterPulse = smoothstep(0.75, 1.0, sin(vWorldPos.y * 0.45 + vWorldPos.x * 0.12 - uTime * 16.0)) * uShatterAmount;

        float dist = length(vWorldPos.xz - vec2(0.0, -35.0));
        float distFade = 1.0 - smoothstep(145.0, 232.0, dist);
        if (distFade <= 0.002) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }

        float heightGrad = mix(0.58, 0.96, clamp(vWorldPos.y / 48.0, 0.0, 1.0));
        float flicker = 1.0 - uAgingAmount * 0.18 * step(0.82, sin(uTime * 19.0 + vSeed * 43.0));

        vec3 tintCol = mix(vColor, vec3(0.88, 0.91, 1.0), uAgingAmount * 0.35);
        tintCol = mix(tintCol, vec3(0.0, 0.96, 1.0), uImplosionAmount * 0.25);

        vec3 baseGlow = tintCol * (innerGrid * gridStrength + borderLine * 0.78 + litWin);
        baseGlow += mix(tintCol, vec3(1.0), 0.28) * (scanWave * innerGrid * 0.24 + shatterPulse * (borderLine + innerGrid) * 0.42);
        baseGlow += mix(tintCol, vec3(1.0), 0.25) * min(uImpactFlash, 0.45) * (borderLine * 0.75 + innerGrid * 0.35);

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

  return { mat, uniforms };
}

// ============================================================================
// 3. TWIN SUSPENSION BRIDGE BUILDER (Strictly outside |x| >= 20)
// ============================================================================
function buildSuspensionBridge(startVec, endVec, primaryHex, accentHex, deckY, towerHeight, occMat) {
  const bridgeGroup = new THREE.Group();
  const cMain = new THREE.Color(primaryHex);
  const cAcc = new THREE.Color(accentHex);
  const cBright = new THREE.Color(primaryHex).lerp(new THREE.Color(0xffffff), 0.18);

  const linePos = [];
  const lineCol = [];

  const dir = new THREE.Vector3().subVectors(endVec, startVec);
  const spanLen = dir.length();
  const dirNorm = dir.clone().normalize();
  const sideNorm = new THREE.Vector3(-dirNorm.z, 0, dirNorm.x).normalize();

  const deckHalfW = 2.4;
  const trussDepth = 1.8;
  const tTower1 = 0.29;
  const tTower2 = 0.71;

  function pointAlongSpan(u, yVal, lateralOffset) {
    const p = new THREE.Vector3().lerpVectors(startVec, endVec, u);
    p.y = yVal;
    p.addScaledVector(sideNorm, lateralOffset);
    return p;
  }

  function deckHeightAt(u) {
    return deckY + Math.sin(u * Math.PI) * 2.2;
  }

  function cableHeightAt(u) {
    const sagMain = towerHeight - (deckY + 4.2);
    if (u >= tTower1 && u <= tTower2) {
      const m = (u - (tTower1 + tTower2) * 0.5) / ((tTower2 - tTower1) * 0.5);
      return deckY + 4.2 + sagMain * m * m;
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

  const deckSegs = 36;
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

      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pTop1.x, pTop1.y, pTop1.z, cBright, cBright);
      pushLine(linePos, lineCol, pBot0.x, pBot0.y, pBot0.z, pBot1.x, pBot1.y, pBot1.z, cMain, cMain);
      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pBot0.x, pBot0.y, pBot0.z, cMain, cMain);
      pushLine(linePos, lineCol, pTop0.x, pTop0.y, pTop0.z, pBot1.x, pBot1.y, pBot1.z, cMain, cMain);
      pushLine(linePos, lineCol, pBot0.x, pBot0.y, pBot0.z, pTop1.x, pTop1.y, pTop1.z, cMain, cMain);
    }

    const pC0 = pointAlongSpan(u0, y0 + 0.05, 0);
    const pC1 = pointAlongSpan(u1, y1 + 0.05, 0);
    if (i % 2 === 0) {
      pushLine(linePos, lineCol, pC0.x, pC0.y, pC0.z, pC1.x, pC1.y, pC1.z, cAcc, cAcc);
    }
    const pL0 = pointAlongSpan(u0, y0, -deckHalfW);
    const pR0 = pointAlongSpan(u0, y0, deckHalfW);
    pushLine(linePos, lineCol, pL0.x, pL0.y, pL0.z, pR0.x, pR0.y, pR0.z, cMain, cMain);
  }

  // Dark occluder deck
  const occDeckSegs = 6;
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
    bridgeGroup.add(segMesh);
  }

  // Twin Gothic Wireframe Towers
  const towerUs = [tTower1, tTower2];
  const legW = 1.55;
  const legD = 2.0;

  for (let ti = 0; ti < towerUs.length; ti++) {
    const tu = towerUs[ti];
    const towerCenter = pointAlongSpan(tu, 0, 0);
    const towerRotY = Math.atan2(dirNorm.x, dirNorm.z);
    const cosR = Math.cos(towerRotY);
    const sinR = Math.sin(towerRotY);
    const toWorld = (lx, ly, lz) =>
      new THREE.Vector3(
        towerCenter.x + lx * cosR + lz * sinR,
        ly,
        towerCenter.z - lx * sinR + lz * cosR
      );

    for (let s = -1; s <= 1; s += 2) {
      const baseLat = s * (deckHalfW + 1.0);
      const topLat = s * (deckHalfW + 0.35);

      const legGeo = new THREE.BoxGeometry(legW * 0.9, towerHeight, legD * 0.9);
      const legMesh = new THREE.Mesh(legGeo, occMat);
      const legMid = toWorld((baseLat + topLat) * 0.5, towerHeight * 0.5, 0);
      legMesh.position.copy(legMid);
      legMesh.rotation.y = towerRotY;
      bridgeGroup.add(legMesh);

      const levels = 10;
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
          pushLine(linePos, lineCol, c0[k].x, c0[k].y, c0[k].z, c1[k].x, c1[k].y, c1[k].z, cBright, cBright);
          pushLine(linePos, lineCol, c1[k].x, c1[k].y, c1[k].z, c1[kn].x, c1[kn].y, c1[kn].z, cMain, cMain);
          pushLine(linePos, lineCol, c0[k].x, c0[k].y, c0[k].z, c1[kn].x, c1[kn].y, c1[kn].z, cMain, cMain);
        }
      }

      const pTop = toWorld(topLat, towerHeight, 0);
      const pTip = toWorld(topLat, towerHeight + 3.0, 0);
      pushLine(linePos, lineCol, pTop.x, pTop.y, pTop.z, pTip.x, pTip.y, pTip.z, cAcc, cBright);
    }

    const portalYs = [deckY - 2.2, towerHeight * 0.62, towerHeight * 0.84, towerHeight - 0.6];
    for (let pi = 0; pi < portalYs.length; pi++) {
      const py = portalYs[pi];
      const f = py / towerHeight;
      const lat = THREE.MathUtils.lerp(deckHalfW + 1.0, deckHalfW + 0.35, f);
      const beamH = pi === portalYs.length - 1 ? 1.7 : 1.25;
      const pL1 = toWorld(-lat, py, -0.55);
      const pR1 = toWorld(lat, py, -0.55);
      const pL2 = toWorld(-lat, py, 0.55);
      const pR2 = toWorld(lat, py, 0.55);
      const pL1b = toWorld(-lat, py - beamH, -0.55);
      const pR1b = toWorld(lat, py - beamH, -0.55);
      const pL2b = toWorld(-lat, py - beamH, 0.55);
      const pR2b = toWorld(lat, py - beamH, 0.55);

      pushLine(linePos, lineCol, pL1.x, pL1.y, pL1.z, pR1.x, pR1.y, pR1.z, cBright, cBright);
      pushLine(linePos, lineCol, pL2.x, pL2.y, pL2.z, pR2.x, pR2.y, pR2.z, cBright, cBright);
      pushLine(linePos, lineCol, pL1b.x, pL1b.y, pL1b.z, pR1b.x, pR1b.y, pR1b.z, cMain, cMain);
      pushLine(linePos, lineCol, pL2b.x, pL2b.y, pL2b.z, pR2b.x, pR2b.y, pR2b.z, cMain, cMain);
    }
  }

  // Parabolic Catenary Cables + Suspender Wires
  const cableSegs = 48;
  for (let s = -1; s <= 1; s += 2) {
    const latBase = s * (deckHalfW + 0.35);
    for (let strand = 0; strand < 2; strand++) {
      const yOff = strand * 0.30;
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

    const suspenderCount = Math.floor(spanLen / 2.8);
    for (let i = 2; i < suspenderCount - 1; i++) {
      const u = i / suspenderCount;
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

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  wireGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));

  const wireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const wireLines = new THREE.LineSegments(wireGeo, wireMat);
  wireLines.frustumCulled = false;
  bridgeGroup.add(wireLines);

  // Animated energy light-streamers along the bridge deck (zero allocations in update)
  const pulseCount = 6;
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
    wireMat.opacity = Math.min(0.96, 0.82 + impactFlash * 0.14);
    for (let i = 0; i < pulseCount; i++) {
      const dirSign = i % 2 === 0 ? 1 : -1;
      const laneLat = dirSign * 1.1;
      const rawU = (simTime * 0.22 * dirSign + i / pulseCount) % 1.0;
      const u0 = rawU < 0 ? rawU + 1.0 : rawU;
      const u1 = Math.min(0.995, Math.max(0.005, u0 + dirSign * 0.055));

      tmpA.lerpVectors(startVec, endVec, u0);
      tmpA.y = deckHeightAt(u0) + 0.28;
      tmpA.addScaledVector(sideNorm, laneLat);

      tmpB.lerpVectors(startVec, endVec, u1);
      tmpB.y = deckHeightAt(u1) + 0.28;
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
// 4. STREAMING / WRAPPING CYBERPUNK SKYSCRAPER CANYON (5 Chunks x 60u = 300u)
// ============================================================================
function createCityChunk(chunkIndex, rng, cityMat, spireMat, occMat) {
  const chunkGroup = new THREE.Group();
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const dims = [];
  const seeds = [];
  const indices = [];

  const spirePos = [];
  const spireCol = [];

  const cMagenta = new THREE.Color(COLORS.MAGENTA);
  const cViolet = new THREE.Color(COLORS.VIOLET);
  const cCrimson = new THREE.Color(COLORS.CRIMSON);
  const cGreen = new THREE.Color(COLORS.GREEN);
  const cEmerald = new THREE.Color(COLORS.EMERALD);
  const cAmber = new THREE.Color(COLORS.AMBER);
  const cCyan = new THREE.Color(COLORS.CYAN);

  const halfChunk = CHUNK_LENGTH * 0.5;
  const hasBridge = chunkIndex === 1 || chunkIndex === 3;

  function addSkyscraper(x, z, w, d, h, baseColor, accentColor, tierStyle) {
    // Strictly enforce |x| - w/2 >= 20 so 3-lane corridor & shoulders are 100% clear
    const sign = x < 0 ? -1 : 1;
    const minCenterX = 20.5 + w * 0.5;
    const safeX = Math.abs(x) < minCenterX ? sign * minCenterX : x;

    const seedVal = rng();
    appendBoxToCityArrays(
      positions,
      normals,
      uvs,
      colors,
      dims,
      seeds,
      indices,
      safeX,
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
        safeX,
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
      const h3 = 4.5 + rng() * 7.5;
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
        safeX,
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

    if (tierStyle >= 1 || rng() > 0.4) {
      const spireH = tierStyle >= 2 ? 11.0 + rng() * 14.0 : 4.5 + rng() * 8.0;
      pushLine(spirePos, spireCol, safeX, topY, z, safeX, topY + spireH, z, accentColor, cCyan);

      if (tierStyle >= 2) {
        const cw = topW * 0.38;
        const cd = topD * 0.38;
        const midY = topY + spireH * 0.48;
        const corners = [
          [safeX - cw, z - cd],
          [safeX + cw, z - cd],
          [safeX + cw, z + cd],
          [safeX - cw, z + cd],
        ];
        for (let c = 0; c < 4; c++) {
          const [cx1, cz1] = corners[c];
          const [cx2, cz2] = corners[(c + 1) % 4];
          pushLine(spirePos, spireCol, cx1, topY, cz1, safeX, midY, z, accentColor, accentColor);
          pushLine(
            spirePos,
            spireCol,
            cx1 * 0.5 + safeX * 0.5,
            topY + spireH * 0.24,
            cz1 * 0.5 + z * 0.5,
            cx2 * 0.5 + safeX * 0.5,
            topY + spireH * 0.24,
            cz2 * 0.5 + z * 0.5,
            accentColor,
            accentColor
          );
        }
      } else {
        const off = topW * 0.24;
        pushLine(
          spirePos,
          spireCol,
          safeX - off,
          topY,
          z,
          safeX - off,
          topY + spireH * 0.58,
          z,
          baseColor,
          accentColor
        );
      }
    }
  }

  // Generate 3 layered depth rows on both left (x <= -20) and right (x >= +20)
  for (let side = -1; side <= 1; side += 2) {
    const isLeft = side < 0;
    const zSlots = 5;
    for (let zi = 0; zi < zSlots; zi++) {
      const zBase = -halfChunk + (zi + 0.5) * (CHUNK_LENGTH / zSlots);
      for (let row = 0; row < 3; row++) {
        // Leave clean bridge clearance in row 0 when bridge is present in this chunk
        if (hasBridge && row === 0 && Math.abs(zBase) < 16) continue;

        const w = 7.5 + rng() * 6.5;
        const d = 7.0 + rng() * 5.0;
        const xOff = 22.0 + row * 21.0 + rng() * 9.0 + w * 0.5;
        const x = side * xOff;
        const z = zBase + (rng() - 0.5) * 3.8;
        const h = 16 + row * 10 + rng() * 26;

        let baseCol;
        let accCol;
        if (isLeft) {
          const pick = rng();
          baseCol = pick < 0.7 ? cMagenta : pick < 0.88 ? cViolet : cCrimson;
          accCol = pick < 0.58 ? cMagenta : pick < 0.84 ? cCyan : cAmber;
        } else {
          const pick = rng();
          baseCol = pick < 0.68 ? cGreen : pick < 0.88 ? cEmerald : cAmber;
          accCol = pick < 0.55 ? cGreen : pick < 0.85 ? cAmber : cCyan;
        }

        const tierStyle = rng() > 0.75 ? 2 : rng() > 0.38 ? 1 : 0;
        addSkyscraper(x, z, w, d, h, baseCol, accCol, tierStyle);
      }
    }

    // Elevated Side Viaducts running along Z at |x| = 21.2 (strictly outside |x| >= 20)
    const vCol = isLeft ? cMagenta : cGreen;
    const vAcc = isLeft ? cCyan : cAmber;
    const vx = side * 21.6;
    const yDeck = 6.2;
    const wHalf = 1.35;
    const segs = 6;
    const segLen = CHUNK_LENGTH / segs;

    for (let s = 0; s < segs; s++) {
      const z0 = -halfChunk + s * segLen;
      const z1 = z0 + segLen;
      // Deck rails
      pushLine(spirePos, spireCol, vx - wHalf, yDeck, z0, vx - wHalf, yDeck, z1, vCol, vCol);
      pushLine(spirePos, spireCol, vx + wHalf, yDeck, z0, vx + wHalf, yDeck, z1, vCol, vCol);
      pushLine(spirePos, spireCol, vx - wHalf, yDeck - 0.85, z0, vx - wHalf, yDeck - 0.85, z1, vCol, vCol);
      pushLine(spirePos, spireCol, vx + wHalf, yDeck - 0.85, z0, vx + wHalf, yDeck - 0.85, z1, vCol, vCol);
      // Cross ties & diagonal bracing
      pushLine(spirePos, spireCol, vx - wHalf, yDeck, z0, vx + wHalf, yDeck, z0, vAcc, vAcc);
      pushLine(spirePos, spireCol, vx - wHalf, yDeck, z0, vx - wHalf, yDeck - 0.85, z1, vCol, vCol);
      pushLine(spirePos, spireCol, vx + wHalf, yDeck, z0, vx + wHalf, yDeck - 0.85, z1, vCol, vCol);

      // Support piers every 2 segments
      if (s % 2 === 0) {
        pushLine(spirePos, spireCol, vx - wHalf * 0.75, 0, z0, vx - wHalf * 0.75, yDeck - 0.85, z0, vCol, vCol);
        pushLine(spirePos, spireCol, vx + wHalf * 0.75, 0, z0, vx + wHalf * 0.75, yDeck - 0.85, z0, vCol, vCol);
        pushLine(spirePos, spireCol, vx - wHalf * 0.75, yDeck * 0.45, z0, vx + wHalf * 0.75, yDeck * 0.45, z0, vCol, vCol);
      }
    }
  }

  const cityGeo = new THREE.BufferGeometry();
  cityGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cityGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  cityGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cityGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  cityGeo.setAttribute('aDim', new THREE.Float32BufferAttribute(dims, 2));
  cityGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  cityGeo.setIndex(indices);

  const cityMesh = new THREE.Mesh(cityGeo, cityMat);
  cityMesh.frustumCulled = false;
  chunkGroup.add(cityMesh);

  const spireGeo = new THREE.BufferGeometry();
  spireGeo.setAttribute('position', new THREE.Float32BufferAttribute(spirePos, 3));
  spireGeo.setAttribute('color', new THREE.Float32BufferAttribute(spireCol, 3));

  const spireLines = new THREE.LineSegments(spireGeo, spireMat);
  spireLines.frustumCulled = false;
  chunkGroup.add(spireLines);

  const bridges = [];
  if (hasBridge) {
    // Twin Magenta / Green Suspension Bridge Landmarks strictly outside |x| >= 20
    const leftBridge = buildSuspensionBridge(
      new THREE.Vector3(-104, 0, 12),
      new THREE.Vector3(-22, 0, -14),
      COLORS.MAGENTA,
      COLORS.CYAN,
      11.5,
      33.5,
      occMat
    );
    chunkGroup.add(leftBridge.group);
    bridges.push(leftBridge);

    const rightBridge = buildSuspensionBridge(
      new THREE.Vector3(22, 0, -14),
      new THREE.Vector3(104, 0, 12),
      COLORS.GREEN,
      COLORS.AMBER,
      12.0,
      34.5,
      occMat
    );
    chunkGroup.add(rightBridge.group);
    bridges.push(rightBridge);
  }

  return { group: chunkGroup, bridges };
}

// ============================================================================
// 5. STREAKING NEON AIRSHIPS (7 Wireframe Cruisers on CatmullRomCurve3 Splines)
// ============================================================================
function createAirshipModel(colorHex, scale) {
  const ship = new THREE.Group();
  const cMain = new THREE.Color(colorHex);
  const cBright = new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.45);

  const length = 7.4 * scale;
  const rx = 1.55 * scale;
  const ry = 1.35 * scale;

  const hullGeo = new THREE.SphereGeometry(1, 14, 9);
  hullGeo.scale(rx, ry, length * 0.5);
  const occMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2.0,
  });
  ship.add(new THREE.Mesh(hullGeo, occMat));

  const pos = [];
  const col = [];
  const rings = 9;
  const segs = 14;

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

  // Tail fins
  const zFinFront = -length * 0.18;
  const zFinBack = -length * 0.52;
  const finSpan = rx * 1.45;
  const fins = [
    [0, ry * 0.65, 0, ry * 1.55],
    [0, -ry * 0.65, 0, -ry * 1.35],
    [rx * 0.65, 0, finSpan, 0],
    [-rx * 0.65, 0, -finSpan, 0],
  ];
  for (let f = 0; f < fins.length; f++) {
    const [ix, iy, ox, oy] = fins[f];
    pushLine(pos, col, ix, iy, zFinFront, ox, oy, zFinBack * 0.88, cBright, cBright);
    pushLine(pos, col, ox, oy, zFinBack * 0.88, ox * 0.82, oy * 0.82, zFinBack, cMain, cMain);
    pushLine(pos, col, ox * 0.82, oy * 0.82, zFinBack, ix * 0.45, iy * 0.45, zFinBack * 0.94, cMain, cMain);
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wireGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

  const wireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  ship.add(new THREE.LineSegments(wireGeo, wireMat));
  return ship;
}

function createAirshipFleet() {
  const fleetGroup = new THREE.Group();

  const configs = [
    {
      color: COLORS.GREEN,
      scale: 1.35,
      period: 18.0,
      phase: 0.08,
      trailLen: 0.14,
      points: [
        new THREE.Vector3(-42, 42, -84),
        new THREE.Vector3(-6, 46, -74),
        new THREE.Vector3(34, 49, -70),
        new THREE.Vector3(78, 45, -88),
        new THREE.Vector3(48, 38, -118),
        new THREE.Vector3(-18, 36, -122),
        new THREE.Vector3(-76, 39, -104),
      ],
    },
    {
      color: COLORS.MAGENTA,
      scale: 0.95,
      period: 18.0,
      phase: 0.34,
      trailLen: 0.13,
      points: [
        new THREE.Vector3(-56, 34, -92),
        new THREE.Vector3(-14, 37, -84),
        new THREE.Vector3(24, 39, -82),
        new THREE.Vector3(64, 36, -100),
        new THREE.Vector3(28, 31, -124),
        new THREE.Vector3(-34, 30, -116),
      ],
    },
    {
      color: COLORS.AMBER,
      scale: 1.05,
      period: 18.0,
      phase: 0.62,
      trailLen: 0.12,
      points: [
        new THREE.Vector3(12, 44, -78),
        new THREE.Vector3(52, 47, -72),
        new THREE.Vector3(84, 42, -62),
        new THREE.Vector3(70, 35, -104),
        new THREE.Vector3(22, 37, -112),
        new THREE.Vector3(-12, 41, -94),
      ],
    },
    {
      color: COLORS.GREEN,
      scale: 0.72,
      period: 9.0,
      phase: 0.22,
      trailLen: 0.16,
      points: [
        new THREE.Vector3(-68, 28, -64),
        new THREE.Vector3(-24, 31, -56),
        new THREE.Vector3(28, 29, -62),
        new THREE.Vector3(72, 26, -76),
        new THREE.Vector3(32, 24, -100),
        new THREE.Vector3(-36, 25, -96),
      ],
    },
    {
      color: COLORS.MAGENTA,
      scale: 1.15,
      period: 18.0,
      phase: 0.78,
      trailLen: 0.14,
      points: [
        new THREE.Vector3(-82, 50, -66),
        new THREE.Vector3(-38, 53, -60),
        new THREE.Vector3(14, 54, -72),
        new THREE.Vector3(56, 51, -96),
        new THREE.Vector3(4, 48, -120),
        new THREE.Vector3(-64, 47, -102),
      ],
    },
    {
      color: COLORS.CYAN,
      scale: 0.8,
      period: 9.0,
      phase: 0.55,
      trailLen: 0.15,
      points: [
        new THREE.Vector3(-48, 52, -104),
        new THREE.Vector3(0, 55, -100),
        new THREE.Vector3(54, 53, -106),
        new THREE.Vector3(26, 49, -124),
        new THREE.Vector3(-28, 48, -122),
      ],
    },
    {
      color: COLORS.AMBER,
      scale: 0.85,
      period: 18.0,
      phase: 0.15,
      trailLen: 0.13,
      points: [
        new THREE.Vector3(8, 26, -50),
        new THREE.Vector3(46, 29, -44),
        new THREE.Vector3(76, 32, -62),
        new THREE.Vector3(58, 30, -94),
        new THREE.Vector3(16, 27, -92),
        new THREE.Vector3(-18, 25, -70),
      ],
    },
  ];

  const trailSegs = 20;
  const ships = [];

  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const curve = new THREE.CatmullRomCurve3(cfg.points, true, 'catmullrom', 0.5);
    const model = createAirshipModel(cfg.color, cfg.scale);
    fleetGroup.add(model);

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
      opacity: 0.30,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    fleetGroup.add(ribbonMesh);

    const streakVerts = new Float32Array(trailSegs * 2 * 2 * 3);
    const streakCols = new Float32Array(trailSegs * 2 * 2 * 3);
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakVerts, 3));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(streakCols, 3));
    const streakMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.74,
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

      let streakPtr = 0;
      for (let s = 0; s <= trailSegs; s++) {
        const frac = s / trailSegs;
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

        if (s > 0) {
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
// 6. SUBTLE HORIZON MANGA RADIAL SPEED-RAYS (Upper Sky Accent)
// ============================================================================
function createSkySpeedRays(rng) {
  const pos = [];
  const col = [];
  const cMagenta = new THREE.Color(COLORS.MAGENTA);
  const cGreen = new THREE.Color(COLORS.GREEN);
  const cCyan = new THREE.Color(COLORS.CYAN);
  const cCrimson = new THREE.Color(COLORS.CRIMSON);

  const originX = 0;
  const originY = 16;
  const originZ = -158;

  const rayCount = 44;
  for (let i = 0; i < rayCount; i++) {
    const angle = (i / (rayCount - 1)) * Math.PI;
    const jitter = (rng() - 0.5) * 0.035;
    const a = angle + jitter;
    const r0 = 28 + rng() * 34;
    const r1 = 110 + rng() * 65;

    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const x0 = originX + dx * r0;
    const y0 = originY + dy * r0;
    const x1 = originX + dx * r1;
    const y1 = originY + dy * r1;

    const baseCol = dx < -0.25 ? cMagenta : dx > 0.25 ? cGreen : rng() > 0.5 ? cCyan : cCrimson;
    const innerCol = baseCol.clone().multiplyScalar(0.18);
    const outerCol = baseCol.clone().multiplyScalar(0.75);
    pushLine(pos, col, x0, y0, originZ, x1, y1, originZ + 14, innerCol, outerCol);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  return { lines, mat };
}

// ============================================================================
// PUBLIC EXPORT: createWorldEnvironment(scene, seed = 20261126)
// ============================================================================
export function createWorldEnvironment(scene, seed = 20261126) {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'NeonRunnerWorldEnvironment';

  // 1. Infinite Perspective Speed-Line Floor
  const floor = createSpeedFloor();
  group.add(floor.mesh);

  // 2. Streaming / Wrapping Cyberpunk Skyscraper Canyon (5 chunks x 60u = 300u span)
  const { mat: cityMat, uniforms: cityUniforms } = createCityMaterial();
  const spireMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const occMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2.0,
  });

  const NUM_CHUNKS = 5;
  const TOTAL_SPAN = NUM_CHUNKS * CHUNK_LENGTH;
  const Z_MIN = -240.0;
  const chunks = [];
  const allBridges = [];

  for (let i = 0; i < NUM_CHUNKS; i++) {
    const chunkRng = mulberry32((seed + i * 7919) >>> 0);
    const chunk = createCityChunk(i, chunkRng, cityMat, spireMat, occMat);
    group.add(chunk.group);
    chunks.push(chunk);
    for (let b = 0; b < chunk.bridges.length; b++) {
      allBridges.push(chunk.bridges[b]);
    }
  }

  // 3. Streaking Neon Airships
  const fleet = createAirshipFleet();
  group.add(fleet.group);

  // 4. Upper Sky Manga Speed-Rays
  const skyRays = createSkySpeedRays(rng);
  group.add(skyRays.lines);

  if (scene) {
    scene.add(group);
  }

  function update(gameState = {}) {
    const distance = typeof gameState.distance === 'number' ? gameState.distance : 0;
    const speed = typeof gameState.speed === 'number' ? gameState.speed : BASE_SPEED;
    const simTime =
      typeof gameState.runTime === 'number'
        ? gameState.runTime
        : typeof gameState.simTime === 'number'
          ? gameState.simTime
          : distance / BASE_SPEED;

    const impactFlash = typeof gameState.impactFlash === 'number' ? gameState.impactFlash : 0;
    const agingAmount = typeof gameState.agingAmount === 'number' ? gameState.agingAmount : 0;
    const implosionAmount = typeof gameState.implosionAmount === 'number' ? gameState.implosionAmount : 0;
    const shatterAmount =
      typeof gameState.titanShatterAmount === 'number'
        ? gameState.titanShatterAmount
        : typeof gameState.shatterAmount === 'number'
          ? gameState.shatterAmount
          : 0;

    const playerX = typeof gameState.playerX === 'number' ? gameState.playerX : 0;
    const playerY = typeof gameState.playerY === 'number' ? gameState.playerY : 0;
    const titanMode = gameState.titanMode || 'hidden';
    const titanActive = titanMode !== 'hidden';
    const titanZ = typeof gameState.titanZ === 'number' ? gameState.titanZ : -36;

    const speedNorm = THREE.MathUtils.clamp((speed - BASE_SPEED) / Math.max(1, MAX_SPEED - BASE_SPEED), 0, 1);
    const speedIntensity = 0.72 + speedNorm * 0.85 + implosionAmount * 0.35;

    // Update speed floor uniforms
    floor.uniforms.uTime.value = simTime;
    floor.uniforms.uScroll.value = distance;
    floor.uniforms.uSpeedIntensity.value = speedIntensity;
    floor.uniforms.uImpactFlash.value = impactFlash;
    floor.uniforms.uAgingAmount.value = agingAmount;
    floor.uniforms.uImplosionAmount.value = implosionAmount;
    floor.uniforms.uShatterAmount.value = shatterAmount;
    floor.uniforms.uTitanActive.value = titanActive ? 1.0 : 0.0;
    floor.uniforms.uHeroPos.value.set(playerX, playerY, PLAYER_Z);
    floor.uniforms.uTitanPos.value.set(
      titanMode === 'chase' ? playerX * 0.65 : 0,
      0,
      titanMode === 'chase' ? 2.85 : titanZ
    );

    // Wrap city chunks along +Z seamlessly from Z_MIN (-240) to Z_MIN + TOTAL_SPAN (+60)
    for (let i = 0; i < NUM_CHUNKS; i++) {
      const rawOffset = (i * CHUNK_LENGTH + distance) % TOTAL_SPAN;
      const wrappedOffset = rawOffset < 0 ? rawOffset + TOTAL_SPAN : rawOffset;
      chunks[i].group.position.z = Z_MIN + wrappedOffset;
    }

    // Update city shader uniforms
    cityUniforms.uTime.value = simTime;
    cityUniforms.uImpactFlash.value = impactFlash;
    cityUniforms.uAgingAmount.value = agingAmount;
    cityUniforms.uImplosionAmount.value = implosionAmount;
    cityUniforms.uShatterAmount.value = shatterAmount;
    spireMat.opacity = Math.min(0.92, 0.74 + impactFlash * 0.16);

    // Update suspension bridge light-streamers
    for (let b = 0; b < allBridges.length; b++) {
      allBridges[b].update(simTime, impactFlash);
    }

    // Update airship fleet
    fleet.update(simTime, impactFlash);

    // Subtle sky speed-rays pulse (kept dark so sky stays pure #000000)
    skyRays.mat.opacity = Math.min(
      0.38,
      0.11 + speedNorm * 0.10 + implosionAmount * 0.14 + impactFlash * 0.16 + shatterAmount * 0.10
    );
  }

  // Initialize deterministic state
  update({ distance: 0, speed: BASE_SPEED, runTime: 0 });

  return { group, update };
}
