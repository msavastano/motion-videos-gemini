import * as THREE from 'three';
import { PLAYER_Z, BASE_SPEED, COLORS } from './constants.js';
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

  function evalCenter(v, aged, out) {
    const lenScale = aged ? 0.84 : 1.0;
    const sweepScale = aged ? 0.55 : 1.0;
    out
      .copy(p0)
      .addScaledVector(d0, len * lenScale * v)
      .addScaledVector(sw, sweepScale * Math.pow(v, 1.65))
      .addScaledVector(cr, sweepScale * Math.pow(v, 2.8));

    if (aged) {
      out.y -= v * v * len * droop;
      out.z += v * 0.06;
      out.x *= 0.90;
    }
    return out;
  }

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
    const taper =
      v >= 0.999
        ? 0.002
        : Math.pow(1.0 - v, 0.58) * (0.86 + 0.36 * Math.sin(v * Math.PI * 0.75));

    const bf = baseFrames[j];
    const af = agedFrames[j];

    for (let i = 0; i <= uSegs; i++) {
      const u = i === uSegs ? 0.0 : i / uSegs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const bCoord = sa * width * taper;
      const nCoord = (ca * thick - Math.abs(sa) * thick * 0.24) * taper;

      pt.copy(bf.c).addScaledVector(bf.binormal, bCoord).addScaledVector(bf.normal, nCoord);
      const idx = j * cols + i;
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;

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
 */
function _heroCreateSneakerGeo() {
  return _heroCreateSculptedSurface(
    14,
    12,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);

      const z = THREE.MathUtils.lerp(0.135, -0.255, v);

      const heelEnv = Math.pow(Math.sin(Math.min(1, v / 0.16) * Math.PI * 0.5), 0.65);
      const toeEnv = Math.pow(Math.sin(Math.min(1, (1 - v) / 0.24) * Math.PI * 0.5), 0.68);
      const endEnv = Math.max(0.008, heelEnv * toeEnv);

      const halfW =
        (0.072 +
          0.024 * Math.sin(v * Math.PI * 0.92) +
          0.016 * Math.exp(-Math.pow((v - 0.66) / 0.22, 2))) *
        endEnv;

      const collarProfile = 0.065 * Math.exp(-Math.pow((v - 0.24) / 0.22, 2));
      const vampSlope = 0.072 * (1.0 - 0.62 * Math.pow(v, 1.35));
      const topH = (vampSlope + collarProfile) * endEnv;

      const toeSpring = 0.028 * Math.pow(Math.max(0, (v - 0.70) / 0.30), 2.0);
      const midArch = 0.010 * Math.exp(-Math.pow((v - 0.44) / 0.16, 2));
      const soleBaseY = -0.155 + toeSpring + midArch;

      let y;
      if (ca >= 0) {
        y = -0.065 + topH * Math.pow(ca, 0.85);
      } else {
        const downT = Math.pow(-ca, 0.62);
        y = THREE.MathUtils.lerp(-0.065, soleBaseY, downT);
      }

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

  const palmGeo = _heroCreateSculptedSurface(
    12,
    10,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const env = Math.max(0.012, Math.sin(v * Math.PI));
      const envSmooth = Math.pow(env, 0.58);

      const knuckleRidge = 1.0 + 0.18 * Math.exp(-Math.pow((v - 0.34) / 0.22, 2));
      const rx = 0.072 * envSmooth * knuckleRidge;
      const rz = 0.082 * envSmooth * (1.0 + 0.14 * Math.sin(v * Math.PI));
      const y = THREE.MathUtils.lerp(-0.155, 0.015, v);
      const curlZ = -0.016 * Math.sin(v * Math.PI);
      out.set(sa * rx, y, ca * rz + curlZ);
    },
    { closedU: true, uvScaleU: 0.65, uvScaleV: 0.6 }
  );
  parts.push(palmGeo);

  const fingerRollGeo = _heroCreateSculptedSurface(
    10,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const env = Math.max(0.01, Math.pow(Math.sin(v * Math.PI), 0.55));
      const x = THREE.MathUtils.lerp(-0.068, 0.068, v);
      const scallop = 1.0 + 0.08 * Math.cos(v * Math.PI * 8.0);
      const r = 0.036 * env * scallop;
      out.set(x, -0.105 + Math.cos(a) * r, -0.056 + Math.sin(a) * r * 0.92);
    },
    { closedU: true, uvScaleU: 0.45, uvScaleV: 0.55, flipWinding: true }
  );
  parts.push(fingerRollGeo);

  const thumbGeo = _heroCreateSculptedSurface(
    8,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const env = Math.max(0.01, Math.pow(Math.sin(v * Math.PI), 0.55));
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
 * Builds the sleek aerodynamic dark-core Katana Hover-Board rig (ZERO BoxGeometry!).
 * Includes curved blade-nose deck, twin swept stabilizer fins, underside levitation
 * rails, and twin glowing neon-green/cyan plasma exhaust cones.
 */
function _heroCreateKatanaHoverBoard(matDeck, matRail, matThruster) {
  const boardGroup = new THREE.Group();
  boardGroup.name = 'KatanaHoverBoard';

  // 1. Main sculpted aerodynamic katana-blade deck (runs tail z = +1.02 to razor nose z = -1.18)
  const deckGeo = _heroCreateSculptedSurface(
    18,
    18,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a); // lateral -X..+X
      const ca = Math.cos(a); // vertical -Y..+Y

      const z = THREE.MathUtils.lerp(1.02, -1.18, v);

      // Sharp katana kissaki nose taper at front (v -> 1), sleek twin-tapered tail at rear (v -> 0)
      const tailEnv = Math.pow(Math.sin(Math.min(1, v / 0.20) * Math.PI * 0.5), 0.55);
      const noseEnv = Math.pow(Math.sin(Math.min(1, (1 - v) / 0.34) * Math.PI * 0.5), 0.62);
      const endEnv = Math.max(0.01, tailEnv * noseEnv);

      // Sleek carved surfboard waist with subtle forward wide-point
      const halfW =
        (0.36 + 0.09 * Math.sin(v * Math.PI * 0.92) - 0.045 * Math.cos(v * Math.PI * 2.0)) * endEnv;

      // Subtle upturned nose kick & slight tail rocker
      const noseRocker = Math.pow(Math.max(0, (v - 0.68) / 0.32), 2.0) * 0.14;
      const tailRocker = Math.pow(Math.max(0, (0.22 - v) / 0.22), 2.0) * 0.07;

      // Thin razor-edged foil profile: slightly concave top grip deck, contoured v-hull underside
      const thick = (0.048 + 0.022 * Math.sin(v * Math.PI)) * endEnv;
      const edgeSharp = Math.pow(Math.abs(ca), 0.72) * Math.sign(ca);
      const concaveTop = ca > 0 ? -0.014 * (1.0 - sa * sa) * Math.sin(v * Math.PI) : 0;
      const keelBottom = ca < 0 ? -0.024 * Math.pow(1.0 - Math.abs(sa), 2.0) * endEnv : 0;

      const x = sa * halfW;
      const y = edgeSharp * thick + concaveTop + keelBottom + noseRocker + tailRocker;
      out.set(x, y, z);
    },
    { closedU: true, uvScaleU: 1.4, uvScaleV: 2.2 }
  );
  boardGroup.add(new THREE.Mesh(deckGeo, matDeck));

  // 2. Twin swept rear energy stabilizer winglets curving outward from the tail flanks
  for (const side of [-1, 1]) {
    const finGeo = _heroCreateSculptedSurface(
      8,
      10,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const taper = Math.max(0.015, Math.pow(1.0 - v, 0.78));
        const cx = side * (0.24 + v * 0.30);
        const cy = 0.01 + v * 0.08 + v * v * 0.04;
        const cz = 0.56 + v * 0.54;
        out.set(cx + sa * 0.026 * taper, cy + ca * 0.018 * taper, cz + sa * 0.085 * taper);
      },
      { closedU: true, uvScaleU: 0.4, uvScaleV: 0.7 }
    );
    boardGroup.add(new THREE.Mesh(finGeo, matRail));
  }

  // 3. Underside magnetic hover halo rail (glowing neon-green/cyan elliptical keel loop)
  const haloGeo = _heroCreateSculptedSurface(
    18,
    6,
    (u, v, out) => {
      const theta = u * Math.PI * 2;
      const band = (v - 0.5) * 0.055;
      const rx = 0.28 + band * 0.6;
      const rz = 0.78 + band * 0.9;
      const y = -0.085 + Math.sin(v * Math.PI) * 0.016;
      out.set(Math.sin(theta) * rx, y, Math.cos(theta) * rz - 0.06);
    },
    { closedU: true, uvScaleU: 1.2, uvScaleV: 0.25 }
  );
  boardGroup.add(new THREE.Mesh(haloGeo, matRail));

  // 4. Twin sculpted glowing rear thruster plumes (animated dynamically in update())
  const thrusters = [];
  for (const side of [-1, 1]) {
    const plumeGeo = _heroCreateSculptedSurface(
      10,
      10,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        // v = 0 at exhaust nozzle (z = 0), v = 1 trailing tail tip (z = +1.35)
        const r = Math.max(0.008, (0.065 + 0.032 * Math.sin(v * Math.PI * 0.65)) * Math.pow(1.0 - v, 0.78));
        const z = v * 1.35;
        out.set(Math.sin(a) * r, Math.cos(a) * r * 0.72, z);
      },
      { closedU: true, uvScaleU: 0.5, uvScaleV: 1.0 }
    );
    const plume = new THREE.Mesh(plumeGeo, matThruster);
    plume.position.set(side * 0.16, -0.015, 0.94);
    boardGroup.add(plume);
    thrusters.push(plume);
  }

  // 5. Center katana boost plume
  const centerPlumeGeo = _heroCreateSculptedSurface(
    10,
    10,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const r = Math.max(0.008, 0.082 * Math.pow(1.0 - v, 0.72));
      out.set(Math.sin(a) * r, Math.cos(a) * r * 0.6, v * 1.75);
    },
    { closedU: true, uvScaleU: 0.6, uvScaleV: 1.2 }
  );
  const centerPlume = new THREE.Mesh(centerPlumeGeo, matThruster);
  centerPlume.position.set(0, -0.025, 0.98);
  boardGroup.add(centerPlume);
  thrusters.push(centerPlume);

  return { boardGroup, thrusters };
}

/**
 * Builds a sleek curved cyan energy slash ribbon along the katana cutting edge
 * for Katana Dash-Slide and Revenge Climax impact aura.
 */
function _heroCreateKatanaSlashRibbon(matSlash) {
  const slashGeo = _heroCreateSculptedSurface(
    6,
    16,
    (u, v, out) => {
      // v runs along blade length 0.18 .. 2.08; u sweeps outward from cutting edge (-Z)
      const y = 0.18 + v * 1.90;
      const soriZ = Math.pow(v, 1.85) * 0.155;
      const arcProfile = Math.sin(v * Math.PI);
      const width = (0.04 + 0.34 * Math.pow(arcProfile, 0.72)) * u;
      const sweepBack = Math.pow(u, 1.45) * 0.14;
      const x = Math.sin(u * Math.PI) * 0.025 * arcProfile;
      const z = soriZ - 0.04 - width + sweepBack;
      out.set(x, y, z);
    },
    { closedU: false, uvScaleU: 0.5, uvScaleV: 1.4 }
  );
  const mesh = new THREE.Mesh(slashGeo, matSlash);
  mesh.visible = false;
  return mesh;
}

/**
 * Builds the 1,850-triangle Memory Shard buffer geometry for trailing runner peel
 * and Revenge Climax reverse-gravity implosion.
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
 * Evaluates biomechanically accurate FORWARD running leg kinematics at phase `phi`
 * for a hero facing `-Z` (moving forward toward `-Z`):
 * - hipWorldX > 0: thigh forward (-Z); hipWorldX < 0: thigh backward (+Z)
 * - kneeX <= 0 ALWAYS: knee bends strictly BACKWARD (+Z, heel toward glutes)
 * - ankleX > 0: dorsiflex (toe up); ankleX < 0: plantarflex (toe push-off)
 */
function _heroEvalSprintLeg(phi, agingAmount) {
  const strideScale = 1.0 - agingAmount * 0.22;

  const hipBase = 0.14 + 0.84 * Math.cos(phi + 0.72) - 0.11 * Math.sin(2.0 * (phi + 0.72));
  const hipWorldX = hipBase * strideScale + agingAmount * 0.04;

  const swingBell = Math.pow(0.5 + 0.5 * Math.cos(phi - 4.68), 1.75);
  const stanceBell = Math.pow(0.5 + 0.5 * Math.cos(phi - 1.10), 3.4);
  const swingDepth = 1.56 - agingAmount * 0.24;
  const stanceFlex = 0.16 + agingAmount * 0.18;
  const kneeX = -(0.14 + swingDepth * swingBell + stanceFlex * stanceBell);

  const shinWorldX = hipWorldX + kneeX;
  const stanceMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 0.95), 2.4);
  const pushOffMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 2.55), 3.5);
  const swingMask = Math.pow(0.5 + 0.5 * Math.cos(phi - 4.85), 2.0);
  const ankleX =
    -shinWorldX * 0.68 * stanceMask - 0.52 * pushOffMask + 0.36 * swingMask;

  return { hipWorldX, kneeX, ankleX };
}

/**
 * Creates the real-time runner Cyan Wireframe Anime Hero (~3.2 units tall) with:
 * - Sculpted organic anime head, slanted glowing eyes, angled brows & fierce grin
 * - 34 curved anime hair locks (24 cyan + 10 inner amber streaks) with aging morphs
 * - Athletic inner amber shirt + billowing open-front cyan jacket & curved lapels
 * - Anatomical sculpted limbs, clenched fists, athletic sneakers & curved cyan katana
 * - Dark-core glowing cyan/green wireframe Katana Hover-Board rig + surfing stance
 * - Sleek Katana Dash-Slide pose + glowing cyan slash trail
 * - Jump tuck, fast-fall dive, lane banking, Act II aging morphs & Revenge Climax VFX
 * - 1,850 GPU memory shards & 1,800 peaceful Game Over rising embers
 */
export function createHeroRunner(scene) {
  const rng = mulberry32(4201337);

  const group = new THREE.Group();
  group.name = 'WireframeHeroRunner';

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
    colorA: COLORS.CYAN,
    colorB: COLORS.CYAN_DEEP,
    agingColor: COLORS.SILVER_AGE,
    gridFreq: [12, 12],
    lineWidth: 0.086,
    intensity: 1.06,
    fresnelBoost: 0.48,
  });

  const matCyanHair = makeWireMat({
    colorA: COLORS.CYAN,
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
    colorA: COLORS.CYAN,
    colorB: 0x00b8ff,
    agingColor: COLORS.SILVER_AGE,
    gridFreq: [16, 14],
    lineWidth: 0.084,
    intensity: 1.08,
    fresnelBoost: 0.50,
    doubleSided: true,
  });

  const matFaceCyan = makeWireMat({
    colorA: COLORS.CYAN,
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
    intensity: 1.45,
    fresnelBoost: 0.35,
    solidFill: 0.86,
    doubleSided: true,
  });

  const matKatanaBlade = makeWireMat({
    colorA: COLORS.CYAN,
    colorB: 0x88ffff,
    agingColor: 0xe8f2ff,
    gridFreq: [6, 22],
    lineWidth: 0.095,
    intensity: 1.30,
    fresnelBoost: 0.55,
    solidFill: 0.14,
    doubleSided: true,
  });

  // Hover-Board & Katana Slash additive/dark-core wireframe materials
  const matHoverDeck = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.GREEN,
    agingColor: COLORS.SILVER_AGE,
    gridFreq: [12, 16],
    lineWidth: 0.092,
    intensity: 1.18,
    fresnelBoost: 0.58,
    darkCore: true,
    doubleSided: true,
  });

  const matHoverRail = createQuadWireframeMaterial({
    colorA: COLORS.GREEN,
    colorB: COLORS.CYAN,
    gridFreq: [10, 6],
    lineWidth: 0.11,
    intensity: 1.05,
    fresnelBoost: 0.50,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });

  const matHoverThruster = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.GREEN,
    gridFreq: [6, 12],
    lineWidth: 0.13,
    intensity: 1.02,
    fresnelBoost: 0.42,
    solidFill: 0.16,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });

  const matKatanaSlash = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: 0xd8ffff,
    gridFreq: [4, 14],
    lineWidth: 0.12,
    intensity: 1.05,
    fresnelBoost: 0.45,
    solidFill: 0.18,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });

  // ---------------------------------------------------------------------------
  // 1. SCULPTED PELVIS, CURVED WAIST BELT, FLOWING SASH & ANATOMICAL LEGS
  // ---------------------------------------------------------------------------
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 1.44, 0);
  rigRoot.add(pelvis);

  const pelvisGeo = _heroCreateSculptedSurface(
    16,
    8,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = THREE.MathUtils.lerp(-0.15, 0.13, v);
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

  const beltGeo = _heroCreateSculptedSurface(
    18,
    6,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const bevel = 1.0 + 0.075 * Math.sin(v * Math.PI);
      const y = 0.045 + v * 0.09;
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

  const sashPivot = new THREE.Group();
  sashPivot.position.set(-0.20, 0.07, 0.18);
  pelvis.add(sashPivot);

  const sashGeo = _heroCreateSculptedSurface(
    6,
    14,
    (u, v, out) => {
      const across = (u - 0.5) * 2.0;
      const len = 1.02;
      const z = v * len;
      const width = 0.056 * (0.85 + 0.35 * Math.sin(v * Math.PI * 0.78)) * Math.pow(1.0 - v * 0.82, 0.6);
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
    v.y -= v.z * 0.46;
    v.x *= 0.72;
  });
  const sashMesh = new THREE.Mesh(sashGeo, matAmberAccent);
  sashMesh.morphTargetInfluences = [0];
  morphMeshes.push(sashMesh);
  sashPivot.add(sashMesh);

  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.165, -0.06, 0);
    pelvis.add(hip);

    const thighGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.66, 0.02, v);

        const quadCurve = ca < 0 ? 0.028 * (-ca) * Math.sin(v * Math.PI) : 0;
        const hamCurve = ca > 0 ? 0.022 * ca * Math.sin(Math.pow(v, 0.85) * Math.PI) : 0;
        const clothFold = 0.009 * Math.sin(a * 3.0 + v * 5.0) * (1.0 - v * 0.5);

        const baseR = THREE.MathUtils.lerp(0.118, 0.172, Math.pow(v, 0.72));
        const rx = baseR * 0.96 + clothFold;
        const rz = baseR * 1.04 + quadCurve + hamCurve + clothFold;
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

    const shinGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.62, 0.0, v);

        const calfSwelling =
          ca > 0 ? 0.044 * ca * Math.exp(-Math.pow((v - 0.64) / 0.26, 2)) : 0;
        const pantBlouse = 0.022 * Math.exp(-Math.pow((v - 0.19) / 0.12, 2));
        const clothRipple = 0.008 * Math.cos(a * 4.0 - v * 6.0) * (1.0 - v * 0.4);

        const baseR = THREE.MathUtils.lerp(0.088, 0.122, Math.pow(v, 0.62)) + pantBlouse;
        const rx = baseR * 0.94 + clothRipple;
        const rz = baseR * 1.02 + calfSwelling + clothRipple;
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
    knee.add(new THREE.Mesh(cuffGeo, matCyanJacket));

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.62, 0);
    knee.add(ankle);

    ankle.add(new THREE.Mesh(_heroCreateSneakerGeo(), matAmberAccent));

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

  const torsoGeo = _heroCreateSculptedSurface(
    18,
    14,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = v * 0.82;

      const vTaper = 0.78 + 0.42 * Math.sin(Math.pow(v, 0.82) * Math.PI * 0.86);
      const shoulderDome = v > 0.86 ? Math.cos(((v - 0.86) / 0.14) * Math.PI * 0.42) : 1.0;

      const pecSwell =
        ca < 0
          ? 0.036 * Math.pow(-ca, 1.4) * Math.exp(-Math.pow((v - 0.68) / 0.22, 2))
          : 0;
      const backCurve =
        ca > 0 ? 0.028 * ca * Math.exp(-Math.pow((v - 0.72) / 0.25, 2)) : 0;
      const shirtCrease = 0.008 * Math.sin(a * 3.0 + v * 9.0) * (1.0 - v * 0.65);

      const rx = 0.268 * vTaper * shoulderDome + shirtCrease;
      const rz = (0.195 * (0.85 + 0.22 * Math.sin(v * Math.PI * 0.9)) + pecSwell + backCurve) * shoulderDome;

      const spineS = -0.022 * Math.sin(v * Math.PI * 1.15);
      out.set(sa * rx, y, ca * rz + spineS);
    },
    { closedU: true, uvScaleU: 1.1, uvScaleV: 1.05 }
  );
  _heroAttachAgingMorph(torsoGeo, (v) => {
    const t = THREE.MathUtils.clamp(v.y / 0.82, 0, 1);
    v.x *= 0.79;
    v.z = v.z * 0.80 - t * t * 0.26;
    v.y -= t * 0.10;
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, matAmberAccent);
  torsoMesh.morphTargetInfluences = [0];
  morphMeshes.push(torsoMesh);
  spine.add(torsoMesh);

  const JACKET_HALF_ARC = Math.PI * 0.73;

  function evalJacketPoint(theta, v, out) {
    const sa = Math.sin(theta);
    const ca = Math.cos(theta);
    const y = -0.10 + v * 0.96;

    const yokeTaper = v > 0.84 ? Math.cos(((v - 0.84) / 0.16) * Math.PI * 0.34) : 1.0;
    const chestFull = 0.92 + 0.18 * Math.sin(v * Math.PI * 0.88);

    const hemT = Math.pow(Math.max(0, 1.0 - v), 1.48);
    const backWeight = Math.pow(0.5 + 0.5 * ca, 1.3);
    const edgeWeight = Math.pow(Math.abs(theta) / JACKET_HALF_ARC, 2.2);

    const drapeWave =
      (0.044 * Math.sin(theta * 5.0) + 0.026 * Math.cos(theta * 9.0 + 0.55)) *
      Math.pow(1.0 - v, 1.25);

    const rx = (0.335 * chestFull + hemT * (0.14 + 0.09 * edgeWeight) + drapeWave * 0.7) * yokeTaper;
    const rz = (0.255 * chestFull + hemT * (0.16 + 0.12 * backWeight) + drapeWave) * yokeTaper;

    const billowBackZ = hemT * (0.20 + 0.24 * backWeight) - 0.02 * Math.sin(v * Math.PI);
    const edgeLiftY = hemT * 0.055 * backWeight;

    out.set(sa * rx, y + edgeLiftY, ca * rz + billowBackZ);
    return out;
  }

  const jacketParts = [];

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
    v.x *= 0.82;
    v.y -= (1.0 - t) * 0.20 + t * 0.08;
    v.z = v.z * 0.76 - t * t * 0.24;
  });
  jacketParts.push(jShellGeo);

  const collarGeo = _heroCreateSculptedSurface(
    16,
    6,
    (u, v, out) => {
      const theta = THREE.MathUtils.lerp(-Math.PI * 0.76, Math.PI * 0.76, u);
      const sa = Math.sin(theta);
      const ca = Math.cos(theta);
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

  const headGeo = _heroCreateSculptedSurface(
    20,
    16,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const lat = (v - 0.5) * Math.PI;
      const cLat = Math.cos(lat);
      const sLat = Math.sin(lat);

      let x = sa * cLat * 0.255;
      let y = sLat * 0.295;
      let z = ca * cLat * 0.268;

      const frontMask = Math.max(0, -ca);

      if (sLat < 0) {
        const jawT = -sLat;
        x *= 1.0 - Math.pow(jawT, 1.15) * 0.52;
        z -= frontMask * Math.pow(jawT, 1.2) * 0.048;
        y *= 1.08;
      } else {
        const templeIndent =
          Math.pow(Math.abs(sa), 2.5) * Math.exp(-Math.pow((sLat - 0.25) / 0.28, 2));
        x *= 1.04 - templeIndent * 0.07;
        if (ca > 0) z += ca * 0.025 * Math.sin(sLat * Math.PI);
      }

      const cheekMask =
        Math.pow(Math.abs(sa), 1.4) * frontMask * Math.exp(-Math.pow((sLat + 0.14) / 0.24, 2));
      x += Math.sign(sa) * cheekMask * 0.020;
      z -= cheekMask * 0.015;

      const eyeSocketMask =
        Math.exp(-Math.pow((Math.abs(sa) - 0.42) / 0.22, 2)) *
        frontMask *
        Math.exp(-Math.pow((sLat - 0.04) / 0.16, 2));
      z += eyeSocketMask * 0.018;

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
      v.x *= 0.84;
    }
    v.y -= 0.075;
    v.z -= 0.145;
  });
  const headMesh = new THREE.Mesh(headGeo, matFaceCyan);
  headMesh.morphTargetInfluences = [0];
  morphMeshes.push(headMesh);
  headPivot.add(headMesh);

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

  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 0.355, 0);
  headPivot.add(faceGroup);

  for (const side of [-1, 1]) {
    const eyeGeo = _heroCreateSculptedSurface(
      8,
      6,
      (u, v, out) => {
        const sx = (u - 0.5) * 2.0;
        const sy = (v - 0.5) * 2.0;
        const almond = Math.sqrt(Math.max(0.02, 1.0 - sx * sx * 0.92));
        const slant = -side * sx * 0.014;
        const lx = side * 0.095 + sx * 0.062;
        const ly = 0.012 + sy * 0.036 * almond + slant;
        const lz = -0.248 + lx * lx * 1.15 + ly * ly * 0.85;
        out.set(lx, ly, lz);
      },
      { closedU: false, uvScaleU: 0.4, uvScaleV: 0.4, flipWinding: true }
    );
    faceGroup.add(new THREE.Mesh(eyeGeo, matEyeGlow));

    const browGeo = _heroCreateSculptedSurface(
      8,
      4,
      (u, v, out) => {
        const t = u;
        const h = (v - 0.5) * 2.0;
        const taper = 0.55 + 0.45 * Math.sin(t * Math.PI);
        const lx = side * (0.032 + t * 0.132);
        const ly = 0.056 + Math.pow(t, 0.85) * 0.044 + h * 0.012 * taper;
        const lz = -0.258 + lx * lx * 1.25 + ly * ly * 0.65;
        out.set(lx, ly, lz);
      },
      { closedU: false, uvScaleU: 0.35, uvScaleV: 0.2, flipWinding: side > 0 }
    );
    faceGroup.add(new THREE.Mesh(browGeo, matCyanHair));
  }

  const mouthGeo = _heroCreateSculptedSurface(
    10,
    5,
    (u, v, out) => {
      const sx = (u - 0.5) * 2.0;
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
  faceGroup.add(new THREE.Mesh(mouthGeo, matEyeGlow));

  // Sweeping Curved Anime Hair (24 cyan locks + 10 inner amber streak locks = 34 curved locks)
  const cyanLocks = [];
  const amberLocks = [];

  const hairLockSpecs = [
    // Sweeping upper crown plumes
    { root: [0.0, 0.56, 0.02], dir: [0.0, 0.88, 0.46], sweep: [0.02, 0.05, 0.28], curl: [0, -0.08, 0.12], len: 0.52, width: 0.148, thick: 0.068, droop: 0.52, amber: false },
    { root: [0.10, 0.54, 0.03], dir: [0.48, 0.80, 0.34], sweep: [0.22, 0.04, 0.26], curl: [0.10, -0.09, 0.10], len: 0.50, width: 0.142, thick: 0.064, droop: 0.50, amber: false },
    { root: [-0.10, 0.54, 0.03], dir: [-0.48, 0.80, 0.34], sweep: [-0.22, 0.04, 0.26], curl: [-0.10, -0.09, 0.10], len: 0.50, width: 0.142, thick: 0.064, droop: 0.50, amber: false },
    { root: [0.17, 0.49, 0.01], dir: [0.78, 0.58, 0.24], sweep: [0.26, 0.0, 0.24], curl: [0.10, -0.10, 0.10], len: 0.49, width: 0.136, thick: 0.062, droop: 0.48, amber: false },
    { root: [-0.17, 0.49, 0.01], dir: [-0.78, 0.58, 0.24], sweep: [-0.26, 0.0, 0.24], curl: [-0.10, -0.10, 0.10], len: 0.49, width: 0.136, thick: 0.062, droop: 0.48, amber: false },
    { root: [0.06, 0.57, -0.07], dir: [0.24, 0.90, 0.34], sweep: [0.12, 0.03, 0.28], curl: [0.05, -0.06, 0.10], len: 0.48, width: 0.132, thick: 0.060, droop: 0.52, amber: false },
    { root: [-0.06, 0.57, -0.07], dir: [-0.24, 0.90, 0.34], sweep: [-0.12, 0.03, 0.28], curl: [-0.05, -0.06, 0.10], len: 0.48, width: 0.132, thick: 0.060, droop: 0.52, amber: false },

    // Wide windswept side tufts
    { root: [0.22, 0.42, -0.02], dir: [0.92, 0.32, 0.20], sweep: [0.24, -0.06, 0.26], curl: [0.08, -0.10, 0.10], len: 0.47, width: 0.132, thick: 0.058, droop: 0.46, amber: false },
    { root: [-0.22, 0.42, -0.02], dir: [-0.92, 0.32, 0.20], sweep: [-0.24, -0.06, 0.26], curl: [-0.08, -0.10, 0.10], len: 0.47, width: 0.132, thick: 0.058, droop: 0.46, amber: false },
    { root: [0.22, 0.33, 0.03], dir: [0.92, 0.04, 0.38], sweep: [0.20, -0.10, 0.24], curl: [0.06, -0.09, 0.08], len: 0.43, width: 0.120, thick: 0.054, droop: 0.44, amber: false },
    { root: [-0.22, 0.33, 0.03], dir: [-0.92, 0.04, 0.38], sweep: [-0.20, -0.10, 0.24], curl: [-0.06, -0.09, 0.08], len: 0.43, width: 0.120, thick: 0.054, droop: 0.44, amber: false },
    { root: [0.20, 0.25, 0.08], dir: [0.80, -0.22, 0.56], sweep: [0.14, -0.12, 0.20], curl: [0.03, -0.08, 0.06], len: 0.37, width: 0.108, thick: 0.048, droop: 0.40, amber: false },
    { root: [-0.20, 0.25, 0.08], dir: [-0.80, -0.22, 0.56], sweep: [-0.14, -0.12, 0.20], curl: [-0.03, -0.08, 0.06], len: 0.37, width: 0.108, thick: 0.048, droop: 0.40, amber: false },

    // Back & nape slipstream locks
    { root: [0.0, 0.51, 0.14], dir: [0.0, 0.54, 0.84], sweep: [0.0, -0.02, 0.30], curl: [0, -0.12, 0.12], len: 0.50, width: 0.152, thick: 0.068, droop: 0.54, amber: false },
    { root: [0.14, 0.47, 0.15], dir: [0.40, 0.42, 0.82], sweep: [0.18, -0.05, 0.26], curl: [0.07, -0.11, 0.10], len: 0.46, width: 0.140, thick: 0.062, droop: 0.50, amber: false },
    { root: [-0.14, 0.47, 0.15], dir: [-0.40, 0.42, 0.82], sweep: [-0.18, -0.05, 0.26], curl: [-0.07, -0.11, 0.10], len: 0.46, width: 0.140, thick: 0.062, droop: 0.50, amber: false },
    { root: [0.0, 0.38, 0.20], dir: [0.0, 0.08, 0.99], sweep: [0.0, -0.12, 0.26], curl: [0, -0.14, 0.08], len: 0.43, width: 0.138, thick: 0.060, droop: 0.48, amber: false },
    { root: [0.14, 0.34, 0.18], dir: [0.44, -0.02, 0.90], sweep: [0.16, -0.12, 0.22], curl: [0.06, -0.10, 0.08], len: 0.39, width: 0.126, thick: 0.056, droop: 0.44, amber: false },
    { root: [-0.14, 0.34, 0.18], dir: [-0.44, -0.02, 0.90], sweep: [-0.16, -0.12, 0.22], curl: [-0.06, -0.10, 0.08], len: 0.39, width: 0.126, thick: 0.056, droop: 0.44, amber: false },
    { root: [0.0, 0.24, 0.20], dir: [0.0, -0.32, 0.95], sweep: [0.0, -0.14, 0.20], curl: [0, -0.08, 0.06], len: 0.35, width: 0.120, thick: 0.052, droop: 0.42, amber: false },

    // Forehead bangs
    { root: [0.0, 0.56, -0.16], dir: [0.04, -0.78, -0.62], sweep: [0.04, -0.06, 0.08], curl: [0.03, -0.03, 0.04], len: 0.30, width: 0.078, thick: 0.034, droop: 0.34, amber: false },
    { root: [0.10, 0.55, -0.16], dir: [0.30, -0.76, -0.58], sweep: [0.08, -0.05, 0.08], curl: [0.04, -0.03, 0.04], len: 0.32, width: 0.082, thick: 0.036, droop: 0.34, amber: false },
    { root: [-0.10, 0.55, -0.16], dir: [-0.30, -0.76, -0.58], sweep: [-0.08, -0.05, 0.08], curl: [-0.04, -0.03, 0.04], len: 0.32, width: 0.082, thick: 0.036, droop: 0.34, amber: false },
    { root: [0.18, 0.50, -0.11], dir: [0.58, -0.68, -0.44], sweep: [0.10, -0.04, 0.12], curl: [0.05, -0.04, 0.05], len: 0.35, width: 0.086, thick: 0.038, droop: 0.36, amber: false },
    { root: [-0.18, 0.50, -0.11], dir: [-0.58, -0.68, -0.44], sweep: [-0.10, -0.04, 0.12], curl: [-0.05, -0.04, 0.05], len: 0.35, width: 0.086, thick: 0.038, droop: 0.36, amber: false },

    // Warm Amber inner curved hair streaks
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

    const upperGeo = _heroCreateSculptedSurface(
      14,
      12,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.49, 0.07, v);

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

    const foreSleeveGeo = _heroCreateSculptedSurface(
      14,
      8,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const y = THREE.MathUtils.lerp(-0.25, 0.0, v);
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

    const foreAmberGeo = _heroCreateSculptedSurface(
      12,
      10,
      (u, v, out) => {
        const a = u * Math.PI * 2;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const y = THREE.MathUtils.lerp(-0.50, -0.20, v);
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

    hand.add(new THREE.Mesh(_heroCreateClenchedFistGeo(side), matAmberAccent));

    return { shoulder, elbow, hand };
  }

  // Left arm (-X): clenched revenge fist + singularity core
  const leftArm = buildArm(-1);
  const leftFistAnchor = new THREE.Object3D();
  leftFistAnchor.position.set(0, -0.08, -0.06);
  leftArm.hand.add(leftFistAnchor);

  const fistCoreMat = createEnergyCoreMaterial({
    colorInner: 0xd8ffff,
    colorOuter: COLORS.CYAN,
    colorAccent: COLORS.MAGENTA,
  });
  const fistCoreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 3), fistCoreMat);
  fistCoreMesh.visible = false;
  leftFistAnchor.add(fistCoreMesh);

  const fistAuraMat = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.MAGENTA,
    gridFreq: [10, 6],
    lineWidth: 0.10,
    intensity: 0.90,
    fresnelBoost: 0.42,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });
  const fistAuraShell = new THREE.Mesh(new THREE.SphereGeometry(0.40, 12, 10), fistAuraMat);
  fistAuraShell.visible = false;
  leftFistAnchor.add(fistAuraShell);

  // Right arm (+X): glowing curved cyan katana + slide/climax slash ribbon
  const rightArm = buildArm(1);
  const katanaGroup = new THREE.Group();
  katanaGroup.position.set(0, -0.08, -0.02);
  katanaGroup.rotation.set(Math.PI * 0.56, 0.0, 0.14);
  rightArm.hand.add(katanaGroup);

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

  const bladeGeo = _heroCreateSculptedSurface(
    8,
    22,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = 0.095 + v * 1.96;

      const soriZ = Math.pow(v, 1.85) * 0.155;
      const tipTaper = v > 0.82 ? Math.pow((1.0 - v) / 0.18, 0.72) : 1.0 - v * 0.14;
      const widthZ = 0.046 * Math.max(0.01, tipTaper);
      const thickX = 0.015 * Math.max(0.01, tipTaper);

      const edgePinch = ca < 0 ? 0.25 : 0.92;
      const x = sa * thickX * (0.45 + 0.55 * edgePinch);
      const z = ca * widthZ + soriZ;
      out.set(x, y, z);
    },
    { closedU: true, uvScaleU: 0.65, uvScaleV: 1.0 }
  );
  katanaGroup.add(new THREE.Mesh(bladeGeo, matKatanaBlade));

  const katanaSlashMesh = _heroCreateKatanaSlashRibbon(matKatanaSlash);
  katanaGroup.add(katanaSlashMesh);

  // ---------------------------------------------------------------------------
  // 5. SLEEK KATANA HOVER-BOARD CHILD RIG (VISIBLE WHEN hoverActive === true)
  // ---------------------------------------------------------------------------
  const { boardGroup: hoverBoardGroup, thrusters: hoverThrusters } = _heroCreateKatanaHoverBoard(
    matHoverDeck,
    matHoverRail,
    matHoverThruster
  );
  hoverBoardGroup.visible = false;
  rigRoot.add(hoverBoardGroup);

  // ---------------------------------------------------------------------------
  // 6. WORLD-SPACE GPU PARTICLE SYSTEMS (1,850 MEMORY SHARDS + 1,800 EMBERS)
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

  const fistWorldPos = new THREE.Vector3(0, 1.8, PLAYER_Z);

  if (scene) {
    scene.add(group);
    scene.add(memoryShardsMesh);
    scene.add(embersMesh);
  }

  // Smooth deterministic pose blend accumulators (auto-reset on restart / time jump)
  let lastSimTime = -1;
  let slideBlend = 0;
  let airBlend = 0;
  let fastFallBlend = 0;
  let hoverBlend = 0;
  let coilBlend = 0;
  let climaxActiveBlend = 0;
  let calmBlend = 0;

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function damp(cur, target, rate, dt, snap) {
    if (snap || dt <= 0) return target;
    const alpha = 1.0 - Math.exp(-rate * dt);
    return cur + (target - cur) * alpha;
  }

  function update(gameState = {}) {
    const mode = gameState.mode ?? 'playing';
    const playerX = gameState.playerX ?? 0;
    const playerY = gameState.playerY ?? 0;
    const playerZ = gameState.playerZ ?? PLAYER_Z;
    const vy = gameState.vy ?? 0;
    const speed = gameState.speed ?? BASE_SPEED;
    const distance = gameState.distance ?? 0;
    const simTime =
      gameState.time ??
      gameState.runTime ??
      gameState.simTime ??
      gameState.elapsed ??
      0;

    const laneBank = THREE.MathUtils.clamp(gameState.laneBank ?? 0, -1.5, 1.5);
    const isAirborne = Boolean(gameState.isAirborne);
    const isFastFalling = Boolean(gameState.isFastFalling);
    const isSliding = Boolean(gameState.isSliding);
    const hoverActive = Boolean(gameState.hoverActive);
    const wallRunSide = gameState.wallRunSide ?? 0;
    const isWallRunning = wallRunSide !== 0;
    const isSlashing = Boolean(gameState.isSlashing);
    const slashProgress = clamp01(gameState.slashProgress ?? 0);
    const phaseActive = Boolean(gameState.phaseActive);
    const isGlassCannon = Boolean(gameState.isGlassCannon);
    const agingAmount = clamp01(gameState.agingAmount ?? 0);
    const rawGlitch = Math.max(0, gameState.glitchIntensity ?? 0);
    const climaxPhase = gameState.climaxPhase ?? 'none';
    const implosionAmount = clamp01(
      gameState.implosionAmount ??
        (climaxPhase === 'implosion' ? gameState.climaxProgress ?? 0.65 : 0)
    );
    const impactFlash = clamp01(
      gameState.impactFlash ?? (climaxPhase === 'impact' ? 1.0 : 0)
    );
    const emberAmount = clamp01(gameState.emberAmount ?? 0);
    const invulnTimer = gameState.invulnTimer ?? 0;

    // Deterministic delta-time for snappy pose blending (snaps immediately on restart)
    const snap = lastSimTime < 0 || simTime < lastSimTime - 0.001 || simTime - lastSimTime > 0.5;
    const dt = snap ? 0 : Math.min(0.05, Math.max(0, simTime - lastSimTime));
    lastSimTime = simTime;

    const isGameOver = mode === 'gameover';
    const targetSlide = isSliding && !isGameOver ? 1 : 0;
    const targetAir = isAirborne && !isSliding && !isWallRunning && !isGameOver ? 1 : 0;
    const targetFastFall = isAirborne && isFastFalling && !isGameOver ? 1 : 0;
    const targetHover = hoverActive && !isGameOver ? 1 : 0;
    const targetCoil = climaxPhase === 'implosion' && !isGameOver ? 1 : 0;
    const targetClimaxActive =
      (climaxPhase === 'impact' || climaxPhase === 'active') && !isGameOver ? 1 : 0;
    const targetCalm = isGameOver ? 1 : 0;

    slideBlend = damp(slideBlend, targetSlide, 26.0, dt, snap);
    airBlend = damp(airBlend, targetAir, 20.0, dt, snap);
    fastFallBlend = damp(fastFallBlend, targetFastFall, 26.0, dt, snap);
    hoverBlend = damp(hoverBlend, targetHover, 18.0, dt, snap);
    coilBlend = damp(coilBlend, targetCoil, 22.0, dt, snap);
    climaxActiveBlend = damp(climaxActiveBlend, targetClimaxActive, 22.0, dt, snap);
    calmBlend = damp(calmBlend, targetCalm, 10.0, dt, snap);

    // World position: Hero at (playerX, playerY, PLAYER_Z) facing -Z
    group.position.set(playerX, playerY, playerZ);

    // -------------------------------------------------------------------------
    // Deterministic Monotonic Sprint Stride Phase (NEVER runs backward!)
    // -------------------------------------------------------------------------
    const stridePhase = distance > 0.001 ? distance * 0.28 : Math.max(0, simTime) * 10.4;
    const leftSprint = _heroEvalSprintLeg(stridePhase, agingAmount);
    const rightSprint = _heroEvalSprintLeg(stridePhase + Math.PI, agingAmount);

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
    const flightLift =
      (0.5 - 0.5 * Math.cos(2.0 * (stridePhase - 1.05))) * (0.14 - agingAmount * 0.05);
    const sprintPelvisY = maxStanceReach + flightLift;

    const legDelta = leftSprint.hipWorldX - rightSprint.hipWorldX;
    const sprintPelvisPitch = -0.10 - agingAmount * 0.08;
    const sprintSpinePitch = -0.26 - agingAmount * 0.54;
    const sprintPelvisYaw = -legDelta * 0.14 * (1.0 - agingAmount * 0.25);
    const sprintSpineYaw = legDelta * 0.18 * (1.0 - agingAmount * 0.25);
    const sprintPelvisRoll = -legDelta * 0.045;

    // -------------------------------------------------------------------------
    // Exclusive Normalized Locomotion Weights: Sprint vs Air vs Hover vs Slide vs Calm
    // -------------------------------------------------------------------------
    const wCalm = calmBlend;
    const activeRemain = 1.0 - wCalm;
    const wSlide = slideBlend * activeRemain;
    const nonSlide = activeRemain * (1.0 - slideBlend);
    const wHover = hoverBlend * nonSlide;
    const nonHover = nonSlide * (1.0 - hoverBlend);
    const wAir = airBlend * nonHover;
    const wSprint = nonHover * (1.0 - airBlend);

    // Jump vertical velocity factor (-1 falling .. +1 rising)
    const vyNorm = THREE.MathUtils.clamp(vy / 22.0, -1.0, 1.0);
    const hoverBob = Math.sin(simTime * 6.5) * 0.065;

    // -------------------------------------------------------------------------
    // Root Transform: Lane-Switch Bank/Lean + Climax Forward Surge
    // -------------------------------------------------------------------------
    const climaxZOffset = -climaxActiveBlend * 0.35 + coilBlend * 0.18;
    // Rotate +Y outward into the open corridor (+X on left wall, -X on right wall) while feet plant on billboard!
    const wallTiltZ = isWallRunning && !isGameOver ? wallRunSide * 0.88 : 0;
    rigRoot.position.set(0, 0, climaxZOffset);
    rigRoot.rotation.set(
      fastFallBlend * -0.16 * (1.0 - wSlide) + (wHover > 0.01 ? -vyNorm * 0.08 * wHover : 0),
      -laneBank * 0.14 * (1.0 - wCalm),
      (isWallRunning ? wallTiltZ : -laneBank * 0.32) * (1.0 - wCalm)
    );

    // -------------------------------------------------------------------------
    // Pelvis Transform across Sprint / Jump / Fast-Fall / Slide / Hover / Calm
    // -------------------------------------------------------------------------
    const airPelvisY = THREE.MathUtils.lerp(1.36, 1.20, fastFallBlend);
    const hoverPelvisY = 1.48 + hoverBob - slideBlend * 0.62;
    const slidePelvisY = hoverActive ? 0.62 + hoverBob * 0.4 : 0.48;

    pelvis.position.y =
      sprintPelvisY * wSprint +
      airPelvisY * wAir +
      hoverPelvisY * wHover +
      slidePelvisY * wSlide +
      1.44 * wCalm -
      coilBlend * 0.16 * wSprint;

    const airPelvisPitch = THREE.MathUtils.lerp(-0.18 - vyNorm * 0.08, -0.36, fastFallBlend);
    const hoverPelvisPitch = -0.06 - vyNorm * 0.06;
    const slidePelvisPitch = 0.62;

    pelvis.rotation.x =
      sprintPelvisPitch * wSprint +
      airPelvisPitch * wAir +
      hoverPelvisPitch * wHover +
      slidePelvisPitch * wSlide +
      0.04 * wCalm;

    const hoverPelvisYaw = 0.68;
    const slidePelvisYaw = 0.24;
    pelvis.rotation.y =
      sprintPelvisYaw * wSprint +
      -0.12 * wAir +
      hoverPelvisYaw * wHover +
      slidePelvisYaw * wSlide +
      coilBlend * 0.32 * (1.0 - wHover) -
      climaxActiveBlend * 0.22 * (1.0 - wHover);

    pelvis.rotation.z = sprintPelvisRoll * wSprint - laneBank * 0.08 * wHover;

    // -------------------------------------------------------------------------
    // Spine Transform
    // -------------------------------------------------------------------------
    const airSpinePitch = THREE.MathUtils.lerp(-0.34, -0.52, fastFallBlend);
    const hoverSpinePitch = -0.22 - agingAmount * 0.26;
    const slideSpinePitch = 0.42;

    spine.rotation.x =
      sprintSpinePitch * wSprint +
      airSpinePitch * wAir +
      hoverSpinePitch * wHover +
      slideSpinePitch * wSlide +
      (0.10 - agingAmount * 0.14) * wCalm -
      coilBlend * 0.26 * (1.0 - wSlide);

    spine.rotation.y =
      sprintSpineYaw * wSprint +
      0.16 * wAir +
      -0.38 * wHover +
      -0.32 * wSlide +
      coilBlend * 0.26 -
      climaxActiveBlend * 0.26;

    // -------------------------------------------------------------------------
    // Head Compensation: Eyes Always Lock Straight Ahead Down -Z Corridor!
    // -------------------------------------------------------------------------
    const totalTorsoPitch = pelvis.rotation.x + spine.rotation.x;
    const totalTorsoYaw = pelvis.rotation.y + spine.rotation.y;
    headPivot.rotation.x =
      (-totalTorsoPitch * 0.84 + 0.05) * (1.0 - wSlide - wCalm) +
      -0.78 * wSlide +
      0.30 * wCalm;
    headPivot.rotation.y = -totalTorsoYaw * 0.85 * (1.0 - wCalm);

    // -------------------------------------------------------------------------
    // Left Arm (-X, Clenched Revenge Fist)
    // -------------------------------------------------------------------------
    const armAmp = 1.0 - agingAmount * 0.25;
    const leftShX_sprint = 0.22 - legDelta * 0.56 * armAmp;
    const leftElX_sprint = 1.05 + Math.max(0, -legDelta) * 0.38;

    const leftShX_air = THREE.MathUtils.lerp(0.86 + vyNorm * 0.25, 0.35, fastFallBlend);
    const leftElX_air = THREE.MathUtils.lerp(1.18, 1.48, fastFallBlend);

    const leftShX_hover = 0.42 + Math.sin(simTime * 5.2) * 0.08;
    const leftElX_hover = 0.58;

    const leftShX_slide = -0.52;
    const leftElX_slide = 0.82;

    let lShX =
      leftShX_sprint * wSprint +
      leftShX_air * wAir +
      leftShX_hover * wHover +
      leftShX_slide * wSlide +
      0.12 * wCalm;
    let lShY =
      0.10 * wSprint +
      0.14 * wAir +
      -0.25 * wHover +
      -0.18 * wSlide;
    let lShZ =
      (-0.16 - agingAmount * 0.06) * wSprint +
      -0.34 * wAir +
      -0.72 * wHover +
      -0.46 * wSlide +
      -0.12 * wCalm;
    let lElX =
      leftElX_sprint * wSprint +
      leftElX_air * wAir +
      leftElX_hover * wHover +
      leftElX_slide * wSlide +
      0.24 * wCalm;

    // Revenge Climax overrides left arm cleanly into Coil -> Explosive Forward Punch!
    if (coilBlend > 0.001) {
      lShX = THREE.MathUtils.lerp(lShX, 0.54, coilBlend);
      lShY = THREE.MathUtils.lerp(lShY, 0.62, coilBlend);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.34, coilBlend);
      lElX = THREE.MathUtils.lerp(lElX, 1.62, coilBlend);
    }
    if (climaxActiveBlend > 0.001) {
      const punchDrive = climaxActiveBlend * (1.0 - wSlide * 0.55);
      lShX = THREE.MathUtils.lerp(lShX, 1.88, punchDrive);
      lShY = THREE.MathUtils.lerp(lShY, -0.18, punchDrive);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.12, punchDrive);
      lElX = THREE.MathUtils.lerp(lElX, 0.14, punchDrive);
    }

    leftArm.shoulder.rotation.set(lShX, lShY, lShZ);
    leftArm.elbow.rotation.set(lElX, 0, 0);

    // -------------------------------------------------------------------------
    // Right Arm (+X, Glowing Cyan Katana)
    // -------------------------------------------------------------------------
    const rightShX_sprint = -0.50 + legDelta * 0.13 * armAmp;
    const rightElX_sprint = 0.26 + Math.max(0, legDelta) * 0.11;

    const rightShX_air = THREE.MathUtils.lerp(-0.82, -1.12, fastFallBlend);
    const rightElX_air = 0.28;

    const rightShX_hover = -0.54 - Math.sin(simTime * 5.2) * 0.07;
    const rightElX_hover = 0.34;

    // Sleek outward Katana Dash-Slide sweep!
    const rightShX_slide = -0.35;
    const rightElX_slide = 0.24;

    const rShX =
      rightShX_sprint * wSprint +
      rightShX_air * wAir +
      rightShX_hover * wHover +
      rightShX_slide * wSlide +
      -0.16 * wCalm -
      climaxActiveBlend * 0.28 * (1.0 - wSlide);
    const rShY =
      -0.24 * wSprint +
      -0.36 * wAir +
      -0.34 * wHover +
      -0.55 * wSlide;
    const rShZ =
      (0.50 + Math.abs(legDelta) * 0.04) * wSprint +
      0.66 * wAir +
      0.78 * wHover +
      1.16 * wSlide +
      0.24 * wCalm;
    const rElX =
      rightElX_sprint * wSprint +
      rightElX_air * wAir +
      rightElX_hover * wHover +
      rightElX_slide * wSlide +
      0.28 * wCalm;

    // v2 Katana Shatter-Cut explosive horizontal/diagonal anime sword sweep!
    const slashEnv = isSlashing && !isGameOver ? Math.sin(slashProgress * Math.PI) : 0;
    const slashSweep = isSlashing && !isGameOver ? THREE.MathUtils.lerp(-1.25, 1.55, Math.pow(slashProgress, 0.72)) : 0;
    const finalRShX = THREE.MathUtils.lerp(rShX, 1.15 - Math.abs(slashSweep) * 0.25, slashEnv);
    const finalRShY = THREE.MathUtils.lerp(rShY, slashSweep * 1.15, slashEnv);
    const finalRShZ = THREE.MathUtils.lerp(rShZ, 1.32 - slashProgress * 0.45, slashEnv);
    const finalRElX = THREE.MathUtils.lerp(rElX, 0.14, slashEnv);

    rightArm.shoulder.rotation.set(finalRShX, finalRShY, finalRShZ);
    rightArm.elbow.rotation.set(finalRElX, 0, 0);

    // Counter-pitch right wrist/katana so blade trails cleanly without floor clipping
    const rightArmPitchSum = pelvis.rotation.x + spine.rotation.x + finalRShX + finalRElX;
    const katanaDesiredPitch =
      (1.58 + agingAmount * 0.08) * wSprint +
      1.52 * wAir +
      1.56 * wHover +
      1.42 * wSlide +
      2.08 * wCalm;
    katanaGroup.rotation.set(
      THREE.MathUtils.lerp(katanaDesiredPitch - rightArmPitchSum, 0.22, slashEnv),
      0.25 * wSlide + slashSweep * 0.42 * slashEnv,
      THREE.MathUtils.lerp(
        -0.26 * wSprint - 0.24 * wAir - 0.28 * wHover - 0.58 * wSlide - 0.12 * wCalm,
        -1.15,
        slashEnv
      )
    );

    // Katana energy slash ribbon on active Katana Shatter-Cut, Dash-Slide & Climax Burst
    const slashIntensity = clamp01(
      slashEnv * 1.35 + wSlide * 1.15 + climaxActiveBlend * 0.95 + impactFlash * 0.8
    );
    katanaSlashMesh.visible = slashIntensity > 0.08;
    if (katanaSlashMesh.visible) {
      matKatanaSlash.uniforms.uTime.value = simTime;
      matKatanaSlash.uniforms.uIntensity.value =
        0.65 + slashIntensity * 0.65 + (isGlassCannon && isSlashing ? 0.25 : 0);
      matKatanaSlash.uniforms.uImpactFlash.value = Math.min(1.0, impactFlash * 0.4 + slashEnv * 0.65);
      const bladeReach = isSlashing ? 1.45 + slashEnv * 1.25 : 0.7 + slashIntensity * 0.55;
      katanaSlashMesh.scale.set(1.0 + slashEnv * 0.75, 1.0 + slashEnv * 0.5, bladeReach);
    }

    // -------------------------------------------------------------------------
    // Legs: Sprint / Jump Tuck / Fast-Fall / Anime Dash-Slide / Hover-Surf / Calm
    // -------------------------------------------------------------------------
    const lHipSprintLocal = leftSprint.hipWorldX - sprintPelvisPitch;
    const rHipSprintLocal = rightSprint.hipWorldX - sprintPelvisPitch;

    // Jump tuck & fast-fall dive leg angles
    const lHipAir = THREE.MathUtils.lerp(1.08 + vyNorm * 0.14, 1.32, fastFallBlend);
    const lKneeAir = THREE.MathUtils.lerp(-1.38, -1.62, fastFallBlend);
    const lAnkleAir = THREE.MathUtils.lerp(-0.22, -0.35, fastFallBlend);

    const rHipAir = THREE.MathUtils.lerp(-0.42 + vyNorm * 0.12, 0.88, fastFallBlend);
    const rKneeAir = THREE.MathUtils.lerp(-0.78, -1.46, fastFallBlend);
    const rAnkleAir = THREE.MathUtils.lerp(-0.34, -0.32, fastFallBlend);

    // Hover-board sideways athletic surf stance
    const lHipHover = 0.36;
    const lKneeHover = -0.62;
    const lAnkleHover = 0.26;
    const rHipHover = -0.26;
    const rKneeHover = -0.58;
    const rAnkleHover = 0.42;

    // Katana Dash-Slide: right lead leg extended forward, left leg tucked low
    const lHipSlide = 0.08;
    const lKneeSlide = -1.48;
    const lAnkleSlide = 0.22;
    const rHipSlide = 1.46 - slidePelvisPitch; // world hipX = +1.46 -> skims cleanly above floor!
    const rKneeSlide = -0.18;
    const rAnkleSlide = -0.24;

    leftLeg.hip.rotation.set(
      lHipSprintLocal * wSprint +
        lHipAir * wAir +
        lHipHover * wHover +
        lHipSlide * wSlide +
        -0.05 * wCalm,
      0,
      -0.16 * wHover - 0.18 * wSlide
    );
    leftLeg.knee.rotation.x =
      leftSprint.kneeX * wSprint +
      lKneeAir * wAir +
      lKneeHover * wHover +
      lKneeSlide * wSlide +
      -0.10 * wCalm;
    leftLeg.ankle.rotation.x =
      leftSprint.ankleX * wSprint +
      lAnkleAir * wAir +
      lAnkleHover * wHover +
      lAnkleSlide * wSlide +
      0.06 * wCalm;

    rightLeg.hip.rotation.set(
      rHipSprintLocal * wSprint +
        rHipAir * wAir +
        rHipHover * wHover +
        rHipSlide * wSlide +
        0.05 * wCalm,
      0,
      0.18 * wHover + 0.08 * wSlide
    );
    rightLeg.knee.rotation.x =
      rightSprint.kneeX * wSprint +
      rKneeAir * wAir +
      rKneeHover * wHover +
      rKneeSlide * wSlide +
      -0.10 * wCalm;
    rightLeg.ankle.rotation.x =
      rightSprint.ankleX * wSprint +
      rAnkleAir * wAir +
      rAnkleHover * wHover +
      rAnkleSlide * wSlide +
      0.06 * wCalm;

    // Dynamic slipstream motion on flowing amber belt sash
    const speedFactor = THREE.MathUtils.clamp(speed / BASE_SPEED, 0.7, 2.0);
    sashPivot.rotation.x =
      0.24 +
      Math.sin(stridePhase * 1.15) * 0.20 * (1.0 - wCalm * 0.85) +
      wHover * 0.18 +
      wSlide * 0.32 -
      agingAmount * 0.22 * wSprint -
      wCalm * 1.15;
    sashPivot.rotation.y =
      Math.cos(stridePhase * 0.78 + simTime * 2.2 * speedFactor) * 0.24 * (1.0 - wCalm * 0.82) -
      laneBank * 0.26;

    // -------------------------------------------------------------------------
    // Katana Hover-Board Rig Update (Bob, Carve Tilt, Glowing Thrusters)
    // -------------------------------------------------------------------------
    const showHover = hoverBlend > 0.02 && emberAmount < 0.35;
    hoverBoardGroup.visible = showHover;
    if (showHover) {
      hoverBoardGroup.position.set(0, 0.22 + hoverBob, 0.02);
      hoverBoardGroup.rotation.set(
        THREE.MathUtils.clamp(vyNorm * 0.16, -0.22, 0.22),
        0,
        -laneBank * 0.18
      );
      const boardScale = 0.45 + hoverBlend * 0.55;
      hoverBoardGroup.scale.set(boardScale, boardScale, boardScale);

      matHoverDeck.uniforms.uTime.value = simTime;
      matHoverDeck.uniforms.uImpactFlash.value = impactFlash * 0.45;
      matHoverDeck.uniforms.uDissolve.value = emberAmount;

      matHoverRail.uniforms.uTime.value = simTime;
      matHoverRail.uniforms.uIntensity.value = 0.95 + 0.18 * Math.sin(simTime * 14.0);

      matHoverThruster.uniforms.uTime.value = simTime;
      matHoverThruster.uniforms.uIntensity.value =
        0.92 + 0.22 * Math.sin(simTime * 24.0) + climaxActiveBlend * 0.25;

      for (let i = 0; i < hoverThrusters.length; i++) {
        const pulse =
          (0.82 + 0.28 * Math.sin(simTime * 28.0 + i * 2.1)) *
          (0.85 + speedFactor * 0.32 + climaxActiveBlend * 0.35);
        hoverThrusters[i].scale.set(1.0, 1.0, pulse);
      }
    }

    // -------------------------------------------------------------------------
    // Act II Aging Morph Targets (Real Three.js GPU morphAttributes.position!)
    // -------------------------------------------------------------------------
    const morphVal = THREE.MathUtils.smoothstep(agingAmount, 0.0, 1.0);
    for (let i = 0; i < morphMeshes.length; i++) {
      morphMeshes[i].morphTargetInfluences[0] = morphVal;
    }

    // -------------------------------------------------------------------------
    // Update Wireframe Shaders (Aging, Glitch, Shield-Break Invuln Flicker, Dissolve)
    // -------------------------------------------------------------------------
    const phaseGlitch = phaseActive ? 0.65 + 0.35 * Math.abs(Math.sin(simTime * 54.0)) : 0;
    const effectiveGlitch = Math.min(
      1.45,
      rawGlitch +
        phaseGlitch +
        Math.pow(agingAmount, 1.35) * 0.75 * (1.0 - wCalm) +
        impactFlash * 0.45
    );
    const invulnPulse =
      invulnTimer > 0 ? 0.18 * (0.5 + 0.5 * Math.sin(simTime * 36.0)) : 0;

    for (let i = 0; i < wireMaterials.length; i++) {
      const m = wireMaterials[i];
      const u = m.uniforms;
      u.uTime.value = simTime;
      u.uAging.value = phaseActive ? Math.max(0.72, agingAmount) : agingAmount;
      u.uGlitch.value = effectiveGlitch;
      u.uDissolve.value = emberAmount;
      u.uImpactFlash.value = Math.min(1.0, impactFlash + invulnPulse + (phaseActive ? 0.38 : 0));
      if (m.transparent !== phaseActive) {
        m.transparent = phaseActive;
        m.blending = phaseActive ? THREE.AdditiveBlending : THREE.NormalBlending;
        m.depthWrite = !phaseActive;
        m.depthTest = !phaseActive;
        m.needsUpdate = true;
      }
    }

    // Recompute exact world-space matrices so fistWorldPos is millimeter-accurate
    group.updateMatrixWorld(true);
    leftFistAnchor.getWorldPosition(fistWorldPos);

    // -------------------------------------------------------------------------
    // Revenge Climax Fist Energy Singularity Core (tight, zero bloom whitewash)
    // -------------------------------------------------------------------------
    const fistCharge =
      clamp01(implosionAmount * 0.95 + climaxActiveBlend * 0.72 + impactFlash * 0.85) *
      (1.0 - wCalm);
    fistCoreMesh.visible = fistCharge > 0.02;
    fistAuraShell.visible = fistCharge > 0.05;
    if (fistCoreMesh.visible) {
      const sCore = 0.40 + fistCharge * 0.78 + impactFlash * 0.20;
      fistCoreMesh.scale.setScalar(sCore);
      fistCoreMat.uniforms.uTime.value = simTime;
      fistCoreMat.uniforms.uCharge.value = Math.min(0.92, fistCharge * 0.88);

      const sAura = 0.48 + fistCharge * 0.72 + impactFlash * 0.18;
      fistAuraShell.scale.setScalar(sAura);
      fistAuraShell.rotation.set(simTime * 5.2, simTime * 7.8, simTime * 3.1);
      fistAuraMat.uniforms.uTime.value = simTime;
      fistAuraMat.uniforms.uIntensity.value = 0.72 + fistCharge * 0.34;
      fistAuraMat.uniforms.uImpactFlash.value = impactFlash * 0.22;
    }

    // -------------------------------------------------------------------------
    // World-Space GPU Memory Shards (1,850) & Peaceful Game Over Embers (1,800)
    // -------------------------------------------------------------------------
    const baseShed =
      mode === 'gameover'
        ? 0.0
        : clamp01(
            0.42 +
              THREE.MathUtils.clamp((speed - BASE_SPEED) / 48.0, 0, 0.38) +
              agingAmount * 0.32 +
              climaxActiveBlend * 0.30
          );

    memoryShardMat.uniforms.uSimTime.value = simTime;
    memoryShardMat.uniforms.uShedAmount.value = baseShed;
    memoryShardMat.uniforms.uAgingAmount.value = agingAmount;
    memoryShardMat.uniforms.uImplosionAmount.value = implosionAmount;
    memoryShardMat.uniforms.uImpactFlash.value = impactFlash;
    memoryShardMat.uniforms.uEmberAmount.value = emberAmount;
    memoryShardMat.uniforms.uHeroPos.value.set(
      playerX,
      playerY + (wSlide > 0.5 ? -0.45 : 0),
      playerZ + climaxZOffset
    );
    memoryShardMat.uniforms.uFistPos.value.copy(fistWorldPos);

    emberMat.uniforms.uEmberAmount.value = emberAmount;
    emberMat.uniforms.uSimTime.value = simTime;
    emberMat.uniforms.uHeroPos.value.set(playerX, playerY, playerZ);
  }

  return {
    group,
    fistWorldPos,
    update,
  };
}
