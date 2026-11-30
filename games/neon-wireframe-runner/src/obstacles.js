import * as THREE from 'three';
import { createQuadWireframeMaterial, mulberry32 } from './shaders.js';
import {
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
  TITAN_CORE_RADIUS,
  FINISHER_RAMP_LENGTH,
  FINISHER_RAMP_HEIGHT,
  WALL_PANEL_WIDTH,
  WALL_PANEL_HEIGHT,
  WALL_PANEL_LENGTH,
  COLORS,
} from './constants.js';

export const POOL_SIZES = Object.freeze({
  static_train: 16,
  oncoming_train: 12,
  ramp: 12,
  hurdle: 18,
  gate: 14,
  titan_wave: 10,
  crystal_barrier: 14,
  drone: 12,
  titan_core: 10,
  finisher_ramp: 4,
  wall_panel: 10,
  slash_wave: 8,
  shard: 160,
  hover: 8,
  magnet: 8,
  multiplier: 8,
  shatterBursts: 28,
});

function pushLineSeg(arrPos, arrCol, x1, y1, z1, x2, y2, z2, c1, c2) {
  const col2 = c2 || c1;
  arrPos.push(x1, y1, z1, x2, y2, z2);
  arrCol.push(c1.r, c1.g, c1.b, col2.r, col2.g, col2.b);
}

/**
 * Builds a Box BufferGeometry centered at (cx, cy, cz) with face-world-scaled UVs
 * so quad-grid shader cells render as crisp uniform squares on every face.
 */
function createWorldScaledBoxGeometry(w, h, d, cx = 0, cy = 0, cz = 0, cellSize = 1.1) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;

  const faces = [
    // +X
    {
      n: [1, 0, 0],
      uScale: d / cellSize,
      vScale: h / cellSize,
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
      uScale: d / cellSize,
      vScale: h / cellSize,
      v: [
        [cx - hw, cy - hh, cz - hd, 0, 0],
        [cx - hw, cy - hh, cz + hd, 1, 0],
        [cx - hw, cy + hh, cz + hd, 1, 1],
        [cx - hw, cy + hh, cz - hd, 0, 1],
      ],
    },
    // +Y
    {
      n: [0, 1, 0],
      uScale: w / cellSize,
      vScale: d / cellSize,
      v: [
        [cx - hw, cy + hh, cz + hd, 0, 0],
        [cx + hw, cy + hh, cz + hd, 1, 0],
        [cx + hw, cy + hh, cz - hd, 1, 1],
        [cx - hw, cy + hh, cz - hd, 0, 1],
      ],
    },
    // -Y
    {
      n: [0, -1, 0],
      uScale: w / cellSize,
      vScale: d / cellSize,
      v: [
        [cx - hw, cy - hh, cz - hd, 0, 0],
        [cx + hw, cy - hh, cz - hd, 1, 0],
        [cx + hw, cy - hh, cz + hd, 1, 1],
        [cx - hw, cy - hh, cz + hd, 0, 1],
      ],
    },
    // +Z
    {
      n: [0, 0, 1],
      uScale: w / cellSize,
      vScale: h / cellSize,
      v: [
        [cx - hw, cy - hh, cz + hd, 0, 0],
        [cx + hw, cy - hh, cz + hd, 1, 0],
        [cx + hw, cy + hh, cz + hd, 1, 1],
        [cx - hw, cy + hh, cz + hd, 0, 1],
      ],
    },
    // -Z
    {
      n: [0, 0, -1],
      uScale: w / cellSize,
      vScale: h / cellSize,
      v: [
        [cx + hw, cy - hh, cz - hd, 0, 0],
        [cx - hw, cy - hh, cz - hd, 1, 0],
        [cx - hw, cy + hh, cz - hd, 1, 1],
        [cx + hw, cy + hh, cz - hd, 0, 1],
      ],
    },
  ];

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    const baseIdx = positions.length / 3;
    for (let i = 0; i < 4; i++) {
      const vt = face.v[i];
      positions.push(vt[0], vt[1], vt[2]);
      normals.push(face.n[0], face.n[1], face.n[2]);
      uvs.push(vt[3] * face.uScale, vt[4] * face.vScale);
    }
    indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a Wedge BufferGeometry sloping cleanly from y=0 at +length/2 up to y=height at -length/2.
 */
function createRampWedgeGeometry(w, h, l) {
  const hw = w * 0.5;
  const hl = l * 0.5;
  const slopeLen = Math.hypot(l, h);
  const ny = l / slopeLen;
  const nz = h / slopeLen;

  const positions = [];
  const normals = [];
  const uvs = [];

  function pushTri(a, b, c, n, ua, ub, uc) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  }

  const flb = [-hw, 0, hl];
  const frb = [hw, 0, hl];
  const rlb = [-hw, 0, -hl];
  const rrb = [hw, 0, -hl];
  const rlt = [-hw, h, -hl];
  const rrt = [hw, h, -hl];

  const uW = w / 1.0;
  const uS = slopeLen / 1.0;
  const uL = l / 1.0;
  const uH = h / 1.0;

  // Slope deck (+Y, +Z)
  pushTri(flb, frb, rrt, [0, ny, nz], [0, 0], [uW, 0], [uW, uS]);
  pushTri(flb, rrt, rlt, [0, ny, nz], [0, 0], [uW, uS], [0, uS]);

  // Rear face (-Z)
  pushTri(rrb, rlb, rlt, [0, 0, -1], [0, 0], [uW, 0], [uW, uH]);
  pushTri(rrb, rlt, rrt, [0, 0, -1], [0, 0], [uW, uH], [0, uH]);

  // Left triangle (-X)
  pushTri(rlb, flb, rlt, [-1, 0, 0], [0, 0], [uL, 0], [0, uH]);

  // Right triangle (+X)
  pushTri(frb, rrb, rrt, [1, 0, 0], [0, 0], [uL, 0], [uL, uH]);

  // Bottom face (-Y)
  pushTri(rlb, rrb, frb, [0, -1, 0], [0, 0], [uW, 0], [uW, uL]);
  pushTri(rlb, frb, flb, [0, -1, 0], [0, 0], [uW, uL], [0, uL]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Shared geometries & materials + builders for pooled obstacle archetypes.
 */
function createTrainPrototype(isOncoming, shared) {
  const root = new THREE.Group();

  const bodyMesh = new THREE.Mesh(
    shared.trainBodyGeo,
    isOncoming ? shared.oncomingTrainMat : shared.staticTrainMat
  );
  root.add(bodyMesh);

  // Bright chassis trim + runnable roof deck grid
  const trimLines = new THREE.LineSegments(
    shared.trainTrimGeo,
    isOncoming ? shared.oncomingTrimMat : shared.staticTrimMat
  );
  root.add(trimLines);

  const roofDeck = new THREE.LineSegments(
    shared.trainRoofGeo,
    isOncoming ? shared.oncomingRoofMat : shared.staticRoofMat
  );
  root.add(roofDeck);

  let warningMesh = null;
  let headlightGroup = null;

  if (isOncoming) {
    // Twin glowing headlights on front (+Z) face
    headlightGroup = new THREE.Group();
    const hlLeft = new THREE.Mesh(shared.headlightGeo, shared.headlightMat);
    hlLeft.position.set(-TRAIN_WIDTH * 0.28, 1.05, TRAIN_LENGTH * 0.5 + 0.04);
    const hlRight = new THREE.Mesh(shared.headlightGeo, shared.headlightMat);
    hlRight.position.set(TRAIN_WIDTH * 0.28, 1.05, TRAIN_LENGTH * 0.5 + 0.04);
    headlightGroup.add(hlLeft, hlRight);
    root.add(headlightGroup);

    // Low glowing lane warning strip projecting ahead (+Z) on the floor
    warningMesh = new THREE.Mesh(shared.warningStripGeo, shared.warningStripMat);
    warningMesh.position.set(0, 0.04, TRAIN_LENGTH * 0.5 + 14.0);
    root.add(warningMesh);
  }

  return { root, warningMesh };
}

function buildTrainTrimGeometry() {
  const hw = TRAIN_WIDTH * 0.5 + 0.015;
  const h = TRAIN_HEIGHT;
  const hl = TRAIN_LENGTH * 0.5 + 0.015;
  const pos = [];
  const col = [];
  const cEdge = new THREE.Color(0xffffff);
  const cSub = new THREE.Color(0x00f5ff);

  // Outer perimeter box edges
  const corners = [
    [-hw, 0.02, -hl], [hw, 0.02, -hl], [hw, 0.02, hl], [-hw, 0.02, hl],
    [-hw, h, -hl], [hw, h, -hl], [hw, h, hl], [-hw, h, hl],
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (let i = 0; i < edges.length; i++) {
    const a = corners[edges[i][0]];
    const b = corners[edges[i][1]];
    pushLineSeg(pos, col, a[0], a[1], a[2], b[0], b[1], b[2], cEdge, cEdge);
  }

  // Side window band lines
  const yWin0 = 1.65;
  const yWin1 = 2.38;
  for (let s = -1; s <= 1; s += 2) {
    const x = s * hw;
    pushLineSeg(pos, col, x, yWin0, -hl + 0.8, x, yWin0, hl - 0.8, cSub, cSub);
    pushLineSeg(pos, col, x, yWin1, -hl + 0.8, x, yWin1, hl - 0.8, cSub, cSub);
    for (let k = -3; k <= 3; k++) {
      const z = k * 2.2;
      pushLineSeg(pos, col, x, yWin0, z, x, yWin1, z, cSub, cSub);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildTrainRoofGeometry() {
  const hw = TRAIN_WIDTH * 0.44;
  const y = TRAIN_HEIGHT + 0.03;
  const hl = TRAIN_LENGTH * 0.48;
  const pos = [];
  const col = [];
  const cBright = new THREE.Color(COLORS.CYAN);
  const cGreen = new THREE.Color(COLORS.GREEN);

  // Longitudinal runway rails on top of train roof so player sees runnable surface clearly
  pushLineSeg(pos, col, -hw, y, -hl, -hw, y, hl, cBright, cBright);
  pushLineSeg(pos, col, hw, y, -hl, hw, y, hl, cBright, cBright);
  pushLineSeg(pos, col, -hw * 0.45, y, -hl, -hw * 0.45, y, hl, cGreen, cGreen);
  pushLineSeg(pos, col, hw * 0.45, y, -hl, hw * 0.45, y, hl, cGreen, cGreen);

  // Transverse chevrons pointing toward -Z
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const z = -hl + (i / steps) * (hl * 2);
    pushLineSeg(pos, col, -hw, y, z, 0, y, z - 0.55, cBright, cGreen);
    pushLineSeg(pos, col, hw, y, z, 0, y, z - 0.55, cBright, cGreen);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildRampChevronGeometry() {
  const hw = RAMP_WIDTH * 0.44;
  const hl = RAMP_LENGTH * 0.5;
  const h = RAMP_HEIGHT;
  const pos = [];
  const col = [];
  const cCyan = new THREE.Color(COLORS.CYAN);
  const cGreen = new THREE.Color(COLORS.GREEN);

  const yAtZ = (z) => ((hl - z) / RAMP_LENGTH) * h + 0.04;

  // Side guide rails along the slope
  pushLineSeg(pos, col, -hw, yAtZ(hl), hl, -hw, yAtZ(-hl), -hl, cCyan, cGreen);
  pushLineSeg(pos, col, hw, yAtZ(hl), hl, hw, yAtZ(-hl), -hl, cCyan, cGreen);
  pushLineSeg(pos, col, -hw * 1.12, yAtZ(hl), hl, -hw * 1.12, yAtZ(-hl), -hl, cGreen, cCyan);
  pushLineSeg(pos, col, hw * 1.12, yAtZ(hl), hl, hw * 1.12, yAtZ(-hl), -hl, cGreen, cCyan);

  // Ascending chevron arrows pointing up the ramp (-Z)
  const count = 6;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.45) / count;
    const zBase = hl - t * (RAMP_LENGTH - 1.2);
    const zTip = zBase - 0.85;
    pushLineSeg(pos, col, -hw * 0.82, yAtZ(zBase), zBase, 0, yAtZ(zTip), zTip, cCyan, cGreen);
    pushLineSeg(pos, col, hw * 0.82, yAtZ(zBase), zBase, 0, yAtZ(zTip), zTip, cCyan, cGreen);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildHurdleTrimGeometry() {
  const hw = HURDLE_WIDTH * 0.5 + 0.02;
  const h = HURDLE_HEIGHT;
  const hd = HURDLE_DEPTH * 0.5 + 0.02;
  const pos = [];
  const col = [];
  const cMag = new THREE.Color(COLORS.MAGENTA);
  const cCrim = new THREE.Color(COLORS.CRIMSON);
  const cAmb = new THREE.Color(COLORS.AMBER);

  // Bright top warning rail
  pushLineSeg(pos, col, -hw, h + 0.03, hd, hw, h + 0.03, hd, cAmb, cAmb);
  pushLineSeg(pos, col, -hw, h + 0.03, -hd, hw, h + 0.03, -hd, cAmb, cAmb);
  pushLineSeg(pos, col, -hw, h + 0.03, -hd, -hw, h + 0.03, hd, cCrim, cCrim);
  pushLineSeg(pos, col, hw, h + 0.03, -hd, hw, h + 0.03, hd, cCrim, cCrim);

  // Diagonal X hazard crossbars on front (+Z) and back (-Z)
  for (let s = -1; s <= 1; s += 2) {
    const z = s * hd;
    pushLineSeg(pos, col, -hw, 0.05, z, hw, h, z, cCrim, cMag);
    pushLineSeg(pos, col, hw, 0.05, z, -hw, h, z, cCrim, cMag);
    pushLineSeg(pos, col, -hw, 0.05, z, -hw, h, z, cMag, cMag);
    pushLineSeg(pos, col, hw, 0.05, z, hw, h, z, cMag, cMag);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildGateTrimGeometry() {
  const hw = GATE_WIDTH * 0.5;
  const hd = GATE_DEPTH * 0.5;
  const yLow = GATE_CLEARANCE_Y;
  const yTop = GATE_TOP_Y;
  const pos = [];
  const col = [];
  const cCrim = new THREE.Color(COLORS.CRIMSON);
  const cAmb = new THREE.Color(COLORS.AMBER);
  const cCyan = new THREE.Color(COLORS.CYAN);

  // Side posts from y=0 to y=GATE_TOP_Y
  for (let s = -1; s <= 1; s += 2) {
    const x = s * hw;
    pushLineSeg(pos, col, x, 0, hd, x, yTop, hd, cCrim, cAmb);
    pushLineSeg(pos, col, x, 0, -hd, x, yTop, -hd, cCrim, cAmb);
    pushLineSeg(pos, col, x, 0, -hd, x, 0, hd, cCrim, cCrim);
  }

  // Horizontal laser clearance bars across overhead beam (yLow..yTop)
  const bars = 4;
  for (let b = 0; b <= bars; b++) {
    const y = yLow + (b / bars) * (yTop - yLow);
    const bc = b === 0 ? cAmb : cCrim;
    pushLineSeg(pos, col, -hw, y, hd + 0.02, hw, y, hd + 0.02, bc, bc);
    pushLineSeg(pos, col, -hw, y, -hd - 0.02, hw, y, -hd - 0.02, bc, bc);
  }

  // Subtle floor clearance guide rail signaling SLIDE UNDERNEATH
  pushLineSeg(pos, col, -hw * 0.85, 0.04, hd, -hw * 0.5, 0.04, -hd, cCyan, cCyan);
  pushLineSeg(pos, col, hw * 0.85, 0.04, hd, hw * 0.5, 0.04, -hd, cCyan, cCyan);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildTitanWaveGeometry() {
  const segs = 14;
  const hw = 1.65;
  const h = 1.8;
  const pos = [];
  const col = [];
  const cCrim = new THREE.Color(COLORS.CRIMSON);
  const cAmb = new THREE.Color(COLORS.AMBER);
  const cMag = new THREE.Color(COLORS.MAGENTA);

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = -hw + t0 * hw * 2;
    const x1 = -hw + t1 * hw * 2;
    const arch0 = Math.sin(t0 * Math.PI) * h;
    const arch1 = Math.sin(t1 * Math.PI) * h;
    const z0 = Math.cos((t0 - 0.5) * Math.PI) * 0.45;
    const z1 = Math.cos((t1 - 0.5) * Math.PI) * 0.45;

    pushLineSeg(pos, col, x0, 0.06, z0, x1, 0.06, z1, cCrim, cCrim);
    pushLineSeg(pos, col, x0, arch0, z0 - 0.25, x1, arch1, z1 - 0.25, cAmb, cAmb);
    pushLineSeg(pos, col, x0, arch0 * 0.55, z0 + 0.15, x1, arch1 * 0.55, z1 + 0.15, cMag, cMag);
    pushLineSeg(pos, col, x0, 0.06, z0, x0, arch0, z0 - 0.25, cCrim, cAmb);
    pushLineSeg(pos, col, x0, 0.06, z0, x1, arch1, z1 - 0.25, cCrim, cMag);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// ============================================================================
// SHATTER BURST PARTICLE SYSTEM (Zero runtime allocation, deterministic age)
// ============================================================================
function createShatterBurstSystem(maxBursts = 20, trisPerBurst = 18) {
  const totalTris = maxBursts * trisPerBurst;
  const totalVerts = totalTris * 3;
  const rng = mulberry32(99173);

  const posArr = new Float32Array(totalVerts * 3);
  const colArr = new Float32Array(totalVerts * 3);
  const baryArr = new Float32Array(totalVerts * 3);

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArr, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colArr, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);

  // Static barycentric coords so shader renders crisp hollow neon triangle edges
  for (let t = 0; t < totalTris; t++) {
    const b = t * 9;
    baryArr[b] = 1; baryArr[b + 1] = 0; baryArr[b + 2] = 0;
    baryArr[b + 3] = 0; baryArr[b + 4] = 1; baryArr[b + 5] = 0;
    baryArr[b + 6] = 0; baryArr[b + 7] = 0; baryArr[b + 8] = 1;
  }

  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setAttribute('aBary', new THREE.BufferAttribute(baryArr, 3));

  const mat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec3 aBary;
      varying vec3 vColor;
      varying vec3 vBary;
      void main() {
        vColor = color;
        vBary = aBary;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying vec3 vBary;
      void main() {
        float minEdge = min(min(vBary.x, vBary.y), vBary.z);
        float edge = 1.0 - smoothstep(0.0, 0.18, minEdge);
        float shape = clamp(0.06 + edge * 0.94, 0.0, 1.0);
        if (shape < 0.04) discard;
        gl_FragColor = vec4(vColor * shape, clamp(0.25 + edge * 0.72, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  // Pre-allocate burst slots & deterministic per-triangle trajectories
  const slots = [];
  for (let s = 0; s < maxBursts; s++) {
    const tris = [];
    for (let i = 0; i < trisPerBurst; i++) {
      const theta = rng() * Math.PI * 2;
      const phi = (rng() - 0.2) * Math.PI * 0.7;
      const speed = 7.0 + rng() * 14.0;
      tris.push({
        vx: Math.cos(theta) * Math.cos(phi) * speed,
        vy: Math.abs(Math.sin(phi)) * speed + 3.0 + rng() * 5.0,
        vz: Math.sin(theta) * Math.cos(phi) * speed + 4.0,
        spinSpeed: (rng() - 0.5) * 14.0,
        spinPhase: rng() * 6.283,
        size: 0.22 + rng() * 0.34,
      });
    }
    slots.push({
      active: false,
      startTime: 0,
      duration: 0.75,
      x: 0,
      y: 0,
      z: 0,
      r: 0,
      g: 0.96,
      b: 1.0,
      tris,
    });
  }

  let nextSlot = 0;
  let currentSimTime = 0;
  const tmpColor = new THREE.Color();

  function spawn(x, y, z, colorHex = COLORS.CYAN) {
    const slot = slots[nextSlot];
    nextSlot = (nextSlot + 1) % maxBursts;
    tmpColor.set(colorHex);
    slot.active = true;
    slot.startTime = currentSimTime;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.r = tmpColor.r;
    slot.g = tmpColor.g;
    slot.b = tmpColor.b;
  }

  function clear() {
    for (let s = 0; s < maxBursts; s++) {
      slots[s].active = false;
    }
    posArr.fill(0);
    posAttr.needsUpdate = true;
  }

  function update(simTime) {
    if (simTime < currentSimTime - 0.1) {
      clear();
    }
    currentSimTime = simTime;

    let anyDirty = false;
    for (let s = 0; s < maxBursts; s++) {
      const slot = slots[s];
      const baseTri = s * trisPerBurst;
      if (!slot.active) continue;

      anyDirty = true;
      const age = simTime - slot.startTime;
      const tNorm = age / slot.duration;

      if (tNorm >= 1.0 || age < 0) {
        slot.active = false;
        const vStart = baseTri * 9;
        const vEnd = (baseTri + trisPerBurst) * 9;
        posArr.fill(0, vStart, vEnd);
        continue;
      }

      const fade = (1.0 - tNorm) * (1.0 - tNorm * 0.5);
      const shrink = 1.0 - tNorm * 0.62;
      const cr = slot.r * fade * 1.15;
      const cg = slot.g * fade * 1.15;
      const cb = slot.b * fade * 1.15;

      for (let i = 0; i < trisPerBurst; i++) {
        const tr = slot.tris[i];
        const px = slot.x + tr.vx * age;
        const py = Math.max(0.08, slot.y + tr.vy * age - 14.0 * age * age);
        const pz = slot.z + tr.vz * age;

        const a = tr.spinPhase + tr.spinSpeed * age;
        const sz = tr.size * shrink;
        const ca = Math.cos(a) * sz;
        const sa = Math.sin(a) * sz;

        const pIdx = (baseTri + i) * 9;
        posArr[pIdx] = px + ca;
        posArr[pIdx + 1] = py + sa;
        posArr[pIdx + 2] = pz;

        posArr[pIdx + 3] = px - ca * 0.5 - sa * 0.86;
        posArr[pIdx + 4] = py - sa * 0.5 + ca * 0.86;
        posArr[pIdx + 5] = pz + sz * 0.35;

        posArr[pIdx + 6] = px - ca * 0.5 + sa * 0.86;
        posArr[pIdx + 7] = py - sa * 0.5 - ca * 0.86;
        posArr[pIdx + 8] = pz - sz * 0.35;

        colArr[pIdx] = cr; colArr[pIdx + 1] = cg; colArr[pIdx + 2] = cb;
        colArr[pIdx + 3] = cr; colArr[pIdx + 4] = cg; colArr[pIdx + 5] = cb;
        colArr[pIdx + 6] = cr; colArr[pIdx + 7] = cg; colArr[pIdx + 8] = cb;
      }
    }

    if (anyDirty) {
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
  }

  return { mesh, spawn, update, clear };
}

// ============================================================================
// PUBLIC EXPORT: createObstacleRenderer(scene)
// ============================================================================
export function createObstacleRenderer(scene) {
  const group = new THREE.Group();
  group.name = 'NeonRunnerObstacles';

  // --- Shared Geometries & Materials (allocated ONCE) ---
  const staticTrainMat = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.MAGENTA,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.085,
    intensity: 1.05,
    darkCore: true,
  });

  const oncomingTrainMat = createQuadWireframeMaterial({
    colorA: COLORS.CRIMSON,
    colorB: COLORS.MAGENTA,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.09,
    intensity: 1.12,
    darkCore: true,
  });

  const rampMat = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.GREEN,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.09,
    intensity: 1.08,
    darkCore: true,
  });

  const hurdleMat = createQuadWireframeMaterial({
    colorA: COLORS.MAGENTA,
    colorB: COLORS.CRIMSON,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.095,
    intensity: 1.1,
    darkCore: true,
  });

  const gateMat = createQuadWireframeMaterial({
    colorA: COLORS.CRIMSON,
    colorB: COLORS.AMBER,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.09,
    intensity: 1.12,
    darkCore: true,
  });

  const shared = {
    trainBodyGeo: createWorldScaledBoxGeometry(TRAIN_WIDTH, TRAIN_HEIGHT, TRAIN_LENGTH, 0, TRAIN_HEIGHT * 0.5, 0, 1.2),
    trainTrimGeo: buildTrainTrimGeometry(),
    trainRoofGeo: buildTrainRoofGeometry(),
    staticTrainMat,
    oncomingTrainMat,
    staticTrimMat: new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
    oncomingTrimMat: new THREE.LineBasicMaterial({
      color: COLORS.CRIMSON,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
    staticRoofMat: new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
    oncomingRoofMat: new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
    headlightGeo: new THREE.CircleGeometry(0.28, 12),
    headlightMat: new THREE.MeshBasicMaterial({
      color: 0xffcc66,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    warningStripGeo: new THREE.PlaneGeometry(TRAIN_WIDTH * 0.88, 28.0),
    warningStripMat: new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(COLORS.CRIMSON) },
        uAccent: { value: new THREE.Color(COLORS.AMBER) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uAccent;
        varying vec2 vUv;
        void main() {
          float edgeX = 1.0 - smoothstep(0.0, 0.14, min(vUv.x, 1.0 - vUv.x));
          float chevron = fract((1.0 - vUv.y) * 8.0 + abs(vUv.x - 0.5) * 2.2 - uTime * 3.8);
          float chevronLine = 1.0 - smoothstep(0.0, 0.22, abs(chevron - 0.5));
          float fadeOut = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
          float pulse = 0.6 + 0.4 * sin(uTime * 16.0);
          float mask = clamp(edgeX * 0.75 + chevronLine * 0.85, 0.0, 1.0) * fadeOut;
          if (mask < 0.02) discard;
          vec3 col = mix(uColor, uAccent, chevronLine * 0.65) * pulse;
          gl_FragColor = vec4(col * mask * 0.85, mask * 0.78);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  };
  shared.warningStripGeo.rotateX(-Math.PI / 2);

  // --- Allocate Pools ---
  const staticTrainPool = [];
  for (let i = 0; i < POOL_SIZES.static_train; i++) {
    const item = createTrainPrototype(false, shared);
    item.root.visible = false;
    group.add(item.root);
    staticTrainPool.push(item);
  }

  const oncomingTrainPool = [];
  for (let i = 0; i < POOL_SIZES.oncoming_train; i++) {
    const item = createTrainPrototype(true, shared);
    item.root.visible = false;
    group.add(item.root);
    oncomingTrainPool.push(item);
  }

  // Ramp Pool
  const rampBodyGeo = createRampWedgeGeometry(RAMP_WIDTH, RAMP_HEIGHT, RAMP_LENGTH);
  const rampChevronGeo = buildRampChevronGeometry();
  const rampLineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const rampPool = [];
  for (let i = 0; i < POOL_SIZES.ramp; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(rampBodyGeo, rampMat));
    root.add(new THREE.LineSegments(rampChevronGeo, rampLineMat));
    root.visible = false;
    group.add(root);
    rampPool.push(root);
  }

  // Hurdle Pool
  const hurdleBodyGeo = createWorldScaledBoxGeometry(HURDLE_WIDTH, HURDLE_HEIGHT, HURDLE_DEPTH, 0, HURDLE_HEIGHT * 0.5, 0, 0.75);
  const hurdleTrimGeo = buildHurdleTrimGeometry();
  const hurdleLineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const hurdlePool = [];
  for (let i = 0; i < POOL_SIZES.hurdle; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(hurdleBodyGeo, hurdleMat));
    root.add(new THREE.LineSegments(hurdleTrimGeo, hurdleLineMat));
    root.visible = false;
    group.add(root);
    hurdlePool.push(root);
  }

  // Gate Pool (Overhead beam from GATE_CLEARANCE_Y to GATE_TOP_Y + side pillars)
  const gateBeamH = GATE_TOP_Y - GATE_CLEARANCE_Y;
  const gateBeamCenterY = GATE_CLEARANCE_Y + gateBeamH * 0.5;
  const gateBeamGeo = createWorldScaledBoxGeometry(GATE_WIDTH, gateBeamH, GATE_DEPTH, 0, gateBeamCenterY, 0, 0.8);
  const gatePostGeo = createWorldScaledBoxGeometry(0.24, GATE_TOP_Y, 0.32, 0, GATE_TOP_Y * 0.5, 0, 0.6);
  const gateTrimGeo = buildGateTrimGeometry();
  const gateLineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const gatePool = [];
  for (let i = 0; i < POOL_SIZES.gate; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(gateBeamGeo, gateMat));
    const postL = new THREE.Mesh(gatePostGeo, gateMat);
    postL.position.x = -GATE_WIDTH * 0.5;
    const postR = new THREE.Mesh(gatePostGeo, gateMat);
    postR.position.x = GATE_WIDTH * 0.5;
    root.add(postL, postR);
    root.add(new THREE.LineSegments(gateTrimGeo, gateLineMat));
    root.visible = false;
    group.add(root);
    gatePool.push(root);
  }

  // Titan Shockwave Wall Pool
  const titanWaveGeo = buildTitanWaveGeometry();
  const titanWaveBodyGeo = createWorldScaledBoxGeometry(3.2, 1.75, 0.6, 0, 0.9, 0, 0.7);
  const titanWaveBodyMat = createQuadWireframeMaterial({
    colorA: COLORS.CRIMSON,
    colorB: COLORS.MAGENTA,
    gridFreq: [1.0, 1.0],
    lineWidth: 0.1,
    intensity: 1.15,
    darkCore: false,
    additive: true,
    doubleSided: true,
  });
  const titanWaveLineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const titanWavePool = [];
  for (let i = 0; i < POOL_SIZES.titan_wave; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(titanWaveBodyGeo, titanWaveBodyMat));
    root.add(new THREE.LineSegments(titanWaveGeo, titanWaveLineMat));
    root.visible = false;
    group.add(root);
    titanWavePool.push(root);
  }

  // ---- v2 POOL 1: Slashable Crystal Barrier (Fractured Magenta/Cyan + Glowing Fault Seam) ----
  const crystalMat = createQuadWireframeMaterial({
    colorA: COLORS.MAGENTA,
    colorB: COLORS.CYAN,
    gridFreq: [4, 5],
    lineWidth: 0.095,
    intensity: 1.05,
    fresnelBoost: 0.55,
    darkCore: true,
  });
  const crystalBodyGeo = createWorldScaledBoxGeometry(
    CRYSTAL_WIDTH * 0.94,
    CRYSTAL_HEIGHT,
    CRYSTAL_DEPTH * 0.85,
    0,
    CRYSTAL_HEIGHT * 0.5,
    0,
    0.85
  );
  const crystalSeamPos = [];
  const crystalSeamCol = [];
  const cCyan = new THREE.Color(COLORS.CYAN);
  const cWhite = new THREE.Color(COLORS.WHITE);
  const cCrim = new THREE.Color(COLORS.CRIMSON);
  const cAmber = new THREE.Color(COLORS.AMBER);
  const cMag = new THREE.Color(COLORS.MAGENTA);
  const cGreen = new THREE.Color(COLORS.GREEN);
  const cHw = CRYSTAL_WIDTH * 0.48;
  const cHz = CRYSTAL_DEPTH * 0.46;
  // Blazing diagonal Katana slash fault-seam across front face (+Z)
  pushLineSeg(crystalSeamPos, crystalSeamCol, -cHw, 0.35, cHz, cHw, CRYSTAL_HEIGHT - 0.35, cHz, cCyan, cWhite);
  pushLineSeg(crystalSeamPos, crystalSeamCol, -cHw, 0.55, cHz + 0.04, cHw, CRYSTAL_HEIGHT - 0.15, cHz + 0.04, cWhite, cCyan);
  pushLineSeg(crystalSeamPos, crystalSeamCol, -cHw * 0.6, CRYSTAL_HEIGHT * 0.72, cHz, cHw * 0.55, CRYSTAL_HEIGHT * 0.28, cHz, cCyan, cMag);
  // Floating slash target chevron diamond at center
  const cMidY = CRYSTAL_HEIGHT * 0.52;
  pushLineSeg(crystalSeamPos, crystalSeamCol, 0, cMidY + 0.45, cHz + 0.08, 0.42, cMidY, cHz + 0.08, cWhite, cCyan);
  pushLineSeg(crystalSeamPos, crystalSeamCol, 0.42, cMidY, cHz + 0.08, 0, cMidY - 0.45, cHz + 0.08, cCyan, cWhite);
  pushLineSeg(crystalSeamPos, crystalSeamCol, 0, cMidY - 0.45, cHz + 0.08, -0.42, cMidY, cHz + 0.08, cWhite, cCyan);
  pushLineSeg(crystalSeamPos, crystalSeamCol, -0.42, cMidY, cHz + 0.08, 0, cMidY + 0.45, cHz + 0.08, cCyan, cWhite);
  const crystalSeamGeo = new THREE.BufferGeometry();
  crystalSeamGeo.setAttribute('position', new THREE.Float32BufferAttribute(crystalSeamPos, 3));
  crystalSeamGeo.setAttribute('color', new THREE.Float32BufferAttribute(crystalSeamCol, 3));
  const crystalSeamMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const crystalPool = [];
  for (let i = 0; i < POOL_SIZES.crystal_barrier; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(crystalBodyGeo, crystalMat));
    root.add(new THREE.LineSegments(crystalSeamGeo, crystalSeamMat));
    root.visible = false;
    group.add(root);
    crystalPool.push(root);
  }

  // ---- v2 POOL 2: Hovering Neon Sentry Drone (Slashable!) ----
  const droneBodyGeo = new THREE.OctahedronGeometry(0.72, 0);
  const droneBodyMat = createQuadWireframeMaterial({
    colorA: COLORS.CRIMSON,
    colorB: COLORS.AMBER,
    gridFreq: [6, 6],
    lineWidth: 0.11,
    intensity: 1.12,
    darkCore: true,
  });
  const droneRingGeo = new THREE.TorusGeometry(1.02, 0.045, 6, 20);
  const droneRingMat = new THREE.MeshBasicMaterial({
    color: COLORS.CYAN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const droneEyeGeo = new THREE.SphereGeometry(0.24, 8, 8);
  const droneEyeMat = new THREE.MeshBasicMaterial({ color: COLORS.CRIMSON });
  const dronePool = [];
  for (let i = 0; i < POOL_SIZES.drone; i++) {
    const root = new THREE.Group();
    const core = new THREE.Mesh(droneBodyGeo, droneBodyMat);
    const r1 = new THREE.Mesh(droneRingGeo, droneRingMat);
    const r2 = new THREE.Mesh(droneRingGeo, droneRingMat);
    r1.rotation.x = 0.7;
    r2.rotation.y = 0.85;
    r2.scale.setScalar(0.84);
    const eye = new THREE.Mesh(droneEyeGeo, droneEyeMat);
    eye.position.z = 0.56;
    root.add(core, r1, r2, eye);
    root.visible = false;
    group.add(root);
    dronePool.push({ root, core, r1, r2 });
  }

  // ---- v2 POOL 3: Oni Titan Parryable Crimson Energy Core (Flips Cyan on Deflect!) ----
  const coreSphereGeo = new THREE.IcosahedronGeometry(TITAN_CORE_RADIUS * 0.72, 1);
  const coreIncomingMat = createQuadWireframeMaterial({
    colorA: COLORS.CRIMSON,
    colorB: COLORS.AMBER,
    gridFreq: [8, 8],
    lineWidth: 0.11,
    intensity: 1.25,
    darkCore: true,
  });
  const coreDeflectedMat = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.WHITE,
    gridFreq: [8, 8],
    lineWidth: 0.11,
    intensity: 1.35,
    darkCore: true,
  });
  const coreRingGeo = new THREE.TorusGeometry(TITAN_CORE_RADIUS * 1.05, 0.055, 6, 24);
  const coreRingInMat = new THREE.MeshBasicMaterial({
    color: COLORS.AMBER,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const coreRingOutMat = new THREE.MeshBasicMaterial({
    color: COLORS.CYAN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
  });
  const titanCorePool = [];
  for (let i = 0; i < POOL_SIZES.titan_core; i++) {
    const root = new THREE.Group();
    const orb = new THREE.Mesh(coreSphereGeo, coreIncomingMat);
    const r1 = new THREE.Mesh(coreRingGeo, coreRingInMat);
    const r2 = new THREE.Mesh(coreRingGeo, coreRingInMat);
    r1.rotation.x = 0.9;
    r2.rotation.y = 0.9;
    root.add(orb, r1, r2);
    root.visible = false;
    group.add(root);
    titanCorePool.push({ root, orb, r1, r2 });
  }

  // ---- v2 POOL 4: Center-Lane Boss Finisher Holo-Ramp ----
  const finRampMat = createQuadWireframeMaterial({
    colorA: COLORS.CYAN,
    colorB: COLORS.CRIMSON,
    gridFreq: [6, 12],
    lineWidth: 0.10,
    intensity: 1.28,
    darkCore: true,
    doubleSided: true,
  });
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(FINISHER_RAMP_LENGTH, 0);
  finShape.lineTo(FINISHER_RAMP_LENGTH, FINISHER_RAMP_HEIGHT);
  finShape.closePath();
  const finRampGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: RAMP_WIDTH * 1.15,
    bevelEnabled: false,
  });
  finRampGeo.translate(-FINISHER_RAMP_LENGTH * 0.5, 0, -(RAMP_WIDTH * 1.15) * 0.5);
  finRampGeo.rotateY(Math.PI * 0.5);
  const finChevPos = [];
  const finChevCol = [];
  for (let s = 0; s < 5; s++) {
    const t0 = 0.12 + s * 0.18;
    const z0 = FINISHER_RAMP_LENGTH * (0.5 - t0);
    const y0 = FINISHER_RAMP_HEIGHT * t0 + 0.08;
    const zTip = FINISHER_RAMP_LENGTH * (0.5 - (t0 + 0.09));
    const yTip = FINISHER_RAMP_HEIGHT * (t0 + 0.09) + 0.08;
    const hw = RAMP_WIDTH * 0.44;
    pushLineSeg(finChevPos, finChevCol, -hw, y0, z0, 0, yTip, zTip, cCyan, cWhite);
    pushLineSeg(finChevPos, finChevCol, hw, y0, z0, 0, yTip, zTip, cCyan, cWhite);
  }
  const finChevGeo = new THREE.BufferGeometry();
  finChevGeo.setAttribute('position', new THREE.Float32BufferAttribute(finChevPos, 3));
  finChevGeo.setAttribute('color', new THREE.Float32BufferAttribute(finChevCol, 3));
  const finChevMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
  });
  const finisherRampPool = [];
  for (let i = 0; i < POOL_SIZES.finisher_ramp; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(finRampGeo, finRampMat));
    root.add(new THREE.LineSegments(finChevGeo, finChevMat));
    root.visible = false;
    group.add(root);
    finisherRampPool.push(root);
  }

  // ---- v2.1 POOL 5: Skyscraper Neon Wall-Run Billboards (Left Magenta/Cyan, Right Green/Amber) ----
  const wallLeftMat = createQuadWireframeMaterial({
    colorA: COLORS.MAGENTA,
    colorB: COLORS.CYAN,
    gridFreq: [2, 14],
    lineWidth: 0.088,
    intensity: 1.12,
    fresnelBoost: 0.52,
    darkCore: true,
  });
  const wallRightMat = createQuadWireframeMaterial({
    colorA: COLORS.GREEN,
    colorB: COLORS.AMBER,
    gridFreq: [2, 14],
    lineWidth: 0.088,
    intensity: 1.12,
    fresnelBoost: 0.52,
    darkCore: true,
  });
  const wallBodyGeo = createWorldScaledBoxGeometry(
    WALL_PANEL_WIDTH,
    WALL_PANEL_HEIGHT,
    WALL_PANEL_LENGTH,
    0,
    WALL_PANEL_HEIGHT * 0.5,
    0,
    1.6
  );

  function buildWallChevronGeo(innerSign, primaryCol, accentCol) {
    const pos = [];
    const col = [];
    const faceX = innerSign * (WALL_PANEL_WIDTH * 0.5 + 0.06);
    const hz = WALL_PANEL_LENGTH * 0.5;
    // Glowing top & bottom guide rails along inner face
    pushLineSeg(pos, col, faceX, 0.25, -hz, faceX, 0.25, hz, primaryCol, accentCol);
    pushLineSeg(pos, col, faceX, WALL_PANEL_HEIGHT - 0.25, -hz, faceX, WALL_PANEL_HEIGHT - 0.25, hz, primaryCol, accentCol);
    pushLineSeg(pos, col, faceX, WALL_PANEL_HEIGHT * 0.5, -hz, faceX, WALL_PANEL_HEIGHT * 0.5, hz, cWhite, primaryCol);
    // Forward-pointing speed chevrons along the billboard face
    const midY = WALL_PANEL_HEIGHT * 0.5;
    for (let s = 0; s < 6; s++) {
      const zBase = hz - 2.6 - s * 4.1;
      const zTip = zBase - 1.85;
      pushLineSeg(pos, col, faceX, midY + 1.15, zBase, faceX, midY, zTip, primaryCol, cWhite);
      pushLineSeg(pos, col, faceX, midY - 1.15, zBase, faceX, midY, zTip, primaryCol, cWhite);
    }
    // Outer anchor struts reaching out toward flanking skyscraper canyon
    const strutX1 = -innerSign * (WALL_PANEL_WIDTH * 0.5);
    const strutX2 = -innerSign * 14.5;
    for (const sz of [-hz + 2.5, 0, hz - 2.5]) {
      pushLineSeg(pos, col, strutX1, 0.4, sz, strutX2, 0.4, sz, accentCol, primaryCol);
      pushLineSeg(pos, col, strutX1, WALL_PANEL_HEIGHT - 0.4, sz, strutX2, WALL_PANEL_HEIGHT - 0.4, sz, accentCol, primaryCol);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  const wallLeftChevGeo = buildWallChevronGeo(1, cCyan, cMag);
  const wallRightChevGeo = buildWallChevronGeo(-1, cGreen, cAmber);
  const wallChevMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const wallPanelPool = [];
  for (let i = 0; i < POOL_SIZES.wall_panel; i++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(wallBodyGeo, wallLeftMat);
    const chev = new THREE.LineSegments(wallLeftChevGeo, wallChevMat);
    root.add(body, chev);
    root.visible = false;
    group.add(root);
    wallPanelPool.push({ root, body, chev });
  }

  // ---- v2 POOL 6: Glass Cannon Katana Energy Slash Waves ----
  const wavePos = [];
  const waveCol = [];
  const arcSegs = 12;
  for (let s = 0; s < arcSegs; s++) {
    const a0 = -1.15 + (s / arcSegs) * 2.3;
    const a1 = -1.15 + ((s + 1) / arcSegs) * 2.3;
    const rOut = 1.65;
    const rIn = 1.18;
    pushLineSeg(
      wavePos,
      waveCol,
      Math.sin(a0) * rOut,
      Math.cos(a0) * 0.25,
      -Math.cos(a0) * rOut * 0.65,
      Math.sin(a1) * rOut,
      Math.cos(a1) * 0.25,
      -Math.cos(a1) * rOut * 0.65,
      cCyan,
      cWhite
    );
    pushLineSeg(
      wavePos,
      waveCol,
      Math.sin(a0) * rIn,
      0,
      -Math.cos(a0) * rIn * 0.55,
      Math.sin(a1) * rIn,
      0,
      -Math.cos(a1) * rIn * 0.55,
      cMag,
      cCyan
    );
    if (s % 2 === 0) {
      pushLineSeg(
        wavePos,
        waveCol,
        Math.sin(a0) * rIn,
        0,
        -Math.cos(a0) * rIn * 0.55,
        Math.sin(a0) * rOut,
        Math.cos(a0) * 0.25,
        -Math.cos(a0) * rOut * 0.65,
        cCyan,
        cWhite
      );
    }
  }
  const slashWaveGeo = new THREE.BufferGeometry();
  slashWaveGeo.setAttribute('position', new THREE.Float32BufferAttribute(wavePos, 3));
  slashWaveGeo.setAttribute('color', new THREE.Float32BufferAttribute(waveCol, 3));
  const slashWaveMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const slashWavePool = [];
  for (let i = 0; i < POOL_SIZES.slash_wave; i++) {
    const mesh = new THREE.LineSegments(slashWaveGeo, slashWaveMat);
    mesh.visible = false;
    group.add(mesh);
    slashWavePool.push(mesh);
  }

  // Memory Shard Pool (Spinning Amber/Magenta Wireframe Octahedron Diamonds)
  const shardBaseGeo = new THREE.OctahedronGeometry(0.42, 0);
  const shardEdgeGeo = new THREE.EdgesGeometry(shardBaseGeo);
  const shardCoreMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const shardAmberMat = new THREE.LineBasicMaterial({
    color: COLORS.AMBER,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const shardMagentaMat = new THREE.LineBasicMaterial({
    color: COLORS.MAGENTA,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const shardPool = [];
  for (let i = 0; i < POOL_SIZES.shard; i++) {
    const root = new THREE.Group();
    const core = new THREE.Mesh(shardBaseGeo, shardCoreMat);
    core.scale.setScalar(0.84);
    const wire = new THREE.LineSegments(shardEdgeGeo, shardAmberMat);
    root.add(core, wire);
    root.scale.set(0.85, 1.35, 0.85);
    root.visible = false;
    group.add(root);
    shardPool.push({ root, wire });
  }

  // Power-Up Pools ('hover' cyan, 'magnet' magenta, 'multiplier' neon-green)
  const hoverDeckGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.58, 0.12, 1.25));
  const hoverWingGeo = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.55, 0));
  const hoverLineMat = new THREE.LineBasicMaterial({
    color: COLORS.CYAN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
  });
  const hoverRingGeo = new THREE.TorusGeometry(0.72, 0.035, 6, 20);
  const hoverRingMat = new THREE.MeshBasicMaterial({
    color: COLORS.CYAN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const hoverPool = [];
  for (let i = 0; i < POOL_SIZES.hover; i++) {
    const root = new THREE.Group();
    const board = new THREE.LineSegments(hoverDeckGeo, hoverLineMat);
    board.rotation.x = 0.25;
    board.rotation.z = 0.2;
    const core = new THREE.LineSegments(hoverWingGeo, hoverLineMat);
    core.scale.set(0.6, 0.4, 0.6);
    const ring = new THREE.Mesh(hoverRingGeo, hoverRingMat);
    ring.rotation.x = Math.PI * 0.4;
    root.add(board, core, ring);
    root.visible = false;
    group.add(root);
    hoverPool.push(root);
  }

  const magnetRingGeo = new THREE.TorusGeometry(0.52, 0.045, 6, 18);
  const magnetMat = new THREE.MeshBasicMaterial({
    color: COLORS.MAGENTA,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const magnetCoreGeo = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.32, 0));
  const magnetCoreMat = new THREE.LineBasicMaterial({
    color: COLORS.CYAN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const magnetPool = [];
  for (let i = 0; i < POOL_SIZES.magnet; i++) {
    const root = new THREE.Group();
    const r1 = new THREE.Mesh(magnetRingGeo, magnetMat);
    const r2 = new THREE.Mesh(magnetRingGeo, magnetMat);
    r1.rotation.x = 0.65;
    r2.rotation.y = 0.95;
    r2.scale.setScalar(0.82);
    const core = new THREE.LineSegments(magnetCoreGeo, magnetCoreMat);
    root.add(r1, r2, core);
    root.visible = false;
    group.add(root);
    magnetPool.push({ root, r1, r2 });
  }

  const multOuterGeo = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.62, 0));
  const multInnerGeo = new THREE.EdgesGeometry(new THREE.TetrahedronGeometry(0.38, 0));
  const multMat = new THREE.LineBasicMaterial({
    color: COLORS.GREEN,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
  });
  const multInnerMat = new THREE.LineBasicMaterial({
    color: COLORS.AMBER,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const multiplierPool = [];
  for (let i = 0; i < POOL_SIZES.multiplier; i++) {
    const root = new THREE.Group();
    const p1 = new THREE.LineSegments(multOuterGeo, multMat);
    p1.scale.set(0.85, 1.25, 0.85);
    const p2 = new THREE.LineSegments(multInnerGeo, multInnerMat);
    const p3 = new THREE.LineSegments(multInnerGeo, multMat);
    p3.rotation.y = Math.PI * 0.5;
    p3.position.y = 0.14;
    p2.position.y = -0.14;
    root.add(p1, p2, p3);
    root.visible = false;
    group.add(root);
    multiplierPool.push({ root, p1, p2, p3 });
  }

  // Shatter Burst System
  const shatterSystem = createShatterBurstSystem(POOL_SIZES.shatterBursts, 18);
  group.add(shatterSystem.mesh);

  const burstedObstacleIds = new Set();

  if (scene) {
    scene.add(group);
  }

  function spawnShatterBurst(x, y, z, colorHex = COLORS.CYAN) {
    shatterSystem.spawn(x, y, z, colorHex);
  }

  function hideAllPools() {
    for (let i = 0; i < staticTrainPool.length; i++) staticTrainPool[i].root.visible = false;
    for (let i = 0; i < oncomingTrainPool.length; i++) oncomingTrainPool[i].root.visible = false;
    for (let i = 0; i < rampPool.length; i++) rampPool[i].visible = false;
    for (let i = 0; i < hurdlePool.length; i++) hurdlePool[i].visible = false;
    for (let i = 0; i < gatePool.length; i++) gatePool[i].visible = false;
    for (let i = 0; i < titanWavePool.length; i++) titanWavePool[i].visible = false;
    for (let i = 0; i < crystalPool.length; i++) crystalPool[i].visible = false;
    for (let i = 0; i < dronePool.length; i++) dronePool[i].root.visible = false;
    for (let i = 0; i < titanCorePool.length; i++) titanCorePool[i].root.visible = false;
    for (let i = 0; i < finisherRampPool.length; i++) finisherRampPool[i].visible = false;
    for (let i = 0; i < wallPanelPool.length; i++) wallPanelPool[i].root.visible = false;
    for (let i = 0; i < slashWavePool.length; i++) slashWavePool[i].visible = false;
    for (let i = 0; i < shardPool.length; i++) shardPool[i].root.visible = false;
    for (let i = 0; i < hoverPool.length; i++) hoverPool[i].visible = false;
    for (let i = 0; i < magnetPool.length; i++) magnetPool[i].root.visible = false;
    for (let i = 0; i < multiplierPool.length; i++) multiplierPool[i].root.visible = false;
  }

  function sync(obstacles = [], shards = [], powerups = [], gameState = {}, slashWaves = []) {
    const simTime =
      typeof gameState.runTime === 'number'
        ? gameState.runTime
        : typeof gameState.simTime === 'number'
          ? gameState.simTime
          : 0;
    const impactFlash = typeof gameState.impactFlash === 'number' ? gameState.impactFlash : 0;
    const agingAmount = typeof gameState.agingAmount === 'number' ? gameState.agingAmount : 0;

    // Update shared shader uniforms once per frame
    staticTrainMat.uniforms.uTime.value = simTime;
    staticTrainMat.uniforms.uImpactFlash.value = impactFlash;
    staticTrainMat.uniforms.uAging.value = agingAmount;

    oncomingTrainMat.uniforms.uTime.value = simTime;
    oncomingTrainMat.uniforms.uImpactFlash.value = impactFlash;

    rampMat.uniforms.uTime.value = simTime;
    rampMat.uniforms.uImpactFlash.value = impactFlash;

    hurdleMat.uniforms.uTime.value = simTime;
    hurdleMat.uniforms.uImpactFlash.value = impactFlash;

    gateMat.uniforms.uTime.value = simTime;
    gateMat.uniforms.uImpactFlash.value = impactFlash;

    titanWaveBodyMat.uniforms.uTime.value = simTime;
    crystalMat.uniforms.uTime.value = simTime;
    crystalMat.uniforms.uImpactFlash.value = impactFlash;
    droneBodyMat.uniforms.uTime.value = simTime;
    coreIncomingMat.uniforms.uTime.value = simTime;
    coreDeflectedMat.uniforms.uTime.value = simTime;
    finRampMat.uniforms.uTime.value = simTime;
    wallLeftMat.uniforms.uTime.value = simTime;
    wallRightMat.uniforms.uTime.value = simTime;
    shared.warningStripMat.uniforms.uTime.value = simTime;

    if (simTime < 0.05 && obstacles.length === 0) {
      burstedObstacleIds.clear();
    } else if (burstedObstacleIds.size > 256) {
      burstedObstacleIds.clear();
    }

    hideAllPools();

    let stIdx = 0;
    let otIdx = 0;
    let rmpIdx = 0;
    let hrdIdx = 0;
    let gtIdx = 0;
    let twIdx = 0;
    let crIdx = 0;
    let drIdx = 0;
    let tcIdx = 0;
    let frIdx = 0;
    let wpIdx = 0;

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs) continue;

      if (obs.shattered) {
        if (obs.id !== undefined && !burstedObstacleIds.has(obs.id)) {
          burstedObstacleIds.add(obs.id);
          const burstColor =
            obs.type === 'oncoming_train' || obs.type === 'titan_wave' || obs.type === 'gate'
              ? COLORS.CRIMSON
              : obs.type === 'ramp'
                ? COLORS.GREEN
                : COLORS.CYAN;
          shatterSystem.spawn(obs.x, (obs.y || 0) + (obs.height || 2.0) * 0.5, obs.z, burstColor);
        }
        continue;
      }

      if (obs.active === false) continue;

      switch (obs.type) {
        case 'static_train': {
          if (stIdx >= staticTrainPool.length) break;
          const item = staticTrainPool[stIdx++];
          item.root.visible = true;
          item.root.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || TRAIN_WIDTH) / TRAIN_WIDTH;
          const sy = (obs.height || TRAIN_HEIGHT) / TRAIN_HEIGHT;
          const sz = (obs.length || TRAIN_LENGTH) / TRAIN_LENGTH;
          item.root.scale.set(sx, sy, sz);
          break;
        }
        case 'oncoming_train': {
          if (otIdx >= oncomingTrainPool.length) break;
          const item = oncomingTrainPool[otIdx++];
          item.root.visible = true;
          item.root.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || TRAIN_WIDTH) / TRAIN_WIDTH;
          const sy = (obs.height || TRAIN_HEIGHT) / TRAIN_HEIGHT;
          const sz = (obs.length || TRAIN_LENGTH) / TRAIN_LENGTH;
          item.root.scale.set(sx, sy, sz);
          break;
        }
        case 'ramp': {
          if (rmpIdx >= rampPool.length) break;
          const mesh = rampPool[rmpIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || RAMP_WIDTH) / RAMP_WIDTH;
          const sy = (obs.height || RAMP_HEIGHT) / RAMP_HEIGHT;
          const sz = (obs.length || RAMP_LENGTH) / RAMP_LENGTH;
          mesh.scale.set(sx, sy, sz);
          break;
        }
        case 'hurdle': {
          if (hrdIdx >= hurdlePool.length) break;
          const mesh = hurdlePool[hrdIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || HURDLE_WIDTH) / HURDLE_WIDTH;
          const sy = (obs.height || HURDLE_HEIGHT) / HURDLE_HEIGHT;
          const sz = (obs.length || HURDLE_DEPTH) / HURDLE_DEPTH;
          mesh.scale.set(sx, sy, sz);
          break;
        }
        case 'gate': {
          if (gtIdx >= gatePool.length) break;
          const mesh = gatePool[gtIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || GATE_WIDTH) / GATE_WIDTH;
          const sz = (obs.length || GATE_DEPTH) / GATE_DEPTH;
          mesh.scale.set(sx, 1, sz);
          break;
        }
        case 'titan_wave': {
          if (twIdx >= titanWavePool.length) break;
          const mesh = titanWavePool[twIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || 3.2) / 3.2;
          const sy = (obs.height || 1.75) / 1.75;
          const sz = (obs.length || 1.2) / 1.2;
          mesh.scale.set(sx, sy, sz);
          break;
        }
        case 'crystal_barrier': {
          if (crIdx >= crystalPool.length) break;
          const mesh = crystalPool[crIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          const sx = (obs.width || CRYSTAL_WIDTH) / CRYSTAL_WIDTH;
          const sy = (obs.height || CRYSTAL_HEIGHT) / CRYSTAL_HEIGHT;
          const sz = (obs.length || CRYSTAL_DEPTH) / CRYSTAL_DEPTH;
          mesh.scale.set(sx, sy, sz);
          break;
        }
        case 'drone': {
          if (drIdx >= dronePool.length) break;
          const item = dronePool[drIdx++];
          item.root.visible = true;
          const hoverBob = Math.sin(simTime * 5.2 + (obs.id || i) * 0.9) * 0.18;
          item.root.position.set(obs.x, (obs.y ?? 1.35) + 0.65 + hoverBob, obs.z);
          item.core.rotation.y = simTime * 2.8 + (obs.id || i);
          item.r1.rotation.z = simTime * 4.2;
          item.r2.rotation.x = -simTime * 3.8;
          break;
        }
        case 'titan_core': {
          if (tcIdx >= titanCorePool.length) break;
          const item = titanCorePool[tcIdx++];
          item.root.visible = true;
          item.root.position.set(obs.x, obs.y ?? 1.45, obs.z);
          const pulse = 1.0 + 0.12 * Math.sin(simTime * 16.0);
          item.root.scale.setScalar(obs.deflected ? pulse * 1.18 : pulse);
          item.orb.material = obs.deflected ? coreDeflectedMat : coreIncomingMat;
          item.r1.material = obs.deflected ? coreRingOutMat : coreRingInMat;
          item.r2.material = obs.deflected ? coreRingOutMat : coreRingInMat;
          item.orb.rotation.set(simTime * 3.5, simTime * 4.8, 0);
          item.r1.rotation.z = simTime * (obs.deflected ? 11.0 : 5.5);
          item.r2.rotation.x = -simTime * (obs.deflected ? 10.0 : 4.8);
          break;
        }
        case 'finisher_ramp': {
          if (frIdx >= finisherRampPool.length) break;
          const mesh = finisherRampPool[frIdx++];
          mesh.visible = true;
          mesh.position.set(obs.x, obs.y || 0, obs.z);
          break;
        }
        case 'wall_panel': {
          if (wpIdx >= wallPanelPool.length) break;
          const item = wallPanelPool[wpIdx++];
          const isLeft = (obs.wallSide ?? (obs.lane === 0 ? -1 : 1)) < 0;
          item.root.visible = true;
          item.root.position.set(obs.x, obs.y ?? 1.5, obs.z);
          item.body.material = isLeft ? wallLeftMat : wallRightMat;
          item.chev.geometry = isLeft ? wallLeftChevGeo : wallRightChevGeo;
          break;
        }
        default:
          break;
      }
    }

    // Sync Memory Shards
    let shIdx = 0;
    for (let i = 0; i < shards.length && shIdx < shardPool.length; i++) {
      const sh = shards[i];
      if (!sh || sh.collected) continue;
      const item = shardPool[shIdx++];
      item.root.visible = true;
      const bob = Math.sin(simTime * 4.2 + (sh.id || i) * 0.7) * 0.14;
      item.root.position.set(sh.x, (sh.y ?? sh.baseY ?? 1.1) + bob, sh.z);
      item.root.rotation.y = simTime * 3.1 + (sh.id || i) * 0.45;
      item.wire.material = sh.colorMix > 0.5 ? shardMagentaMat : shardAmberMat;
    }

    // Sync Power-Ups
    let hvIdx = 0;
    let mgIdx = 0;
    let mpIdx = 0;
    for (let i = 0; i < powerups.length; i++) {
      const pw = powerups[i];
      if (!pw || pw.collected) continue;
      const bob = Math.sin(simTime * 3.6 + (pw.id || i) * 1.1) * 0.18;
      const py = (pw.y ?? 1.35) + bob;

      if (pw.type === 'hover' && hvIdx < hoverPool.length) {
        const obj = hoverPool[hvIdx++];
        obj.visible = true;
        obj.position.set(pw.x, py, pw.z);
        obj.rotation.y = simTime * 2.4;
      } else if (pw.type === 'magnet' && mgIdx < magnetPool.length) {
        const obj = magnetPool[mgIdx++];
        obj.root.visible = true;
        obj.root.position.set(pw.x, py, pw.z);
        obj.root.rotation.y = simTime * 2.6;
        obj.r1.rotation.z = simTime * 3.2;
        obj.r2.rotation.x = -simTime * 2.8;
      } else if (pw.type === 'multiplier' && mpIdx < multiplierPool.length) {
        const obj = multiplierPool[mpIdx++];
        obj.root.visible = true;
        obj.root.position.set(pw.x, py, pw.z);
        obj.root.rotation.y = simTime * 2.5;
        obj.p2.rotation.y = -simTime * 3.8;
        obj.p3.rotation.y = simTime * 3.8;
      }
    }

    // Sync Glass Cannon Katana Energy Slash Waves
    for (let i = 0; i < slashWaves.length && i < slashWavePool.length; i++) {
      const w = slashWaves[i];
      if (!w || !w.active) continue;
      const mesh = slashWavePool[i];
      mesh.visible = true;
      mesh.position.set(w.x, w.y, w.z);
      mesh.rotation.z = Math.sin(simTime * 18.0 + (w.id || i)) * 0.14;
      mesh.scale.setScalar(1.0 + Math.abs(w.z - w.startZ) * 0.035);
    }

    shatterSystem.update(simTime);
  }

  return { group, sync, spawnShatterBurst };
}
