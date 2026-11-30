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

// ============================================================================
// PROCEDURAL 3D EXTRUDED KATAKANA GLYPH BUILDER (Zero external fonts!)
// Bold italicized manga-style polygons -> ExtrudeGeometry + glowing EdgesGeometry
// ============================================================================
function polyShape(pts) {
  const s = new THREE.Shape();
  // Slight forward manga slant (+0.18 shear on x per y) for razor-sharp comic energy
  const slant = 0.18;
  s.moveTo(pts[0][0] + pts[0][1] * slant, pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    s.lineTo(pts[i][0] + pts[i][1] * slant, pts[i][1]);
  }
  s.closePath();
  return s;
}

// Returns array of THREE.Shape stroke polygons in normalized box x:[-0.5, 0.5], y:[-0.5, 0.5]
function getKatakanaShapes(char) {
  // Dakuten marks (゛) helper — bold twin angled ticks in top-right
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
      // Bold ス + dakuten: top bar + diagonal sweep + kicking lower-right leg
      return [
        // Top bar + sweeping right-to-lower-left diagonal (single clean L-slash polygon)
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
        // Kicking lower-right leg stroke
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
      // Bold ハ + dakuten: two sweeping outward-angled blade strokes
      return [
        // Left downward-left blade
        polyShape([
          [-0.14, 0.36],
          [0.02, 0.32],
          [-0.24, -0.44],
          [-0.44, -0.38],
        ]),
        // Right downward-right blade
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
      // Small bold ア (scaled compactly & slightly low)
      const s = 0.76;
      const oy = -0.08;
      const sc = (pts) => pts.map(([x, y]) => [x * s, y * s + oy]);
      return [
        // Top horizontal + hooked right tail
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
        // Central downward curved stem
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
      // Small bold ッ (two short ticks + sweeping long diagonal blade)
      const s = 0.78;
      const oy = -0.07;
      const sc = (pts) => pts.map(([x, y]) => [x * s, y * s + oy]);
      return [
        // Left tick
        polyShape(
          sc([
            [-0.44, 0.34],
            [-0.28, 0.38],
            [-0.20, 0.04],
            [-0.36, 0.00],
          ])
        ),
        // Middle tick
        polyShape(
          sc([
            [-0.14, 0.40],
            [0.02, 0.42],
            [0.08, 0.06],
            [-0.08, 0.04],
          ])
        ),
        // Long sweeping right-to-lower-left slash
        polyShape(
          sc([
            [0.26, 0.40],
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
      // Heavy rumbling コ + dakuten
      return [
        // Bold C-reversed bracket コ (clean single non-intersecting polygon)
        polyShape([
          [-0.44, 0.38],
          [0.32, 0.38],
          [0.32, -0.38],
          [-0.44, -0.38],
          [-0.44, -0.20],
          [0.13, -0.20],
          [0.13, 0.20],
          [-0.44, 0.20],
        ]),
        ...dakuten(),
      ];
    }

    case '!': {
      // Sharp manga exclamation mark (tapered upper blade + crisp bottom dot)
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

    // Offset neon echo wireframe slightly behind for glowing manga double-outline pop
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

  // Compute tight advance widths so small katakana & '!' tuck naturally like hand-lettered manga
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

    // Deterministic fracture trajectory for Act III shatter explosion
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
// JAGGED BLACK MANGA BURST BUBBLES (Edge Framing Callouts matching reference!)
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
  const bodyMesh = new THREE.Mesh(geo, bodyMat);
  bubbleGroup.add(bodyMesh);

  const edgesGeo = new THREE.EdgesGeometry(geo, 15);
  const outerMat = new THREE.LineBasicMaterial({
    color: outerHex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const outerWire = new THREE.LineSegments(edgesGeo, outerMat);
  bubbleGroup.add(outerWire);

  // Inner concentric neon echo outline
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
// FRACTURABLE 3D DIAGONAL PANEL DIVIDER BARS (Articulated Multi-Shard Extrusions)
// ============================================================================
function createPanelDividerBar(length, thickness, depth, shardsCount, borderHex, accentHex, rng) {
  const barGroup = new THREE.Group();
  const shards = [];

  const segLen = length / shardsCount;
  const startX = -length * 0.5;

  for (let i = 0; i < shardsCount; i++) {
    const x0 = startX + i * segLen;
    const x1 = x0 + segLen;
    // Slight diagonal fracture cut line between shards
    const cutSkew0 = i === 0 ? 0 : (i % 2 === 0 ? 0.08 : -0.08) * thickness;
    const cutSkew1 = i === shardsCount - 1 ? 0 : (i % 2 === 0 ? -0.08 : 0.08) * thickness;
    const ht = thickness * 0.5;

    const s = new THREE.Shape();
    s.moveTo(x0 - cutSkew0, -ht);
    s.lineTo(x1 - cutSkew1, -ht);
    s.lineTo(x1 + cutSkew1, ht);
    s.lineTo(x0 + cutSkew0, ht);
    s.closePath();

    // Center each shard geometry on its own centroid so tumbling looks physical!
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
    const bodyMesh = new THREE.Mesh(geo, bodyMat);
    shardObj.add(bodyMesh);

    const edgesGeo = new THREE.EdgesGeometry(geo, 24);
    const borderMat = new THREE.LineBasicMaterial({
      color: borderHex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const borderWire = new THREE.LineSegments(edgesGeo, borderMat);
    shardObj.add(borderWire);

    // Subtle secondary accent highlight rail offset slightly in Z for crisp 3D depth without bloom wash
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
// PUBLIC EXPORT: createMangaFraming(scene, camera)
// ============================================================================
export function createMangaFraming(scene, camera) {
  const rng = mulberry32(9917331);
  const group = new THREE.Group();
  group.name = 'MangaFramingRig';

  // Camera-space rig placed at z = -6 inside frustum, scaled cleanly to camera FOV & aspect
  const frustumDepth = 6.0;
  const frameRig = new THREE.Group();
  frameRig.position.set(0, 0, -frustumDepth);
  group.add(frameRig);

  // Normalized viewport layout container (unit box: width = aspect, height = 1.0 -> scaled to visibleHeight)
  const layoutRoot = new THREE.Group();
  frameRig.add(layoutRoot);

  // --- 1. DYNAMIC 3D DIAGONAL PANEL DIVIDERS & OUTER GUTTER BARS ---
  // All coordinates are in normalized screen space where Y is [-0.5, +0.5] and X is [-0.5*aspect, +0.5*aspect].
  // Each divider stores an anchor (ax, ay) in [-0.5..+0.5] fractions of (aspect, 1.0) so it adapts to ANY aspect ratio!
  const panelConfigs = [
    // Outer top border rail (cyan + green)
    {
      ax: 0.0,
      ay: 0.490,
      rotZ: 0.0,
      lenMode: 'width',
      lenFactor: 1.04,
      thickness: 0.017,
      depth: 0.022,
      shards: 5,
      borderHex: 0x00f5ff,
      accentHex: 0x39ff14,
      tiltWeight: 0.35,
    },
    // Outer bottom border rail (magenta + cyan)
    {
      ax: 0.0,
      ay: -0.490,
      rotZ: 0.0,
      lenMode: 'width',
      lenFactor: 1.04,
      thickness: 0.017,
      depth: 0.022,
      shards: 5,
      borderHex: 0xff00aa,
      accentHex: 0x00f5ff,
      tiltWeight: 0.35,
    },
    // Outer left border rail (cyan + magenta)
    {
      ax: -0.493,
      ay: 0.0,
      rotZ: Math.PI * 0.5,
      lenMode: 'height',
      lenFactor: 1.04,
      thickness: 0.016,
      depth: 0.022,
      shards: 4,
      borderHex: 0x00f5ff,
      accentHex: 0xff00aa,
      tiltWeight: 0.35,
    },
    // Outer right border rail (neon green + amber)
    {
      ax: 0.493,
      ay: 0.0,
      rotZ: Math.PI * 0.5,
      lenMode: 'height',
      lenFactor: 1.04,
      thickness: 0.016,
      depth: 0.022,
      shards: 4,
      borderHex: 0x39ff14,
      accentHex: 0xff9900,
      tiltWeight: 0.35,
    },
    // Top-left diagonal manga slash (framing ズバァッ! corner cleanly outside center)
    {
      ax: -0.375,
      ay: 0.355,
      rotZ: 0.44,
      lenMode: 'height',
      lenFactor: 0.56,
      thickness: 0.016,
      depth: 0.030,
      shards: 4,
      borderHex: 0x00f5ff,
      accentHex: 0xff00aa,
      tiltWeight: 1.0,
    },
    // Lower-left angled inset panel bar (vertical-diagonal rail matching reference bottom-left)
    {
      ax: -0.375,
      ay: -0.295,
      rotZ: 1.48,
      lenMode: 'height',
      lenFactor: 0.46,
      thickness: 0.015,
      depth: 0.030,
      shards: 3,
      borderHex: 0x00f5ff,
      accentHex: 0x39ff14,
      tiltWeight: 1.0,
    },
    // Lower-left diagonal cap
    {
      ax: -0.432,
      ay: -0.095,
      rotZ: 0.36,
      lenMode: 'height',
      lenFactor: 0.26,
      thickness: 0.014,
      depth: 0.028,
      shards: 3,
      borderHex: 0x00f5ff,
      accentHex: 0xff00aa,
      tiltWeight: 1.1,
    },
    // Upper-right diagonal manga slash (green + cyan)
    {
      ax: 0.385,
      ay: 0.350,
      rotZ: -0.42,
      lenMode: 'height',
      lenFactor: 0.52,
      thickness: 0.016,
      depth: 0.030,
      shards: 4,
      borderHex: 0x39ff14,
      accentHex: 0x00f5ff,
      tiltWeight: 1.0,
    },
    // Lower-right sweeping diagonal action bar (framing ズゴゴ / !!! corner)
    {
      ax: 0.365,
      ay: -0.335,
      rotZ: 0.42,
      lenMode: 'height',
      lenFactor: 0.60,
      thickness: 0.017,
      depth: 0.032,
      shards: 4,
      borderHex: 0x39ff14,
      accentHex: 0xff00aa,
      tiltWeight: 1.15,
    },
  ];

  const dividers = [];
  for (let i = 0; i < panelConfigs.length; i++) {
    const cfg = panelConfigs[i];
    // Build with base length = 1.0, scaled dynamically by aspect/height in update()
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

  // --- 2. JAGGED DARK MANGA BURST EDGE BUBBLES (matching reference silhouette cuts) ---
  const burstConfigs = [
    // Mid-left jagged burst
    { ax: -0.432, ay: 0.11, rx: 0.060, ry: 0.086, spikes: 11, outer: 0x00f5ff, inner: 0xff00aa, rotZ: 0.1 },
    // Lower-left jagged burst (raised safely above bottom HUD)
    { ax: -0.425, ay: -0.245, rx: 0.058, ry: 0.082, spikes: 10, outer: 0x00f5ff, inner: 0x39ff14, rotZ: -0.08 },
    // Upper-right jagged burst
    { ax: 0.435, ay: 0.21, rx: 0.062, ry: 0.092, spikes: 12, outer: 0x39ff14, inner: 0x00f5ff, rotZ: -0.05 },
    // Top-center-left compact burst behind primary '!!!' (pulled safely inside top margin)
    { ax: -0.095, ay: 0.345, rx: 0.056, ry: 0.074, spikes: 12, outer: 0x00f5ff, inner: 0xffffff, rotZ: 0.06, isExclaimHost: true },
    // Lower-right compact burst behind secondary '!!!' (pulled safely inside right/bottom margins)
    { ax: 0.398, ay: -0.215, rx: 0.054, ry: 0.070, spikes: 11, outer: 0x00f5ff, inner: 0x39ff14, rotZ: -0.1, isExclaimHost: true },
  ];

  const bursts = [];
  for (let i = 0; i < burstConfigs.length; i++) {
    const bc = burstConfigs[i];
    const b = createSpikyBurstBubble(bc.rx, bc.ry, bc.spikes, bc.outer, bc.inner, rng);
    layoutRoot.add(b.group);
    bursts.push({
      cfg: bc,
      ...b,
      explodeDir: new THREE.Vector3(Math.sign(bc.ax || -1) * 0.9, Math.sign(bc.ay || 1) * 0.7, 0.45),
      phase: rng() * Math.PI * 2,
    });
  }

  // --- 3. FLOATING 3D EXTRUDED KATAKANA SFX MESHES ---
  // (a) Top-Left `ズバァッ!` — Act I high-speed sprint burst + Act III shatter
  const sfxZubaa = createKatakanaWord('ズバァッ!', 0xffffff, 0xff00aa, rng, { depth: 0.16 });
  layoutRoot.add(sfxZubaa.group);

  // (b) Mid-Left `バァッ!` — warm amber/magenta comic punch (Act I late & Act III impact)
  const sfxBaa = createKatakanaWord('バァッ!', 0xff9900, 0xff00aa, rng, { depth: 0.15 });
  layoutRoot.add(sfxBaa.group);

  // (c) Lower-Right `ズゴゴ` — menacing dread rumble trembling in Act II
  const sfxZugogo = createKatakanaWord('ズゴゴ', 0xff00aa, 0x39ff14, rng, { depth: 0.16 });
  layoutRoot.add(sfxZugogo.group);

  // (d) Top-Center-Left `!!!` — sharp impact shock inside top burst bubble
  const sfxExclaimTop = createKatakanaWord('!!!', 0xffffff, 0x00f5ff, rng, { depth: 0.15 });
  layoutRoot.add(sfxExclaimTop.group);

  // (e) Lower-Right `!!!` — secondary shock burst inside lower-right bubble
  const sfxExclaimBot = createKatakanaWord('!!!', 0xffffff, 0x39ff14, rng, { depth: 0.14 });
  layoutRoot.add(sfxExclaimBot.group);

  const sfxEntries = [
    {
      id: 'zubaa',
      word: sfxZubaa,
      ax: -0.275,
      ay: 0.345,
      baseScale: 0.072,
      baseRotZ: 0.15,
      baseZ: 0.10,
    },
    {
      id: 'baa',
      word: sfxBaa,
      ax: -0.345,
      ay: -0.020,
      baseScale: 0.064,
      baseRotZ: 0.18,
      baseZ: 0.12,
    },
    {
      id: 'zugogo',
      word: sfxZugogo,
      ax: 0.285,
      ay: -0.310,
      baseScale: 0.078,
      baseRotZ: 0.13,
      baseZ: 0.10,
    },
    {
      id: 'exclaimTop',
      word: sfxExclaimTop,
      ax: -0.095,
      ay: 0.345,
      baseScale: 0.058,
      baseRotZ: 0.08,
      baseZ: 0.14,
    },
    {
      id: 'exclaimBot',
      word: sfxExclaimBot,
      ax: 0.398,
      ay: -0.215,
      baseScale: 0.052,
      baseRotZ: -0.06,
      baseZ: 0.14,
    },
  ];

  if (scene) {
    scene.add(group);
  }

  // Scratch color & smooth free-orbit state
  const whiteCol = new THREE.Color(0xffffff);
  const crimsonCol = new THREE.Color(0xff2a2a);
  let orbitStepBack = 0.0;

  function smoothstep(edge0, edge1, x) {
    const k = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return k * k * (3.0 - 2.0 * k);
  }

  function update(state) {
    const cam = (state && state.camera) || camera;
    const t = state && typeof state.t === 'number' ? state.t : 0;
    const simTime = state && typeof state.simTime === 'number' ? state.simTime : t;
    const dt = state && typeof state.dt === 'number' ? state.dt : 0;
    const act = state && typeof state.act === 'number' ? state.act : t < 4 ? 1 : t < 11 ? 2 : 3;
    const actProgress = state && typeof state.actProgress === 'number' ? state.actProgress : 0;
    const agingAmount = state && typeof state.agingAmount === 'number' ? state.agingAmount : 0;
    const implosionAmount = state && typeof state.implosionAmount === 'number' ? state.implosionAmount : 0;
    const impactFlash = state && typeof state.impactFlash === 'number' ? state.impactFlash : 0;
    const hitStopActive = Boolean(state && state.hitStopActive);
    const shatterAmount = state && typeof state.shatterAmount === 'number' ? state.shatterAmount : 0;
    const isFreeOrbit = Boolean(state && state.isFreeOrbit);

    // Smoothly step back & fade when user enters Free Orbit mode (deterministic snap when dt === 0)
    const targetOrbit = isFreeOrbit ? 1.0 : 0.0;
    if (dt > 0 && dt < 0.25) {
      orbitStepBack += (targetOrbit - orbitStepBack) * Math.min(1.0, dt * 7.5);
    } else {
      orbitStepBack = targetOrbit;
    }
    const visAlpha = 1.0 - orbitStepBack * 0.94;
    group.visible = visAlpha > 0.02;
    if (!group.visible) return;

    // Sync framing rig directly to camera world transform (works whether or not camera is in scene!)
    let aspect = 16 / 9;
    let fovDeg = 55;
    if (cam) {
      group.position.copy(cam.position);
      group.quaternion.copy(cam.quaternion);
      if (typeof cam.aspect === 'number' && cam.aspect > 0) aspect = cam.aspect;
      if (typeof cam.fov === 'number' && cam.fov > 0) fovDeg = cam.fov;
    }

    // Exact visible frustum dimensions at z = -frustumDepth
    const visibleHeight = 2.0 * frustumDepth * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
    const orbitExpand = 1.0 + orbitStepBack * 0.42;

    // Camera momentum inputs (defensively read)
    const mom = (state && state.cameraMomentum) || null;
    const velX = mom && mom.vel ? THREE.MathUtils.clamp(mom.vel.x, -40, 40) : 0;
    const velY = mom && mom.vel ? THREE.MathUtils.clamp(mom.vel.y, -40, 40) : 0;
    const velZ = mom && mom.vel ? THREE.MathUtils.clamp(mom.vel.z, -50, 50) : 0;
    const angX = mom && mom.angularVel ? THREE.MathUtils.clamp(mom.angularVel.x, -10, 10) : 0;
    const angY = mom && mom.angularVel ? THREE.MathUtils.clamp(mom.angularVel.y, -10, 10) : 0;
    const angZ = mom && mom.angularVel ? THREE.MathUtils.clamp(mom.angularVel.z, -10, 10) : 0;
    const shock = mom && typeof mom.shock === 'number' ? THREE.MathUtils.clamp(mom.shock, 0, 3) : 0;

    // Physical momentum tilt & parallax on the entire 3D frame rig
    const hitZoom = hitStopActive ? 0.14 : 0.0;
    const shockShakeX = (shock + impactFlash * 1.1) * Math.sin(simTime * 73.0) * 0.018;
    const shockShakeY = (shock + impactFlash * 1.1) * Math.cos(simTime * 89.0) * 0.018;

    frameRig.position.set(
      (-angY * 0.045 - velX * 0.0025 + shockShakeX) * visibleHeight,
      (angX * 0.045 - velY * 0.0025 + shockShakeY) * visibleHeight,
      -frustumDepth + THREE.MathUtils.clamp(-velZ * 0.005, -0.35, 0.35) + hitZoom - orbitStepBack * 1.5
    );
    frameRig.rotation.set(
      THREE.MathUtils.clamp(angX * 0.045, -0.14, 0.14),
      THREE.MathUtils.clamp(-angY * 0.055, -0.18, 0.18),
      THREE.MathUtils.clamp(-angZ * 0.06 - velX * 0.0018, -0.12, 0.12)
    );

    layoutRoot.scale.setScalar(visibleHeight * orbitExpand);

    // Seamless loop re-assembly envelope near t = 17.2..18.0 so loop resets cleanly at t = 0
    const loopResetFade = 1.0 - smoothstep(16.8, 17.95, t);
    const effectiveShatter = shatterAmount * loopResetFade;
    const fractureDrive = THREE.MathUtils.clamp(effectiveShatter * 1.15 + impactFlash * 0.38, 0, 1.4);

    // --- UPDATE 3D DIAGONAL PANEL DIVIDERS ---
    for (let i = 0; i < dividers.length; i++) {
      const d = dividers[i];
      const cfg = d.cfg;
      const px = cfg.ax * aspect;
      const py = cfg.ay;
      const barLen = cfg.lenMode === 'width' ? aspect * cfg.lenFactor : cfg.lenFactor;

      // Momentum-driven diagonal tilt on interior slash dividers
      const momTilt = (angY * 0.032 - velX * 0.0012 + Math.sin(simTime * 4.5 + i) * 0.006 * implosionAmount) * cfg.tiltWeight;
      d.group.position.set(px, py, 0);
      d.group.rotation.z = cfg.rotZ + momTilt;

      // Scale bar X length while keeping shards un-distorted along Y/Z
      for (let s = 0; s < d.shards.length; s++) {
        const sh = d.shards[s];
        const fracAmt = fractureDrive * (cfg.tiltWeight > 0.5 ? 1.0 : 0.45);
        sh.mesh.scale.set(barLen, 1.0, 1.0);
        sh.mesh.position.set(
          sh.baseX * barLen + sh.explodeDir.x * fracAmt * 0.22,
          sh.explodeDir.y * fracAmt * 0.22,
          sh.explodeDir.z * fracAmt * 0.28
        );
        sh.mesh.rotation.set(
          sh.explodeRot.x * fracAmt * 0.45,
          sh.explodeRot.y * fracAmt * 0.45,
          sh.explodeRot.z * fracAmt * 0.35
        );

        // Keep divider neon edges saturated & crisp on impact (avoid bloom whitewash)
        sh.borderMat.color.copy(sh.baseBorderCol).lerp(whiteCol, Math.min(0.35, impactFlash * 0.35));
        sh.bodyMat.opacity = visAlpha * (1.0 - effectiveShatter * 0.35);
        sh.borderMat.opacity = visAlpha * Math.min(0.92, 0.78 + impactFlash * 0.16);
        sh.accentMat.opacity = visAlpha * Math.min(0.45, 0.26 + impactFlash * 0.18);
      }
    }

    // --- UPDATE JAGGED BURST EDGE BUBBLES ---
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const bc = b.cfg;
      const pulse = 1.0 + Math.sin(simTime * 6.0 + b.phase) * 0.03 + impactFlash * 0.16 + (hitStopActive ? 0.08 : 0);
      const exclaimScale = bc.isExclaimHost
        ? act === 3
          ? 1.10 + impactFlash * 0.22
          : act === 1
            ? 0.95 + smoothstep(0.4, 1.0, actProgress) * 0.12
            : 0.88 + implosionAmount * 0.18
        : 1.0;

      const bFrac = effectiveShatter * 0.26;
      b.group.position.set(
        bc.ax * aspect + b.explodeDir.x * bFrac,
        bc.ay + b.explodeDir.y * bFrac,
        0.04 + b.explodeDir.z * bFrac
      );
      b.group.rotation.z = bc.rotZ + angY * 0.04 + bFrac * (i % 2 === 0 ? 0.8 : -0.8);
      b.group.scale.setScalar(pulse * exclaimScale);

      b.bodyMat.opacity = visAlpha * (1.0 - effectiveShatter * 0.4);
      b.outerMat.opacity = visAlpha * Math.min(0.92, 0.78 + impactFlash * 0.16);
      b.innerMat.opacity = visAlpha * Math.min(0.52, 0.38 + impactFlash * 0.14);
    }

    // --- UPDATE 3D EXTRUDED KATAKANA SFX MESHES PER ACT ---
    // Act I  (0..4s):  ズバァッ! & バァッ! pop/pulse dynamically with sprint
    // Act II (4..11s): ズゴゴ rumbles & trembles heavily with aging/dread/implosion
    // Act III (11..18s): !!! & fractured バァッ! / ズバァッ! explode outward on impact!
    for (let i = 0; i < sfxEntries.length; i++) {
      const entry = sfxEntries[i];
      const { id, word } = entry;

      let activeVis = 0.0;
      let popScale = 1.0;
      let jitterX = 0.0;
      let jitterY = 0.0;
      let glyphFracture = 0.0;

      if (id === 'zubaa') {
        // Strongest in Act I sprint (0..4.2s) and explodes outward in Act III
        const act1In = smoothstep(0.15, 0.55, t) * (1.0 - smoothstep(3.8, 5.2, t) * 0.65);
        const act3Burst = smoothstep(10.8, 11.2, t) * loopResetFade;
        activeVis = Math.max(act1In, act3Burst);
        const sprintPulse = act === 1 ? 1.0 + Math.sin(simTime * 15.0) * 0.06 : 1.0;
        popScale = (0.75 + 0.32 * activeVis) * sprintPulse + impactFlash * 0.25;
        glyphFracture = effectiveShatter * 1.15;
      } else if (id === 'baa') {
        // Snaps in mid-late Act I & slams back with Act III impact explosion
        const act1Punch = smoothstep(1.2, 1.55, t) * (1.0 - smoothstep(4.2, 5.0, t));
        const act3Slam = smoothstep(10.95, 11.25, t) * loopResetFade;
        activeVis = Math.max(act1Punch, act3Slam);
        popScale = (0.8 + 0.35 * activeVis) + impactFlash * 0.35;
        jitterX = impactFlash * Math.sin(simTime * 95.0) * 0.015;
        jitterY = impactFlash * Math.cos(simTime * 110.0) * 0.015;
        glyphFracture = effectiveShatter * 1.35;
      } else if (id === 'zugogo') {
        // Dread rumble through Act II (4..11s), trembling intensely with agingAmount + implosionAmount
        const act2Hold = smoothstep(3.9, 4.6, t) * (1.0 - smoothstep(12.2, 14.5, t) * 0.55) * loopResetFade;
        activeVis = Math.max(0.22 * loopResetFade, act2Hold);
        const dreadAmp = 0.004 + agingAmount * 0.014 + implosionAmount * 0.02;
        jitterX = Math.sin(simTime * 62.0) * dreadAmp + Math.cos(simTime * 137.0) * dreadAmp * 0.5;
        jitterY = Math.cos(simTime * 71.0) * dreadAmp + Math.sin(simTime * 123.0) * dreadAmp * 0.5;
        popScale = 0.88 + 0.22 * agingAmount + 0.18 * implosionAmount + Math.sin(simTime * 9.0) * 0.04;
        glyphFracture = effectiveShatter * 1.05;
      } else if (id === 'exclaimTop') {
        // Iconic top-center-left '!!!' — flashes on reveal, swells on implosion & blasts on Act III impact
        const reveal = smoothstep(0.6, 1.0, t) * loopResetFade;
        activeVis = reveal;
        popScale = 0.92 + implosionAmount * 0.22 + impactFlash * 0.48 + (hitStopActive ? 0.18 : 0.0);
        jitterX = (impactFlash + implosionAmount * 0.5) * Math.sin(simTime * 104.0) * 0.012;
        jitterY = (impactFlash + implosionAmount * 0.5) * Math.cos(simTime * 92.0) * 0.012;
        glyphFracture = effectiveShatter * 0.72;
      } else if (id === 'exclaimBot') {
        // Lower-right '!!!' — surges in late Act II and Act III impact
        const surge = smoothstep(7.5, 8.2, t) * loopResetFade;
        activeVis = Math.max(0.32 * smoothstep(0.8, 1.4, t) * loopResetFade, surge);
        popScale = 0.88 + impactFlash * 0.45 + (hitStopActive ? 0.16 : 0.0);
        jitterX = impactFlash * Math.cos(simTime * 88.0) * 0.012;
        jitterY = impactFlash * Math.sin(simTime * 97.0) * 0.012;
        glyphFracture = effectiveShatter * 0.85;
      }

      const finalAlpha = visAlpha * activeVis;
      word.group.visible = finalAlpha > 0.02;
      if (!word.group.visible) continue;

      word.group.position.set(
        entry.ax * aspect + jitterX - angY * 0.018,
        entry.ay + jitterY + angX * 0.015,
        entry.baseZ + impactFlash * 0.14
      );
      word.group.rotation.set(
        angX * 0.05,
        -angY * 0.06,
        entry.baseRotZ + Math.sin(simTime * 3.5 + i) * 0.025
      );
      word.group.scale.setScalar(entry.baseScale * popScale);

      // Animate individual 3D katakana glyphs (subtle wave + Act III physical shatter)
      for (let g = 0; g < word.glyphs.length; g++) {
        const gl = word.glyphs[g];
        const waveY = Math.sin(simTime * 10.0 + gl.phase + g * 0.9) * 0.04 * (act === 1 ? 1.0 : 0.5);
        gl.mesh.position.set(
          gl.basePos.x + gl.explodeDir.x * glyphFracture * 1.9,
          gl.basePos.y + waveY + gl.explodeDir.y * glyphFracture * 1.9,
          gl.explodeDir.z * glyphFracture * 2.2
        );
        gl.mesh.rotation.set(
          gl.explodeRot.x * glyphFracture * 0.65,
          gl.explodeRot.y * glyphFracture * 0.65,
          gl.baseRotZ + gl.explodeRot.z * glyphFracture * 0.75
        );

        gl.bodyMat.opacity = finalAlpha * (1.0 - effectiveShatter * 0.45);
        gl.edgeMat.opacity = Math.min(0.96, finalAlpha * (0.86 + impactFlash * 0.14));
        gl.echoMat.opacity = finalAlpha * (0.58 + impactFlash * 0.16);

        // Shift edges subtly warmer/brighter on Act III impact without whitewashing
        gl.edgeMat.color.copy(gl.basePrimaryColor).lerp(whiteCol, Math.min(0.35, impactFlash * 0.35));
        gl.echoMat.color.copy(gl.baseEchoColor).lerp(crimsonCol, Math.min(0.45, impactFlash * 0.45));
      }
    }
  }

  // Initialize deterministic t = 0 state immediately
  update({ t: 0, simTime: 0, dt: 0, act: 1, actProgress: 0, camera });

  return { group, update };
}
