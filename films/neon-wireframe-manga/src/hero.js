import * as THREE from 'three';
import {
  mulberry32,
  createQuadWireframeMaterial,
  createMemoryShardMaterial,
  createHeroEmberMaterial,
  createEnergyCoreMaterial,
} from './shaders.js';

// =============================================================================
// PARAMETRIC ORGANIC SCULPTING HELPERS (CONTOUR-FOLLOWING QUAD TOPOLOGY)
// =============================================================================

/**
 * Builds a smooth parametric surface BufferGeometry with clean, monotonic UV
 * parameterization so createQuadWireframeMaterial renders organic, contour-
 * following manga quad topology instead of boxy primitives.
 *
 * evalFn(u, v, outVec): evaluates 3D point for u in [0,1], v in [0,1].
 * Standard convention: u sweeps around circumference (x = r*sin(a), z = r*cos(a))
 * and v runs bottom-to-top so (dp/du) x (dp/dv) points cleanly outward.
 */
function _heroCreateSculptedSurface(uSegs, vSegs, evalFn, options = {}) {
  const {
    closedU = true,
    uvScaleU = 1.0,
    uvScaleV = 1.0,
    uvOffsetU = 0.0,
    uvOffsetV = 0.0,
    flipWinding = false,
  } = options;

  const cols = uSegs + 1;
  const rows = vSegs + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const p = new THREE.Vector3();

  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = closedU && i === uSegs ? 0.0 : i / uSegs;
      const uCoord = i / uSegs;
      evalFn(u, v, p);

      const idx = j * cols + i;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;

      uvs[idx * 2] = uvOffsetU + uCoord * uvScaleU;
      uvs[idx * 2 + 1] = uvOffsetV + v * uvScaleV;
    }
  }

  const indices = [];
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * cols + i;
      const b = j * cols + (i + 1);
      const c = (j + 1) * cols + (i + 1);
      const d = (j + 1) * cols + i;
      if (flipWinding) {
        indices.push(a, c, b, a, d, c);
      } else {
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Stitch seam normals cleanly when closed around U so Fresnel rims are buttery smooth
  if (closedU) {
    const norm = geo.attributes.normal;
    const n0 = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    for (let j = 0; j <= vSegs; j++) {
      const i0 = j * cols;
      const i1 = j * cols + uSegs;
      n0.fromBufferAttribute(norm, i0);
      n1.fromBufferAttribute(norm, i1);
      n0.add(n1);
      if (n0.lengthSq() > 1e-6) {
        n0.normalize();
        norm.setXYZ(i0, n0.x, n0.y, n0.z);
        norm.setXYZ(i1, n0.x, n0.y, n0.z);
      }
    }
    norm.needsUpdate = true;
  }

  return geo;
}

/**
 * Attaches a real Three.js vertex morphTarget ('position') to a geometry
 * by running a deterministic deformation callback on every vertex.
 */
function _heroAttachAgingMorph(geo, deformFn) {
  const pos = geo.attributes.position;
  const target = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    deformFn(v, i);
    target[i * 3] = v.x;
    target[i * 3 + 1] = v.y;
    target[i * 3 + 2] = v.z;
  }
  geo.morphAttributes.position = [new THREE.BufferAttribute(target, 3)];
  return geo;
}

/**
 * Merges multiple indexed/non-indexed BufferGeometries (position, normal, uv)
 * plus optional morphAttributes.position[0] cleanly with zero external helpers.
 */
function _heroMergeGeometries(geometries) {
  let totalVerts = 0;
  let hasMorph = false;
  const normalized = geometries.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (!ng.attributes.normal) ng.computeVertexNormals();
    if (ng.morphAttributes.position && ng.morphAttributes.position.length > 0) {
      hasMorph = true;
    }
    totalVerts += ng.attributes.position.count;
    return ng;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const morphPos = hasMorph ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const ng of normalized) {
    const p = ng.attributes.position;
    const n = ng.attributes.normal;
    const u = ng.attributes.uv;
    const m = ng.morphAttributes.position ? ng.morphAttributes.position[0] : null;
    const cnt = p.count;

    positions.set(p.array, offset * 3);
    normals.set(n.array, offset * 3);
    if (u) {
      uvs.set(u.array, offset * 2);
    }
    if (morphPos) {
      morphPos.set(m ? m.array : p.array, offset * 3);
    }
    offset += cnt;
    ng.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (morphPos) {
    merged.morphAttributes.position = [new THREE.BufferAttribute(morphPos, 3)];
  }
  return merged;
}

/**
 * Builds a single organic, wind-swept curved anime hair lock (blade loft along
 * a smooth 3D spline with cupped diamond/crescent cross-section) PLUS a real
 * aging morph target that wilts, thins, and droops the lock under gravity.
 */
function _heroCreateCurvedHairLock(spec) {
  const {
    root,
    dir,
    sweep,
    curl = [0, 0, 0],
    len = 0.55,
    width = 0.11,
    thick = 0.055,
    droop = 0.45,
    uSegs = 6,
    vSegs = 9,
  } = spec;

  const p0 = new THREE.Vector3(root[0], root[1], root[2]);
  const d0 = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const sw = new THREE.Vector3(sweep[0], sweep[1], sweep[2]);
  const cr = new THREE.Vector3(curl[0], curl[1], curl[2]);

  // Evaluate centerline spline C(v) and aged wilted spline CAged(v)
  function evalCenter(v, aged, out) {
    const lenScale = aged ? 0.84 : 1.0;
    const sweepScale = aged ? 0.55 : 1.0;
    out
      .copy(p0)
      .addScaledVector(d0, len * lenScale * v)
      .addScaledVector(sw, sweepScale * Math.pow(v, 1.65))
      .addScaledVector(cr, sweepScale * Math.pow(v, 2.8));

    if (aged) {
      // Gravity wilt downward along -Y and limp collapse backward in head space
      out.y -= v * v * len * droop;
      out.z += v * 0.06;
      out.x *= 0.90;
    }
    return out;
  }

  // Precompute smooth parallel-transport frame along the lock
  const refUp = Math.abs(d0.y) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);

  function buildFrame(v, aged) {
    const c = evalCenter(v, aged, new THREE.Vector3());
    const eps = 0.02;
    const cNext = evalCenter(Math.min(1, v + eps), aged, new THREE.Vector3());
    const cPrev = evalCenter(Math.max(0, v - eps), aged, new THREE.Vector3());
    const tangent = cNext.sub(cPrev).normalize();
    let binormal = new THREE.Vector3().crossVectors(tangent, refUp);
    if (binormal.lengthSq() < 1e-5) {
      binormal.set(1, 0, 0);
    } else {
      binormal.normalize();
    }
    const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize();
    return { c, binormal, normal };
  }

  const baseFrames = [];
  const agedFrames = [];
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    baseFrames.push(buildFrame(v, false));
    agedFrames.push(buildFrame(v, true));
  }

  const cols = uSegs + 1;
  const rows = vSegs + 1;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const agedPositions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const pt = new THREE.Vector3();

  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    // Full-bodied manga hair lock curve tapering smoothly into a crisp swept tip
    const taper =
      v >= 0.999
        ? 0.002
        : Math.pow(1.0 - v, 0.58) * (0.86 + 0.36 * Math.sin(v * Math.PI * 0.75));

    const bf = baseFrames[j];
    const af = agedFrames[j];

    for (let i = 0; i <= uSegs; i++) {
      const u = i === uSegs ? 0.0 : i / uSegs;
      const a = u * Math.PI * 2;
      // Sculpted cupped manga hair-blade cross-section (sleek diamond + subtle hollow cup)
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const bCoord = sa * width * taper;
      const nCoord = (ca * thick - Math.abs(sa) * thick * 0.24) * taper;

      // Base vertex
      pt.copy(bf.c).addScaledVector(bf.binormal, bCoord).addScaledVector(bf.normal, nCoord);
      const idx = j * cols + i;
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;

      // Aged vertex (thinner, wilted)
      pt.copy(af.c)
        .addScaledVector(af.binormal, bCoord * 0.68)
        .addScaledVector(af.normal, nCoord * 0.66);
      agedPositions[idx * 3] = pt.x;
      agedPositions[idx * 3 + 1] = pt.y;
      agedPositions[idx * 3 + 2] = pt.z;

      uvs[idx * 2] = (i / uSegs) * 0.5;
      uvs[idx * 2 + 1] = v * 0.75;
    }
  }

  const indices = [];
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * cols + i;
      const b = j * cols + (i + 1);
      const c = (j + 1) * cols + (i + 1);
      const d = (j + 1) * cols + i;
      indices.push(a, c, b, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.morphAttributes.position = [new THREE.BufferAttribute(agedPositions, 3)];
  return geo;
}

/**
 * Builds a sculpted curved athletic sneaker / anime running boot (ZERO BoxGeometry!).
 * Parameterized from heel (v=0) to rounded toe tip (v=1) with curved arch, vamp,
 * ankle collar lip, rounded toe box, and contoured sole.
 */
function _heroCreateSneakerGeo() {
  return _heroCreateSculptedSurface(
    14,
    12,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a); // lateral (-X..+X)
      const ca = Math.cos(a); // vertical (-Y bottom sole .. +Y top instep)

      // Length runs from heel z = +0.135 (v=0) to toe z = -0.255 (v=1)
      const z = THREE.MathUtils.lerp(0.135, -0.255, v);

      // Smooth rounded endcaps at heel (v=0) and toe (v=1)
      const heelEnv = Math.pow(Math.sin(Math.min(1, v / 0.16) * Math.PI * 0.5), 0.65);
      const toeEnv = Math.pow(Math.sin(Math.min(1, (1 - v) / 0.24) * Math.PI * 0.5), 0.68);
      const endEnv = Math.max(0.008, heelEnv * toeEnv);

      // Anatomical foot width: snug heel -> slight arch narrow -> fuller forefoot -> sleek toe
      const halfW =
        (0.072 +
          0.024 * Math.sin(v * Math.PI * 0.92) +
          0.016 * Math.exp(-Math.pow((v - 0.66) / 0.22, 2))) *
        endEnv;

      // Top height profile: high ankle collar at heel/midfoot sloping gracefully down over vamp to toe
      const collarProfile = 0.065 * Math.exp(-Math.pow((v - 0.24) / 0.22, 2));
      const vampSlope = 0.072 * (1.0 - 0.62 * Math.pow(v, 1.35));
      const topH = (vampSlope + collarProfile) * endEnv;

      // Bottom sole profile: flat running sole with gentle mid-arch & athletic toe-spring curve
      const toeSpring = 0.028 * Math.pow(Math.max(0, (v - 0.70) / 0.30), 2.0);
      const midArch = 0.010 * Math.exp(-Math.pow((v - 0.44) / 0.16, 2));
      const soleBaseY = -0.155 + toeSpring + midArch;

      // Flatten bottom slightly so sole reads crisp, keep upper curved and organic
      let y;
      if (ca >= 0) {
        y = -0.065 + topH * Math.pow(ca, 0.85);
      } else {
        const downT = Math.pow(-ca, 0.62);
        y = THREE.MathUtils.lerp(-0.065, soleBaseY, downT);
      }

      // Slight midsole flare right near the sole edge
      const soleFlare = ca < -0.25 && ca > -0.82 ? 1.07 : 1.0;
      const x = sa * halfW * soleFlare;

      out.set(x, y, z);
    },
    { closedU: true, uvScaleU: 0.85, uvScaleV: 0.95 }
  );
}

/**
 * Builds a sculpted clenched anime fist (organic rounded palm + curved curled
 * finger ridge + sculpted tucked thumb) — ZERO BoxGeometry!
 */
function _heroCreateClenchedFistGeo(side) {
  const parts = [];

  // 1. Main curved hand / metacarpal palm & knuckle volume
  const palmGeo = _heroCreateSculptedSurface(
    12,
    10,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const env = Math.max(0.012, Math.sin(v * Math.PI));
      const envSmooth = Math.pow(env, 0.58);

      // Slight curvature across back of hand & prominent knuckle crest near v = 0.35
      const knuckleRidge = 1.0 + 0.18 * Math.exp(-Math.pow((v - 0.34) / 0.22, 2));
      const rx = 0.072 * envSmooth * knuckleRidge;
      const rz = 0.082 * envSmooth * (1.0 + 0.14 * Math.sin(v * Math.PI));
      const y = THREE.MathUtils.lerp(-0.155, 0.015, v);
      // Slight inward palm curl
      const curlZ = -0.016 * Math.sin(v * Math.PI);
      out.set(sa * rx, y, ca * rz + curlZ);
    },
    { closedU: true, uvScaleU: 0.65, uvScaleV: 0.6 }
  );
  parts.push(palmGeo);

  // 2. Sculpted curled finger-roll ridge tucked along front/bottom of fist
  const fingerRollGeo = _heroCreateSculptedSurface(
    10,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const env = Math.max(0.01, Math.pow(Math.sin(v * Math.PI), 0.55));
      const x = THREE.MathUtils.lerp(-0.068, 0.068, v);
      // Subtle 4-finger knuckle scallops along width
      const scallop = 1.0 + 0.08 * Math.cos(v * Math.PI * 8.0);
      const r = 0.036 * env * scallop;
      out.set(x, -0.105 + Math.cos(a) * r, -0.056 + Math.sin(a) * r * 0.92);
    },
    { closedU: true, uvScaleU: 0.45, uvScaleV: 0.55, flipWinding: true }
  );
  parts.push(fingerRollGeo);

  // 3. Sculpted thumb curved across the inner side of the curled fingers
  const thumbGeo = _heroCreateSculptedSurface(
    8,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const env = Math.max(0.01, Math.pow(Math.sin(v * Math.PI), 0.55));
      // Curves from inner wrist side (-side) across the curled fingers
      const cx = -side * (0.068 - v * 0.085);
      const cy = -0.035 - v * 0.075 - Math.sin(v * Math.PI) * 0.014;
      const cz = -0.020 - Math.sin(v * Math.PI * 0.85) * 0.068;
      const r = 0.028 * env;
      out.set(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r, cz + Math.cos(a) * r * 0.75);
    },
    { closedU: true, uvScaleU: 0.35, uvScaleV: 0.45 }
  );
  parts.push(thumbGeo);

  return _heroMergeGeometries(parts);
}

/**
 * Builds the 1,850-triangle Memory Shard buffer geometry for Act I peel/vortex
 * and Act III reverse-gravity implosion.
 */
function _heroCreateMemoryShardGeometry(count, rng) {
  const vertCount = count * 3;
  const positions = new Float32Array(vertCount * 3);
  const origins = new Float32Array(vertCount * 3);
  const seeds = new Float32Array(vertCount * 4);
  const corners = new Float32Array(vertCount * 3);
  const colorMix = new Float32Array(vertCount);

  const triCorners = [
    [0.0, 1.0, 0.0],
    [0.78, -0.58, 0.0],
    [-0.78, -0.58, 0.0],
  ];

  for (let i = 0; i < count; i++) {
    const ox = (rng() - 0.5) * 1.25;
    const oy = 0.45 + rng() * 2.35;
    const oz = 0.35 + rng() * 0.72;

    const s0 = rng();
    const s1 = rng();
    const s2 = rng();
    const s3 = 0.45 + rng() * 1.15;
    const cMix = rng() < 0.52 ? rng() * 0.35 : 0.65 + rng() * 0.35;
    const aspect = 0.7 + rng() * 0.9;

    for (let k = 0; k < 3; k++) {
      const vi = i * 3 + k;
      positions[vi * 3] = 0;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = 0;

      origins[vi * 3] = ox;
      origins[vi * 3 + 1] = oy;
      origins[vi * 3 + 2] = oz;

      seeds[vi * 4] = s0;
      seeds[vi * 4 + 1] = s1;
      seeds[vi * 4 + 2] = s2;
      seeds[vi * 4 + 3] = s3;

      corners[vi * 3] = triCorners[k][0];
      corners[vi * 3 + 1] = triCorners[k][1] * aspect;
      corners[vi * 3 + 2] = triCorners[k][2];

      colorMix[vi] = cMix;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aOriginOffset', new THREE.BufferAttribute(origins, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corners, 3));
  geo.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1));
  return geo;
}

/**
 * Builds 1,800 peaceful rising ember quads synchronized with hero bottom-to-top dissolve.
 */
function _heroCreateEmberGeometry(count, rng) {
  const vertCount = count * 6;
  const positions = new Float32Array(vertCount * 3);
  const bodyOffsets = new Float32Array(vertCount * 3);
  const seeds = new Float32Array(vertCount * 4);
  const quadUvs = new Float32Array(vertCount * 2);

  const qVerts = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let i = 0; i < count; i++) {
    const yNorm = rng();
    const y = 0.08 + yNorm * 3.15;
    let radX = 0.42;
    let radZ = 0.34;
    if (y > 2.35) {
      radX = 0.36;
      radZ = 0.36;
    } else if (y > 1.35) {
      radX = 0.65;
      radZ = 0.42;
    }
    const ang = rng() * Math.PI * 2;
    const r = Math.sqrt(rng());
    const bx = Math.cos(ang) * r * radX;
    const bz = Math.sin(ang) * r * radZ;

    const s0 = yNorm;
    const s1 = rng();
    const s2 = rng();
    const s3 = rng();

    for (let k = 0; k < 6; k++) {
      const vi = i * 6 + k;
      positions[vi * 3] = 0;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = 0;

      bodyOffsets[vi * 3] = bx;
      bodyOffsets[vi * 3 + 1] = y;
      bodyOffsets[vi * 3 + 2] = bz;

      seeds[vi * 4] = s0;
      seeds[vi * 4 + 1] = s1;
      seeds[vi * 4 + 2] = s2;
      seeds[vi * 4 + 3] = s3;

      quadUvs[vi * 2] = qVerts[k][0];
      quadUvs[vi * 2 + 1] = qVerts[k][1];
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aBodyOffset', new THREE.BufferAttribute(bodyOffsets, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('aQuadUv', new THREE.BufferAttribute(quadUvs, 2));
  return geo;
}

// =============================================================================
// BIOMECHANICAL FORWARD SPRINT GAIT EVALUATOR (PURE DETERMINISTIC FUNCTION)
// =============================================================================

/**
 * Analytic strictly-monotonic stride phase integral:
 * - Act I (0..4.0s): omega = 10.2 rad/s (~3.25 steps/s matching 5.0 u/s sprint)
 * - Act II (4.0..10.6s): smooth cosine deceleration 10.2 -> 7.8 rad/s so aging
 *   slows the cadence organically without ever reversing phase!
 */
function _heroComputeStridePhase(simTime) {
  const t = Math.max(0, simTime);
  if (t <= 4.0) {
    return 10.2 * t;
  }
  const D = 6.6;
  const u = Math.min(t - 4.0, D);
  const rampIntegral = 9.0 * u + 1.2 * (D / Math.PI) * Math.sin((Math.PI * u) / D);
  const post = Math.max(0, t - 10.6);
  return 10.2 * 4.0 + rampIntegral + 7.8 * post;
}

/**
 * Evaluates biomechanically accurate FORWARD running leg kinematics at phase `phi`
 * for a hero facing `-Z` (moving forward toward `-Z`):
 *
 * Sign conventions in Three.js right-handed space for downward limbs (0, -L, 0):
 * - hipWorldX > 0: thigh forward (-Z); hipWorldX < 0: thigh backward (+Z)
 * - kneeX <= 0 ALWAYS: knee bends strictly BACKWARD (+Z, heel toward glutes)
 * - ankleX > 0: dorsiflex (toe up); ankleX < 0: plantarflex (toe push-off)
 *
 * Cycle phases:
 * - phi = 0.00*2PI (0.00 rad): Foot strike ahead of hip (hipWorldX ~ +0.62, knee ~ -0.22),
 *   ALREADY sweeping backward (d(hip)/dphi < 0) so ground contact drives hero forward!
 * - phi = 0.00..0.40*2PI: Stance / Push-off — foot low skimming ground while sweeping
 *   strictly backward toward +Z (dz/dphi > 0)!
 * - phi = 0.42*2PI (2.64 rad): Full toe-off behind body (hipWorldX ~ -0.74, knee ~ -0.26,
 *   ankle plantarflexed).
 * - phi = 0.45..0.85*2PI: Swing / Recovery — knee folds deeply backward (kneeX down to
 *   -1.60 rad), tucking heel high off the ground while thigh drives rapidly forward (-Z,
 *   dz/dphi < 0) into explosive high-knee lift (+0.86 rad)!
 * - phi = 0.85..1.00*2PI: Terminal swing — shin extends forward into active paw-back!
 */
function _heroEvalSprintLeg(phi, agingAmount) {
  const strideScale = 1.0 - agingAmount * 0.22;

  // Thigh world angle: high athletic knee drive (~ +1.04 rad) around phi = 5.30 (0.84*2PI),
  // sweeping steadily backward through foot strike (phi=0, +0.64) & mid-stance (phi=1.1)
  // down to full backward extension (~ -0.78) at toe-off (phi = 2.60 = 0.41*2PI).
  const hipBase = 0.14 + 0.84 * Math.cos(phi + 0.72) - 0.11 * Math.sin(2.0 * (phi + 0.72));
  const hipWorldX = hipBase * strideScale + agingAmount * 0.04;

  // Knee flexion (STRICTLY NEGATIVE — bends ONLY backward!):
  // Deepest tuck centered at mid-to-late swing (phi = 4.68 rad = 0.745*2PI) so the
  // foot stays lifted cleanly above the ground throughout the ENTIRE forward swing!
  const swingBell = Math.pow(0.5 + 0.5 * Math.cos(phi - 4.68), 1.75);
  // Subtle shock-absorbing stance knee cushion centered at mid-stance (phi = 1.10 rad)
  const stanceBell = Math.pow(0.5 + 0.5 * Math.cos(phi - 1.10), 3.4);
  const swingDepth = 1.56 - agingAmount * 0.24;
  const stanceFlex = 0.16 + agingAmount * 0.18;
  const kneeX = -(0.14 + swingDepth * swingBell + stanceFlex * stanceBell);

  // Ankle pitch: flat/dorsiflexed on strike & swing, crisp plantarflex push-off at toe-off!
  const shinWorldX = hipWorldX + kneeX;
  const stanceMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 0.95), 2.4);
  const pushOffMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 2.55), 3.5);
  const swingMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 4.85), 2.0);
  const ankleX =
    -shinWorldX * 0.68 * stanceMask - 0.52 * pushOffMask + 0.36 * swingMask;

  return { hipWorldX, kneeX, ankleX };
}

/**
 * Creates the sculpted organic Cyan Wireframe Anime Hero (~3.2 units tall) with:
 * - Sculpted curved anime head, jawline, brow, slanted glowing eyes & fierce grin
 * - 32 sweeping curved anime hair locks (cyan + inner amber streaks) with aging morphs
 * - Athletic contoured inner amber shirt + flowing draped open-front cyan jacket & curved lapels
 * - Anatomical sculpted limbs (thighs, knees, calves, sleeves, forearms, clenched fists, sneakers)
 * - Curved glowing cyan katana in right hand & clenched revenge fist in left hand
 * - Biomechanically verified forward sprint animation & full Act I-III choreography
 * - 1,850 Act I/III memory shard triangles & 1,800 Act III peaceful rising embers
 */
export function createHero(scene) {
  const rng = mulberry32(4201337);

  const group = new THREE.Group();
  group.name = 'WireframeHero';

  const rigRoot = new THREE.Group();
  group.add(rigRoot);

  const wireMaterials = [];
  const morphMeshes = [];

  function makeWireMat(opts) {
    const mat = createQuadWireframeMaterial({
      dissolveMinY: -0.1,
      dissolveMaxY: 3.45,
      ...opts,
    });
    wireMaterials.push(mat);
    return mat;
  }

  const matCyanMain = makeWireMat({
    colorA: 0x00f5ff,
    colorB: 0x00a8ff,
    agingColor: 0xe0e8ff,
    gridFreq: [12, 12],
    lineWidth: 0.086,
    intensity: 1.06,
    fresnelBoost: 0.48,
  });

  const matCyanHair = makeWireMat({
    colorA: 0x00f5ff,
    colorB: 0x33e8ff,
    agingColor: 0xe4ecff,
    gridFreq: [10, 12],
    lineWidth: 0.092,
    intensity: 1.15,
    fresnelBoost: 0.54,
    doubleSided: true,
  });

  const matAmberAccent = makeWireMat({
    colorA: 0xff8800,
    colorB: 0xffaa11,
    agingColor: 0xdce4f5,
    gridFreq: [11, 11],
    lineWidth: 0.088,
    intensity: 1.08,
    fresnelBoost: 0.46,
    doubleSided: true,
  });

  const matCyanJacket = makeWireMat({
    colorA: 0x00f5ff,
    colorB: 0x00b8ff,
    agingColor: 0xe0e8ff,
    gridFreq: [16, 14],
    lineWidth: 0.084,
    intensity: 1.08,
    fresnelBoost: 0.50,
    doubleSided: true,
  });

  const matFaceCyan = makeWireMat({
    colorA: 0x00f5ff,
    colorB: 0x44d8ff,
    agingColor: 0xe2eaff,
    gridFreq: [14, 12],
    lineWidth: 0.078,
    intensity: 0.98,
    fresnelBoost: 0.45,
  });

  const matEyeGlow = makeWireMat({
    colorA: 0x60ffff,
    colorB: 0xd8ffff,
    agingColor: 0xeef6ff,
    gridFreq: [4, 4],
    lineWidth: 0.14,
    intensity: 1.48,
    fresnelBoost: 0.35,
    solidFill: 0.86,
    doubleSided: true,
  });

  const matKatanaBlade = makeWireMat({
    colorA: 0x00f5ff,
    colorB: 0x88ffff,
    agingColor: 0xe8f2ff,
    gridFreq: [6, 22],
    lineWidth: 0.095,
    intensity: 1.32,
    fresnelBoost: 0.55,
    solidFill: 0.14,
    doubleSided: true,
  });

  // ---------------------------------------------------------------------------
  // 1. SCULPTED PELVIS, CURVED WAIST BELT, FLOWING SASH & ANATOMICAL LEGS
  // ---------------------------------------------------------------------------
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 1.44, 0);
  rigRoot.add(pelvis);

  // Contoured anatomical pelvis / hips saddle
  const pelvisGeo = _heroCreateSculptedSurface(
    16,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = THREE.MathUtils.lerp(-0.15, 0.13, v);
      // Curved hip flare at mid-pelvis tapering cleanly toward waist and upper thighs
      const hipCurve = 1.0 + 0.16 * Math.sin(v * Math.PI);
      const gluteBump = ca > 0 ? 0.042 * ca * ca * Math.sin(v * Math.PI) : 0;
      const rx = 0.245 * hipCurve;
      const rz = 0.185 * hipCurve;
      out.set(sa * rx, y, ca * rz + gluteBump);
    },
    { closedU: true, uvScaleU: 1.0, uvScaleV: 0.45 }
  );
  _heroAttachAgingMorph(pelvisGeo, (v) => {
    v.x *= 0.86;
    v.z *= 0.86;
  });
  const pelvisMesh = new THREE.Mesh(pelvisGeo, matCyanMain);
  pelvisMesh.morphTargetInfluences = [0];
  morphMeshes.push(pelvisMesh);
  pelvis.add(pelvisMesh);

  // Curved beveled amber waist belt
  const beltGeo = _heroCreateSculptedSurface(
    18,
    6,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const bevel = 1.0 + 0.075 * Math.sin(v * Math.PI);
      const y = 0.045 + v * 0.09;
      // Slight athletic forward dip at front buckle (-Z)
      const frontDip = ca < 0 ? -0.018 * (-ca) : 0;
      out.set(sa * 0.258 * bevel, y + frontDip, ca * 0.205 * bevel);
    },
    { closedU: true, uvScaleU: 1.1, uvScaleV: 0.28 }
  );
  _heroAttachAgingMorph(beltGeo, (v) => {
    v.x *= 0.85;
    v.z *= 0.85;
  });
  const beltMesh = new THREE.Mesh(beltGeo, matAmberAccent);
  beltMesh.morphTargetInfluences = [0];
  morphMeshes.push(beltMesh);
  pelvis.add(beltMesh);

  // Flowing curved anime belt sash ribbon trailing off left hip (ZERO BoxGeometry!)
  const sashPivot = new THREE.Group();
  sashPivot.position.set(-0.20, 0.07, 0.18);
  pelvis.add(sashPivot);

  const sashGeo = _heroCreateSculptedSurface(
    6,
    14,
    (u, v, out) => {
      const across = (u - 0.5) * 2.0; // -1..+1 across ribbon width
      const len = 1.02;
      const z = v * len;
      // Graceful tapered ribbon widening gently then coming to a sharp manga pennant tip
      const width = 0.056 * (0.85 + 0.35 * Math.sin(v * Math.PI * 0.78)) * Math.pow(1.0 - v * 0.82, 0.6);
      // Organic sinusoidal wind-flutter S-wave along the cloth strap
      const waveY = 0.055 * Math.sin(v * Math.PI * 1.9) * v;
      const waveX = -0.065 * Math.sin(v * Math.PI * 1.25) * v;
      const twist = 0.35 * Math.sin(v * Math.PI * 1.5);
      const localX = across * width * Math.cos(twist);
      const localY = across * width * Math.sin(twist) + 0.008 * Math.cos(across * Math.PI * 0.5);
      out.set(waveX + localX, waveY + localY, z);
    },
    { closedU: false, uvScaleU: 0.35, uvScaleV: 1.15 }
  );
  _heroAttachAgingMorph(sashGeo, (v) => {
    // Heavily droops down under age/fatigue
    v.y -= v.z * 0.46;
    v.x *= 0.72;
  });
  const sashMesh = new THREE.Mesh(sashGeo, matAmberAccent);
  sashMesh.morphTargetInfluences = [0];
  morphMeshes.push(sashMesh);
  sashPivot.add(sashMesh);

  // Sculpted anatomical legs (curved draped wireframe pants + knee dome + calf taper + rolled cuff + sculpted sneaker!)
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.165, -0.06, 0);
    pelvis.add(hip);

    // Sculpted thigh (v=0 at knee y=-0.66, v=1 at hip y=0.02)
    const thighGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.66, 0.02, v);

        // Anatomical quad & hamstring fullness tapering cleanly into knee
        const quadCurve = ca < 0 ? 0.028 * (-ca) * Math.sin(v * Math.PI) : 0;
        const hamCurve = ca > 0 ? 0.022 * ca * Math.sin(Math.pow(v, 0.85) * Math.PI) : 0;
        // Subtle draped manga pant crease waves
        const clothFold = 0.009 * Math.sin(a * 3.0 + v * 5.0) * (1.0 - v * 0.5);

        const baseR = THREE.MathUtils.lerp(0.118, 0.172, Math.pow(v, 0.72));
        const rx = baseR * 0.96 + clothFold;
        const rz = baseR * 1.04 + quadCurve + hamCurve + clothFold;
        // Slight outer-thigh curve
        const xShift = side * 0.014 * Math.sin(v * Math.PI);
        out.set(sa * rx + xShift, y, ca * rz);
      },
      { closedU: true, uvScaleU: 1.0, uvScaleV: 1.0 }
    );
    _heroAttachAgingMorph(thighGeo, (v) => {
      v.x *= 0.80;
      v.z *= 0.80;
    });
    const thigh = new THREE.Mesh(thighGeo, matCyanMain);
    thigh.morphTargetInfluences = [0];
    morphMeshes.push(thigh);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.66, 0);
    hip.add(knee);

    // Smooth sculpted knee cap / fabric joint dome so bending to -1.6 rad stays completely seamless
    const kneeDomeGeo = _heroCreateSculptedSurface(
      12,
      8,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const phi = (v - 0.5) * Math.PI;
        const r = 0.118 * Math.cos(phi);
        const patella = Math.cos(a) < 0 ? 0.018 * (-Math.cos(a)) * Math.cos(phi) : 0;
        out.set(Math.sin(a) * r, Math.sin(phi) * 0.105, Math.cos(a) * (r + patella));
      },
      { closedU: true, uvScaleU: 0.75, uvScaleV: 0.45 }
    );
    _heroAttachAgingMorph(kneeDomeGeo, (v) => {
      v.x *= 0.84;
      v.z *= 0.84;
    });
    const kneeDome = new THREE.Mesh(kneeDomeGeo, matCyanMain);
    kneeDome.morphTargetInfluences = [0];
    morphMeshes.push(kneeDome);
    knee.add(kneeDome);

    // Sculpted calf / lower trouser (v=0 at ankle y=-0.62, v=1 at knee y=0.0)
    const shinGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.62, 0.0, v);

        // Prominent anatomical gastrocnemius calf curve on +Z back & slim tapered ankle
        const calfSwelling =
          ca > 0 ? 0.044 * ca * Math.exp(-Math.pow((v - 0.64) / 0.26, 2)) : 0;
        // Subtle baggy anime trouser blousing gather right above rolled cuff (v ~ 0.18)
        const pantBlouse = 0.022 * Math.exp(-Math.pow((v - 0.19) / 0.12, 2));
        const clothRipple = 0.008 * Math.cos(a * 4.0 - v * 6.0) * (1.0 - v * 0.4);

        const baseR = THREE.MathUtils.lerp(0.088, 0.122, Math.pow(v, 0.62)) + pantBlouse;
        const rx = baseR * 0.94 + clothRipple;
        const rz = baseR * 1.02 + calfSwelling + clothRipple;
        // Subtle anterior shin curve
        const zOff = 0.012 * Math.sin(v * Math.PI);
        out.set(sa * rx, y, ca * rz + zOff);
      },
      { closedU: true, uvScaleU: 0.95, uvScaleV: 0.95 }
    );
    _heroAttachAgingMorph(shinGeo, (v) => {
      v.x *= 0.82;
      v.z *= 0.82;
    });
    const shin = new THREE.Mesh(shinGeo, matCyanMain);
    shin.morphTargetInfluences = [0];
    morphMeshes.push(shin);
    knee.add(shin);

    // Sculpted rolled trouser cuff (rounded toroidal cloth fold)
    const cuffGeo = _heroCreateSculptedSurface(
      14,
      6,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const bulge = Math.sin(v * Math.PI);
        const r = 0.098 + 0.024 * bulge;
        const y = -0.60 + v * 0.095;
        out.set(Math.sin(a) * r, y, Math.cos(a) * r * 1.05);
      },
      { closedU: true, uvScaleU: 0.85, uvScaleV: 0.25 }
    );
    const cuff = new THREE.Mesh(cuffGeo, matCyanJacket);
    knee.add(cuff);

    // Sculpted curved amber athletic sneaker
    const ankle = new THREE.Group();
    ankle.position.set(0, -0.62, 0);
    knee.add(ankle);

    const bootGeo = _heroCreateSneakerGeo();
    const boot = new THREE.Mesh(bootGeo, matAmberAccent);
    ankle.add(boot);

    return { hip, knee, ankle };
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // ---------------------------------------------------------------------------
  // 2. SPINE, ATHLETIC INNER AMBER SHIRT & BILLOWING OPEN-FRONT CYAN JACKET
  // ---------------------------------------------------------------------------
  const spine = new THREE.Group();
  spine.position.set(0, 0.11, 0);
  pelvis.add(spine);

  // Sculpted athletic inner amber shirt (contoured chest, lats, waist taper, cloth wrinkles!)
  const torsoGeo = _heroCreateSculptedSurface(
    18,
    14,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = v * 0.82;

      // V-taper athletic ribcage: narrow waist -> broad sculpted chest/lats -> curved shoulders
      const vTaper = 0.78 + 0.42 * Math.sin(Math.pow(v, 0.82) * Math.PI * 0.86);
      const shoulderDome = v > 0.86 ? Math.cos(((v - 0.86) / 0.14) * Math.PI * 0.42) : 1.0;

      // Subtle anatomical pectoral chest contour (-Z) & upper back contour (+Z)
      const pecSwell =
        ca < 0
          ? 0.036 * Math.pow(-ca, 1.4) * Math.exp(-Math.pow((v - 0.68) / 0.22, 2))
          : 0;
      const backCurve =
        ca > 0 ? 0.028 * ca * Math.exp(-Math.pow((v - 0.72) / 0.25, 2)) : 0;
      // Subtle diagonal shirt drape creases near lower waist (matches reference orange tee!)
      const shirtCrease = 0.008 * Math.sin(a * 3.0 + v * 9.0) * (1.0 - v * 0.65);

      const rx = 0.268 * vTaper * shoulderDome + shirtCrease;
      const rz = (0.195 * (0.85 + 0.22 * Math.sin(v * Math.PI * 0.9)) + pecSwell + backCurve) * shoulderDome;

      // Natural human spinal S-curve along Z
      const spineS = -0.022 * Math.sin(v * Math.PI * 1.15);
      out.set(sa * rx, y, ca * rz + spineS);
    },
    { closedU: true, uvScaleU: 1.1, uvScaleV: 1.05 }
  );
  _heroAttachAgingMorph(torsoGeo, (v) => {
    const t = THREE.MathUtils.clamp(v.y / 0.82, 0, 1);
    // Aged morph: gaunt narrower ribcage, sunken concave chest, curved hunched spine
    v.x *= 0.79;
    v.z = v.z * 0.80 - t * t * 0.26;
    v.y -= t * 0.10;
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, matAmberAccent);
  torsoMesh.morphTargetInfluences = [0];
  morphMeshes.push(torsoMesh);
  spine.add(torsoMesh);

  // Shared parametric evaluation for the flowing open-front cyan jacket shell
  // theta in [-0.73*PI, +0.73*PI] leaves a clean athletic opening at the front (-Z)!
  const JACKET_HALF_ARC = Math.PI * 0.73;

  function evalJacketPoint(theta, v, out) {
    const sa = Math.sin(theta);
    const ca = Math.cos(theta);
    const y = -0.10 + v * 0.96; // hem dips organically past belt to y = -0.10, yoke up to y = 0.86

    // Upper shoulder drape & torso curve
    const yokeTaper = v > 0.84 ? Math.cos(((v - 0.84) / 0.16) * Math.PI * 0.34) : 1.0;
    const chestFull = 0.92 + 0.18 * Math.sin(v * Math.PI * 0.88);

    // Dynamic wind-swept bottom hem flare (stronger at the back & open front corners!)
    const hemT = Math.pow(Math.max(0, 1.0 - v), 1.48);
    const backWeight = Math.pow(0.5 + 0.5 * ca, 1.3);
    const edgeWeight = Math.pow(Math.abs(theta) / JACKET_HALF_ARC, 2.2);

    // Multi-frequency organic cloth-drape ripples along hem
    const drapeWave =
      (0.044 * Math.sin(theta * 5.0) + 0.026 * Math.cos(theta * 9.0 + 0.55)) *
      Math.pow(1.0 - v, 1.25);

    const rx = (0.335 * chestFull + hemT * (0.14 + 0.09 * edgeWeight) + drapeWave * 0.7) * yokeTaper;
    const rz = (0.255 * chestFull + hemT * (0.16 + 0.12 * backWeight) + drapeWave) * yokeTaper;

    // Billow backward (+Z) into the slipstream and flare open lapels subtly outward
    const billowBackZ = hemT * (0.20 + 0.24 * backWeight) - 0.02 * Math.sin(v * Math.PI);
    const edgeLiftY = hemT * 0.055 * backWeight;

    out.set(sa * rx, y + edgeLiftY, ca * rz + billowBackZ);
    return out;
  }

  const jacketParts = [];

  // 2a. Flowing draped open-front jacket shell
  const jShellGeo = _heroCreateSculptedSurface(
    20,
    14,
    (u, v, out) => {
      const theta = THREE.MathUtils.lerp(-JACKET_HALF_ARC, JACKET_HALF_ARC, u);
      evalJacketPoint(theta, v, out);
    },
    { closedU: false, uvScaleU: 1.25, uvScaleV: 1.05 }
  );
  _heroAttachAgingMorph(jShellGeo, (v) => {
    const t = THREE.MathUtils.clamp((v.y + 0.10) / 0.96, 0, 1);
    // Aged: jacket loses wind buoyancy, sags heavily downward and inward around hunched torso
    v.x *= 0.82;
    v.y -= (1.0 - t) * 0.20 + t * 0.08;
    v.z = v.z * 0.76 - t * t * 0.24;
  });
  jacketParts.push(jShellGeo);

  // 2b. Sculpted flared standing anime collar wrapping back & sides of neck (open at -Z front!)
  const collarGeo = _heroCreateSculptedSurface(
    16,
    6,
    (u, v, out) => {
      const theta = THREE.MathUtils.lerp(-Math.PI * 0.76, Math.PI * 0.76, u);
      const sa = Math.sin(theta);
      const ca = Math.cos(theta);
      // Collar sweeps higher at back/sides and curves cleanly outward at top lip
      const backLift = 0.055 * (0.5 + 0.5 * ca);
      const y = 0.81 + v * (0.20 + backLift);
      const outFlare = 0.048 * Math.pow(v, 1.35);
      const rx = 0.225 + outFlare;
      const rz = 0.205 + outFlare;
      out.set(sa * rx, y, ca * rz + 0.015 * v);
    },
    { closedU: false, uvScaleU: 0.95, uvScaleV: 0.35 }
  );
  _heroAttachAgingMorph(collarGeo, (v) => {
    v.x *= 0.86;
    v.y -= 0.12;
    v.z -= 0.25;
  });
  jacketParts.push(collarGeo);

  const jacketMesh = new THREE.Mesh(_heroMergeGeometries(jacketParts), matCyanJacket);
  jacketMesh.morphTargetInfluences = [0];
  morphMeshes.push(jacketMesh);
  spine.add(jacketMesh);

  // 2c. Sculpted curved amber lapel & hem trim bands flush with open jacket edges (ZERO BoxGeometry!)
  const lapelParts = [];
  const _pEdge = new THREE.Vector3();
  const _pIn = new THREE.Vector3();
  const _tDir = new THREE.Vector3();

  for (const side of [-1, 1]) {
    const edgeTheta = side * JACKET_HALF_ARC;
    const innerTheta = side * (JACKET_HALF_ARC - 0.14);
    const lapelGeo = _heroCreateSculptedSurface(
      4,
      14,
      (u, v, out) => {
        evalJacketPoint(edgeTheta, v, _pEdge);
        evalJacketPoint(innerTheta, v, _pIn);
        // Curved rolled lapel fold slightly outward from the open jacket front edge
        _tDir.subVectors(_pEdge, _pIn).normalize();
        const roll = Math.sin(u * Math.PI);
        const strip = (u - 0.35) * 0.068;
        out.copy(_pEdge).addScaledVector(_tDir, strip);
        out.z -= roll * 0.022;
        out.x += side * roll * 0.014;
      },
      { closedU: false, uvScaleU: 0.28, uvScaleV: 1.0, flipWinding: side < 0 }
    );
    _heroAttachAgingMorph(lapelGeo, (v) => {
      const t = THREE.MathUtils.clamp((v.y + 0.10) / 0.96, 0, 1);
      v.x *= 0.82;
      v.y -= (1.0 - t) * 0.20 + t * 0.08;
      v.z = v.z * 0.76 - t * t * 0.24;
    });
    lapelParts.push(lapelGeo);
  }
  const lapelMesh = new THREE.Mesh(_heroMergeGeometries(lapelParts), matAmberAccent);
  lapelMesh.morphTargetInfluences = [0];
  morphMeshes.push(lapelMesh);
  spine.add(lapelMesh);

  // ---------------------------------------------------------------------------
  // 3. SCULPTED ANIME HEAD, FACE, EXPRESSIVE EYES/BROWS/GRIN & CURVED HAIR LOCKS
  // ---------------------------------------------------------------------------
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.84, -0.02);
  spine.add(headPivot);

  // Sculpted anatomical neck (sternocleidomastoid taper flaring smoothly into collarbones)
  const neckGeo = _heroCreateSculptedSurface(
    12,
    6,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = -0.02 + v * 0.21;
      const flare = 1.0 + 0.34 * Math.pow(1.0 - v, 2.0);
      const r = 0.088 * flare;
      // Subtle forward cervical angle
      const zTilt = -0.024 * v;
      out.set(sa * r * 1.02, y, ca * r * 0.96 + zTilt);
    },
    { closedU: true, uvScaleU: 0.65, uvScaleV: 0.35 }
  );
  _heroAttachAgingMorph(neckGeo, (v) => {
    v.x *= 0.85;
    v.z -= 0.08;
    v.y -= 0.04;
  });
  const neckMesh = new THREE.Mesh(neckGeo, matAmberAccent);
  neckMesh.morphTargetInfluences = [0];
  morphMeshes.push(neckMesh);
  headPivot.add(neckMesh);

  // Sculpted Anime Cranium, Cheekbones, Nose Bridge & Tapered V-Chin (NOT a raw sphere!)
  const headGeo = _heroCreateSculptedSurface(
    20,
    16,
    (u, v, out) => {
      const a = u * Math.PI * 2; // a = 0 -> +Z back, a = PI -> -Z face front
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const lat = (v - 0.5) * Math.PI; // -PI/2 chin pole .. +PI/2 crown pole
      const cLat = Math.cos(lat);
      const sLat = Math.sin(lat);

      let x = sa * cLat * 0.255;
      let y = sLat * 0.295;
      let z = ca * cLat * 0.268;

      const frontMask = Math.max(0, -ca); // 1.0 at center of face (-Z)

      // 1. Tapered anime V-jawline & pointed chin below cheekbones (sLat < 0)
      if (sLat < 0) {
        const jawT = -sLat; // 0..1
        // Narrow jaw cleanly into crisp anime chin
        x *= 1.0 - Math.pow(jawT, 1.15) * 0.52;
        // Pull chin subtly forward toward -Z
        z -= frontMask * Math.pow(jawT, 1.2) * 0.048;
        // Elongate chin slightly for expressive anime proportions
        y *= 1.08;
      } else {
        // Full rounded cranium & slightly contoured temples
        const templeIndent =
          Math.pow(Math.abs(sa), 2.5) * Math.exp(-Math.pow((sLat - 0.25) / 0.28, 2));
        x *= 1.04 - templeIndent * 0.07;
        // Gentle occipital fullness at back of skull
        if (ca > 0) z += ca * 0.025 * Math.sin(sLat * Math.PI);
      }

      // 2. Sculpted anime cheekbones & subtle eye-socket recess
      const cheekMask =
        Math.pow(Math.abs(sa), 1.4) * frontMask * Math.exp(-Math.pow((sLat + 0.14) / 0.24, 2));
      x += Math.sign(sa) * cheekMask * 0.020;
      z -= cheekMask * 0.015;

      const eyeSocketMask =
        Math.exp(-Math.pow((Math.abs(sa) - 0.42) / 0.22, 2)) *
        frontMask *
        Math.exp(-Math.pow((sLat - 0.04) / 0.16, 2));
      z += eyeSocketMask * 0.018;

      // 3. Subtle brow ridge & crisp manga nose bridge along center front (-Z)
      const noseCenter = Math.pow(frontMask, 14.0);
      const noseProfile = Math.exp(-Math.pow((sLat + 0.12) / 0.17, 2));
      z -= noseCenter * noseProfile * 0.036;

      const browProfile = Math.exp(-Math.pow((sLat - 0.22) / 0.12, 2));
      z -= Math.pow(frontMask, 2.0) * browProfile * 0.016;

      out.set(x, y + 0.355, z);
    },
    { closedU: true, uvScaleU: 1.05, uvScaleV: 1.0 }
  );
  _heroAttachAgingMorph(headGeo, (v) => {
    const relY = v.y - 0.355;
    if (relY < 0.05) {
      // Gaunter sunken cheeks & sharper weathered jawline
      v.x *= 0.84;
    }
    v.y -= 0.075;
    v.z -= 0.145;
  });
  const headMesh = new THREE.Mesh(headGeo, matFaceCyan);
  headMesh.morphTargetInfluences = [0];
  morphMeshes.push(headMesh);
  headPivot.add(headMesh);

  // Subtle sculpted anime ears on +/-X sides of head
  const earParts = [];
  for (const side of [-1, 1]) {
    const earGeo = _heroCreateSculptedSurface(
      8,
      8,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const env = Math.max(0.01, Math.pow(Math.sin(v * Math.PI), 0.6));
        const y = 0.295 + v * 0.125;
        const flareX = side * (0.238 + 0.042 * env * (0.5 + 0.5 * Math.cos(a)));
        const z = 0.018 + Math.sin(a) * 0.036 * env + v * 0.018;
        out.set(flareX, y, z);
      },
      { closedU: true, uvScaleU: 0.35, uvScaleV: 0.4, flipWinding: side < 0 }
    );
    _heroAttachAgingMorph(earGeo, (v) => {
      v.x *= 0.88;
      v.y -= 0.075;
      v.z -= 0.145;
    });
    earParts.push(earGeo);
  }
  const earsMesh = new THREE.Mesh(_heroMergeGeometries(earParts), matFaceCyan);
  earsMesh.morphTargetInfluences = [0];
  morphMeshes.push(earsMesh);
  headPivot.add(earsMesh);

  // Fierce glowing curved anime eyes, sculpted angled brows & expressive battle grin (on -Z face)
  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 0.355, 0);
  headPivot.add(faceGroup);

  for (const side of [-1, 1]) {
    // Curved almond anime eye hugging the face contour
    const eyeGeo = _heroCreateSculptedSurface(
      8,
      6,
      (u, v, out) => {
        const sx = (u - 0.5) * 2.0; // -1..+1 across eye width
        const sy = (v - 0.5) * 2.0; // -1..+1 height
        const almond = Math.sqrt(Math.max(0.02, 1.0 - sx * sx * 0.92));
        // Fierce inner slant downward toward nose bridge
        const slant = -side * sx * 0.014;
        const lx = side * 0.095 + sx * 0.062;
        const ly = 0.012 + sy * 0.036 * almond + slant;
        // Wrap smoothly over curved cheek/socket surface on -Z
        const lz = -0.248 + (lx * lx) * 1.15 + (ly * ly) * 0.85;
        out.set(lx, ly, lz);
      },
      { closedU: false, uvScaleU: 0.4, uvScaleV: 0.4, flipWinding: true }
    );
    const eye = new THREE.Mesh(eyeGeo, matEyeGlow);
    faceGroup.add(eye);

    // Sculpted tapered curved anime brow ridge (ZERO BoxGeometry!)
    const browGeo = _heroCreateSculptedSurface(
      8,
      4,
      (u, v, out) => {
        const t = u; // 0 inner bridge -> 1 outer temple
        const h = (v - 0.5) * 2.0;
        const taper = 0.55 + 0.45 * Math.sin(t * Math.PI);
        const lx = side * (0.032 + t * 0.132);
        // Fierce downward furrow toward inner nose bridge, sweeping up toward temples
        const ly = 0.056 + Math.pow(t, 0.85) * 0.044 + h * 0.012 * taper;
        const lz = -0.258 + (lx * lx) * 1.25 + (ly * ly) * 0.65;
        out.set(lx, ly, lz);
      },
      { closedU: false, uvScaleU: 0.35, uvScaleV: 0.2, flipWinding: side > 0 }
    );
    const brow = new THREE.Mesh(browGeo, matCyanHair);
    faceGroup.add(brow);
  }

  // Sculpted curved open anime battle grin (D-shaped manga mouth curving along lower jaw)
  const mouthGeo = _heroCreateSculptedSurface(
    10,
    5,
    (u, v, out) => {
      const sx = (u - 0.5) * 2.0; // -1..+1
      const env = Math.max(0.02, 1.0 - sx * sx);
      const topY = -0.108 + sx * sx * 0.014;
      const botY = -0.108 - 0.052 * Math.pow(env, 0.72);
      const lx = sx * 0.074;
      const ly = THREE.MathUtils.lerp(botY, topY, v);
      const lz = -0.236 + lx * lx * 1.65 + (ly + 0.11) * (ly + 0.11) * 1.2;
      out.set(lx, ly, lz);
    },
    { closedU: false, uvScaleU: 0.45, uvScaleV: 0.28, flipWinding: true }
  );
  const mouth = new THREE.Mesh(mouthGeo, matEyeGlow);
  faceGroup.add(mouth);

  // Iconic Sweeping Curved Anime Hair (24 curved cyan locks + 10 inner amber streak locks!)
  const cyanLocks = [];
  const amberLocks = [];

  const hairLockSpecs = [
    // --- Sweeping upper crown plumes (fuller manga blades curving up, out, and back!) ---
    { root: [0.0, 0.56, 0.02], dir: [0.0, 0.88, 0.46], sweep: [0.02, 0.05, 0.28], curl: [0, -0.08, 0.12], len: 0.52, width: 0.148, thick: 0.068, droop: 0.52, amber: false },
    { root: [0.10, 0.54, 0.03], dir: [0.48, 0.80, 0.34], sweep: [0.22, 0.04, 0.26], curl: [0.10, -0.09, 0.10], len: 0.50, width: 0.142, thick: 0.064, droop: 0.50, amber: false },
    { root: [-0.10, 0.54, 0.03], dir: [-0.48, 0.80, 0.34], sweep: [-0.22, 0.04, 0.26], curl: [-0.10, -0.09, 0.10], len: 0.50, width: 0.142, thick: 0.064, droop: 0.50, amber: false },
    { root: [0.17, 0.49, 0.01], dir: [0.78, 0.58, 0.24], sweep: [0.26, 0.0, 0.24], curl: [0.10, -0.10, 0.10], len: 0.49, width: 0.136, thick: 0.062, droop: 0.48, amber: false },
    { root: [-0.17, 0.49, 0.01], dir: [-0.78, 0.58, 0.24], sweep: [-0.26, 0.0, 0.24], curl: [-0.10, -0.10, 0.10], len: 0.49, width: 0.136, thick: 0.062, droop: 0.48, amber: false },
    { root: [0.06, 0.57, -0.07], dir: [0.24, 0.90, 0.34], sweep: [0.12, 0.03, 0.28], curl: [0.05, -0.06, 0.10], len: 0.48, width: 0.132, thick: 0.060, droop: 0.52, amber: false },
    { root: [-0.06, 0.57, -0.07], dir: [-0.24, 0.90, 0.34], sweep: [-0.12, 0.03, 0.28], curl: [-0.05, -0.06, 0.10], len: 0.48, width: 0.132, thick: 0.060, droop: 0.52, amber: false },

    // --- Signature wide windswept side tufts flaring dramatically out & back ---
    { root: [0.22, 0.42, -0.02], dir: [0.92, 0.32, 0.20], sweep: [0.24, -0.06, 0.26], curl: [0.08, -0.10, 0.10], len: 0.47, width: 0.132, thick: 0.058, droop: 0.46, amber: false },
    { root: [-0.22, 0.42, -0.02], dir: [-0.92, 0.32, 0.20], sweep: [-0.24, -0.06, 0.26], curl: [-0.08, -0.10, 0.10], len: 0.47, width: 0.132, thick: 0.058, droop: 0.46, amber: false },
    { root: [0.22, 0.33, 0.03], dir: [0.92, 0.04, 0.38], sweep: [0.20, -0.10, 0.24], curl: [0.06, -0.09, 0.08], len: 0.43, width: 0.120, thick: 0.054, droop: 0.44, amber: false },
    { root: [-0.22, 0.33, 0.03], dir: [-0.92, 0.04, 0.38], sweep: [-0.20, -0.10, 0.24], curl: [-0.06, -0.09, 0.08], len: 0.43, width: 0.120, thick: 0.054, droop: 0.44, amber: false },
    { root: [0.20, 0.25, 0.08], dir: [0.80, -0.22, 0.56], sweep: [0.14, -0.12, 0.20], curl: [0.03, -0.08, 0.06], len: 0.37, width: 0.108, thick: 0.048, droop: 0.40, amber: false },
    { root: [-0.20, 0.25, 0.08], dir: [-0.80, -0.22, 0.56], sweep: [-0.14, -0.12, 0.20], curl: [-0.03, -0.08, 0.06], len: 0.37, width: 0.108, thick: 0.048, droop: 0.40, amber: false },

    // --- Sweeping layered back & nape slipstream locks (fuller sculpted manga silhouette!) ---
    { root: [0.0, 0.51, 0.14], dir: [0.0, 0.54, 0.84], sweep: [0.0, -0.02, 0.30], curl: [0, -0.12, 0.12], len: 0.50, width: 0.152, thick: 0.068, droop: 0.54, amber: false },
    { root: [0.14, 0.47, 0.15], dir: [0.40, 0.42, 0.82], sweep: [0.18, -0.05, 0.26], curl: [0.07, -0.11, 0.10], len: 0.46, width: 0.140, thick: 0.062, droop: 0.50, amber: false },
    { root: [-0.14, 0.47, 0.15], dir: [-0.40, 0.42, 0.82], sweep: [-0.18, -0.05, 0.26], curl: [-0.07, -0.11, 0.10], len: 0.46, width: 0.140, thick: 0.062, droop: 0.50, amber: false },
    { root: [0.0, 0.38, 0.20], dir: [0.0, 0.08, 0.99], sweep: [0.0, -0.12, 0.26], curl: [0, -0.14, 0.08], len: 0.43, width: 0.138, thick: 0.060, droop: 0.48, amber: false },
    { root: [0.14, 0.34, 0.18], dir: [0.44, -0.02, 0.90], sweep: [0.16, -0.12, 0.22], curl: [0.06, -0.10, 0.08], len: 0.39, width: 0.126, thick: 0.056, droop: 0.44, amber: false },
    { root: [-0.14, 0.34, 0.18], dir: [-0.44, -0.02, 0.90], sweep: [-0.16, -0.12, 0.22], curl: [-0.06, -0.10, 0.08], len: 0.39, width: 0.126, thick: 0.056, droop: 0.44, amber: false },
    { root: [0.0, 0.24, 0.20], dir: [0.0, -0.32, 0.95], sweep: [0.0, -0.14, 0.20], curl: [0, -0.08, 0.06], len: 0.35, width: 0.120, thick: 0.052, droop: 0.42, amber: false },

    // --- Curved sweeping anime forehead bangs (framing face & eyes cleanly!) ---
    { root: [0.0, 0.56, -0.16], dir: [0.04, -0.78, -0.62], sweep: [0.04, -0.06, 0.08], curl: [0.03, -0.03, 0.04], len: 0.30, width: 0.078, thick: 0.034, droop: 0.34, amber: false },
    { root: [0.10, 0.55, -0.16], dir: [0.30, -0.76, -0.58], sweep: [0.08, -0.05, 0.08], curl: [0.04, -0.03, 0.04], len: 0.32, width: 0.082, thick: 0.036, droop: 0.34, amber: false },
    { root: [-0.10, 0.55, -0.16], dir: [-0.30, -0.76, -0.58], sweep: [-0.08, -0.05, 0.08], curl: [-0.04, -0.03, 0.04], len: 0.32, width: 0.082, thick: 0.036, droop: 0.34, amber: false },
    { root: [0.18, 0.50, -0.11], dir: [0.58, -0.68, -0.44], sweep: [0.10, -0.04, 0.12], curl: [0.05, -0.04, 0.05], len: 0.35, width: 0.086, thick: 0.038, droop: 0.36, amber: false },
    { root: [-0.18, 0.50, -0.11], dir: [-0.58, -0.68, -0.44], sweep: [-0.10, -0.04, 0.12], curl: [-0.05, -0.04, 0.05], len: 0.35, width: 0.086, thick: 0.038, droop: 0.36, amber: false },

    // --- Warm Amber inner curved hair streaks (matching reference orange highlights!) ---
    { root: [0.14, 0.49, -0.05], dir: [0.64, 0.72, 0.24], sweep: [0.18, 0.0, 0.20], curl: [0.06, -0.07, 0.07], len: 0.39, width: 0.092, thick: 0.044, droop: 0.46, amber: true },
    { root: [-0.14, 0.49, -0.05], dir: [-0.64, 0.72, 0.24], sweep: [-0.18, 0.0, 0.20], curl: [-0.06, -0.07, 0.07], len: 0.39, width: 0.092, thick: 0.044, droop: 0.46, amber: true },
    { root: [0.20, 0.38, 0.01], dir: [0.90, 0.24, 0.36], sweep: [0.18, -0.06, 0.20], curl: [0.05, -0.07, 0.07], len: 0.38, width: 0.088, thick: 0.042, droop: 0.44, amber: true },
    { root: [-0.20, 0.38, 0.01], dir: [-0.90, 0.24, 0.36], sweep: [-0.18, -0.06, 0.20], curl: [-0.05, -0.07, 0.07], len: 0.38, width: 0.088, thick: 0.042, droop: 0.44, amber: true },
    { root: [0.07, 0.56, -0.05], dir: [0.32, 0.88, 0.34], sweep: [0.12, 0.02, 0.22], curl: [0.05, -0.06, 0.08], len: 0.40, width: 0.095, thick: 0.044, droop: 0.48, amber: true },
    { root: [-0.07, 0.56, -0.05], dir: [-0.32, 0.88, 0.34], sweep: [-0.12, 0.02, 0.22], curl: [-0.05, -0.06, 0.08], len: 0.40, width: 0.095, thick: 0.044, droop: 0.48, amber: true },
    { root: [0.10, 0.42, 0.16], dir: [0.36, 0.26, 0.90], sweep: [0.12, -0.06, 0.20], curl: [0.04, -0.08, 0.08], len: 0.37, width: 0.088, thick: 0.042, droop: 0.44, amber: true },
    { root: [-0.10, 0.42, 0.16], dir: [-0.36, 0.26, 0.90], sweep: [-0.12, -0.06, 0.20], curl: [-0.04, -0.08, 0.08], len: 0.37, width: 0.088, thick: 0.042, droop: 0.44, amber: true },
    { root: [0.0, 0.53, 0.11], dir: [0.0, 0.68, 0.72], sweep: [0.0, 0.0, 0.24], curl: [0, -0.08, 0.08], len: 0.40, width: 0.096, thick: 0.044, droop: 0.48, amber: true },
    { root: [0.0, 0.30, 0.20], dir: [0.0, -0.10, 0.99], sweep: [0.0, -0.10, 0.18], curl: [0, -0.08, 0.06], len: 0.33, width: 0.084, thick: 0.040, droop: 0.42, amber: true },
  ];

  for (const s of hairLockSpecs) {
    const g = _heroCreateCurvedHairLock(s);
    if (s.amber) amberLocks.push(g);
    else cyanLocks.push(g);
  }

  const hairCyanMesh = new THREE.Mesh(_heroMergeGeometries(cyanLocks), matCyanHair);
  hairCyanMesh.morphTargetInfluences = [0];
  morphMeshes.push(hairCyanMesh);
  headPivot.add(hairCyanMesh);

  const hairAmberMesh = new THREE.Mesh(_heroMergeGeometries(amberLocks), matAmberAccent);
  hairAmberMesh.morphTargetInfluences = [0];
  morphMeshes.push(hairAmberMesh);
  headPivot.add(hairAmberMesh);

  // ---------------------------------------------------------------------------
  // 4. SCULPTED ARMS: LEFT CLENCHED REVENGE FIST + RIGHT TRAILING CYAN KATANA
  // ---------------------------------------------------------------------------
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.355, 0.72, -0.01);
    spine.add(shoulder);

    // Sculpted deltoid jacket shoulder cap + contoured upper sleeve (v=0 elbow y=-0.49, v=1 shoulder y=0.07)
    const upperGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.49, 0.07, v);

        // Rounded deltoid shoulder puff at top tapering through sculpted bicep/tricep to elbow
        const capEnv = v > 0.82 ? Math.cos(((v - 0.82) / 0.18) * Math.PI * 0.46) : 1.0;
        const deltoidPuff = 0.036 * Math.exp(-Math.pow((v - 0.78) / 0.18, 2));
        const sleeveFold = 0.010 * Math.sin(a * 3.0 + v * 6.0) * (1.0 - v * 0.35);
        const baseR = (THREE.MathUtils.lerp(0.104, 0.138, v) + deltoidPuff) * capEnv;

        const rx = baseR * 0.96 + sleeveFold;
        const rz = baseR * 1.04 + sleeveFold;
        out.set(sa * rx, y, ca * rz);
      },
      { closedU: true, uvScaleU: 0.9, uvScaleV: 0.85 }
    );
    _heroAttachAgingMorph(upperGeo, (v) => {
      v.x *= 0.82;
      v.z *= 0.82;
    });
    const upper = new THREE.Mesh(upperGeo, matCyanJacket);
    upper.morphTargetInfluences = [0];
    morphMeshes.push(upper);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.49, 0);
    shoulder.add(elbow);

    // Smooth rounded elbow sleeve dome
    const elbowDomeGeo = _heroCreateSculptedSurface(
      12,
      6,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const phi = (v - 0.5) * Math.PI;
        const r = 0.102 * Math.cos(phi);
        out.set(Math.sin(a) * r, Math.sin(phi) * 0.088, Math.cos(a) * r);
      },
      { closedU: true, uvScaleU: 0.65, uvScaleV: 0.35 }
    );
    elbow.add(new THREE.Mesh(elbowDomeGeo, matCyanJacket));

    // Upper forearm pushed-up cyan jacket sleeve with rolled cuff flare (y = -0.25 .. 0.0)
    const foreSleeveGeo = _heroCreateSculptedSurface(
      14,
      8,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const y = THREE.MathUtils.lerp(-0.25, 0.0, v);
        // Rolled jacket cuff bulge right at v = 0.16
        const cuffRoll = 0.024 * Math.exp(-Math.pow((v - 0.16) / 0.14, 2));
        const fold = 0.008 * Math.cos(a * 4.0 - v * 5.0);
        const r = THREE.MathUtils.lerp(0.106, 0.104, v) + cuffRoll + fold;
        out.set(Math.sin(a) * r, y, Math.cos(a) * r * 1.03);
      },
      { closedU: true, uvScaleU: 0.85, uvScaleV: 0.5 }
    );
    _heroAttachAgingMorph(foreSleeveGeo, (v) => {
      v.x *= 0.84;
      v.z *= 0.84;
    });
    const foreSleeve = new THREE.Mesh(foreSleeveGeo, matCyanJacket);
    foreSleeve.morphTargetInfluences = [0];
    morphMeshes.push(foreSleeve);
    elbow.add(foreSleeve);

    // Sculpted anatomical amber forearm (brachioradialis muscle swell tapering sleekly to wrist!)
    const foreAmberGeo = _heroCreateSculptedSurface(
      12,
      10,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.50, -0.20, v);
        // Fuller muscular upper forearm tapering smoothly into sleek oval wrist
        const muscleSwell = 0.022 * Math.sin(Math.pow(v, 0.8) * Math.PI);
        const baseR = THREE.MathUtils.lerp(0.056, 0.088, Math.pow(v, 0.65)) + muscleSwell;
        const rx = baseR * 0.94;
        const rz = baseR * 1.06;
        out.set(sa * rx, y, ca * rz);
      },
      { closedU: true, uvScaleU: 0.75, uvScaleV: 0.6 }
    );
    _heroAttachAgingMorph(foreAmberGeo, (v) => {
      v.x *= 0.80;
      v.z *= 0.80;
    });
    const foreAmber = new THREE.Mesh(foreAmberGeo, matAmberAccent);
    foreAmber.morphTargetInfluences = [0];
    morphMeshes.push(foreAmber);
    elbow.add(foreAmber);

    const hand = new THREE.Group();
    hand.position.set(0, -0.50, 0);
    elbow.add(hand);

    // Sculpted clenched anime fist (ZERO BoxGeometry!)
    const fistGeo = _heroCreateClenchedFistGeo(side);
    const fistMesh = new THREE.Mesh(fistGeo, matAmberAccent);
    hand.add(fistMesh);

    return { shoulder, elbow, hand };
  }

  // Left arm (-X): clenched revenge fist thrust forward!
  const leftArm = buildArm(-1);
  const leftFistAnchor = new THREE.Object3D();
  leftFistAnchor.position.set(0, -0.08, -0.06);
  leftArm.hand.add(leftFistAnchor);

  // Act III Fist Energy Singularity Sphere + Outer Halo Ring around left fist
  const fistCoreMat = createEnergyCoreMaterial({
    colorInner: 0xd8ffff,
    colorOuter: 0x00f5ff,
    colorAccent: 0xff00aa,
  });
  const fistCoreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 3), fistCoreMat);
  fistCoreMesh.visible = false;
  leftFistAnchor.add(fistCoreMesh);

  const fistAuraMat = createQuadWireframeMaterial({
    colorA: 0x00f5ff,
    colorB: 0xff00aa,
    gridFreq: [10, 6],
    lineWidth: 0.10,
    intensity: 0.95,
    fresnelBoost: 0.45,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });
  const fistAuraShell = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), fistAuraMat);
  fistAuraShell.visible = false;
  leftFistAnchor.add(fistAuraShell);

  // Right arm (+X): gripping glowing sleek curved cyan katana blade trailing behind!
  const rightArm = buildArm(1);
  const katanaGroup = new THREE.Group();
  katanaGroup.position.set(0, -0.08, -0.02);
  katanaGroup.rotation.set(Math.PI * 0.56, 0.0, 0.14);
  rightArm.hand.add(katanaGroup);

  // Sculpted slightly oval curved tsuka (wrapped katana hilt)
  const hiltGeo = _heroCreateSculptedSurface(
    10,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const y = -0.36 + v * 0.44;
      const waist = 1.0 - 0.08 * Math.sin(v * Math.PI);
      out.set(Math.sin(a) * 0.022 * waist, y, Math.cos(a) * 0.032 * waist);
    },
    { closedU: true, uvScaleU: 0.4, uvScaleV: 0.7 }
  );
  katanaGroup.add(new THREE.Mesh(hiltGeo, matAmberAccent));

  // Sculpted beveled tsuba (oval handguard)
  const tsubaGeo = _heroCreateSculptedSurface(
    14,
    6,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const rScale = Math.pow(Math.sin(v * Math.PI), 0.35);
      const y = 0.072 + v * 0.026;
      out.set(Math.sin(a) * 0.082 * rScale, y, Math.cos(a) * 0.098 * rScale);
    },
    { closedU: true, uvScaleU: 0.55, uvScaleV: 0.2 }
  );
  katanaGroup.add(new THREE.Mesh(tsubaGeo, matAmberAccent));

  // True curved single-edged shinogi-zukuri katana blade loft (~1.96 units long)
  const bladeGeo = _heroCreateSculptedSurface(
    8,
    22,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = 0.095 + v * 1.96;

      // Graceful sori curve along spine + sharp kissaki tip taper
      const soriZ = Math.pow(v, 1.85) * 0.155;
      const tipTaper = v > 0.82 ? Math.pow((1.0 - v) / 0.18, 0.72) : 1.0 - v * 0.14;
      const widthZ = 0.046 * Math.max(0.01, tipTaper);
      const thickX = 0.015 * Math.max(0.01, tipTaper);

      // Sharp cutting edge (ca < 0) vs flat-ish mune spine (ca > 0)
      const edgePinch = ca < 0 ? 0.25 : 0.92;
      const x = sa * thickX * (0.45 + 0.55 * edgePinch);
      const z = ca * widthZ + soriZ;
      out.set(x, y, z);
    },
    { closedU: true, uvScaleU: 0.65, uvScaleV: 1.0 }
  );
  katanaGroup.add(new THREE.Mesh(bladeGeo, matKatanaBlade));

  // ---------------------------------------------------------------------------
  // 5. WORLD-SPACE GPU PARTICLE SYSTEMS (MEMORY SHARDS + PEACEFUL EMBERS)
  // ---------------------------------------------------------------------------
  const memoryShardGeo = _heroCreateMemoryShardGeometry(1850, rng);
  const memoryShardMat = createMemoryShardMaterial();
  const memoryShardsMesh = new THREE.Mesh(memoryShardGeo, memoryShardMat);
  memoryShardsMesh.frustumCulled = false;
  memoryShardsMesh.renderOrder = 4;

  const emberGeo = _heroCreateEmberGeometry(1800, rng);
  const emberMat = createHeroEmberMaterial();
  const embersMesh = new THREE.Mesh(emberGeo, emberMat);
  embersMesh.frustumCulled = false;
  embersMesh.renderOrder = 5;

  const fistWorldPos = new THREE.Vector3(0, 1.8, 31.5);

  if (scene) {
    scene.add(group);
    scene.add(memoryShardsMesh);
    scene.add(embersMesh);
  }

  function smooth(edge0, edge1, x) {
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function update(state) {
    const t = state.t ?? 0;
    const simTime = state.simTime ?? t;
    const heroPos = state.heroPos || group.position;
    const shedAmount = clamp01(state.shedAmount ?? 0);
    const agingAmount = clamp01(state.agingAmount ?? 0);
    const implosionAmount = clamp01(state.implosionAmount ?? 0);
    const impactFlash = clamp01(state.impactFlash ?? 0);
    const emberAmount = clamp01(state.emberAmount ?? 0);

    group.position.copy(heroPos);

    // -------------------------------------------------------------------------
    // Phase Weights (100% deterministic from t and simTime)
    // -------------------------------------------------------------------------
    const coilWeight = smooth(11.0, 12.6, t) * (1.0 - smooth(12.8, 13.45, t));
    const lungeWeight = smooth(12.75, 13.52, t) * (1.0 - smooth(14.25, 15.05, t));
    const calmWeight = smooth(14.55, 15.4, t);
    const sprintWeight = 1.0 - smooth(10.85, 11.75, t);

    // Monotonic forward sprint phase integral (NEVER slows down or reverses!)
    const stridePhase = _heroComputeStridePhase(simTime);
    const leftSprint = _heroEvalSprintLeg(stridePhase, agingAmount);
    const rightSprint = _heroEvalSprintLeg(stridePhase + Math.PI, agingAmount);

    // Exact lowest foot vertical reach during sprint so the stance sole skims y = 0.00..0.05!
    // Vertical reach from pelvis origin down to sole bottom:
    //   hipOffset(0.06) + thigh(0.66)*cos(hipWorld) + shin(0.62)*cos(hipWorld + knee) + sole(0.15)
    const lReachY =
      0.06 +
      0.66 * Math.cos(leftSprint.hipWorldX) +
      0.62 * Math.cos(leftSprint.hipWorldX + leftSprint.kneeX) +
      0.15;
    const rReachY =
      0.06 +
      0.66 * Math.cos(rightSprint.hipWorldX) +
      0.62 * Math.cos(rightSprint.hipWorldX + rightSprint.kneeX) +
      0.15;
    const maxStanceReach = Math.max(lReachY, rReachY);

    // Flight-phase vertical spring lift (peaks between mid-stances, lowest on mid-stance!)
    // Mid-stance occurs around stridePhase ~ 1.05 + k*PI -> cos(2*(phi - 1.05)) is +1 at mid-stance, -1 at flight!
    const flightLift = (0.5 - 0.5 * Math.cos(2.0 * (stridePhase - 1.05))) * (0.14 - agingAmount * 0.05);
    const sprintPelvisY = maxStanceReach + flightLift;

    // Grounded pelvic tilt (small so legs stay grounded!) + deep forward lean & Act II hunch on spine!
    const sprintPelvisPitch = -0.10 - agingAmount * 0.08;
    const sprintSpinePitch = -0.26 - agingAmount * 0.54; // athletic forward lean -> heavy aged hunch!

    // Opposite hip/shoulder counter-twist synced to leg forward drive:
    // When left leg drives forward (leftSprint.hipWorldX > rightSprint.hipWorldX),
    // pelvis twists slightly -Y (left hip advances toward -Z) & spine counter-twists +Y (right shoulder advances)!
    const legDelta = leftSprint.hipWorldX - rightSprint.hipWorldX; // >0 when left leg is ahead
    const sprintPelvisYaw = -legDelta * 0.14 * (1.0 - agingAmount * 0.25);
    const sprintSpineYaw = legDelta * 0.18 * (1.0 - agingAmount * 0.25);
    const sprintPelvisRoll = -legDelta * 0.045;

    // Coiled revenge pose -> airborne lunge super-punch -> calm serene aftermath
    const jumpY = lungeWeight * 2.15 + coilWeight * 0.14;
    const lungeZ = -lungeWeight * 1.95;

    rigRoot.position.set(0, jumpY, lungeZ);
    rigRoot.rotation.set(0, 0, 0);

    // Pelvis transform
    pelvis.position.y =
      sprintPelvisY * sprintWeight +
      1.18 * coilWeight +
      1.48 * lungeWeight +
      1.44 * calmWeight;
    pelvis.rotation.x =
      sprintPelvisPitch * sprintWeight +
      -0.22 * coilWeight +
      -0.32 * lungeWeight +
      0.04 * calmWeight;
    pelvis.rotation.y =
      sprintPelvisYaw * sprintWeight +
      0.34 * coilWeight +
      -0.28 * lungeWeight +
      0.0 * calmWeight;
    pelvis.rotation.z = sprintPelvisRoll * sprintWeight;

    // Spine lean, hunch & athletic counter-twist
    // Note: in coil, +Y draws left punching shoulder back (+Z); in lunge, -Y drives left fist powerfully forward (-Z)!
    spine.rotation.x =
      sprintSpinePitch * sprintWeight +
      -0.46 * coilWeight +
      -0.28 * lungeWeight +
      (0.10 - agingAmount * 0.14) * calmWeight;
    spine.rotation.y =
      sprintSpineYaw * sprintWeight +
      0.26 * coilWeight +
      -0.26 * lungeWeight +
      0.0 * calmWeight;

    // Head compensates spine lean so fierce glowing eyes lock straight onto the Crimson Titan!
    const totalTorsoPitch = pelvis.rotation.x + spine.rotation.x;
    headPivot.rotation.x =
      (-totalTorsoPitch * 0.84 + 0.06) * sprintWeight +
      0.58 * coilWeight +
      0.46 * lungeWeight +
      0.34 * calmWeight;
    headPivot.rotation.y =
      -(sprintPelvisYaw + sprintSpineYaw) * 0.72 * sprintWeight +
      -0.46 * coilWeight +
      0.44 * lungeWeight;

    // -------------------------------------------------------------------------
    // Arms: Authentic Opposite Arm-Leg Counter-Swing (Elbows bend STRICTLY forward > 0!)
    // -------------------------------------------------------------------------
    // Left arm (-X, clenched revenge fist): pumps OPPOSITE the left leg!
    // When right leg drives forward (legDelta < 0), left arm drives powerfully forward (+X rot -> -Z)!
    // When left leg drives forward (legDelta > 0), left arm pulls back (-X rot -> +Z)!
    const armAmp = 1.0 - agingAmount * 0.25;
    const leftShoulderX_sprint = 0.22 - legDelta * 0.56 * armAmp;
    const leftElbowX_sprint = 1.05 + Math.max(0, -legDelta) * 0.38;

    leftArm.shoulder.rotation.set(
      leftShoulderX_sprint * sprintWeight +
        0.48 * coilWeight +
        2.02 * lungeWeight +
        0.12 * calmWeight,
      0.10 * sprintWeight +
        0.65 * coilWeight +
        -0.24 * lungeWeight,
      (-0.16 - agingAmount * 0.06) * sprintWeight +
        -0.32 * coilWeight +
        -0.10 * lungeWeight +
        -0.12 * calmWeight
    );
    leftArm.elbow.rotation.set(
      leftElbowX_sprint * sprintWeight +
        1.62 * coilWeight +
        0.08 * lungeWeight +
        0.24 * calmWeight,
      0,
      0
    );

    // Right arm (+X, trailing glowing cyan katana): controlled anime ninja-sprint sweep
    // Damped shoulder/elbow swing + wrist counter-pitch keep the 1.96u blade trailing cleanly
    // backward-and-outward beside the right hip with zero floor-stabbing or torso/head clipping!
    const rightShoulderX_sprint = -0.50 + legDelta * 0.13 * armAmp;
    const rightElbowX_sprint = 0.26 + Math.max(0, legDelta) * 0.11;

    rightArm.shoulder.rotation.set(
      rightShoulderX_sprint * sprintWeight +
        -0.88 * coilWeight +
        -1.08 * lungeWeight +
        -0.16 * calmWeight,
      -0.24 * sprintWeight +
        -0.38 * coilWeight +
        -0.44 * lungeWeight,
      (0.50 + Math.abs(legDelta) * 0.04) * sprintWeight +
        0.56 * coilWeight +
        0.72 * lungeWeight +
        0.24 * calmWeight
    );
    rightArm.elbow.rotation.set(
      rightElbowX_sprint * sprintWeight +
        0.42 * coilWeight +
        0.24 * lungeWeight +
        0.28 * calmWeight,
      0,
      0
    );

    // Counter-pitch right wrist/katana against cumulative torso+arm pitch so blade stays
    // steadily swept backward (+Z) and slightly outward (+X) at safe height above floor!
    const rightArmPitchSum =
      pelvis.rotation.x +
      spine.rotation.x +
      rightArm.shoulder.rotation.x +
      rightArm.elbow.rotation.x;
    // Target world-space katana pitch ~1.62 rad (trailing slightly downward/level toward +Z)
    const katanaDesiredPitch =
      (1.58 + agingAmount * 0.08) * sprintWeight +
      1.66 * coilWeight +
      1.52 * lungeWeight +
      2.08 * calmWeight;
    katanaGroup.rotation.set(
      katanaDesiredPitch - rightArmPitchSum,
      0.0,
      -0.26 * sprintWeight - 0.22 * coilWeight - 0.18 * lungeWeight - 0.12 * calmWeight
    );

    // -------------------------------------------------------------------------
    // Legs: Compensate pelvis pitch so hipWorldX is exact in world space!
    // -------------------------------------------------------------------------
    const lHipSprintLocal = leftSprint.hipWorldX - sprintPelvisPitch;
    const rHipSprintLocal = rightSprint.hipWorldX - sprintPelvisPitch;

    leftLeg.hip.rotation.x =
      lHipSprintLocal * sprintWeight +
      0.92 * coilWeight +
      1.18 * lungeWeight +
      -0.05 * calmWeight;
    leftLeg.knee.rotation.x =
      leftSprint.kneeX * sprintWeight +
      -1.32 * coilWeight +
      -1.35 * lungeWeight +
      -0.10 * calmWeight;
    leftLeg.ankle.rotation.x =
      leftSprint.ankleX * sprintWeight +
      0.38 * coilWeight +
      -0.32 * lungeWeight +
      0.06 * calmWeight;

    rightLeg.hip.rotation.x =
      rHipSprintLocal * sprintWeight +
      -0.55 * coilWeight +
      -0.88 * lungeWeight +
      0.05 * calmWeight;
    rightLeg.knee.rotation.x =
      rightSprint.kneeX * sprintWeight +
      -0.92 * coilWeight +
      -0.38 * lungeWeight +
      -0.10 * calmWeight;
    rightLeg.ankle.rotation.x =
      rightSprint.ankleX * sprintWeight +
      0.24 * coilWeight +
      -0.42 * lungeWeight +
      0.06 * calmWeight;

    // Dynamic wind-billowing secondary motion on flowing amber sash
    sashPivot.rotation.x =
      0.22 +
      Math.sin(stridePhase * 1.15) * 0.20 * (1.0 - calmWeight * 0.85) -
      agingAmount * 0.22 * sprintWeight -
      calmWeight * 1.15;
    sashPivot.rotation.y =
      Math.cos(stridePhase * 0.78) * 0.24 * (1.0 - calmWeight * 0.82);

    // -------------------------------------------------------------------------
    // Act II Morph Targets (Real Three.js GPU morphAttributes.position!)
    // -------------------------------------------------------------------------
    const morphVal = THREE.MathUtils.smoothstep(agingAmount, 0.0, 1.0);
    for (let i = 0; i < morphMeshes.length; i++) {
      morphMeshes[i].morphTargetInfluences[0] = morphVal;
    }

    // -------------------------------------------------------------------------
    // Update Wireframe Shaders (Aging color shift, fracture, glitch jitter, dissolve)
    // -------------------------------------------------------------------------
    const glitchIntensity =
      Math.pow(agingAmount, 1.35) * 0.95 * (1.0 - smooth(13.8, 15.0, t)) +
      impactFlash * 0.55;

    for (let i = 0; i < wireMaterials.length; i++) {
      const u = wireMaterials[i].uniforms;
      u.uTime.value = simTime;
      u.uAging.value = agingAmount;
      u.uGlitch.value = glitchIntensity;
      u.uDissolve.value = emberAmount;
      u.uImpactFlash.value = impactFlash;
    }

    // Recompute exact world-space matrices so fistWorldPos is millimeter-accurate
    group.updateMatrixWorld(true);
    leftFistAnchor.getWorldPosition(fistWorldPos);

    // -------------------------------------------------------------------------
    // Act III Fist Energy Singularity Charge Visuals (tight non-whitewashing core)
    // -------------------------------------------------------------------------
    const fistCharge =
      clamp01(implosionAmount * 1.0 + impactFlash * 0.9) * (1.0 - smooth(14.3, 15.2, t));
    fistCoreMesh.visible = fistCharge > 0.02;
    fistAuraShell.visible = fistCharge > 0.05;
    if (fistCoreMesh.visible) {
      // Crisp non-whitewashing energy singularity focal core
      const sCore = 0.42 + fistCharge * 0.92 + impactFlash * 0.25;
      fistCoreMesh.scale.setScalar(sCore);
      fistCoreMat.uniforms.uTime.value = simTime;
      fistCoreMat.uniforms.uCharge.value = fistCharge;

      const sAura = 0.50 + fistCharge * 0.80 + impactFlash * 0.20;
      fistAuraShell.scale.setScalar(sAura);
      fistAuraShell.rotation.set(simTime * 5.2, simTime * 7.8, simTime * 3.1);
      fistAuraMat.uniforms.uTime.value = simTime;
      fistAuraMat.uniforms.uIntensity.value = 0.78 + fistCharge * 0.42;
      fistAuraMat.uniforms.uImpactFlash.value = impactFlash * 0.28;
    }

    // -------------------------------------------------------------------------
    // Update World-Space Memory Shards & Peaceful Rising Embers
    // -------------------------------------------------------------------------
    memoryShardMat.uniforms.uSimTime.value = simTime;
    memoryShardMat.uniforms.uShedAmount.value = shedAmount;
    memoryShardMat.uniforms.uAgingAmount.value = agingAmount;
    memoryShardMat.uniforms.uImplosionAmount.value = implosionAmount;
    memoryShardMat.uniforms.uImpactFlash.value = impactFlash;
    memoryShardMat.uniforms.uEmberAmount.value = emberAmount;
    memoryShardMat.uniforms.uHeroPos.value.copy(heroPos);
    memoryShardMat.uniforms.uHeroPos.value.y += jumpY;
    memoryShardMat.uniforms.uHeroPos.value.z += lungeZ;
    memoryShardMat.uniforms.uFistPos.value.copy(fistWorldPos);

    emberMat.uniforms.uEmberAmount.value = emberAmount;
    emberMat.uniforms.uSimTime.value = simTime;
    emberMat.uniforms.uHeroPos.value.copy(heroPos);
  }

  return {
    group,
    fistWorldPos,
    update,
  };
}
