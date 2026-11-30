import * as THREE from 'three';
import {
  mulberry32,
  prepareShatterGeometry,
  createQuadWireframeMaterial,
  createTitanShatterMaterial,
  createShockwaveRingMaterial,
  createEnergyCoreMaterial,
} from './shaders.js';

// ============================================================================
// PARAMETRIC ANATOMICAL SCULPTING TOOLKIT
// Generates smooth, contour-hugging quad-topology BufferGeometries so
// createQuadWireframeMaterial renders flowing organic curves that juxtapose
// sharply against the rectilinear skyscrapers behind the Titan.
// ============================================================================

/**
 * General parametric sculpted surface generator.
 * Evaluates point(u, v) -> [x, y, z] over u in [0, 1], v in [0, 1], computes
 * seamless welded normals across closed seams, optional tapered end-caps, and
 * clean arc-length-friendly UVs in [0, 1] so shader gradients & quad grids stay crisp.
 */
function createSculptedSurface({
  uSegs = 20,
  vSegs = 14,
  closedU = true,
  capStart = false,
  capEnd = false,
  flipWinding = false,
  point,
}) {
  const cols = uSegs + 1;
  const rows = vSegs + 1;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv < rows; iv++) {
    const v = iv / vSegs;
    for (let iu = 0; iu < cols; iu++) {
      const u = closedU && iu === uSegs ? 0.0 : iu / uSegs;
      const p = point(u, v);
      positions.push(p[0], p[1], p[2]);
      uvs.push(iu / uSegs, v);
    }
  }

  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      if (flipWinding) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  // Optional clean closed end-caps (fan to ring centroid)
  function addCap(rowIndex, isStart) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let iu = 0; iu < uSegs; iu++) {
      const idx = (rowIndex * cols + iu) * 3;
      cx += positions[idx];
      cy += positions[idx + 1];
      cz += positions[idx + 2];
    }
    cx /= uSegs;
    cy /= uSegs;
    cz /= uSegs;

    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    uvs.push(0.5, isStart ? 0.0 : 1.0);

    for (let iu = 0; iu < uSegs; iu++) {
      const a = rowIndex * cols + iu;
      const b = rowIndex * cols + iu + 1;
      const reverse = isStart ? !flipWinding : flipWinding;
      if (reverse) {
        indices.push(centerIdx, a, b);
      } else {
        indices.push(centerIdx, b, a);
      }
    }
  }

  if (capStart && closedU) addCap(0, true);
  if (capEnd && closedU) addCap(vSegs, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Blend normals across closedU seam (iu = 0 and iu = uSegs) so fresnel rims have zero seam artifacts
  if (closedU) {
    const nAttr = geo.attributes.normal;
    for (let iv = 0; iv < rows; iv++) {
      const i0 = iv * cols;
      const i1 = iv * cols + uSegs;
      const nx = nAttr.getX(i0) + nAttr.getX(i1);
      const ny = nAttr.getY(i0) + nAttr.getY(i1);
      const nz = nAttr.getZ(i0) + nAttr.getZ(i1);
      const len = Math.hypot(nx, ny, nz) || 1;
      nAttr.setXYZ(i0, nx / len, ny / len, nz / len);
      nAttr.setXYZ(i1, nx / len, ny / len, nz / len);
    }
    nAttr.needsUpdate = true;
  }

  return geo;
}

/**
 * Parametric curved anatomical loft using a twist-free Parallel Transport frame
 * along an arbitrary 3D spine curve. Ideal for muscular limbs, curved horns,
 * swept ear blades, flared gauntlets, and curved clawed fingers.
 */
function createCurvedLimbLoft({
  radialSegs = 16,
  lengthSegs = 14,
  spine,
  crossSection,
  initialRight = new THREE.Vector3(1, 0, 0),
  capStart = true,
  capEnd = true,
  flipWinding = false,
}) {
  const rows = lengthSegs + 1;
  const centers = [];
  const tangents = [];
  const rights = [];
  const forwards = [];

  for (let i = 0; i < rows; i++) {
    const v = i / lengthSegs;
    const p = spine(v);
    centers.push(new THREE.Vector3(p[0], p[1], p[2]));
  }

  for (let i = 0; i < rows; i++) {
    const prev = centers[Math.max(0, i - 1)];
    const next = centers[Math.min(rows - 1, i + 1)];
    const tVec = new THREE.Vector3().subVectors(next, prev);
    if (tVec.lengthSq() < 1e-8) tVec.set(0, -1, 0);
    tVec.normalize();
    tangents.push(tVec);
  }

  // Initial orthonormal frame via Gram-Schmidt on initialRight
  const t0 = tangents[0];
  let r0 = initialRight.clone().addScaledVector(t0, -initialRight.dot(t0));
  if (r0.lengthSq() < 1e-6) {
    const fallback = Math.abs(t0.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    r0 = fallback.addScaledVector(t0, -fallback.dot(t0));
  }
  r0.normalize();
  let f0 = new THREE.Vector3().crossVectors(t0, r0).normalize();
  rights.push(r0);
  forwards.push(f0);

  // Parallel transport frame along spine so curved limbs & horns never kink/twist
  const rotQ = new THREE.Quaternion();
  for (let i = 1; i < rows; i++) {
    rotQ.setFromUnitVectors(tangents[i - 1], tangents[i]);
    const r = rights[i - 1].clone().applyQuaternion(rotQ);
    r.addScaledVector(tangents[i], -r.dot(tangents[i])).normalize();
    const f = new THREE.Vector3().crossVectors(tangents[i], r).normalize();
    rights.push(r);
    forwards.push(f);
  }

  return createSculptedSurface({
    uSegs: radialSegs,
    vSegs: lengthSegs,
    closedU: true,
    capStart,
    capEnd,
    flipWinding,
    point: (u, v) => {
      const idx = Math.min(lengthSegs, Math.round(v * lengthSegs));
      const c = centers[idx];
      const rVec = rights[idx];
      const fVec = forwards[idx];
      const theta = u * Math.PI * 2;
      const [lr, lf] = crossSection(v, theta, Math.cos(theta), Math.sin(theta));
      return [
        c.x + rVec.x * lr + fVec.x * lf,
        c.y + rVec.y * lr + fVec.y * lf,
        c.z + rVec.z * lr + fVec.z * lf,
      ];
    },
  });
}

function _smoothBump(x, center, width) {
  const d = (x - center) / width;
  return Math.exp(-d * d);
}

// ============================================================================
// ANATOMICAL BODY PART BUILDERS
// ============================================================================

/**
 * Builds an organically sculpted muscular bicep/upper-arm loft with bicep peak,
 * tricep horseshoe curve, subtle humerus S-curve, and tapered elbow crease.
 */
function _buildSculptedUpperArm(len, radiusScale, side, mat, rng, radialSegs = 16, lengthSegs = 12) {
  const geo = createCurvedLimbLoft({
    radialSegs,
    lengthSegs,
    initialRight: new THREE.Vector3(1, 0, 0),
    spine: (v) => [
      side * Math.sin(v * Math.PI) * 0.08 * radiusScale,
      -v * len,
      Math.sin(v * Math.PI) * 0.11 * radiusScale,
    ],
    crossSection: (v, _theta, c, s) => {
      // Base muscular taper from deltoid insertion to elbow
      const baseR = (0.86 - 0.18 * v + 0.16 * Math.sin(v * Math.PI)) * radiusScale;
      // Anterior (+Z, s > 0) bicep peak centered around v = 0.44
      const bicep = Math.max(0, s) * _smoothBump(v, 0.44, 0.28) * 0.24 * radiusScale;
      // Posterior (-Z, s < 0) tricep horseshoe swell around v = 0.36
      const tricep = Math.max(0, -s) * _smoothBump(v, 0.36, 0.26) * 0.22 * radiusScale;
      // Subtle brachialis ridge on lateral side
      const lateral = Math.max(0, side * c) * _smoothBump(v, 0.52, 0.30) * 0.10 * radiusScale;
      // Slight pinch at elbow crease (v near 1)
      const elbowPinch = 1.0 - 0.14 * Math.pow(v, 3.0);
      const rx = (baseR * 0.94 + lateral) * elbowPinch;
      const rz = (baseR * 1.02 + bicep + tricep) * elbowPinch;
      return [c * rx, s * rz];
    },
  });
  return new THREE.Mesh(prepareShatterGeometry(geo, rng, new THREE.Vector3(0, -len * 0.45, 0)), mat);
}

/**
 * Builds a contoured muscular forearm (or flared armored amber/gold gauntlet!).
 * When armoredGauntlet === true, sculpts the iconic flared elbow crest, dorsal ridge,
 * and tapered wrist cuff seen in the reference image.
 */
function _buildSculptedForearm(len, radiusScale, side, armoredGauntlet, mat, rng, radialSegs = 16, lengthSegs = 12) {
  const geo = createCurvedLimbLoft({
    radialSegs,
    lengthSegs,
    initialRight: new THREE.Vector3(1, 0, 0),
    spine: (v) => [
      side * Math.sin(v * Math.PI) * 0.06 * radiusScale,
      -v * len,
      Math.sin(v * Math.PI) * 0.09 * radiusScale,
    ],
    crossSection: (v, _theta, c, s) => {
      // Strong upper brachioradialis swell tapering cleanly down to a sleek wrist
      const taper = 0.84 * (1.0 - 0.34 * v) + 0.22 * _smoothBump(v, 0.26, 0.28);
      let rx = taper * radiusScale * 0.94;
      let rz = taper * radiusScale * 1.04;

      if (armoredGauntlet) {
        // Flared curved gauntlet cuff near elbow (v ~ 0.05..0.32) & sleek wrist flare (v ~ 0.92)
        const elbowFlare = _smoothBump(v, 0.12, 0.18) * 0.24 * radiusScale;
        const wristCuff = _smoothBump(v, 0.92, 0.10) * 0.10 * radiusScale;
        // Pronounced sculpted dorsal armored spine along outer-posterior forearm
        const dorsalRidge = Math.pow(Math.max(0, -s * 0.78 + side * c * 0.62), 3.0);
        const crest = dorsalRidge * (0.28 * _smoothBump(v, 0.22, 0.34) + 0.12 * (1.0 - v)) * radiusScale;
        rx += elbowFlare * 0.65 + wristCuff + crest * 0.45;
        rz += elbowFlare + wristCuff + crest;
      } else {
        // Organic flexor/extensor contour for secondary purple forearms
        const extensor = Math.max(0, -s) * _smoothBump(v, 0.28, 0.26) * 0.14 * radiusScale;
        rz += extensor;
      }
      return [c * rx, s * rz];
    },
  });
  return new THREE.Mesh(prepareShatterGeometry(geo, rng, new THREE.Vector3(0, -len * 0.45, 0)), mat);
}

/**
 * Builds a sleek swept curved armored elbow fin that hugs the gauntlet back cleanly.
 */
function _buildGauntletElbowCrest(side, mat, rng) {
  const geo = createCurvedLimbLoft({
    radialSegs: 10,
    lengthSegs: 8,
    initialRight: new THREE.Vector3(1, 0, 0),
    spine: (v) => [
      side * (0.18 + v * 0.42),
      -0.25 + v * 0.88 - v * v * 0.16,
      -0.55 - v * 0.72 - v * v * 0.22,
    ],
    crossSection: (v, _theta, c, s) => {
      const r = (1.0 - Math.pow(v, 1.35)) * 0.34;
      // Sharp blade-like cross section (thin horizontally, tall vertically)
      return [c * r * 0.48, s * r * 1.18];
    },
  });
  return new THREE.Mesh(prepareShatterGeometry(geo, rng, new THREE.Vector3(0, 0, -0.4)), mat);
}

/**
 * Builds a sculpted anatomical teardrop deltoid shoulder pauldron + layered ridge
 * wrapping organically over the shoulder joint (NOT a round sphere!).
 */
function _buildSculptedDeltoid(side, scale, mat, rng) {
  const group = new THREE.Group();

  // Main muscular teardrop deltoid cap
  const deltGeo = createSculptedSurface({
    uSegs: 18,
    vSegs: 12,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      // v = 0 at top trapezius ridge, v = 1 tapering smoothly into upper arm deltoid tuberosity
      const y = (0.85 - v * 2.15) * scale;
      // Full rounded upper cap tapering sharply into teardrop point down the lateral humerus
      const envelope = Math.sin(Math.pow(v, 0.72) * Math.PI);
      const rx = (0.18 + 1.12 * envelope) * scale;
      const rz = (0.15 + 1.02 * envelope * (1.0 - 0.16 * v)) * scale;
      // Shift crown slightly outward & upward so it caps the shoulder organically
      const shiftX = side * (0.16 + 0.18 * (1.0 - v) - 0.22 * v * v) * scale;
      // Subtle tri-lobed deltoid sculpting (anterior, lateral, posterior heads)
      const lobe = 1.0 + 0.08 * Math.cos(theta * 3.0 - side * 0.4) * Math.sin(v * Math.PI);
      // Flatten medial side slightly where it meets the pectoral/lat
      const medialFlat = side * c < 0 ? 0.72 : 1.06;
      return [shiftX + c * rx * lobe * medialFlat, y, s * rz * lobe];
    },
  });
  group.add(new THREE.Mesh(prepareShatterGeometry(deltGeo, rng, new THREE.Vector3(0, 0, 0)), mat));

  return group;
}

/**
 * Builds a sculpted broad demon palm + 5 curved articulated clawed fingers (mirrored
 * properly per side so the opposable thumb is always anatomical!).
 */
function _buildSculptedClawedHand(mat, rng, side, scale = 1.0) {
  const handGroup = new THREE.Group();
  const origin = new THREE.Vector3(0, 0.15, 0);

  // Sculpted contoured palm (metacarpal arch + thenar thumb pad + knuckle ridge)
  const palmGeo = createSculptedSurface({
    uSegs: 14,
    vSegs: 8,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const y = -v * 0.92 * scale;
      // Narrow at wrist (v=0), broadening smoothly toward knuckles (v=0.82), rounding off at v=1
      const widthEnv = (0.48 + 0.56 * Math.sin(Math.pow(v, 0.78) * Math.PI * 0.78)) * 0.58 * scale;
      const thickEnv = (0.46 + 0.42 * Math.sin(v * Math.PI)) * 0.34 * scale;
      // Slight cupped inward arch toward palm (+Z)
      const archZ = -0.10 * Math.pow(c, 2.0) * Math.sin(v * Math.PI) * scale + v * 0.08 * scale;
      // Muscular thenar bulge on inner thumb side (-side * c > 0, +Z)
      const thenar =
        Math.max(0, -side * c) * Math.max(0, s) * _smoothBump(v, 0.45, 0.32) * 0.14 * scale;
      return [c * widthEnv, y, s * thickEnv + archZ + thenar];
    },
  });
  handGroup.add(new THREE.Mesh(prepareShatterGeometry(palmGeo, rng, origin), mat));

  // Helper for a single curved, knuckle-sculpted tapered claw finger
  function makeCurvedClaw(len, baseR, curlAmt, splayX) {
    const geo = createCurvedLimbLoft({
      radialSegs: 8,
      lengthSegs: 8,
      initialRight: new THREE.Vector3(1, 0, 0),
      spine: (v) => [
        splayX * v * len * 0.42,
        -v * len * (1.0 - 0.14 * v * v),
        Math.pow(v, 1.65) * curlAmt * len,
      ],
      crossSection: (v, _theta, c, s) => {
        // Subtle proximal & middle knuckle swells + razor-sharp tapered claw tip
        const taper = Math.pow(1.0 - v, 0.72);
        const knuckle1 = _smoothBump(v, 0.35, 0.11) * 0.18;
        const knuckle2 = _smoothBump(v, 0.68, 0.09) * 0.14;
        const r = Math.max(0.012 * scale, baseR * (taper + knuckle1 + knuckle2));
        return [c * r * 0.92, s * r * 1.08];
      },
    });
    return new THREE.Mesh(prepareShatterGeometry(geo, rng, origin), mat);
  }

  // 4 splayed curved fingers (ordered inner -> outer according to side)
  const fingerSpecs = [
    { offset: -0.37, yOff: -0.78, len: 1.04, r: 0.125, curl: 0.56, splay: -0.44 }, // Index
    { offset: -0.12, yOff: -0.84, len: 1.16, r: 0.130, curl: 0.58, splay: -0.14 }, // Middle
    { offset: 0.13, yOff: -0.82, len: 1.08, r: 0.124, curl: 0.60, splay: 0.18 }, // Ring
    { offset: 0.36, yOff: -0.74, len: 0.90, r: 0.110, curl: 0.62, splay: 0.48 }, // Pinky
  ];

  for (const f of fingerSpecs) {
    const claw = makeCurvedClaw(f.len * scale, f.r * scale, f.curl, side * f.splay);
    claw.position.set(side * f.offset * scale, f.yOff * scale, 0.04 * scale);
    handGroup.add(claw);
  }

  // Articulated opposable clawed thumb on medial side (-side)
  const thumb = makeCurvedClaw(0.86 * scale, 0.145 * scale, 0.54, -side * 0.78);
  thumb.position.set(-side * 0.42 * scale, -0.34 * scale, 0.16 * scale);
  thumb.rotation.x = 0.28;
  thumb.rotation.z = side * 0.42;
  handGroup.add(thumb);

  return handGroup;
}

/**
 * Builds the continuous, athletic V-taper anatomical torso core (waist -> obliques ->
 * ribcage -> flaring lats -> clavicle ridge) with spinal furrow & sternal contour.
 */
function _buildSculptedTorsoCore(mat, rng) {
  const geo = createSculptedSurface({
    uSegs: 28,
    vSegs: 20,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta); // X axis (width)
      const s = Math.sin(theta); // Z axis (+Z front, -Z back)

      const y = v * 5.45;

      // Dramatic athletic V-taper width: lean waist (1.58) flaring to massive lats/shoulders (3.18)
      const vTaper = 1.56 + 1.62 * Math.pow(Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5), 1.35);
      const neckPinch = 1.0 - 0.36 * Math.pow(Math.max(0, (v - 0.80) / 0.20), 1.7);
      let rx = vTaper * neckPinch;

      // Anterior-posterior depth: taut waist, deep heroic ribcage, tapered upper shoulder slope
      let rz = (1.16 + 0.78 * Math.sin(v * Math.PI * 0.92)) * (1.0 - 0.25 * Math.pow(Math.max(0, (v - 0.84) / 0.16), 1.6));

      // Latissimus dorsi sweeping wing fullness on posterior-lateral flanks (v = 0.45..0.82)
      const latMask = Math.pow(Math.abs(c), 1.4) * Math.max(0, -s * 0.45 + 0.55) * _smoothBump(v, 0.66, 0.24);
      rx += latMask * 0.36;

      // Ribcage serratus curve on sides (v = 0.32..0.60)
      const ribSwell = Math.pow(Math.abs(c), 2.0) * _smoothBump(v, 0.45, 0.18) * 0.14;
      rx += ribSwell;

      // Subtle spinal groove down the center back (-Z)
      const spineGroove = Math.pow(Math.max(0, -s), 6.0) * Math.sin(v * Math.PI) * 0.22;
      // Subtle sternal midline indentation down front chest (+Z)
      const sternumGroove = Math.pow(Math.max(0, s), 8.0) * _smoothBump(v, 0.68, 0.22) * 0.16;

      // Forward heroic chest arch along spine
      const spineZ = Math.sin(v * Math.PI * 0.88) * 0.28 - Math.pow(Math.max(0, v - 0.72), 2.0) * 0.45;

      const x = c * rx;
      const z = spineZ + s * rz + spineGroove - sternumGroove;
      return [x, y, z];
    },
  });
  return new THREE.Mesh(prepareShatterGeometry(geo, rng, new THREE.Vector3(0, 2.8, 0)), mat);
}

/**
 * Builds a sweeping, shield-contoured muscular pectoral armor plate (NOT a round sphere!).
 * Hugs the ribcage curvature with a crisp inner sternum bevel, curving upward to the
 * collarbone and wrapping laterally into the anterior deltoid.
 */
function _buildSculptedPectoralPlate(side, mat, rng) {
  const geo = createSculptedSurface({
    uSegs: 16,
    vSegs: 12,
    closedU: false,
    flipWinding: side < 0,
    point: (u, v) => {
      // u: 0 (sternum midline) -> 1 (outer lateral chest / deltoid insertion)
      // v: 0 (lower pectoral shelf) -> 1 (upper clavicular ridge)
      const arcAngle = u * 1.18; // wraps organically around curved ribcage

      // Upper edge sweeps smoothly upward toward outer shoulder; lower edge angles subtly up laterally
      const yBot = 2.68 + 0.34 * Math.pow(u, 1.5) - 0.10 * Math.sin(u * Math.PI);
      const yTop = 4.78 + 0.28 * Math.pow(u, 1.15) - 0.24 * Math.pow(u, 3.0);
      const y = THREE.MathUtils.lerp(yBot, yTop, v);

      // Horizontal sweep width slightly broader across upper chest
      const width = 2.62 + 0.36 * v - 0.16 * (1.0 - v);
      const x = side * (0.14 + Math.sin(arcAngle) * width);

      // Base curved ribcage cylinder contour (proud of torsoCore with zero z-fighting)
      const ribZ = 0.30 + Math.cos(arcAngle) * (1.84 + 0.22 * Math.sin(v * Math.PI));

      // Sculpted pectoral muscle thickness: firm bold lower-mid fullness, beveled edges!
      const edgeU = Math.sin(u * Math.PI);
      const edgeV = Math.sin(v * Math.PI);
      // Stronger lower-mid fullness (v ~ 0.38) creating an iconic heroic under-pec shelf
      const muscleProfile = Math.pow(edgeU, 0.55) * Math.pow(edgeV, 0.48) * (1.18 - 0.35 * v);
      const z = ribZ + muscleProfile * 0.74;

      return [x, y, z];
    },
  });
  return new THREE.Mesh(prepareShatterGeometry(geo, rng, new THREE.Vector3(side * 1.2, 3.7, 0.6)), mat);
}

/**
 * Builds organically contoured 6-pack abdominal plates + sweeping oblique rib flanks
 * that wrap smoothly over the tapered waist without looking like protruding boxes.
 */
function _buildSculptedAbsAndObliques(matArmor, matBase, rng) {
  const group = new THREE.Group();

  // 3 sculpted pairs of contoured rectus abdominis plates sitting cleanly proud of torsoCore
  const rowSpecs = [
    { yMid: 2.22, h: 0.62, wInner: 0.08, wOuter: 1.02, zBase: 2.14, bulge: 0.26 }, // Top pair
    { yMid: 1.50, h: 0.60, wInner: 0.07, wOuter: 0.90, zBase: 1.92, bulge: 0.24 }, // Middle pair
    { yMid: 0.78, h: 0.66, wInner: 0.06, wOuter: 0.76, zBase: 1.66, bulge: 0.22 }, // Lower tapered pair
  ];

  for (const row of rowSpecs) {
    for (const side of [-1, 1]) {
      const abGeo = createSculptedSurface({
        uSegs: 8,
        vSegs: 6,
        closedU: false,
        flipWinding: side < 0,
        point: (u, v) => {
          const xAbs = THREE.MathUtils.lerp(row.wInner, row.wOuter, u);
          const x = side * xAbs;
          // Slight natural upward slant on outer corner of each ab segment
          const ySlant = u * 0.07;
          const y = row.yMid + (v - 0.5) * row.h + ySlant;
          // Wrap smoothly around abdominal curve + soft convex cushion pillow
          const wrapCurve = -0.26 * xAbs * xAbs;
          const cushion = Math.pow(Math.sin(u * Math.PI) * Math.sin(v * Math.PI), 0.58) * row.bulge;
          const z = row.zBase + wrapCurve + cushion;
          return [x, y, z];
        },
      });
      group.add(new THREE.Mesh(prepareShatterGeometry(abGeo, rng, new THREE.Vector3(0, row.yMid, 0.3)), matArmor));
    }
  }

  // Sweeping sculpted oblique flank armor plates curving diagonally toward hip crest
  for (const side of [-1, 1]) {
    const obGeo = createSculptedSurface({
      uSegs: 10,
      vSegs: 8,
      closedU: false,
      flipWinding: side < 0,
      point: (u, v) => {
        // u sweeps around side flank (front-lateral -> rear-lateral)
        // v sweeps vertically from lower waist (0) to lower ribcage (1)
        const angle = THREE.MathUtils.lerp(0.62, 1.85, u);
        const y = THREE.MathUtils.lerp(0.32, 2.55, v) + u * 0.28;
        const radX = 1.68 + v * 0.68;
        const radZ = 1.48 + v * 0.44;
        const swell = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.22;
        const x = side * Math.sin(angle) * (radX + swell);
        const z = 0.14 + Math.cos(angle) * (radZ + swell);
        return [x, y, z];
      },
    });
    group.add(new THREE.Mesh(prepareShatterGeometry(obGeo, rng, new THREE.Vector3(0, 1.4, 0)), matBase));
  }

  return group;
}

/**
 * Builds the muscular trapezius hood & contoured ribbed oni neck bridging torso -> skull.
 */
function _buildSculptedNeckAndTraps(matCollar, matArmor, rng) {
  const group = new THREE.Group();

  // Sweeping trapezius collar ridge sloping gracefully from shoulders up to neck base
  const trapGeo = createSculptedSurface({
    uSegs: 22,
    vSegs: 8,
    closedU: true,
    capStart: false,
    capEnd: true,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const y = 4.92 + v * 1.18;
      // Broad outer slope narrowing smoothly into thick muscular neck base
      const tCurve = Math.pow(v, 0.85);
      const rx = THREE.MathUtils.lerp(2.75, 1.06, tCurve);
      const rz = THREE.MathUtils.lerp(1.52, 1.02, tCurve);
      // Slight sculpted sternocleidomastoid V-ridges on front neck & upper trap peak in back
      const backPeak = Math.max(0, -s) * Math.sin(v * Math.PI) * 0.28;
      const scmRidge = Math.pow(Math.abs(Math.sin(theta * 2.0)), 2.0) * Math.max(0, s) * 0.10 * v;
      return [c * (rx + scmRidge), y + backPeak * 0.35, s * rz - 0.08 + v * 0.24];
    },
  });
  group.add(new THREE.Mesh(prepareShatterGeometry(trapGeo, rng, new THREE.Vector3(0, 5.4, 0)), matCollar));

  // Curved armored high gorget/collar rim hugging the upper clavicle
  const collarRimGeo = createSculptedSurface({
    uSegs: 20,
    vSegs: 6,
    closedU: true,
    capStart: false,
    capEnd: false,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      // V-dip at front sternum notch, higher protective collar behind head
      const collarLift = -s * 0.38;
      const y = 5.18 + v * 0.56 + collarLift * (0.4 + 0.6 * v);
      const rx = THREE.MathUtils.lerp(1.58, 1.36, v);
      const rz = THREE.MathUtils.lerp(1.36, 1.18, v);
      return [c * rx, y, s * rz + 0.06];
    },
  });
  group.add(new THREE.Mesh(prepareShatterGeometry(collarRimGeo, rng, new THREE.Vector3(0, 5.5, 0)), matArmor));

  return group;
}

/**
 * Builds the contoured armored pelvis, V-shaped waist belt, front armored codpiece,
 * and angled iliac hip plates that frame the upper thighs organically.
 */
function _buildSculptedPelvis(matArmor, matBase, rng) {
  const group = new THREE.Group();

  // Contoured anatomical pelvic core (tapers cleanly from waist belt into V-shaped lower pelvis)
  const coreGeo = createSculptedSurface({
    uSegs: 22,
    vSegs: 10,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const y = THREE.MathUtils.lerp(-1.12, 0.72, v);
      // Narrow V-crotch at bottom (v=0), flared iliac hip crest near top (v=0.82)
      const envX = 0.76 + 1.18 * Math.pow(v, 0.62) - 0.14 * Math.pow(Math.max(0, v - 0.8), 2.0);
      const envZ = 0.72 + 0.66 * Math.sin(v * Math.PI * 0.82);
      // Sculpted gluteal contour on back (-Z)
      const glute = Math.max(0, -s) * _smoothBump(v, 0.38, 0.32) * 0.32;
      // Front V-belt dip & codpiece ridge
      const frontCrest = Math.pow(Math.max(0, s), 3.0) * (1.0 - v * 0.45) * 0.26;
      return [c * envX, y, s * (envZ + glute) + frontCrest];
    },
  });
  group.add(new THREE.Mesh(prepareShatterGeometry(coreGeo, rng, new THREE.Vector3(0, -0.1, 0)), matBase));

  // Sweeping angled V-belt & armored front pelvic shield
  const shieldGeo = createSculptedSurface({
    uSegs: 14,
    vSegs: 8,
    closedU: false,
    point: (u, v) => {
      // u: 0..1 across front (-1..+1)
      // v: 0 (pointed lower codpiece tip) -> 1 (upper waist belt crest)
      const su = (u - 0.5) * 2.0; // -1 .. +1
      const halfW = THREE.MathUtils.lerp(0.28, 1.32, Math.pow(v, 0.68));
      const x = su * halfW;
      // V-shaped upper waist belt rising at sides, dipping gracefully at center
      const yTop = 0.66 + Math.abs(su) * 0.24;
      const yBot = -1.24 + Math.abs(su) * 0.58;
      const y = THREE.MathUtils.lerp(yBot, yTop, v);
      const wrapZ = 1.66 - 0.34 * su * su + (1.0 - Math.abs(su)) * 0.20 * Math.sin(v * Math.PI);
      return [x, y, wrapZ];
    },
  });
  group.add(new THREE.Mesh(prepareShatterGeometry(shieldGeo, rng, new THREE.Vector3(0, -0.2, 0.5)), matArmor));

  // Sculpted outer iliac hip armor plates (left & right) wrapping smoothly over hip joints
  for (const side of [-1, 1]) {
    const hipPlateGeo = createSculptedSurface({
      uSegs: 10,
      vSegs: 8,
      closedU: false,
      flipWinding: side < 0,
      point: (u, v) => {
        const ang = THREE.MathUtils.lerp(-0.95, 1.05, u);
        const y = THREE.MathUtils.lerp(-0.98, 0.68, v) - Math.abs(u - 0.5) * 0.22;
        const flare = (1.0 - v) * 0.26 + Math.sin(v * Math.PI) * 0.18;
        const rx = 1.88 + flare;
        const rz = 1.32 + flare * 0.65;
        return [side * Math.cos(ang * 0.65) * rx, y, Math.sin(ang) * rz];
      },
    });
    group.add(new THREE.Mesh(prepareShatterGeometry(hipPlateGeo, rng, new THREE.Vector3(side * 1.4, -0.2, 0)), matArmor));
  }

  return group;
}

/**
 * Builds the sculpted horned oni/mecha-demon head:
 * - Organic angular skull with furrowed brow ridge, recessed eye sockets, sharp
 *   cheekbones, and narrow tapered V-jaw & chin
 * - Articulated fanged demonic mouth cavity
 * - Three blazing glowing amber-yellow sculpted eyes (2 slanted almond + 1 vertical diamond 3rd eye)
 * - Twin gracefully curved sweeping demonic horns + swept cheek/ear fins!
 */
function _buildSculptedOniHead(matArmor, matDetail, matEye, rng) {
  const headPivot = new THREE.Group();

  // 1. Sculpted anatomical demonic skull/helm (NOT a simple sphere!)
  const skullGeo = createSculptedSurface({
    uSegs: 28,
    vSegs: 20,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      // v = 0 (pointed chin tip) -> v = 1 (crown apex)
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta); // X
      const s = Math.sin(theta); // +Z face, -Z occiput

      const phi = (v - 0.5) * Math.PI; // -pi/2 .. +pi/2
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      let y = 1.18 + sinP * 1.24;
      // Elongated cranial sweep backward-upward like an oni/samurai helm
      const crownSweepZ = Math.max(0, v - 0.58) * -0.34;

      // Base anatomical head width & depth
      let rx = cosP * 1.14;
      let rz = cosP * 1.22;

      // Narrow V-tapered demonic jaw & pointed chin (v < 0.44)
      if (v < 0.46) {
        const jt = 1.0 - v / 0.46; // 0 at mid-face -> 1 at chin tip
        rx *= 1.0 - jt * 0.48;
        // Chin projects slightly forward & sharpens
        if (s > 0) {
          rz *= 1.0 + jt * 0.14 * Math.pow(s, 1.5);
        } else {
          rz *= 1.0 - jt * 0.25;
        }
      }

      // Sharp flared zygomatic cheekbones (v ~ 0.44, lateral-front)
      const cheekMask = _smoothBump(v, 0.45, 0.11) * Math.pow(Math.abs(c), 1.8) * Math.max(0, s * 0.65 + 0.55);
      rx += cheekMask * 0.22;
      rz += cheekMask * 0.12;

      // Prominent furrowed angry brow ridge (v ~ 0.62, +Z, dipping down fiercely at nose bridge!)
      const browV = 0.61 + 0.05 * Math.abs(c);
      const browMask = _smoothBump(v, browV, 0.075) * Math.pow(Math.max(0, s), 1.4);
      rz += browMask * 0.24;

      // Recessed eye sockets right below brow (v ~ 0.51, lateral front)
      const socketMask =
        _smoothBump(v, 0.51, 0.075) *
        _smoothBump(Math.abs(c), 0.44, 0.22) *
        Math.max(0, s);
      rz -= socketMask * 0.16;

      // Sculpted angular nose bridge & menacing snarl muzzle ridge
      const noseMask = _smoothBump(v, 0.44, 0.09) * Math.pow(Math.max(0, s), 8.0);
      rz += noseMask * 0.16;

      // Slight recessed mouth crease (v ~ 0.25, +Z) so glowing fanged snarl nests inside
      const mouthRecess =
        _smoothBump(v, 0.25, 0.065) *
        Math.max(0, 1.0 - Math.abs(c) * 1.9) *
        Math.pow(Math.max(0, s), 2.5);
      rz -= mouthRecess * 0.14;

      // Subtle central cranial crest ridge on forehead/crown
      const crestMask = Math.pow(Math.max(0, 1.0 - Math.abs(c) * 4.5), 2.0) * _smoothBump(v, 0.78, 0.18);
      y += crestMask * 0.10;
      rz += crestMask * 0.08 * Math.max(0, s);

      return [c * rx, y, s * rz + crownSweepZ];
    },
  });
  headPivot.add(new THREE.Mesh(prepareShatterGeometry(skullGeo, rng, new THREE.Vector3(0, 1.15, 0)), matArmor));

  // 2. Twin Gracefully Curved Sweeping Demonic Horns (parabolic/helical loft to razor points!)
  for (const side of [-1, 1]) {
    const hornGeo = createCurvedLimbLoft({
      radialSegs: 12,
      lengthSegs: 14,
      initialRight: new THREE.Vector3(1, 0, 0),
      spine: (v) => {
        // Sweeps gracefully outward, then arcs sharply upward and slightly forward like reference oni horns!
        const x = side * (0.56 + 1.05 * Math.sin(v * Math.PI * 0.68) - 0.18 * v * v);
        const y = 1.90 + v * 2.55 + v * v * 0.32;
        const z = 0.16 - 0.28 * Math.sin(v * Math.PI * 0.55) + Math.pow(v, 2.2) * 0.92;
        return [x, y, z];
      },
      crossSection: (v, theta, c, s) => {
        // Thick muscular horn root tapering smoothly to needle point, with subtle ridge fluting
        const r = Math.max(0.015, 0.34 * Math.pow(1.0 - v, 0.88) * (1.0 + 0.14 * _smoothBump(v, 0.08, 0.10)));
        const flute = 1.0 + 0.07 * Math.cos(theta * 4.0);
        return [c * r * 0.88 * flute, s * r * 1.12 * flute];
      },
    });
    headPivot.add(new THREE.Mesh(prepareShatterGeometry(hornGeo, rng, new THREE.Vector3(0, 1.9, 0)), matDetail));
  }

  // 3. Swept Oni Cheek-Horns / Winged Ear Fins (matching the reference's dramatic head silhouette!)
  for (const side of [-1, 1]) {
    const earGeo = createCurvedLimbLoft({
      radialSegs: 10,
      lengthSegs: 10,
      initialRight: new THREE.Vector3(0, 1, 0),
      spine: (v) => [
        side * (0.94 + v * 1.12 + v * v * 0.18),
        1.08 + v * 0.68 + v * v * 0.28,
        0.02 - v * 0.52,
      ],
      crossSection: (v, _theta, c, s) => {
        const r = Math.max(0.014, 0.28 * Math.pow(1.0 - v, 0.82));
        return [c * r * 1.25, s * r * 0.52];
      },
    });
    headPivot.add(new THREE.Mesh(prepareShatterGeometry(earGeo, rng, new THREE.Vector3(0, 1.2, 0)), matDetail));
  }

  // 4. THREE BLAZING GLOWING AMBER-YELLOW SCULPTED EYES
  // Pair of fierce angled almond side eyes hugging the eye socket curvature cleanly proud of skull
  for (const side of [-1, 1]) {
    const eyeGeo = createSculptedSurface({
      uSegs: 10,
      vSegs: 6,
      closedU: false,
      flipWinding: side < 0,
      point: (u, v) => {
        // u: 0 (inner tear duct) -> 1 (sharp outer angled eye corner)
        // v: 0 (lower lid) -> 1 (upper lid)
        const almondH = Math.sin(u * Math.PI) * (0.24 - 0.04 * u);
        const x = side * (0.19 + u * 0.54);
        const yCenter = 1.16 + u * 0.20 + Math.sin(u * Math.PI) * 0.03;
        const y = yCenter + (v - 0.5) * almondH;
        // Sit cleanly proud of the recessed eye socket across full width
        const z = 1.25 - 0.28 * Math.pow(u, 1.55) + Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.07;
        return [x, y, z];
      },
    });
    headPivot.add(new THREE.Mesh(prepareShatterGeometry(eyeGeo, rng, new THREE.Vector3(0, 1.2, 0.4)), matEye));
  }

  // Blazing vertical-diamond sculpted Third Eye centered cleanly proud on forehead above brow ridge
  const thirdEyeGeo = createSculptedSurface({
    uSegs: 10,
    vSegs: 10,
    closedU: false,
    point: (u, v) => {
      const su = (u - 0.5) * 2.0; // -1..+1
      const sv = (v - 0.5) * 2.0; // -1..+1
      // Crisp diamond/teardrop outline
      const wFactor = Math.max(0.02, 1.0 - Math.abs(sv));
      const x = su * 0.22 * Math.pow(wFactor, 0.72);
      const y = 1.78 + sv * 0.34;
      const dome = Math.max(0, 1.0 - su * su * 0.6 - sv * sv * 0.6);
      const z = 1.28 - 0.14 * sv * sv + dome * 0.12;
      return [x, y, z];
    },
  });
  headPivot.add(new THREE.Mesh(prepareShatterGeometry(thirdEyeGeo, rng, new THREE.Vector3(0, 1.78, 0.5)), matEye));

  // 5. Articulated Menacing Fanged Mouth & Lower Jaw Snarl
  const jawGroup = new THREE.Group();
  jawGroup.position.set(0, 0.54, 1.00);
  headPivot.add(jawGroup);

  // Curved glowing inner snarl grimace
  const mouthGeo = createSculptedSurface({
    uSegs: 12,
    vSegs: 5,
    closedU: false,
    point: (u, v) => {
      const su = (u - 0.5) * 2.0; // -1..+1
      const x = su * 0.46;
      const h = (0.17 - 0.07 * su * su) * (v - 0.5) * 2.0;
      const snarlCurve = 0.05 * su * su; // curled fierce snarl corners
      const y = h + snarlCurve;
      const z = 0.18 - 0.16 * su * su;
      return [x, y, z];
    },
  });
  jawGroup.add(new THREE.Mesh(prepareShatterGeometry(mouthGeo, rng, new THREE.Vector3(0, 0, -0.3)), matEye));

  // 4 sharp sculpted demonic canine fangs (2 upper pointing down, 2 lower pointing up)
  for (const side of [-1, 1]) {
    for (const isUpper of [true, false]) {
      const fangGeo = createCurvedLimbLoft({
        radialSegs: 6,
        lengthSegs: 4,
        initialRight: new THREE.Vector3(1, 0, 0),
        spine: (v) => [
          side * (0.24 - v * 0.04),
          (isUpper ? 0.14 - v * 0.22 : -0.14 + v * 0.20),
          0.14 + Math.sin(v * Math.PI) * 0.04,
        ],
        crossSection: (v, _theta, c, s) => {
          const r = Math.max(0.008, 0.055 * (1.0 - v));
          return [c * r, s * r];
        },
      });
      jawGroup.add(new THREE.Mesh(prepareShatterGeometry(fangGeo, rng, new THREE.Vector3(0, 0, -0.2)), matEye));
    }
  }

  return { headPivot, jawGroup };
}

/**
 * Builds an organically contoured muscular Titan leg:
 * - Sculpted thigh with sweeping outer vastus lateralis, anterior rectus femoris,
 *   inner teardrop vastus medialis & hamstring sweep
 * - Angled shield-shaped sculpted patella knee armor plate
 * - Muscular gastrocnemius calf with crisp tibial shin ridge tapering to slim Achilles ankle
 * - Contoured armored demon foot with curved instep, heel spur & 3 splayed toe-claws!
 */
function _buildSculptedTitanLeg(side, matLimb, matArmor, matDetail, rng) {
  const hip = new THREE.Group();
  hip.position.set(side * 1.44, -0.38, 0);

  // 1. Sculpted Muscular Thigh (len = 2.58)
  const thighLen = 2.58;
  const thighGeo = createCurvedLimbLoft({
    radialSegs: 18,
    lengthSegs: 14,
    initialRight: new THREE.Vector3(1, 0, 0),
    spine: (v) => [
      side * Math.sin(v * Math.PI) * 0.14,
      -v * thighLen,
      Math.sin(v * Math.PI) * 0.16,
    ],
    crossSection: (v, _theta, c, s) => {
      // Strong upper hip base tapering smoothly to knee
      const base = 1.06 * (1.0 - 0.26 * v) + 0.14 * Math.sin(v * Math.PI);
      // Outer vastus lateralis dramatic lateral sweep (v ~ 0.42)
      const vastusLat = Math.max(0, side * c) * _smoothBump(v, 0.42, 0.30) * 0.26;
      // Anterior rectus femoris bulge (+Z, v ~ 0.45)
      const quadFront = Math.max(0, s) * _smoothBump(v, 0.46, 0.30) * 0.26;
      // Inner teardrop vastus medialis bulge just above knee (v ~ 0.72)
      const teardrop = Math.max(0, -side * c) * Math.max(0, s * 0.5 + 0.5) * _smoothBump(v, 0.72, 0.18) * 0.18;
      // Posterior hamstring curve (-Z, v ~ 0.38)
      const hamstring = Math.max(0, -s) * _smoothBump(v, 0.38, 0.28) * 0.18;
      const rx = base * 0.94 + vastusLat + teardrop;
      const rz = base * 1.02 + quadFront + hamstring;
      return [c * rx, s * rz];
    },
  });
  hip.add(new THREE.Mesh(prepareShatterGeometry(thighGeo, rng, new THREE.Vector3(0, -1.2, 0)), matLimb));

  // 2. Sculpted Angled Patella Knee Armor Plate (sleek curved diamond shield, NOT an octahedron!)
  const kneeShieldGeo = createSculptedSurface({
    uSegs: 12,
    vSegs: 10,
    closedU: false,
    point: (u, v) => {
      const su = (u - 0.5) * 2.0; // -1..+1
      const sv = (v - 0.5) * 2.0; // -1..+1
      // Pointed top & bottom diamond-shield silhouette
      const taper = Math.max(0.14, 1.0 - 0.72 * Math.pow(Math.abs(sv), 1.45));
      const x = su * 0.72 * taper;
      const y = -thighLen + 0.08 + sv * 0.76;
      // Sharp central armored ridge wrapping backward around knee sides
      const ridge = (1.0 - Math.abs(su)) * 0.24 * (1.0 - 0.4 * sv * sv);
      const wrap = 0.78 - 0.38 * su * su - 0.14 * sv * sv;
      return [x, y, wrap + ridge];
    },
  });
  hip.add(new THREE.Mesh(prepareShatterGeometry(kneeShieldGeo, rng, new THREE.Vector3(0, -thighLen, 0.4)), matArmor));

  const knee = new THREE.Group();
  knee.position.set(0, -thighLen, 0);
  hip.add(knee);

  // 3. Sculpted Muscular Gastrocnemius Calf & Armored Shin (len = 2.16)
  const shinLen = 2.16;
  const shinGeo = createCurvedLimbLoft({
    radialSegs: 18,
    lengthSegs: 14,
    initialRight: new THREE.Vector3(1, 0, 0),
    spine: (v) => [
      side * (-0.04 + Math.sin(v * Math.PI) * 0.08),
      -v * shinLen,
      -Math.sin(v * Math.PI) * 0.12 + v * 0.06,
    ],
    crossSection: (v, _theta, c, s) => {
      // Taper smoothly from upper tibia down into a sleek athletic ankle
      const base = 0.80 * (1.0 - 0.38 * v);
      // High sweeping gastrocnemius calf muscle bulge on posterior & outer sides (v ~ 0.34)
      const calfBack = Math.max(0, -s) * _smoothBump(v, 0.34, 0.25) * 0.36;
      const calfOuter = Math.max(0, side * c) * _smoothBump(v, 0.32, 0.24) * 0.20;
      const calfInner = Math.max(0, -side * c) * _smoothBump(v, 0.38, 0.22) * 0.14;
      // Crisp forward tibial shin crest (+Z)
      const shinCrest = Math.pow(Math.max(0, s), 3.0) * (0.18 * (1.0 - 0.4 * v));
      // Subtle ankle armor cuff flare right above foot (v ~ 0.94)
      const ankleCuff = _smoothBump(v, 0.94, 0.09) * 0.12;
      const rx = base * 0.92 + calfOuter + calfInner + ankleCuff;
      const rz = base * 0.98 + calfBack + shinCrest + ankleCuff;
      return [c * rx, s * rz];
    },
  });
  knee.add(new THREE.Mesh(prepareShatterGeometry(shinGeo, rng, new THREE.Vector3(0, -1.0, 0)), matArmor));

  // 4. Sculpted Contoured Armored Demon Foot & 3 Splayed Toe-Claws (sole rests at local y = -0.34)
  const ankle = new THREE.Group();
  ankle.position.set(0, -shinLen, 0.06);
  knee.add(ankle);

  // Main contoured instep & armored heel loft (flat sole at y = -0.34)
  const footGeo = createSculptedSurface({
    uSegs: 16,
    vSegs: 10,
    closedU: true,
    capStart: true,
    capEnd: true,
    point: (u, v) => {
      // v = 0 (armored heel spur at z = -0.68) -> v = 1 (forefoot toe base at z = +1.15)
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);

      const z = THREE.MathUtils.lerp(-0.68, 1.15, v);
      // Narrower heel broadening slightly across forefoot arch, tapering into toe bridge
      const width = (0.48 + 0.28 * Math.sin(v * Math.PI * 0.85)) * (1.0 - 0.12 * v);
      // Dorsal arch peaks at ankle instep (v ~ 0.35), slopes gracefully down toward toes (v = 1)
      const topH = 0.44 * _smoothBump(v, 0.32, 0.36) + 0.18 * (1.0 - v * 0.5);
      // Flat sole on bottom (s < 0) so foot grips the grid floor cleanly at y = -0.34!
      const y = s >= 0 ? -0.34 + 0.22 + s * topH : -0.34 + (1.0 + s) * 0.22;
      return [c * width, y, z];
    },
  });
  ankle.add(new THREE.Mesh(prepareShatterGeometry(footGeo, rng, new THREE.Vector3(0, -0.15, 0.2)), matDetail));

  // 3 sculpted splayed armored demon toe-claws gripping the grid floor
  const toeConfigs = [
    { x: -0.36, len: 0.72, splay: -0.26, r: 0.17 },
    { x: 0.0, len: 0.86, splay: 0.0, r: 0.19 },
    { x: 0.36, len: 0.72, splay: 0.26, r: 0.17 },
  ];
  for (const tc of toeConfigs) {
    const toeGeo = createCurvedLimbLoft({
      radialSegs: 8,
      lengthSegs: 6,
      initialRight: new THREE.Vector3(1, 0, 0),
      spine: (v) => [
        tc.x + tc.splay * v * tc.len,
        -0.18 - 0.12 * v + 0.07 * Math.sin(v * Math.PI),
        1.06 + v * tc.len,
      ],
      crossSection: (v, _theta, c, s) => {
        const r = Math.max(0.015, tc.r * Math.pow(1.0 - v, 0.78));
        return [c * r * 0.92, s * r * 0.78];
      },
    });
    ankle.add(new THREE.Mesh(prepareShatterGeometry(toeGeo, rng, new THREE.Vector3(0, -0.2, 0.8)), matDetail));
  }

  return { hip, knee, ankle };
}

/**
 * Builds the 4,800-triangle GPU Shatter Particle Cloud seeded throughout the
 * sculpted Titan's 14.5-unit silhouette (V-taper torso, horned head, 6 arms,
 * muscular legs) for the Act III explosion!
 */
function _titanCreateShatterCloudGeometry(count, rng) {
  const vertCount = count * 3;
  const positions = new Float32Array(vertCount * 3);
  const spawnPositions = new Float32Array(vertCount * 3);
  const blastDirs = new Float32Array(vertCount * 3);
  const seeds = new Float32Array(vertCount * 4);
  const corners = new Float32Array(vertCount * 3);

  const tri = [
    [0.0, 1.0, 0.0],
    [0.86, -0.58, 0.0],
    [-0.86, -0.58, 0.0],
  ];

  // Impact epicenter near Titan's chest/solar plexus (local y ~ 7.6, z ~ +1.8)
  const epi = new THREE.Vector3(0, 7.6, 1.8);
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const zone = rng();
    let sx = 0;
    let sy = 7.5;
    let sz = 0;

    if (zone < 0.36) {
      // Sculpted V-taper chest & abs
      const hFrac = rng();
      const halfW = 1.6 + hFrac * 1.4;
      sx = (rng() - 0.5) * 2.0 * halfW;
      sy = 5.3 + hFrac * 5.9;
      sz = (rng() - 0.5) * 3.1;
    } else if (zone < 0.68) {
      // Primary crimson + secondary upper-back & lower-flank purple arms
      const side = rng() < 0.5 ? -1 : 1;
      const isBack = rng() < 0.52;
      const reach = rng();
      sx = side * (2.3 + reach * 5.7);
      sy = isBack ? 6.8 + rng() * 4.8 : 6.4 + rng() * 3.9;
      sz = isBack ? -1.4 + reach * 2.4 : 0.6 + reach * 4.6;
    } else if (zone < 0.80) {
      // Horned demonic head & curved horns
      sx = (rng() - 0.5) * 2.8;
      sy = 11.4 + rng() * 3.6;
      sz = (rng() - 0.5) * 2.2 + 0.35;
    } else {
      // Wide muscular combat stance legs
      const side = rng() < 0.5 ? -1 : 1;
      const hFrac = rng();
      sx = side * (1.25 + (1.0 - hFrac) * 0.65 + (rng() - 0.5) * 1.1);
      sy = 0.15 + hFrac * 5.1;
      sz = (rng() - 0.5) * 2.2;
    }

    // Radial blast vector outward from impact epicenter + strong forward/upward bloom
    dir.set(sx - epi.x, sy - epi.y + 1.2, sz - epi.z - 0.8);
    if (dir.lengthSq() < 0.01) {
      dir.set(rng() - 0.5, rng() - 0.2, rng() - 0.5);
    }
    dir.normalize();
    dir.x += (rng() - 0.5) * 0.9;
    dir.y += (rng() - 0.28) * 0.85;
    dir.z += (rng() - 0.5) * 0.9;
    dir.normalize();

    const distNorm = THREE.MathUtils.clamp(
      Math.hypot(sx - epi.x, sy - epi.y, sz - epi.z) / 11.0,
      0,
      1
    );
    const s0 = distNorm * 0.72 + rng() * 0.28;
    const s1 = 0.45 + rng() * 1.15;
    const s2 = rng(); // crimson (0..0.36), magenta (0.36..0.68), molten amber sparks (0.68..1.0)
    const s3 = 0.16 + rng() * 0.40;
    const aspect = 0.7 + rng() * 1.1;

    for (let k = 0; k < 3; k++) {
      const vi = i * 3 + k;
      positions[vi * 3] = 0;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = 0;

      spawnPositions[vi * 3] = sx;
      spawnPositions[vi * 3 + 1] = sy;
      spawnPositions[vi * 3 + 2] = sz;

      blastDirs[vi * 3] = dir.x;
      blastDirs[vi * 3 + 1] = dir.y;
      blastDirs[vi * 3 + 2] = dir.z;

      seeds[vi * 4] = s0;
      seeds[vi * 4 + 1] = s1;
      seeds[vi * 4 + 2] = s2;
      seeds[vi * 4 + 3] = s3;

      corners[vi * 3] = tri[k][0];
      corners[vi * 3 + 1] = tri[k][1] * aspect;
      corners[vi * 3 + 2] = tri[k][2];
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSpawnPos', new THREE.BufferAttribute(spawnPositions, 3));
  geo.setAttribute('aBlastDir', new THREE.BufferAttribute(blastDirs, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corners, 3));
  return geo;
}

// ============================================================================
// MAIN TITAN FACTORY
// ============================================================================

/**
 * Creates the towering sculpted Four-Armed Crimson Wireframe Oni/Mecha-Demon Titan
 * standing at (0, 0, -32), ~14.6 units tall, facing +Z toward the hero, with:
 * - Organic contour-following quad-grid muscular anatomy juxtaposing the boxy skyline
 * - Sweeping sculpted pectoral armor plates, V-taper ribcage/obliques & curved 6-pack abs
 * - Sculpted horned oni skull with furrowed brow, twin curved horns, swept ear fins,
 *   fanged grimace & THREE blazing glowing amber eyes
 * - Primary front crimson arms with flared amber/gold gauntlets & 5 curved clawed fingers
 * - Secondary upper-back & lower-flank electric purple/magenta muscular clawed arms
 * - Sculpted muscular quadriceps, patella knee armor, gastrocnemius calves & clawed feet
 * - Act III impact spiderweb fracture seams, GPU triangle-shatter meshes,
 *   4,800-particle GPU explosion cloud & triple expanding shockwave rings!
 */
export function createTitan(scene) {
  const rng = mulberry32(9001666);

  const group = new THREE.Group();
  group.name = 'CrimsonTitan';
  group.position.set(0, 0, -32);

  // Body container so solid meshes can hide cleanly at the very end of shatter while GPU cloud/rings live on
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  const wireMaterials = [];

  function makeTitanMat(opts) {
    const mat = createQuadWireframeMaterial({
      useShatter: true,
      shatterScale: 24.0,
      crackColor: 0xd8ffff,
      ...opts,
    });
    wireMaterials.push(mat);
    return mat;
  }

  // Refined contour-following quad-grid frequencies & crisp line weights per anatomical scale
  const matCrimsonTorso = makeTitanMat({
    colorA: 0xff2622,
    colorB: 0xd60048,
    gridFreq: [22, 14],
    lineWidth: 0.072,
    intensity: 1.08,
    fresnelBoost: 0.52,
  });

  const matCrimsonArmor = makeTitanMat({
    colorA: 0xff2e22,
    colorB: 0xff004c,
    gridFreq: [10, 8],
    lineWidth: 0.074,
    intensity: 1.14,
    fresnelBoost: 0.56,
  });

  const matCrimsonLimb = makeTitanMat({
    colorA: 0xff2a2a,
    colorB: 0xe80044,
    gridFreq: [14, 11],
    lineWidth: 0.072,
    intensity: 1.08,
    fresnelBoost: 0.50,
  });

  const matCrimsonDetail = makeTitanMat({
    colorA: 0xff3226,
    colorB: 0xff004c,
    gridFreq: [7, 8],
    lineWidth: 0.076,
    intensity: 1.12,
    fresnelBoost: 0.54,
  });

  // Subtle violet-crimson neck/collar gradient echoing the reference's dramatic upper-collar contrast
  const matPurpleCollar = makeTitanMat({
    colorA: 0xaa00ff,
    colorB: 0xff1654,
    gridFreq: [16, 7],
    lineWidth: 0.072,
    intensity: 1.08,
    fresnelBoost: 0.52,
  });

  const matAmberGauntlet = makeTitanMat({
    colorA: 0xffaa00,
    colorB: 0xffdd33,
    gridFreq: [12, 11],
    lineWidth: 0.076,
    intensity: 1.16,
    fresnelBoost: 0.52,
  });

  const matPurpleArms = makeTitanMat({
    colorA: 0xcc00ff,
    colorB: 0xff00aa,
    gridFreq: [13, 10],
    lineWidth: 0.074,
    intensity: 1.10,
    fresnelBoost: 0.52,
  });

  const matPurpleHand = makeTitanMat({
    colorA: 0xcc00ff,
    colorB: 0xff00aa,
    gridFreq: [6, 7],
    lineWidth: 0.076,
    intensity: 1.12,
    fresnelBoost: 0.52,
  });

  const matDemonEye = makeTitanMat({
    colorA: 0xffee33,
    colorB: 0xff9900,
    gridFreq: [3, 3],
    lineWidth: 0.14,
    intensity: 1.62,
    fresnelBoost: 0.35,
    solidFill: 0.92,
  });

  const matAuraSpike = createQuadWireframeMaterial({
    colorA: 0xff2a2a,
    colorB: 0xffaa00,
    gridFreq: [4, 10],
    lineWidth: 0.09,
    intensity: 0.92,
    fresnelBoost: 0.42,
    darkCore: false,
    additive: true,
    doubleSided: true,
    useShatter: true,
    shatterScale: 30.0,
  });
  wireMaterials.push(matAuraSpike);

  const matAuraPurple = createQuadWireframeMaterial({
    colorA: 0xff00aa,
    colorB: 0xcc00ff,
    gridFreq: [4, 10],
    lineWidth: 0.09,
    intensity: 0.90,
    fresnelBoost: 0.42,
    darkCore: false,
    additive: true,
    doubleSided: true,
    useShatter: true,
    shatterScale: 30.0,
  });
  wireMaterials.push(matAuraPurple);

  // ---------------------------------------------------------------------------
  // 1. SCULPTED PELVIS & MUSCULAR STANCE DEMON LEGS (y = 0 .. 5.35)
  // ---------------------------------------------------------------------------
  const pelvisBaseY = 5.38;
  const pelvis = new THREE.Group();
  pelvis.position.set(0, pelvisBaseY, 0);
  bodyRoot.add(pelvis);

  pelvis.add(_buildSculptedPelvis(matCrimsonArmor, matCrimsonLimb, rng));

  const leftLeg = _buildSculptedTitanLeg(-1, matCrimsonLimb, matCrimsonArmor, matCrimsonDetail, rng);
  const rightLeg = _buildSculptedTitanLeg(1, matCrimsonLimb, matCrimsonArmor, matCrimsonDetail, rng);
  pelvis.add(leftLeg.hip);
  pelvis.add(rightLeg.hip);

  // Wide dominant battle stance with feet counter-rotated flat onto the y = 0 neon grid
  leftLeg.hip.rotation.set(-0.20, 0.14, -0.22);
  leftLeg.knee.rotation.set(0.24, 0, 0.18);
  leftLeg.ankle.rotation.set(-0.04, 0, 0.04);

  rightLeg.hip.rotation.set(0.14, -0.14, 0.22);
  rightLeg.knee.rotation.set(0.16, 0, -0.18);
  rightLeg.ankle.rotation.set(-0.30, 0, -0.04);

  // ---------------------------------------------------------------------------
  // 2. SCULPTED V-TAPER TORSO, PECTORAL PLATES, 6-PACK ABS & RIBBED NECK
  // ---------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, 0.56, 0);
  pelvis.add(torso);

  // Continuous muscular V-taper torso core
  torso.add(_buildSculptedTorsoCore(matCrimsonTorso, rng));

  // Sweeping contoured pectoral armor plates (left & right)
  torso.add(_buildSculptedPectoralPlate(-1, matCrimsonArmor, rng));
  torso.add(_buildSculptedPectoralPlate(1, matCrimsonArmor, rng));

  // Organically contoured 6-pack abs & diagonal oblique flank armor
  torso.add(_buildSculptedAbsAndObliques(matCrimsonArmor, matCrimsonLimb, rng));

  // Muscular trapezius hood & ribbed violet-crimson collar neck
  torso.add(_buildSculptedNeckAndTraps(matPurpleCollar, matCrimsonArmor, rng));

  // ---------------------------------------------------------------------------
  // 3. SCULPTED HORNED ONI HEAD, TWIN CURVED HORNS & THREE BLAZING AMBER EYES
  // ---------------------------------------------------------------------------
  const { headPivot, jawGroup } = _buildSculptedOniHead(
    matCrimsonArmor,
    matCrimsonDetail,
    matDemonEye,
    rng
  );
  headPivot.position.set(0, 5.95, 0.34);
  torso.add(headPivot);

  // ---------------------------------------------------------------------------
  // 4. SCULPTED MULTI-ARMED SILHOUETTE (PRIMARY CRIMSON + SECONDARY PURPLE ARMS)
  // ---------------------------------------------------------------------------
  function buildPrimaryCrimsonArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 3.12, 4.72, 0.26);
    torso.add(shoulder);

    // Sculpted teardrop deltoid pauldron
    shoulder.add(_buildSculptedDeltoid(side, 1.24, matCrimsonArmor, rng));

    // Contoured muscular crimson bicep/tricep upper arm
    const upperLen = 2.82;
    shoulder.add(_buildSculptedUpperArm(upperLen, 1.0, side, matCrimsonLimb, rng, 16, 12));

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperLen, 0);
    shoulder.add(elbow);

    // Flared sculpted AMBER/GOLD armored gauntlet forearm + swept elbow crest!
    const foreLen = 2.68;
    elbow.add(_buildSculptedForearm(foreLen, 1.02, side, true, matAmberGauntlet, rng, 16, 12));
    elbow.add(_buildGauntletElbowCrest(side, matAmberGauntlet, rng));

    const wrist = new THREE.Group();
    wrist.position.set(0, -foreLen, 0);
    elbow.add(wrist);

    // Sculpted broad palm + 5 curved splayed crimson claws
    const hand = _buildSculptedClawedHand(matCrimsonDetail, rng, side, 1.24);
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  }

  function buildSecondaryPurpleArm(side, isUpper) {
    const shoulder = new THREE.Group();
    shoulder.position.set(
      side * (isUpper ? 2.58 : 2.28),
      isUpper ? 5.12 : 2.92,
      -1.12
    );
    torso.add(shoulder);

    // Tapered purple deltoid emerging organically from upper back / lower rib flank
    shoulder.add(_buildSculptedDeltoid(side, isUpper ? 0.86 : 0.82, matPurpleArms, rng));

    const upperLen = isUpper ? 2.75 : 2.62;
    shoulder.add(_buildSculptedUpperArm(upperLen, 0.78, side, matPurpleArms, rng, 12, 10));

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperLen, 0);
    shoulder.add(elbow);

    const foreLen = isUpper ? 2.68 : 2.58;
    elbow.add(_buildSculptedForearm(foreLen, 0.76, side, false, matPurpleArms, rng, 12, 10));

    const wrist = new THREE.Group();
    wrist.position.set(0, -foreLen, 0);
    elbow.add(wrist);

    const hand = _buildSculptedClawedHand(matPurpleHand, rng, side, 1.12);
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  }

  const frontLeftArm = buildPrimaryCrimsonArm(-1);
  const frontRightArm = buildPrimaryCrimsonArm(1);
  const backLeftArm = buildSecondaryPurpleArm(-1, true);
  const backRightArm = buildSecondaryPurpleArm(1, true);
  const lowerLeftArm = buildSecondaryPurpleArm(-1, false);
  const lowerRightArm = buildSecondaryPurpleArm(1, false);

  // ---------------------------------------------------------------------------
  // 5. RADIATING CRIMSON / MAGENTA / AMBER SPEED-LINE AURA SPIKES BEHIND TORSO
  // ---------------------------------------------------------------------------
  const auraGroup = new THREE.Group();
  auraGroup.position.set(0, 4.2, -1.75);
  torso.add(auraGroup);

  const auraCount = 16;
  const auraSpikes = [];
  for (let i = 0; i < auraCount; i++) {
    const frac = i / (auraCount - 1);
    const angle = (frac - 0.5) * Math.PI * 1.48;
    const len = 5.5 + (i % 3) * 2.1 + rng() * 1.4;
    const rad = 0.22 + (i % 2) * 0.14;

    const spikeGeo = new THREE.ConeGeometry(rad, len, 4, 6);
    spikeGeo.translate(0, len * 0.5 + 1.6, 0);
    const mat = i % 3 === 1 ? matAuraPurple : matAuraSpike;
    const mesh = new THREE.Mesh(prepareShatterGeometry(spikeGeo, rng, new THREE.Vector3(0, 0, 0)), mat);
    mesh.rotation.z = angle;
    mesh.rotation.x = -0.22 - rng() * 0.2;
    auraGroup.add(mesh);
    auraSpikes.push({ mesh, baseLen: len, phase: rng() * Math.PI * 2 });
  }

  // ---------------------------------------------------------------------------
  // 6. ACT III GPU PARTICLE SHATTER CLOUD (4,800 SHARDS) + SHOCKWAVE RINGS + CORE
  // ---------------------------------------------------------------------------
  const shatterCloudGeo = _titanCreateShatterCloudGeometry(4800, rng);
  const shatterCloudMat = createTitanShatterMaterial();
  const shatterCloudMesh = new THREE.Mesh(shatterCloudGeo, shatterCloudMat);
  shatterCloudMesh.frustumCulled = false;
  shatterCloudMesh.renderOrder = 6;
  group.add(shatterCloudMesh);

  // Triple nested expanding shockwave rings at Titan's chest impact zone
  const shockOrigin = new THREE.Vector3(0, 6.8, 2.2);
  const ringConfigs = [
    { colorA: 0xff2a2a, colorB: 0x00f5ff, rot: [0.08, 0.0, 0.0], maxScale: 26, delay: 0.0 },
    { colorA: 0xff00aa, colorB: 0xffffff, rot: [Math.PI * 0.42, 0.35, 0.2], maxScale: 22, delay: 0.06 },
    { colorA: 0xffaa00, colorB: 0xff2a2a, rot: [-Math.PI * 0.36, -0.4, 0.45], maxScale: 18, delay: 0.12 },
  ];

  const shockRings = ringConfigs.map((cfg) => {
    const mat = createShockwaveRingMaterial({ colorA: cfg.colorA, colorB: cfg.colorB });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.copy(shockOrigin);
    mesh.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
    mesh.visible = false;
    mesh.renderOrder = 7;
    group.add(mesh);
    return { mesh, mat, maxScale: cfg.maxScale, delay: cfg.delay };
  });

  // Compact subtle impact detonation flare core (max radius ~1.05 units so Dutch-angle close-up stays crisp!)
  const impactCoreMat = createEnergyCoreMaterial({
    colorInner: 0xd8ffff,
    colorOuter: 0xff2a2a,
    colorAccent: 0x00f5ff,
  });
  const impactCoreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 3), impactCoreMat);
  impactCoreMesh.position.copy(shockOrigin);
  impactCoreMesh.visible = false;
  impactCoreMesh.renderOrder = 8;
  group.add(impactCoreMesh);

  if (scene) {
    scene.add(group);
  }

  function smooth(e0, e1, x) {
    const v = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
    return v * v * (3 - 2 * v);
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function update(state) {
    const t = state.t ?? 0;
    const simTime = state.simTime ?? t;
    const titanPos = state.titanPos;
    const heroPos = state.heroPos;
    const impactFlash = THREE.MathUtils.clamp(state.impactFlash ?? 0, 0, 1);
    const shatterAmount = THREE.MathUtils.clamp(state.shatterAmount ?? 0, 0, 1);

    if (titanPos) {
      group.position.copy(titanPos);
    }

    // -------------------------------------------------------------------------
    // Menacing Organic Breathing, Hero Tracking, Combat Lunge & Impact Recoil
    // -------------------------------------------------------------------------
    const breathe = Math.sin(simTime * 2.1);
    const breathe2 = Math.sin(simTime * 2.1 - 0.55);
    const menaceWave = Math.sin(simTime * 3.4);

    // Distance factor as hero sprints closer (0 far at z=+32 -> 1 close at z=-24.5)
    const heroDistZ = heroPos ? Math.max(1.0, heroPos.z - group.position.z) : 32.0;
    const heroApproach = clamp01(1.0 - (heroDistZ - 7.5) / 56.0);

    // Act IIIa (11.0 - 13.55s): Titan leans forward & lunges its arms menacingly to crush hero
    const lungeIn = smooth(11.0, 13.35, t) * (1.0 - smooth(13.55, 13.8, t));
    // Act IIIb (13.55+): Violent backward chest recoil from hero's revenge punch!
    const recoil = smooth(13.52, 13.95, t);

    pelvis.position.y = pelvisBaseY + breathe * 0.10 - lungeIn * 0.52;
    pelvis.position.z = lungeIn * 1.42 - recoil * 1.35;

    // Subtle muscular stance crouch during Act IIIa lunge so clawed feet stay firmly planted on y = 0!
    const kneeCrouch = lungeIn * 0.42;
    leftLeg.hip.rotation.set(-0.20 - kneeCrouch * 0.58, 0.14, -0.22 - lungeIn * 0.04);
    leftLeg.knee.rotation.set(0.24 + kneeCrouch * 1.18, 0, 0.18);
    leftLeg.ankle.rotation.set(-0.04 - kneeCrouch * 0.58, 0, 0.04);

    rightLeg.hip.rotation.set(0.14 - kneeCrouch * 0.52, -0.14, 0.22 + lungeIn * 0.04);
    rightLeg.knee.rotation.set(0.16 + kneeCrouch * 1.12, 0, -0.18);
    rightLeg.ankle.rotation.set(-0.30 - kneeCrouch * 0.56, 0, -0.04);

    // Subtle heroic chest heave & ribcage expansion
    torso.scale.set(1.0 + breathe * 0.018, 1.0 + breathe * 0.012, 1.0 + breathe * 0.022);
    torso.rotation.x = 0.13 + breathe * 0.038 + lungeIn * 0.34 - recoil * 0.42;
    torso.rotation.y = Math.sin(simTime * 1.15) * 0.085 * (1.0 - lungeIn * 0.65);

    // Horned oni head tracks progressively downward to glare at the approaching hero!
    const trackPitch = 0.18 + heroApproach * 0.20;
    headPivot.rotation.x = trackPitch + breathe2 * 0.045 + lungeIn * 0.14 - recoil * 0.56;
    headPivot.rotation.y = Math.sin(simTime * 1.6) * 0.12 * (1.0 - lungeIn * 0.85);
    headPivot.rotation.z = Math.sin(simTime * 0.9) * 0.04;

    // Subtle demonic snarl jaw pulse (opens wider on lunge and impact!)
    const snarlOpen = 0.03 * (0.5 + 0.5 * breathe) + lungeIn * 0.07 + impactFlash * 0.09;
    jawGroup.position.y = 0.54 - snarlOpen * 0.55;
    jawGroup.scale.set(1.0 + snarlOpen * 0.4, 1.0 + snarlOpen * 1.8, 1.0);

    // Primary front crimson arms: spread wide & lunging forward (+Z) with flared amber gauntlets!
    const frontReachX = -0.90 - lungeIn * 0.46 + recoil * 0.65;
    const frontElbowX = -0.80 + lungeIn * 0.26 + Math.sin(simTime * 2.8) * 0.11;
    const clawFlex = 0.32 + 0.14 * Math.sin(simTime * 3.1) + lungeIn * 0.22;

    frontLeftArm.shoulder.rotation.set(
      frontReachX + menaceWave * 0.09,
      0.36 - lungeIn * 0.24,
      -0.76 - breathe2 * 0.04 - lungeIn * 0.14 - recoil * 0.35
    );
    frontLeftArm.elbow.rotation.set(frontElbowX, 0.24, 0);
    frontLeftArm.wrist.rotation.set(clawFlex, 0.36, 0.18);

    frontRightArm.shoulder.rotation.set(
      frontReachX - menaceWave * 0.09,
      -0.36 + lungeIn * 0.24,
      0.76 + breathe2 * 0.04 + lungeIn * 0.14 + recoil * 0.35
    );
    frontRightArm.elbow.rotation.set(frontElbowX, -0.24, 0);
    frontRightArm.wrist.rotation.set(clawFlex, -0.36, -0.18);

    // Secondary upper-back electric purple/magenta arms: fanned high & wide behind shoulders!
    const backWave = Math.cos(simTime * 2.6);
    backLeftArm.shoulder.rotation.set(
      -0.52 - lungeIn * 0.44 + backWave * 0.13,
      0.22,
      -1.76 + lungeIn * 0.26 - recoil * 0.25
    );
    backLeftArm.elbow.rotation.set(-0.52 + backWave * 0.12, 0.20, 0.24);
    backLeftArm.wrist.rotation.set(0.28 + backWave * 0.10, 0.25, 0.14);

    backRightArm.shoulder.rotation.set(
      -0.52 - lungeIn * 0.44 - backWave * 0.13,
      -0.22,
      1.76 - lungeIn * 0.26 + recoil * 0.25
    );
    backRightArm.elbow.rotation.set(-0.52 - backWave * 0.12, -0.20, -0.24);
    backRightArm.wrist.rotation.set(0.28 - backWave * 0.10, -0.25, -0.14);

    // Lower-flank electric purple/magenta arms: sweeping forward & out around ribs!
    lowerLeftArm.shoulder.rotation.set(
      -0.86 - lungeIn * 0.35 - backWave * 0.11,
      0.34,
      -1.08 - recoil * 0.20
    );
    lowerLeftArm.elbow.rotation.set(-0.74, 0.34, 0.14);
    lowerLeftArm.wrist.rotation.set(0.32 - backWave * 0.10, 0.28, 0.12);

    lowerRightArm.shoulder.rotation.set(
      -0.86 - lungeIn * 0.35 + backWave * 0.11,
      -0.34,
      1.08 + recoil * 0.20
    );
    lowerRightArm.elbow.rotation.set(-0.74, -0.34, -0.14);
    lowerRightArm.wrist.rotation.set(0.32 + backWave * 0.10, -0.28, -0.12);

    // Pulse radiating demonic aura spikes behind torso
    for (let i = 0; i < auraSpikes.length; i++) {
      const sp = auraSpikes[i];
      const pulse = 0.88 + 0.24 * Math.sin(simTime * 9.5 + sp.phase) + impactFlash * 0.65;
      sp.mesh.scale.set(1.0 + impactFlash * 0.3, pulse, 1.0);
    }

    // -------------------------------------------------------------------------
    // Update Wireframe Shatter & Impact Fracture Uniforms on All Body Meshes
    // -------------------------------------------------------------------------
    bodyRoot.visible = shatterAmount < 0.96;

    for (let i = 0; i < wireMaterials.length; i++) {
      const u = wireMaterials[i].uniforms;
      u.uTime.value = simTime;
      u.uImpactFlash.value = impactFlash;
      u.uShatter.value = shatterAmount;
      u.uGlitch.value = impactFlash * 0.85;
    }

    // -------------------------------------------------------------------------
    // Update 4,800-Particle GPU Shatter Cloud
    // -------------------------------------------------------------------------
    shatterCloudMat.uniforms.uShatter.value = shatterAmount;
    shatterCloudMat.uniforms.uSimTime.value = simTime;
    shatterCloudMat.uniforms.uImpactFlash.value = impactFlash;

    // -------------------------------------------------------------------------
    // Update Triple Expanding Shockwave Rings & Impact Core Flare
    // -------------------------------------------------------------------------
    const ringDrive = Math.max(shatterAmount * 1.15, impactFlash * 0.14);
    for (let i = 0; i < shockRings.length; i++) {
      const r = shockRings[i];
      const prog = THREE.MathUtils.clamp(
        (ringDrive - r.delay) / Math.max(0.01, 0.72 - r.delay),
        0,
        1
      );
      r.mesh.visible = prog > 0.002 && prog < 0.995;
      if (r.mesh.visible) {
        const sc = r.maxScale * (0.35 + prog * 0.85);
        r.mesh.scale.set(sc, sc, 1);
        r.mat.uniforms.uProgress.value = prog;
        r.mat.uniforms.uTime.value = simTime;
      }
    }

    const coreStrength = clamp01(
      impactFlash * 0.85 + Math.exp(-shatterAmount * 5.2) * smooth(0.0, 0.05, shatterAmount)
    );
    impactCoreMesh.visible = coreStrength > 0.02;
    if (impactCoreMesh.visible) {
      const sc = 0.45 + coreStrength * 0.95 + Math.min(0.45, shatterAmount * 0.65);
      impactCoreMesh.scale.setScalar(sc);
      impactCoreMat.uniforms.uTime.value = simTime;
      impactCoreMat.uniforms.uCharge.value = coreStrength * 0.45;
    }
  }

  return {
    group,
    update,
  };
}
