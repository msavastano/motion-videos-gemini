import * as THREE from 'three';
import { COLORS } from './constants.js';

// Deterministic PRNG (Mulberry32) - never uses Math.random()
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

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const k = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return k * k * (3.0 - 2.0 * k);
}

// ============================================================================
// PROCEDURAL 3D EXTRUDED KATAKANA GLYPH BUILDER (Zero external fonts!)
// Bold italicized manga polygons -> ExtrudeGeometry + glowing EdgesGeometry
// ============================================================================
function polyShape(pts) {
  const s = new THREE.Shape();
  const slant = 0.18;
  s.moveTo(pts[0][0] + pts[0][1] * slant, pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    s.lineTo(pts[i][0] + pts[i][1] * slant, pts[i][1]);
  }
  s.closePath();
  return s;
}

function getKatakanaShapes(char) {
  const dakuten = () => [
    polyShape([
      [0.34, 0.46],
      [0.44, 0.46],
      [0.39, 0.23],
      [0.30, 0.23],
    ]),
    polyShape([
      [0.49, 0.48],
      [0.59, 0.48],
      [0.54, 0.25],
      [0.45, 0.25],
    ]),
  ];

  switch (char) {
    case 'ズ': {
      return [
        polyShape([
          [-0.42, 0.42],
          [0.28, 0.42],
          [0.32, 0.30],
          [0.06, -0.02],
          [-0.24, -0.44],
          [-0.44, -0.36],
          [-0.08, 0.04],
          [0.10, 0.27],
          [-0.42, 0.27],
        ]),
        polyShape([
          [0.05, -0.02],
          [0.18, 0.03],
          [0.42, -0.36],
          [0.25, -0.44],
        ]),
        ...dakuten(),
      ];
    }

    case 'バ': {
      return [
        polyShape([
          [-0.14, 0.36],
          [0.02, 0.32],
          [-0.24, -0.44],
          [-0.44, -0.38],
        ]),
        polyShape([
          [0.08, 0.34],
          [0.24, 0.38],
          [0.44, -0.38],
          [0.24, -0.44],
        ]),
        ...dakuten(),
      ];
    }

    case 'ァ': {
      const s = 0.76;
      const oy = -0.08;
      const sc = (pts) => pts.map(([x, y]) => [x * s, y * s + oy]);
      return [
        polyShape(
          sc([
            [-0.44, 0.42],
            [0.44, 0.42],
            [0.46, 0.26],
            [0.16, -0.02],
            [0.02, 0.06],
            [0.22, 0.25],
            [-0.44, 0.25],
          ])
        ),
        polyShape(
          sc([
            [-0.08, 0.16],
            [0.08, 0.16],
            [-0.04, -0.22],
            [-0.28, -0.46],
            [-0.42, -0.36],
            [-0.18, -0.14],
          ])
        ),
      ];
    }

    case 'ッ': {
      const s = 0.78;
      const oy = -0.07;
      const sc = (pts) => pts.map(([x, y]) => [x * s, y * s + oy]);
      return [
        polyShape(
          sc([
            [-0.44, 0.34],
            [-0.28, 0.38],
            [-0.20, 0.04],
            [-0.36, 0.0],
          ])
        ),
        polyShape(
          sc([
            [-0.14, 0.4],
            [0.02, 0.42],
            [0.08, 0.06],
            [-0.08, 0.04],
          ])
        ),
        polyShape(
          sc([
            [0.26, 0.4],
            [0.44, 0.34],
            [0.12, -0.24],
            [-0.26, -0.46],
            [-0.36, -0.34],
            [-0.02, -0.14],
          ])
        ),
      ];
    }

    case 'ゴ': {
      return [
        polyShape([
          [-0.44, 0.38],
          [0.32, 0.38],
          [0.32, -0.38],
          [-0.44, -0.38],
          [-0.44, -0.2],
          [0.13, -0.2],
          [0.13, 0.2],
          [-0.44, 0.2],
        ]),
        ...dakuten(),
      ];
    }

    case '!': {
      return [
        polyShape([
          [-0.13, 0.48],
          [0.15, 0.48],
          [0.08, -0.14],
          [-0.08, -0.14],
        ]),
        polyShape([
          [-0.09, -0.26],
          [0.09, -0.26],
          [0.09, -0.45],
          [-0.09, -0.45],
        ]),
      ];
    }

    default:
      return [];
  }
}

function buildKatakanaGlyphMesh(char, primaryHex, echoHex, extrudeDepth) {
  const glyphGroup = new THREE.Group();
  const shapes = getKatakanaShapes(char);

  const extrudeSettings = {
    depth: extrudeDepth,
    bevelEnabled: false,
    curveSegments: 1,
  };

  const bodyMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.4,
    polygonOffsetUnits: 2.0,
    transparent: true,
    opacity: 1.0,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: primaryHex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const echoMat = new THREE.LineBasicMaterial({
    color: echoHex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });

  for (let i = 0; i < shapes.length; i++) {
    const geo = new THREE.ExtrudeGeometry(shapes[i], extrudeSettings);
    geo.translate(0, 0, -extrudeDepth * 0.5);

    const body = new THREE.Mesh(geo, bodyMat);
    glyphGroup.add(body);

    const edgesGeo = new THREE.EdgesGeometry(geo, 18);
    const frontWire = new THREE.LineSegments(edgesGeo, edgeMat);
    glyphGroup.add(frontWire);

    const echoWire = new THREE.LineSegments(edgesGeo, echoMat);
    echoWire.position.set(0.032, -0.028, -0.045);
    glyphGroup.add(echoWire);
  }

  return { group: glyphGroup, bodyMat, edgeMat, echoMat };
}

function createKatakanaWord(text, primaryHex, echoHex, rng, opts) {
  const wordGroup = new THREE.Group();
  const spacing = (opts && opts.spacing) || 0.88;
  const extrudeDepth = (opts && opts.depth) || 0.14;
  const chars = Array.from(text);

  const advances = chars.map((ch) => {
    if (ch === '!') return 0.44;
    if (ch === 'ァ' || ch === 'ッ') return 0.72;
    if (ch === 'ズ' || ch === 'バ' || ch === 'ゴ') return 1.04;
    return spacing;
  });
  const totalW = advances.reduce((a, b) => a + b, 0);
  let cursorX = -totalW * 0.5;

  const glyphs = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const adv = advances[i];
    const built = buildKatakanaGlyphMesh(ch, primaryHex, echoHex, extrudeDepth);

    const baseX = cursorX + adv * 0.5;
    const baseY = (i % 2 === 0 ? 0.03 : -0.03) + (ch === '!' ? 0.02 : 0);
    const baseRotZ = (rng() - 0.5) * 0.12;

    built.group.position.set(baseX, baseY, 0);
    built.group.rotation.z = baseRotZ;
    wordGroup.add(built.group);

    const dirAngle = rng() * Math.PI * 2;
    const explodeDir = new THREE.Vector3(
      Math.cos(dirAngle) * (1.2 + rng() * 1.4),
      Math.sin(dirAngle) * (1.0 + rng() * 1.3),
      0.5 + rng() * 1.4
    );
    const explodeRot = new THREE.Vector3(
      (rng() - 0.5) * 5.2,
      (rng() - 0.5) * 5.2,
      (rng() - 0.5) * 6.5
    );

    glyphs.push({
      mesh: built.group,
      bodyMat: built.bodyMat,
      edgeMat: built.edgeMat,
      echoMat: built.echoMat,
      basePos: new THREE.Vector3(baseX, baseY, 0),
      baseRotZ,
      explodeDir,
      explodeRot,
      phase: rng() * Math.PI * 2,
      basePrimaryColor: new THREE.Color(primaryHex),
      baseEchoColor: new THREE.Color(echoHex),
    });

    cursorX += adv;
  }

  return { group: wordGroup, glyphs };
}

// ============================================================================
// JAGGED BLACK MANGA BURST BUBBLES (Corner / Edge Callout Accents)
// ============================================================================
function createSpikyBurstBubble(radiusX, radiusY, spikes, outerHex, innerHex, rng) {
  const bubbleGroup = new THREE.Group();
  const shape = new THREE.Shape();
  const totalPts = spikes * 2;

  for (let i = 0; i < totalPts; i++) {
    const a = (i / totalPts) * Math.PI * 2;
    const isPeak = i % 2 === 0;
    const rFactor = isPeak ? 0.96 + rng() * 0.24 : 0.68 + rng() * 0.12;
    const px = Math.cos(a) * radiusX * rFactor;
    const py = Math.sin(a) * radiusY * rFactor;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -0.03);

  const bodyMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1.2,
    polygonOffsetUnits: 2.0,
    transparent: true,
    opacity: 1.0,
  });
  bubbleGroup.add(new THREE.Mesh(geo, bodyMat));

  const edgesGeo = new THREE.EdgesGeometry(geo, 15);
  const outerMat = new THREE.LineBasicMaterial({
    color: outerHex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  bubbleGroup.add(new THREE.LineSegments(edgesGeo, outerMat));

  const innerMat = new THREE.LineBasicMaterial({
    color: innerHex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const innerWire = new THREE.LineSegments(edgesGeo, innerMat);
  innerWire.scale.set(0.91, 0.91, 1.0);
  innerWire.position.z = 0.01;
  bubbleGroup.add(innerWire);

  return { group: bubbleGroup, bodyMat, outerMat, innerMat };
}

// ============================================================================
// FRACTURABLE 3D DIAGONAL PANEL DIVIDER BARS
// ============================================================================
function createPanelDividerBar(length, thickness, depth, shardsCount, borderHex, accentHex, rng) {
  const barGroup = new THREE.Group();
  const shards = [];

  const segLen = length / shardsCount;
  const startX = -length * 0.5;

  for (let i = 0; i < shardsCount; i++) {
    const x0 = startX + i * segLen;
    const x1 = x0 + segLen;
    const cutSkew0 = i === 0 ? 0 : (i % 2 === 0 ? 0.08 : -0.08) * thickness;
    const cutSkew1 = i === shardsCount - 1 ? 0 : (i % 2 === 0 ? -0.08 : 0.08) * thickness;
    const ht = thickness * 0.5;

    const s = new THREE.Shape();
    s.moveTo(x0 - cutSkew0, -ht);
    s.lineTo(x1 - cutSkew1, -ht);
    s.lineTo(x1 + cutSkew1, ht);
    s.lineTo(x0 + cutSkew0, ht);
    s.closePath();

    const cx = (x0 + x1) * 0.5;
    const geo = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: false,
    });
    geo.translate(-cx, 0, -depth * 0.5);

    const shardObj = new THREE.Group();
    shardObj.position.set(cx, 0, 0);

    const bodyMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      polygonOffset: true,
      polygonOffsetFactor: 1.2,
      polygonOffsetUnits: 2.0,
      transparent: true,
      opacity: 1.0,
    });
    shardObj.add(new THREE.Mesh(geo, bodyMat));

    const edgesGeo = new THREE.EdgesGeometry(geo, 24);
    const borderMat = new THREE.LineBasicMaterial({
      color: borderHex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    shardObj.add(new THREE.LineSegments(edgesGeo, borderMat));

    const accentMat = new THREE.LineBasicMaterial({
      color: accentHex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const accentWire = new THREE.LineSegments(edgesGeo, accentMat);
    accentWire.position.set(0, 0, -depth * 0.35);
    accentWire.scale.set(1.0, 1.06, 1.0);
    shardObj.add(accentWire);

    barGroup.add(shardObj);

    const sideSign = i < shardsCount * 0.5 ? -1 : 1;
    shards.push({
      mesh: shardObj,
      bodyMat,
      borderMat,
      accentMat,
      baseX: cx,
      baseBorderCol: new THREE.Color(borderHex),
      explodeDir: new THREE.Vector3(
        sideSign * (0.45 + rng() * 0.9),
        (rng() - 0.5) * 1.6,
        0.35 + rng() * 0.9
      ),
      explodeRot: new THREE.Vector3(
        (rng() - 0.5) * 3.8,
        (rng() - 0.5) * 3.8,
        (rng() - 0.5) * 4.5
      ),
    });
  }

  return { group: barGroup, shards };
}

// ============================================================================
// PUBLIC EXPORT: createMangaFX(scene, camera)
// Returns { group, triggerPopup(kind), update(gameState, cameraMomentum) }
// ============================================================================
export function createMangaFX(scene, camera) {
  const rng = mulberry32(9917331);
  const group = new THREE.Group();
  group.name = 'MangaFXRig';

  const frustumDepth = 6.0;
  const frameRig = new THREE.Group();
  frameRig.position.set(0, 0, -frustumDepth);
  group.add(frameRig);

  const layoutRoot = new THREE.Group();
  frameRig.add(layoutRoot);

  // --- 1. PERIMETER BORDERS & CORNER DIAGONAL MANGA SLASHES ---
  // Critical Gameplay Sightline Rule:
  // Outer perimeter borders & corner diagonal slashes stay tightly pushed to screen
  // edges/corners (|ax| >= 0.42, |ay| >= 0.34) so the 3-lane corridor is 100% clear!
  const panelConfigs = [
    // Outer top border rail (cyan + green)
    {
      ax: 0.0,
      ay: 0.492,
      rotZ: 0.0,
      lenMode: 'width',
      lenFactor: 1.04,
      thickness: 0.014,
      depth: 0.02,
      shards: 5,
      borderHex: COLORS.CYAN,
      accentHex: COLORS.GREEN,
      tiltWeight: 0.25,
    },
    // Outer bottom border rail (magenta + cyan)
    {
      ax: 0.0,
      ay: -0.492,
      rotZ: 0.0,
      lenMode: 'width',
      lenFactor: 1.04,
      thickness: 0.014,
      depth: 0.02,
      shards: 5,
      borderHex: COLORS.MAGENTA,
      accentHex: COLORS.CYAN,
      tiltWeight: 0.25,
    },
    // Outer left border rail (cyan + magenta)
    {
      ax: -0.494,
      ay: 0.0,
      rotZ: Math.PI * 0.5,
      lenMode: 'height',
      lenFactor: 1.04,
      thickness: 0.013,
      depth: 0.02,
      shards: 4,
      borderHex: COLORS.CYAN,
      accentHex: COLORS.MAGENTA,
      tiltWeight: 0.25,
    },
    // Outer right border rail (neon green + amber)
    {
      ax: 0.494,
      ay: 0.0,
      rotZ: Math.PI * 0.5,
      lenMode: 'height',
      lenFactor: 1.04,
      thickness: 0.013,
      depth: 0.02,
      shards: 4,
      borderHex: COLORS.GREEN,
      accentHex: COLORS.AMBER,
      tiltWeight: 0.25,
    },
    // Top-left corner diagonal manga slash (|ax| >= 0.42, |ay| >= 0.34)
    {
      ax: -0.438,
      ay: 0.388,
      rotZ: 0.52,
      lenMode: 'height',
      lenFactor: 0.34,
      thickness: 0.014,
      depth: 0.026,
      shards: 4,
      borderHex: COLORS.CYAN,
      accentHex: COLORS.MAGENTA,
      tiltWeight: 0.9,
    },
    // Top-right corner diagonal manga slash (|ax| >= 0.42, |ay| >= 0.34)
    {
      ax: 0.438,
      ay: 0.388,
      rotZ: -0.52,
      lenMode: 'height',
      lenFactor: 0.34,
      thickness: 0.014,
      depth: 0.026,
      shards: 4,
      borderHex: COLORS.GREEN,
      accentHex: COLORS.CYAN,
      tiltWeight: 0.9,
    },
    // Lower-left corner diagonal manga slash (|ax| >= 0.42, |ay| >= 0.34)
    {
      ax: -0.438,
      ay: -0.378,
      rotZ: -0.48,
      lenMode: 'height',
      lenFactor: 0.32,
      thickness: 0.014,
      depth: 0.026,
      shards: 3,
      borderHex: COLORS.CYAN,
      accentHex: COLORS.GREEN,
      tiltWeight: 0.95,
    },
    // Lower-right corner diagonal manga slash (|ax| >= 0.42, |ay| >= 0.34)
    {
      ax: 0.438,
      ay: -0.378,
      rotZ: 0.48,
      lenMode: 'height',
      lenFactor: 0.34,
      thickness: 0.015,
      depth: 0.028,
      shards: 4,
      borderHex: COLORS.GREEN,
      accentHex: COLORS.MAGENTA,
      tiltWeight: 1.0,
    },
  ];

  const dividers = [];
  for (let i = 0; i < panelConfigs.length; i++) {
    const cfg = panelConfigs[i];
    const built = createPanelDividerBar(
      1.0,
      cfg.thickness,
      cfg.depth,
      cfg.shards,
      cfg.borderHex,
      cfg.accentHex,
      rng
    );
    layoutRoot.add(built.group);
    dividers.push({ cfg, ...built });
  }

  // --- 2. JAGGED DARK MANGA BURST BUBBLES (Mid-edge & event-reactive, clear of top HUD) ---
  const burstConfigs = [
    // Mid-left jagged accent behind 'zubaa'
    { ax: -0.435, ay: 0.10, rx: 0.046, ry: 0.064, spikes: 11, outer: COLORS.CYAN, inner: COLORS.MAGENTA, rotZ: 0.12, host: 'zubaa' },
    // Lower-mid-left edge jagged accent behind 'baa'
    { ax: -0.440, ay: -0.14, rx: 0.045, ry: 0.062, spikes: 10, outer: COLORS.AMBER, inner: COLORS.MAGENTA, rotZ: -0.08, host: 'baa' },
    // Lower-right jagged accent behind 'zugogo'
    { ax: 0.432, ay: -0.22, rx: 0.048, ry: 0.066, spikes: 11, outer: COLORS.MAGENTA, inner: COLORS.GREEN, rotZ: -0.1, host: 'zugogo' },
    // Mid-right burst behind primary '!!!'
    { ax: 0.38, ay: 0.08, rx: 0.052, ry: 0.070, spikes: 12, outer: COLORS.CYAN, inner: COLORS.WHITE, rotZ: -0.08, host: 'exclaim' },
    // Mid-left secondary burst behind '!!!'
    { ax: -0.32, ay: 0.18, rx: 0.045, ry: 0.060, spikes: 11, outer: COLORS.CYAN, inner: COLORS.WHITE, rotZ: 0.08, host: 'exclaim' },
  ];

  const bursts = [];
  for (let i = 0; i < burstConfigs.length; i++) {
    const bc = burstConfigs[i];
    const b = createSpikyBurstBubble(bc.rx, bc.ry, bc.spikes, bc.outer, bc.inner, rng);
    layoutRoot.add(b.group);
    bursts.push({
      cfg: bc,
      ...b,
      explodeDir: new THREE.Vector3(Math.sign(bc.ax || -1) * 0.85, Math.sign(bc.ay || 1) * 0.7, 0.45),
      phase: rng() * Math.PI * 2,
    });
  }

  // --- 3. EVENT-DRIVEN 3D EXTRUDED KATAKANA POPUPS ---
  const sfxZubaa = createKatakanaWord('ズバァッ!', COLORS.WHITE, COLORS.MAGENTA, rng, { depth: 0.16 });
  layoutRoot.add(sfxZubaa.group);

  const sfxBaa = createKatakanaWord('バァッ!', COLORS.AMBER, COLORS.MAGENTA, rng, { depth: 0.15 });
  layoutRoot.add(sfxBaa.group);

  const sfxZugogo = createKatakanaWord('ズゴゴ', COLORS.MAGENTA, COLORS.GREEN, rng, { depth: 0.16 });
  layoutRoot.add(sfxZugogo.group);

  const sfxExclaimTopRight = createKatakanaWord('!!!', COLORS.WHITE, COLORS.CYAN, rng, { depth: 0.15 });
  layoutRoot.add(sfxExclaimTopRight.group);

  const sfxExclaimTopLeft = createKatakanaWord('!!!', COLORS.WHITE, COLORS.CYAN, rng, { depth: 0.14 });
  layoutRoot.add(sfxExclaimTopLeft.group);

  const sfxEntries = [
    {
      id: 'zubaa',
      kind: 'zubaa',
      word: sfxZubaa,
      ax: -0.37,
      ay: 0.10,
      baseScale: 0.056,
      baseRotZ: 0.16,
      baseZ: 0.11,
    },
    {
      id: 'baa',
      kind: 'baa',
      word: sfxBaa,
      ax: -0.38,
      ay: -0.14,
      baseScale: 0.052,
      baseRotZ: 0.18,
      baseZ: 0.12,
    },
    {
      id: 'zugogo',
      kind: 'zugogo',
      word: sfxZugogo,
      ax: 0.34,
      ay: -0.22,
      baseScale: 0.062,
      baseRotZ: 0.12,
      baseZ: 0.11,
    },
    {
      id: 'exclaimTR',
      kind: 'exclaim',
      word: sfxExclaimTopRight,
      ax: 0.38,
      ay: 0.08,
      baseScale: 0.056,
      baseRotZ: -0.09,
      baseZ: 0.14,
    },
    {
      id: 'exclaimTL',
      kind: 'exclaim',
      word: sfxExclaimTopLeft,
      ax: -0.32,
      ay: 0.18,
      baseScale: 0.048,
      baseRotZ: 0.08,
      baseZ: 0.14,
    },
  ];

  if (scene) {
    scene.add(group);
  }

  // Event-driven popup state
  const POPUP_DUR = 0.55;
  const EXCLAIM_DUR = 0.95;
  const ZUGOGO_TRIGGER_DUR = 0.85;

  const popupState = {
    zubaa: { timer: 0, dur: POPUP_DUR, punch: 0 },
    baa: { timer: 0, dur: POPUP_DUR, punch: 0 },
    zugogo: { timer: 0, dur: ZUGOGO_TRIGGER_DUR, punch: 0 },
    exclaim: { timer: 0, dur: EXCLAIM_DUR, punch: 0 },
  };

  let prevSimTime = 0;
  let prevImpactFlash = 0;
  let prevShatter = 0;
  const whiteCol = new THREE.Color(COLORS.WHITE);
  const crimsonCol = new THREE.Color(COLORS.CRIMSON);

  function triggerPopup(kind) {
    if (kind === 'zubaa') {
      popupState.zubaa.timer = POPUP_DUR;
      popupState.zubaa.dur = POPUP_DUR;
      popupState.zubaa.punch = 1.0;
    } else if (kind === 'baa') {
      popupState.baa.timer = POPUP_DUR;
      popupState.baa.dur = POPUP_DUR;
      popupState.baa.punch = 1.0;
    } else if (kind === 'zugogo') {
      popupState.zugogo.timer = ZUGOGO_TRIGGER_DUR;
      popupState.zugogo.dur = ZUGOGO_TRIGGER_DUR;
      popupState.zugogo.punch = 1.0;
    } else if (kind === 'exclaim') {
      popupState.exclaim.timer = EXCLAIM_DUR;
      popupState.exclaim.dur = EXCLAIM_DUR;
      popupState.exclaim.punch = 1.0;
    }
  }

  function computePopupEnvelope(st) {
    if (st.timer <= 0) return { vis: 0, pop: 0 };
    const elapsed = st.dur - st.timer;
    const inEnv = smoothstep(0.0, 0.065, elapsed);
    const outEnv = smoothstep(0.0, 0.14, st.timer);
    const overshoot = elapsed < 0.14 ? Math.sin((elapsed / 0.14) * Math.PI) * 0.28 : 0.0;
    return {
      vis: inEnv * outEnv,
      pop: overshoot,
    };
  }

  function update(gameState, cameraMomentum) {
    const gs = gameState || {};
    const cam = gs.camera || camera;
    const simTime =
      typeof gs.simTime === 'number'
        ? gs.simTime
        : typeof gs.runTime === 'number'
          ? gs.runTime
          : typeof gs.t === 'number'
            ? gs.t
            : 0;

    let dt = 0;
    if (typeof gs.dt === 'number') {
      dt = gs.dt;
    } else if (simTime >= prevSimTime) {
      dt = Math.min(0.1, simTime - prevSimTime);
    }
    prevSimTime = simTime;

    const isPaused = gs.mode === 'paused';
    const effDt = isPaused ? 0 : clamp(dt, 0, 0.1);

    const impactFlash = typeof gs.impactFlash === 'number' ? clamp(gs.impactFlash, 0, 1.5) : 0;
    const titanShatter =
      typeof gs.titanShatterAmount === 'number'
        ? clamp(gs.titanShatterAmount, 0, 1.5)
        : typeof gs.shatterAmount === 'number'
          ? clamp(gs.shatterAmount, 0, 1.5)
          : 0;
    const implosionAmount = typeof gs.implosionAmount === 'number' ? clamp(gs.implosionAmount, 0, 1) : 0;
    const agingAmount = typeof gs.agingAmount === 'number' ? clamp(gs.agingAmount, 0, 1) : 0;
    const hitStopActive = Boolean(gs.hitStopActive || (typeof gs.hitStopTimer === 'number' && gs.hitStopTimer > 0));
    const titanMode = gs.titanMode || 'hidden';
    const titanActive = titanMode !== 'hidden';

    // Auto-trigger 'exclaim' burst on rising impactFlash or titanShatter if not explicitly triggered
    if ((impactFlash > 0.35 && prevImpactFlash <= 0.35) || (titanShatter > 0.08 && prevShatter <= 0.08)) {
      if (popupState.exclaim.timer < 0.25) {
        triggerPopup('exclaim');
      }
    }
    prevImpactFlash = impactFlash;
    prevShatter = titanShatter;

    // Advance event popup timers
    if (effDt > 0) {
      for (const key of Object.keys(popupState)) {
        const ps = popupState[key];
        if (ps.timer > 0) {
          ps.timer = Math.max(0, ps.timer - effDt);
        }
        ps.punch = Math.max(0, ps.punch - effDt * 4.5);
      }
    }

    // Sync framing rig directly to camera world transform
    let aspect = 16 / 9;
    let fovDeg = 55;
    if (cam) {
      group.position.copy(cam.position);
      group.quaternion.copy(cam.quaternion);
      if (typeof cam.aspect === 'number' && cam.aspect > 0) aspect = cam.aspect;
      if (typeof cam.fov === 'number' && cam.fov > 0) fovDeg = cam.fov;
    }

    const visibleHeight = 2.0 * frustumDepth * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));

    // Read cameraMomentum defensively (supports { vel, angularVel, shock } and flat fields)
    const mom = cameraMomentum || gs.cameraMomentum || null;
    const velX = mom && mom.vel ? clamp(mom.vel.x, -40, 40) : clamp(mom?.vx ?? (gs.laneBank || 0) * 10, -40, 40);
    const velY = mom && mom.vel ? clamp(mom.vel.y, -40, 40) : clamp(mom?.vy ?? (gs.vy || 0) * 0.4, -40, 40);
    const velZ = mom && mom.vel ? clamp(mom.vel.z, -50, 50) : clamp(mom?.vz ?? 0, -50, 50);
    const angX =
      mom && mom.angularVel
        ? clamp(mom.angularVel.x, -10, 10)
        : clamp(mom?.pitch ?? (gs.vy || 0) * 0.04, -10, 10);
    const angY =
      mom && mom.angularVel
        ? clamp(mom.angularVel.y, -10, 10)
        : clamp(mom?.yaw ?? -(gs.laneBank || 0) * 0.65, -10, 10);
    const angZ =
      mom && mom.angularVel
        ? clamp(mom.angularVel.z, -10, 10)
        : clamp(mom?.roll ?? -(gs.laneBank || 0) * 0.9, -10, 10);
    const shock =
      mom && typeof mom.shock === 'number' ? clamp(mom.shock, 0, 3) : impactFlash * 0.9;

    const hitZoom = hitStopActive ? 0.12 : 0.0;
    const shakeAmp = (shock + impactFlash * 1.1) * 0.015;
    const shockShakeX = shakeAmp * Math.sin(simTime * 73.0);
    const shockShakeY = shakeAmp * Math.cos(simTime * 89.0);

    frameRig.position.set(
      (-angY * 0.038 - velX * 0.002 + shockShakeX) * visibleHeight,
      (angX * 0.038 - velY * 0.002 + shockShakeY) * visibleHeight,
      -frustumDepth + clamp(-velZ * 0.004, -0.3, 0.3) + hitZoom
    );
    frameRig.rotation.set(
      clamp(angX * 0.04, -0.12, 0.12),
      clamp(-angY * 0.048, -0.15, 0.15),
      clamp(-angZ * 0.055 - velX * 0.0015, -0.12, 0.12)
    );

    layoutRoot.scale.setScalar(visibleHeight);

    const fractureDrive = clamp(titanShatter * 1.1 + impactFlash * 0.42, 0, 1.35);

    // --- UPDATE PERIMETER & CORNER DIAGONAL MANGA DIVIDERS ---
    for (let i = 0; i < dividers.length; i++) {
      const d = dividers[i];
      const cfg = d.cfg;
      const px = cfg.ax * aspect;
      const py = cfg.ay;
      const barLen = cfg.lenMode === 'width' ? aspect * cfg.lenFactor : cfg.lenFactor;

      const momTilt =
        (angY * 0.028 - velX * 0.001 + Math.sin(simTime * 4.5 + i) * 0.005 * implosionAmount) *
        cfg.tiltWeight;
      d.group.position.set(px, py, 0);
      d.group.rotation.z = cfg.rotZ + momTilt;

      for (let s = 0; s < d.shards.length; s++) {
        const sh = d.shards[s];
        const fracAmt = fractureDrive * (cfg.tiltWeight > 0.5 ? 0.95 : 0.35);
        sh.mesh.scale.set(barLen, 1.0, 1.0);
        sh.mesh.position.set(
          sh.baseX * barLen + sh.explodeDir.x * fracAmt * 0.18,
          sh.explodeDir.y * fracAmt * 0.18,
          sh.explodeDir.z * fracAmt * 0.24
        );
        sh.mesh.rotation.set(
          sh.explodeRot.x * fracAmt * 0.42,
          sh.explodeRot.y * fracAmt * 0.42,
          sh.explodeRot.z * fracAmt * 0.32
        );

        sh.borderMat.color.copy(sh.baseBorderCol).lerp(whiteCol, Math.min(0.32, impactFlash * 0.32));
        sh.bodyMat.opacity = 1.0 - titanShatter * 0.35;
        sh.borderMat.opacity = Math.min(0.92, 0.74 + impactFlash * 0.18);
        sh.accentMat.opacity = Math.min(0.42, 0.24 + impactFlash * 0.16);
      }
    }

    // Compute per-kind visibility & pop envelopes
    const zubaaEnv = computePopupEnvelope(popupState.zubaa);
    const baaEnv = computePopupEnvelope(popupState.baa);
    const exclaimEnv = computePopupEnvelope(popupState.exclaim);

    const zugogoTrigEnv = computePopupEnvelope(popupState.zugogo);
    const zugogoContinuous = titanActive ? (titanMode === 'boss' ? 1.0 : 0.88) : 0.0;
    const zugogoVis = Math.max(zugogoTrigEnv.vis, zugogoContinuous);

    const kindVisibility = {
      zubaa: zubaaEnv.vis,
      baa: baaEnv.vis,
      zugogo: zugogoVis,
      exclaim: exclaimEnv.vis,
    };

    // --- UPDATE CORNER JAGGED BURST BUBBLES (Shown when host popup or impact is active) ---
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const bc = b.cfg;
      const hostVis = kindVisibility[bc.host] || 0;
      const burstVis = Math.max(hostVis, bc.host === 'exclaim' ? impactFlash * 0.75 : 0);
      b.group.visible = burstVis > 0.03;
      if (!b.group.visible) continue;

      const pulse = 1.0 + Math.sin(simTime * 8.0 + b.phase) * 0.04 + impactFlash * 0.18 + (hitStopActive ? 0.08 : 0);
      const bFrac = titanShatter * 0.24;
      b.group.position.set(
        bc.ax * aspect + b.explodeDir.x * bFrac,
        bc.ay + b.explodeDir.y * bFrac,
        0.04 + b.explodeDir.z * bFrac
      );
      b.group.rotation.z = bc.rotZ + angY * 0.04 + bFrac * (i % 2 === 0 ? 0.7 : -0.7);
      b.group.scale.setScalar((0.72 + 0.32 * burstVis) * pulse);

      b.bodyMat.opacity = burstVis * (1.0 - titanShatter * 0.38);
      b.outerMat.opacity = burstVis * Math.min(0.92, 0.78 + impactFlash * 0.14);
      b.innerMat.opacity = burstVis * Math.min(0.55, 0.4 + impactFlash * 0.15);
    }

    // --- UPDATE 3D EXTRUDED KATAKANA SFX POPUPS ---
    for (let i = 0; i < sfxEntries.length; i++) {
      const entry = sfxEntries[i];
      const { kind, word } = entry;

      let activeVis = 0.0;
      let popScale = 1.0;
      let jitterX = 0.0;
      let jitterY = 0.0;
      let glyphFracture = 0.0;

      if (kind === 'zubaa') {
        activeVis = zubaaEnv.vis;
        popScale = 0.8 + 0.3 * activeVis + zubaaEnv.pop + impactFlash * 0.18;
        jitterX = popupState.zubaa.punch * Math.sin(simTime * 88.0) * 0.008;
        jitterY = popupState.zubaa.punch * Math.cos(simTime * 96.0) * 0.008;
        glyphFracture = titanShatter * 0.85;
      } else if (kind === 'baa') {
        activeVis = baaEnv.vis;
        popScale = 0.82 + 0.3 * activeVis + baaEnv.pop + impactFlash * 0.22;
        jitterX = (popupState.baa.punch + impactFlash) * Math.sin(simTime * 94.0) * 0.01;
        jitterY = (popupState.baa.punch + impactFlash) * Math.cos(simTime * 108.0) * 0.01;
        glyphFracture = titanShatter * 0.95;
      } else if (kind === 'zugogo') {
        activeVis = zugogoVis;
        const dreadAmp = 0.005 + agingAmount * 0.012 + implosionAmount * 0.014 + (titanMode === 'boss' ? 0.008 : 0);
        jitterX = Math.sin(simTime * 64.0) * dreadAmp + Math.cos(simTime * 139.0) * dreadAmp * 0.5;
        jitterY = Math.cos(simTime * 73.0) * dreadAmp + Math.sin(simTime * 121.0) * dreadAmp * 0.5;
        popScale = 0.9 + (titanMode === 'boss' ? 0.14 : 0.05) + Math.sin(simTime * 10.0) * 0.04 + zugogoTrigEnv.pop;
        glyphFracture = titanShatter * 1.15;
      } else if (kind === 'exclaim') {
        activeVis = Math.max(exclaimEnv.vis, titanShatter > 0.05 ? clamp(1.0 - titanShatter * 0.35, 0.2, 1.0) : 0);
        popScale = 0.88 + 0.36 * activeVis + exclaimEnv.pop + impactFlash * 0.42 + (hitStopActive ? 0.16 : 0);
        jitterX = (impactFlash + exclaimEnv.vis * 0.5) * Math.sin(simTime * 104.0) * 0.012;
        jitterY = (impactFlash + exclaimEnv.vis * 0.5) * Math.cos(simTime * 92.0) * 0.012;
        glyphFracture = clamp(titanShatter * 1.25 + impactFlash * 0.35, 0, 1.6);
      }

      word.group.visible = activeVis > 0.02;
      if (!word.group.visible) continue;

      word.group.position.set(
        entry.ax * aspect + jitterX - angY * 0.016,
        entry.ay + jitterY + angX * 0.014,
        entry.baseZ + impactFlash * 0.12
      );
      word.group.rotation.set(
        angX * 0.045,
        -angY * 0.055,
        entry.baseRotZ + Math.sin(simTime * 3.8 + i) * 0.022
      );
      word.group.scale.setScalar(entry.baseScale * popScale);

      for (let g = 0; g < word.glyphs.length; g++) {
        const gl = word.glyphs[g];
        const waveY = Math.sin(simTime * 11.0 + gl.phase + g * 0.9) * 0.035;
        gl.mesh.position.set(
          gl.basePos.x + gl.explodeDir.x * glyphFracture * 1.75,
          gl.basePos.y + waveY + gl.explodeDir.y * glyphFracture * 1.75,
          gl.explodeDir.z * glyphFracture * 2.0
        );
        gl.mesh.rotation.set(
          gl.explodeRot.x * glyphFracture * 0.6,
          gl.explodeRot.y * glyphFracture * 0.6,
          gl.baseRotZ + gl.explodeRot.z * glyphFracture * 0.7
        );

        gl.bodyMat.opacity = activeVis * (1.0 - Math.min(0.55, glyphFracture * 0.38));
        gl.edgeMat.opacity = Math.min(0.96, activeVis * (0.86 + impactFlash * 0.14));
        gl.echoMat.opacity = activeVis * (0.58 + impactFlash * 0.16);

        gl.edgeMat.color.copy(gl.basePrimaryColor).lerp(whiteCol, Math.min(0.35, impactFlash * 0.35));
        gl.echoMat.color.copy(gl.baseEchoColor).lerp(crimsonCol, Math.min(0.45, impactFlash * 0.45));
      }
    }
  }

  // Deterministic initial frame
  update({ mode: 'title', simTime: 0, dt: 0, titanMode: 'hidden', camera }, null);

  return {
    group,
    triggerPopup,
    update,
  };
}
