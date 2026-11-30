// Pure-code coastal world, embankment spline, seasonal crooked willow, and weather for "The Long Shore".
// Strictly deterministic functions of time t and seeded noise (mulberry32 only, ZERO Math.random()).
// Palette strictly adheres to PALETTE (never uses slateDress #5A7385, reserved for figures.js).
import { clamp, lerp, smooth, mulberry32 } from './layers.js';
import {
  DESIGN_W, DESIGN_H, PALETTE,
  boilFrame, rgba, mixHex, noise1D, fbm1D,
  inkPath, inkLine, inkCurve, inkDot,
  washPoly, smudgeShadow, skyWash, mistBand,
} from './ink.js';

export const HORIZON_Y = 670;
export const WATER_Y = 708;
export const WILLOW_X = 1120;
const SPIT_TIP_X = 1262;

// ---------------------------------------------------------------------------
// Parameterized Embankment / Dike & Tidal Flat Elevation Spline
// ---------------------------------------------------------------------------
export function dikeY(x, mode = 'normal') {
  if (mode === 'tidalFlat') {
    // Vast, near-level wet glassy tidal silt undulating gently between ~736 and ~754
    return (
      744 +
      Math.sin(x * 0.0022 + 0.4) * 5.5 +
      Math.cos(x * 0.0058 + 1.3) * 2.8 +
      fbm1D(x * 0.0035, 29) * 2.2
    );
  }

  // 'normal': long coastal dike rising gently from ~700 left to ~654 at WILLOW_X (1120),
  // then descending smoothly to WATER_Y (~708) around x = 1252 and shelving beneath the bay.
  const uRise = smooth(clamp((x + 60) / (WILLOW_X + 60)));
  const crest = lerp(702, 654, Math.pow(uRise, 0.92));
  const undulation = Math.sin(x * 0.0041 + 0.5) * 3.2 + fbm1D(x * 0.006, 17) * 2.0;

  if (x <= WILLOW_X) {
    return crest + undulation * (1 - smooth(clamp((x - 980) / 140)) * 0.65);
  }

  // Slope from willow crown down to shoreline tip at x ≈ 1258 (WATER_Y = 708)
  const uDrop = smooth(clamp((x - WILLOW_X) / 140));
  const bank = lerp(654, WATER_Y, uDrop);
  if (x <= SPIT_TIP_X) {
    return bank + Math.sin((x - WILLOW_X) * 0.03) * 1.3;
  }

  const uSub = smooth(clamp((x - SPIT_TIP_X) / 260));
  return lerp(WATER_Y, 742, uSub);
}

// Graceful receding horizontal foreground shoreline hugging y ≈ 782..748 on the left
// and tapering smoothly to the willow spit tip (1262, WATER_Y=708), opening vast glassy
// mirror water across the entire lower half (y > 760) for natural reflections!
function shoreBottomY(x) {
  if (x >= SPIT_TIP_X) return WATER_Y;
  const u = clamp((x + 90) / (SPIT_TIP_X + 90));
  // Slender horizontal coastal spit: ~786 left -> ~754 mid-right -> smooth curve into 708 at spit tip
  const main = lerp(786, 744, smooth(clamp(u / 0.82)));
  const tipPinch = smooth(clamp((u - 0.72) / 0.28));
  const yBase = lerp(main, WATER_Y, tipPinch * tipPinch);
  const organic = (Math.sin(x * 0.0065 + 1.1) * 4.5 + fbm1D(x * 0.009, 63) * 5.0) * (1 - tipPinch);
  return Math.max(dikeY(x, 'normal') + 4, yBase + organic);
}

// Normalize season string into cohesive archival pigment profile (strictly PALETTE derived)
function getSeasonStyle(season = 'mist') {
  const s = String(season || 'mist').toLowerCase();
  if (s === 'autumn') {
    return {
      key: 'autumn',
      skyTop: mixHex(PALETTE.paleBlue, PALETTE.sepiaLight, 0.34),
      skyMid: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.16),
      skyHorizon: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.08),
      waterTop: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.22),
      waterMid: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.58),
      waterDeep: mixHex(PALETTE.sepiaDark, PALETTE.sepiaLight, 0.45),
      dikeTop: PALETTE.sepiaLight,
      dikeDeep: PALETTE.sepiaDark,
      dikeInk: PALETTE.espresso,
      farShore: PALETTE.sepiaLight,
      mistColor: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.12),
      leafColorA: PALETTE.sepiaDark,
      leafColorB: PALETTE.sepiaLight,
      waterGlint: PALETTE.paper,
      waterDarkness: 0.25,
    };
  }
  if (s === 'dusk' || s === 'rain') {
    return {
      key: 'dusk',
      skyTop: mixHex(PALETTE.sepiaDark, PALETTE.paleBlue, 0.42),
      skyMid: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.44),
      skyHorizon: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.26),
      waterTop: mixHex(PALETTE.sepiaDark, PALETTE.paper, 0.34),
      waterMid: mixHex(PALETTE.sepiaDark, PALETTE.espresso, 0.32),
      waterDeep: PALETTE.espresso,
      dikeTop: PALETTE.sepiaDark,
      dikeDeep: PALETTE.espresso,
      dikeInk: PALETTE.ink,
      farShore: PALETTE.sepiaDark,
      mistColor: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.24),
      leafColorA: PALETTE.espresso,
      leafColorB: PALETTE.sepiaDark,
      waterGlint: mixHex(PALETTE.paper, PALETTE.paleBlue, 0.3),
      waterDarkness: 0.55,
    };
  }
  if (s === 'winter') {
    return {
      key: 'winter',
      skyTop: PALETTE.paleBlue,
      skyMid: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.56),
      skyHorizon: PALETTE.paper,
      // Soft misty frost near far horizon (eliminates harsh black left-edge strip),
      // deepening smoothly into stark inky black water across the bay!
      waterTop: mixHex(PALETTE.paleBlue, PALETTE.espresso, 0.32),
      waterMid: mixHex(PALETTE.espresso, PALETTE.ink, 0.78),
      waterDeep: PALETTE.ink,
      dikeTop: PALETTE.espresso,
      dikeDeep: PALETTE.ink,
      dikeInk: PALETTE.ink,
      farShore: mixHex(PALETTE.sepiaDark, PALETTE.paleBlue, 0.58),
      mistColor: PALETTE.paper,
      leafColorA: PALETTE.ink,
      leafColorB: PALETTE.espresso,
      waterGlint: PALETTE.paleBlue,
      waterDarkness: 0.92,
    };
  }
  if (s === 'thaw' || s === 'spring') {
    return {
      key: 'thaw',
      skyTop: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.22),
      skyMid: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.65),
      skyHorizon: PALETTE.paper,
      waterTop: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.45),
      waterMid: mixHex(PALETTE.sepiaLight, PALETTE.paleBlue, 0.52),
      waterDeep: mixHex(PALETTE.sepiaDark, PALETTE.espresso, 0.22),
      dikeTop: PALETTE.sepiaDark,
      dikeDeep: PALETTE.espresso,
      dikeInk: PALETTE.ink,
      farShore: mixHex(PALETTE.sepiaLight, PALETTE.paleBlue, 0.4),
      mistColor: PALETTE.paper,
      leafColorA: PALETTE.sepiaDark,
      leafColorB: PALETTE.sepiaLight,
      waterGlint: PALETTE.paper,
      waterDarkness: 0.35,
    };
  }
  if (s === 'tidal' || s === 'reunion') {
    return {
      key: 'tidal',
      skyTop: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.42),
      skyMid: mixHex(PALETTE.paper, PALETTE.paleBlue, 0.14),
      skyHorizon: PALETTE.paper,
      waterTop: PALETTE.paper,
      waterMid: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.17),
      waterDeep: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.55),
      dikeTop: PALETTE.sepiaLight,
      dikeDeep: PALETTE.sepiaDark,
      dikeInk: PALETTE.espresso,
      farShore: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.65),
      mistColor: PALETTE.paper,
      leafColorA: PALETTE.sepiaDark,
      leafColorB: PALETTE.sepiaLight,
      waterGlint: PALETTE.paper,
      waterDarkness: 0.12,
    };
  }
  // Default: 'mist' / 'summer' / 'coda'
  return {
    key: 'mist',
    skyTop: mixHex(PALETTE.paleBlue, PALETTE.paper, 0.18),
    skyMid: mixHex(PALETTE.paper, PALETTE.paleBlue, 0.24),
    skyHorizon: PALETTE.paper,
    waterTop: mixHex(PALETTE.paper, PALETTE.paleBlue, 0.32),
    waterMid: mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.22),
    waterDeep: mixHex(PALETTE.sepiaLight, PALETTE.sepiaDark, 0.26),
    dikeTop: PALETTE.sepiaLight,
    dikeDeep: PALETTE.sepiaDark,
    dikeInk: PALETTE.espresso,
    farShore: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.38),
    mistColor: PALETTE.paper,
    leafColorA: PALETTE.espresso,
    leafColorB: PALETTE.sepiaDark,
    waterGlint: PALETTE.paper,
    waterDarkness: 0.22,
  };
}

// ---------------------------------------------------------------------------
// Sky, Distant Horizon, Seamless Glassy Mirror Bay & Receded Tidal Flat
// ---------------------------------------------------------------------------
export function drawSkyAndBay(ctx, t, {
  season = 'mist',
  horizonY = HORIZON_Y,
  waterY = WATER_Y,
  mistAmount = 0.35,
  tideRecede = 0,
  seed = 1,
} = {}) {
  const st = getSeasonStyle(season);
  const tr = clamp(tideRecede);
  const rnd = mulberry32((seed | 0) * 2971 + 7);

  // 1. Vast unbroken hand-tinted archival sky (75–85% negative space ethos)
  skyWash(ctx, DESIGN_W, DESIGN_H, horizonY, {
    topColor: st.skyTop,
    midColor: st.skyMid,
    horizonColor: st.skyHorizon,
    t,
    seed: seed + 3,
  });

  // 2. Whisper-faint distant coastal headland dissolving into horizon mist (overscanned X)
  const shoreAlpha = (1 - tr * 0.78) * clamp(0.24 - mistAmount * 0.18, 0.03, 0.26);
  if (shoreAlpha > 0.015) {
    const ridgePts = [[-450, horizonY + 6]];
    for (let x = -450; x <= DESIGN_W + 650; x += 95) {
      const h = (
        Math.max(0, Math.sin(x * 0.0021 + 0.9)) * 9 +
        Math.max(0, fbm1D(x * 0.0032, seed + 19)) * 8
      ) * (x > 950 ? 1 : 0.38);
      ridgePts.push([x, horizonY - h]);
    }
    ridgePts.push([DESIGN_W + 650, horizonY + 6]);
    washPoly(ctx, ridgePts, {
      color: st.farShore,
      alpha: shoreAlpha,
      seed: seed + 11,
      feather: true,
      grainAlpha: 0.06,
      t,
      boil: 0.25,
      edgeBloom: 0,
    });
  }

  // 3. Seamless glassy mirror bay / receded tidal flat plane (horizonY -> DESIGN_H, overscanned X)
  ctx.save();
  const wTop = tr > 0.01 ? mixHex(st.waterTop, PALETTE.paper, tr * 0.74) : st.waterTop;
  const wMid = tr > 0.01 ? mixHex(st.waterMid, mixHex(PALETTE.paper, PALETTE.sepiaLight, 0.2), tr * 0.76) : st.waterMid;
  const wDeep = tr > 0.01 ? mixHex(st.waterDeep, mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.44), tr * 0.72) : st.waterDeep;

  const waterGrad = ctx.createLinearGradient(0, horizonY, 0, DESIGN_H);
  if (st.key === 'winter') {
    // Pale misty horizon behind left embankment -> dramatic stark inky water across the foreground bay
    waterGrad.addColorStop(0, mixHex(PALETTE.paper, PALETTE.paleBlue, 0.55));
    waterGrad.addColorStop(0.08, wTop);
    waterGrad.addColorStop(0.24, wMid);
    waterGrad.addColorStop(0.62, wDeep);
    waterGrad.addColorStop(1, PALETTE.ink);
  } else {
    waterGrad.addColorStop(0, wTop);
    waterGrad.addColorStop(0.24, mixHex(wTop, wMid, 0.52));
    waterGrad.addColorStop(0.58, wMid);
    waterGrad.addColorStop(1, wDeep);
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-450, horizonY, DESIGN_W + 1100, DESIGN_H - horizonY + 180);

  // Broad feathered radial watercolor sheen pools across the bay (zero banding, wide overscan!)
  const pools = [
    { x: DESIGN_W * 0.66, y: horizonY + 76, rx: 920, ry: 175, col: st.waterGlint, a: st.key === 'winter' ? 0.1 : (0.3 + tr * 0.14) },
    { x: DESIGN_W * 0.34, y: horizonY + 180, rx: 820, ry: 145, col: st.waterGlint, a: st.key === 'winter' ? 0.07 : 0.2 },
    { x: DESIGN_W * 0.94, y: horizonY + 235, rx: 780, ry: 155, col: wDeep, a: st.key === 'winter' ? 0.24 : 0.13 },
    { x: DESIGN_W * 0.52, y: DESIGN_H - 45, rx: 1080, ry: 165, col: wDeep, a: st.key === 'winter' ? 0.28 : 0.16 },
  ];
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i];
    const driftX = Math.sin(t * 0.18 + i * 1.4 + seed) * 18;
    ctx.save();
    ctx.translate(p.x + driftX, p.y);
    ctx.scale(p.rx, p.ry);
    const pg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
    pg.addColorStop(0, rgba(p.col, p.a));
    pg.addColorStop(0.55, rgba(p.col, p.a * 0.42));
    pg.addColorStop(1, rgba(p.col, 0));
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Single seamless watercolor granulation pass across the water plane (zero stripes, overscanned X)
  washPoly(
    ctx,
    [[-450, horizonY + 4], [DESIGN_W + 650, horizonY + 4], [DESIGN_W + 650, DESIGN_H + 140], [-450, DESIGN_H + 140]],
    {
      color: wDeep,
      alpha: st.key === 'winter' ? 0.14 : 0.06,
      seed: seed + 47,
      feather: false,
      grainAlpha: st.key === 'winter' ? 0.18 : 0.12,
      t,
      boil: 0,
      edgeBloom: 0,
    }
  );

  // Subtle glassy water micro-glints (calm horizontal ink/paper whisper strokes, overscanned X)
  const glintCount = st.key === 'winter' ? 20 : 24;
  for (let i = 0; i < glintCount; i++) {
    const u = rnd();
    const gy = lerp(horizonY + 26, DESIGN_H - 34, Math.pow(u, 1.25));
    const gx = -380 + rnd() * (DESIGN_W + 960) + Math.sin(t * 0.42 + i * 1.9) * 12;
    const len = lerp(38, 165, u) * (0.65 + rnd() * 0.65);
    const isDark = st.key !== 'winter' && i % 3 === 0;
    const col = isDark ? st.dikeDeep : st.waterGlint;
    const ga = (isDark ? 0.07 : (st.key === 'winter' ? 0.12 : 0.19)) * (1 - tr * 0.35);
    inkLine(ctx, gx - len * 0.5, gy, gx + len * 0.5, gy, {
      t,
      seed: seed + 120 + i * 13,
      width: lerp(0.75, 1.4, u),
      color: col,
      alpha: ga,
      boil: 0.4,
      taper: true,
      doublePass: false,
      bow: 0.002,
    });
  }

  // 4. Receded wet glassy tidal flat details (when tideRecede > 0.08, peaking in Act III s07)
  if (tr > 0.08) {
    for (let i = 0; i < 8; i++) {
      const u = i / 7;
      const sy = lerp(horizonY + 40, DESIGN_H - 55, Math.pow(u, 1.15));
      const sx = lerp(-260, DESIGN_W + 460, rnd());
      const rx = 310 + rnd() * 440;
      const ry = 18 + u * 34;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(rx, ry);
      const pg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      const isPool = i % 2 === 0;
      const col = isPool ? PALETTE.paper : PALETTE.sepiaLight;
      const a = tr * (isPool ? 0.34 : 0.14);
      pg.addColorStop(0, rgba(col, a));
      pg.addColorStop(0.6, rgba(col, a * 0.38));
      pg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const rCount = Math.round(16 * tr);
    for (let i = 0; i < rCount; i++) {
      const u = (i + 0.5) / Math.max(1, rCount);
      const ry = lerp(waterY + 14, DESIGN_H - 30, Math.pow(u, 1.15));
      const rx0 = -280 + rnd() * (DESIGN_W + 640);
      const span = 120 + rnd() * 250;
      inkCurve(
        ctx,
        [rx0, ry],
        [rx0 + span * 0.35, ry - 3.5 + rnd() * 7],
        [rx0 + span * 0.7, ry + 3 - rnd() * 6],
        [rx0 + span, ry + (rnd() - 0.5) * 3.5],
        {
          t,
          seed: seed + 300 + i * 11,
          width: lerp(0.75, 1.45, u),
          color: i % 3 === 0 ? PALETTE.sepiaDark : PALETTE.sepiaLight,
          alpha: tr * (0.13 + u * 0.13),
          boil: 0.4,
          taper: true,
          doublePass: false,
          steps: 10,
        }
      );
    }

    if (tr > 0.15 && tr < 0.88) {
      const edgeY = lerp(waterY + 2, horizonY + 16, tr);
      inkLine(ctx, -450, edgeY, DESIGN_W + 650, edgeY - 3, {
        t,
        seed: seed + 409,
        width: 1.25,
        color: PALETTE.paper,
        alpha: 0.34,
        boil: 0.5,
        taper: false,
        doublePass: false,
      });
    }
  }

  // 5. Spring Thaw ('thaw'): subtle translucent un-outlined ice-film shimmer wisps (ZERO oval pancakes!)
  if (st.key === 'thaw') {
    // Soft feathered frost-melt sheen drifts on the water surface
    const films = [
      { x: 1390, y: waterY + 22, rx: 165, ry: 9, a: 0.24 },
      { x: 1630, y: waterY + 34, rx: 195, ry: 10, a: 0.2 },
      { x: 1120, y: waterY + 76, rx: 185, ry: 11, a: 0.22 },
      { x: 640, y: waterY + 98, rx: 220, ry: 12, a: 0.18 },
      { x: 1475, y: waterY + 92, rx: 210, ry: 10, a: 0.19 },
      { x: 310, y: waterY + 115, rx: 175, ry: 11, a: 0.16 },
    ];
    for (let i = 0; i < films.length; i++) {
      const f = films[i];
      const fx = f.x + Math.sin(t * 0.22 + i * 1.4) * 14 + tr * 70;
      const fy = f.y + Math.cos(t * 0.26 + i) * 1.8;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(f.rx, f.ry);
      const fg = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
      fg.addColorStop(0, rgba(PALETTE.paper, f.a));
      fg.addColorStop(0.58, rgba(PALETTE.paleBlue, f.a * 0.48));
      fg.addColorStop(1, rgba(PALETTE.paper, 0));
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Delicate un-outlined pale water-film brush whisper across the melting sheen
      inkLine(ctx, fx - f.rx * 0.55, fy, fx + f.rx * 0.52, fy - 0.8, {
        t,
        seed: seed + 515 + i * 7,
        width: 1.5,
        color: PALETTE.paper,
        alpha: f.a * 1.25,
        boil: 0.45,
        taper: true,
        doublePass: false,
      });
    }
  }

  // 6. Delicate hand-drawn horizon whisper line (softened in winter & mist, overscanned X)
  const horAlpha = clamp(
    (st.key === 'winter' ? 0.14 : 0.22) * (1 - mistAmount * 0.58) * (1 - tr * 0.78),
    0.03,
    0.24
  );
  inkLine(ctx, -450, horizonY, DESIGN_W + 650, horizonY, {
    t,
    seed: seed + 88,
    width: 1.05,
    color: st.farShore,
    alpha: horAlpha,
    boil: 0.35,
    taper: false,
    doublePass: false,
    bow: 0.0005,
  });

  ctx.restore();

  // 7. Multi-plane drifting mist banks hugging the distant bay & horizon
  if (mistAmount > 0.01) {
    mistBand(ctx, t, {
      y: horizonY - 12,
      height: 115 + mistAmount * 65,
      alpha: clamp(mistAmount * 0.54, 0, 0.54),
      color: st.mistColor,
      vx: -11,
      seed: seed + 201,
    });
    mistBand(ctx, t, {
      y: horizonY + 34,
      height: 92 + mistAmount * 50,
      alpha: clamp(mistAmount * 0.36, 0, 0.4),
      color: PALETTE.paper,
      vx: -18,
      seed: seed + 219,
    });
  }
}

// ---------------------------------------------------------------------------
// Slender Horizontal Coastal Embankment Spit (vast mirror water below!)
// ---------------------------------------------------------------------------
export function drawEmbankment(ctx, t, {
  season = 'mist',
  snowCover = 0,
  thawMelt = 0,
  footprints = [],
  seed = 1,
} = {}) {
  const st = getSeasonStyle(season);
  const snow = clamp(snowCover);
  const melt = clamp(thawMelt);
  const rnd = mulberry32((seed | 0) * 4421 + 5);

  // Build slender horizontal coastal spit: upper crest dikeY(x) and lower waterline shoreBottomY(x) (overscanned left X)
  const ridge = [];
  const bottomShore = [];
  for (let x = -450; x <= SPIT_TIP_X; x += 28) {
    ridge.push([x, dikeY(x, 'normal')]);
  }
  if (ridge[ridge.length - 1][0] < SPIT_TIP_X) {
    ridge.push([SPIT_TIP_X, dikeY(SPIT_TIP_X, 'normal')]);
  }
  for (let x = SPIT_TIP_X; x >= -450; x -= 28) {
    bottomShore.push([x, shoreBottomY(x)]);
  }
  if (bottomShore[bottomShore.length - 1][0] > -450) {
    bottomShore.push([-450, shoreBottomY(-450)]);
  }
  const poly = [...ridge, ...bottomShore];

  // 1. Soft water-contact reflection & bank shadow bleeding gently into the mirror bay below
  for (let x = -420; x <= SPIT_TIP_X; x += 95) {
    const sy = shoreBottomY(x);
    smudgeShadow(ctx, x, sy + 7, 74, 12, {
      color: st.dikeInk,
      alpha: st.key === 'winter' ? 0.16 : 0.18,
      angle: -0.02,
      seed: seed + 10 + Math.round(x * 0.1),
      t,
    });
  }

  // 2. Primary earthy sepia/espresso watercolor embankment body
  washPoly(ctx, poly, {
    color: st.dikeDeep,
    alpha: 0.94,
    seed: seed + 1,
    feather: true,
    grainAlpha: 0.24,
    t,
    boil: 0.5,
    edgeBloom: 0.08,
    gradDir: [0, 654, 0, 790, st.dikeInk],
  });

  // 3. Layered interior charcoal/sepia wash contours (clipped inside the slender spit!)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
  ctx.closePath();
  ctx.clip();

  // Upper sunlit archival crest wash
  const crestWash = [];
  for (let x = -450; x <= SPIT_TIP_X; x += 36) {
    crestWash.push([x, dikeY(x, 'normal') - 3]);
  }
  for (let x = SPIT_TIP_X; x >= -450; x -= 44) {
    const h = (shoreBottomY(x) - dikeY(x, 'normal')) * 0.44;
    crestWash.push([x, dikeY(x, 'normal') + h + fbm1D(x * 0.011, seed + 22) * 8]);
  }
  washPoly(ctx, crestWash, {
    color: st.dikeTop,
    alpha: 0.45,
    seed: seed + 14,
    feather: true,
    grainAlpha: 0.18,
    t,
    boil: 0.4,
    edgeBloom: 0,
  });

  // Soft mid-slope charcoal contour smudges so the bank feels gently sculpted, never flat
  for (let i = 0; i < 8; i++) {
    const cx = 40 + i * 155 + (rnd() - 0.5) * 45;
    const topY = dikeY(cx, 'normal');
    const botY = shoreBottomY(cx);
    const cy = lerp(topY, botY, 0.52 + (rnd() - 0.5) * 0.25);
    smudgeShadow(ctx, cx, cy, 85 + rnd() * 65, Math.max(8, (botY - topY) * 0.34), {
      color: i % 2 === 0 ? st.dikeInk : st.dikeTop,
      alpha: 0.22,
      angle: -0.04,
      seed: seed + 45 + i * 7,
      t,
    });
  }

  // Fine dry-brush coastal earth contour lines along the slope
  for (let i = 0; i < 14; i++) {
    const sx = 20 + rnd() * 1140;
    const topY = dikeY(sx, 'normal');
    const botY = shoreBottomY(sx);
    if (botY - topY < 16) continue;
    const sy = lerp(topY + 8, botY - 8, rnd());
    const len = 34 + rnd() * 78;
    const slope = (dikeY(sx + 40, 'normal') - topY) / 40;
    inkLine(ctx, sx, sy, sx + len, sy + len * slope * 0.65 + (rnd() - 0.5) * 3, {
      t,
      seed: seed + 70 + i * 11,
      width: 0.9 + rnd() * 0.85,
      color: st.dikeInk,
      alpha: 0.18 + rnd() * 0.1,
      boil: 0.45,
      taper: true,
      doublePass: false,
    });
  }

  // 4. Winter snow blanket (`snowCover > 0`) & Spring Thaw ragged melt (`thawMelt > 0`)
  if (snow > 0.02) {
    const effSnow = clamp(snow * (1 - melt * 0.86));
    if (effSnow > 0.18) {
      // Full winter snow covers almost the entire spit, leaving ONLY a delicate 3–5 px broken dark earth waterline!
      const snowPoly = [];
      for (let x = -450; x <= SPIT_TIP_X - 4; x += 28) {
        snowPoly.push([x, dikeY(x, 'normal') - 1.5]);
      }
      for (let x = SPIT_TIP_X - 4; x >= -450; x -= 28) {
        const rim = 3.2 + (0.5 + 0.5 * fbm1D(x * 0.025, seed + 61)) * 2.2;
        snowPoly.push([x, shoreBottomY(x) - rim]);
      }
      washPoly(ctx, snowPoly, {
        color: PALETTE.paper,
        alpha: clamp(0.96 * Math.min(1, effSnow * 1.4)),
        seed: seed + 62,
        feather: true,
        grainAlpha: 0.08,
        t,
        boil: 0.45,
        edgeBloom: 0.03,
      });

      // Soft pale-blue winter drift shadow folds across the snow spit
      for (let i = 0; i < 6; i++) {
        const dx = 60 + i * 205 + (rnd() - 0.5) * 40;
        const dy = lerp(dikeY(dx, 'normal'), shoreBottomY(dx), 0.55);
        smudgeShadow(ctx, dx, dy, 120 + rnd() * 80, 11 + rnd() * 10, {
          color: PALETTE.paleBlue,
          alpha: 0.34 * effSnow,
          angle: -0.04,
          seed: seed + 80 + i,
          t,
        });
      }
    }

    // Spring Thaw (`melt > 0.08`): ragged, low-contrast feathered snow-melt washes blending organically into damp earth!
    // ZERO bright oval stickers!
    if (melt > 0.08) {
      const meltDrifts = [
        { x: 120, rx: 145, ry: 16, f: 0.34, a: 0.42 },
        { x: 375, rx: 165, ry: 18, f: 0.48, a: 0.36 },
        { x: 640, rx: 150, ry: 15, f: 0.38, a: 0.4 },
        { x: 895, rx: 135, ry: 14, f: 0.44, a: 0.38 },
        { x: 1065, rx: 95, ry: 12, f: 0.32, a: 0.34 },
        { x: 245, rx: 110, ry: 12, f: 0.68, a: 0.3 },
        { x: 780, rx: 125, ry: 13, f: 0.66, a: 0.32 },
      ];
      for (let i = 0; i < meltDrifts.length; i++) {
        const md = meltDrifts[i];
        const topY = dikeY(md.x, 'normal');
        const botY = shoreBottomY(md.x);
        const cy = lerp(topY, botY, md.f);
        // Layered irregular feathered radial mist-snow patches (zero crisp boundary!)
        for (let k = 0; k < 3; k++) {
          const ox = (k - 1) * md.rx * 0.38 + fbm1D(i * 4.3 + k, seed + 140) * 18;
          const oy = fbm1D(i * 2.1 + k * 3.7, seed + 150) * 6;
          smudgeShadow(ctx, md.x + ox, cy + oy, md.rx * (0.48 + k * 0.12), md.ry * (0.65 + (k % 2) * 0.35), {
            color: PALETTE.paper,
            alpha: clamp(md.a * (1 - melt * 0.22)),
            angle: -0.04 + (k - 1) * 0.03,
            seed: seed + 160 + i * 7 + k,
            t,
          });
        }
      }
    }
  }

  ctx.restore(); // end spit interior clip

  // 5. Calligraphic boiled ink crest line & delicate receding shoreline waterline
  inkPath(ctx, ridge, {
    t,
    seed: seed + 33,
    width: 2.2,
    color: st.dikeInk,
    alpha: snow > 0.5 ? 0.58 : 0.84,
    closed: false,
    boil: 0.85,
    taper: false,
    doublePass: true,
    maxStep: 36,
  });

  // Delicate broken ink/earth waterline along bottomShore (especially refined in winter!)
  const shoreOrdered = bottomShore.slice().reverse();
  inkPath(ctx, shoreOrdered, {
    t,
    seed: seed + 37,
    width: st.key === 'winter' ? 2.1 : 1.65,
    color: st.dikeInk,
    alpha: st.key === 'winter' ? 0.68 : 0.56,
    closed: false,
    boil: 0.75,
    taper: false,
    doublePass: true,
    maxStep: 32,
  });

  // Whisper-thin pale water-lapping highlight kissing the horizontal foreshore
  const lapLine = shoreOrdered.map(([fx, fy]) => [fx, fy + 3.2]);
  inkPath(ctx, lapLine, {
    t,
    seed: seed + 39,
    width: 1.2,
    color: st.waterGlint,
    alpha: st.key === 'winter' ? 0.14 : 0.32,
    closed: false,
    boil: 0.5,
    taper: true,
    doublePass: false,
    maxStep: 38,
  });

  // 6. Sparse wind-whispering coastal grass tufts along crest (minimalist restraint)
  const windSway = (st.key === 'autumn' ? 0.85 : 0.25);
  const tuftXs = [145, 290, 485, 670, 845, 965, 1045, 1185, 1222];
  for (let i = 0; i < tuftXs.length; i++) {
    const gx = tuftXs[i] + (rnd() - 0.5) * 26;
    const gy = dikeY(gx, 'normal') + 1;
    const blades = 3 + (i % 2);
    for (let b = 0; b < blades; b++) {
      const h = (11 + rnd() * 15) * (snow > 0.6 ? 0.65 : 1);
      const lean = (b - (blades - 1) * 0.5) * 4.5 + windSway * 10 + Math.sin(t * 2.1 + i * 1.3 + b) * (2.5 + windSway * 4);
      inkCurve(
        ctx,
        [gx + (b - 1) * 2.5, gy],
        [gx + lean * 0.45, gy - h * 0.6],
        [gx + lean * 0.85, gy - h * 0.9],
        [gx + lean, gy - h],
        {
          t,
          seed: seed + 220 + i * 17 + b,
          width: 1.2,
          color: st.dikeInk,
          alpha: 0.72,
          boil: 0.65,
          taper: true,
          doublePass: false,
          steps: 6,
        }
      );
    }
  }

  // 7. Weathered wooden mooring post near water's edge (quiet structural landmark)
  const postX = 1234;
  const postY = dikeY(postX, 'normal') + 2;
  smudgeShadow(ctx, postX + 4, postY + 2, 16, 4.5, {
    color: st.dikeInk,
    alpha: 0.24,
    seed: seed + 281,
    t,
  });
  inkPath(ctx, [[postX - 2, postY + 3], [postX - 1.5, postY - 26], [postX + 4.5, postY - 25], [postX + 4, postY + 3]], {
    t,
    seed: seed + 282,
    width: 1.6,
    color: PALETTE.espresso,
    alpha: 0.88,
    closed: true,
    boil: 0.6,
    taper: false,
    doublePass: true,
  });
  washPoly(ctx, [[postX - 2, postY + 3], [postX - 1.5, postY - 26], [postX + 4.5, postY - 25], [postX + 4, postY + 3]], {
    color: PALETTE.espresso,
    alpha: 0.86,
    seed: seed + 283,
    feather: false,
    grainAlpha: 0.16,
    t,
    boil: 0.4,
    edgeBloom: 0,
  });
  if (snow > 0.35 && melt < 0.4) {
    inkLine(ctx, postX - 2, postY - 26.5, postX + 5, postY - 25.5, {
      t,
      seed: seed + 284,
      width: 3.0,
      color: PALETTE.paper,
      alpha: 0.9,
      boil: 0.4,
      taper: true,
      doublePass: false,
    });
  }

  // 8. Persistent footsteps pressed into winter snow or damp embankment
  if (footprints && footprints.length > 0) {
    for (let i = 0; i < footprints.length; i++) {
      const fp = footprints[i];
      const fx = Array.isArray(fp) ? fp[0] : fp.x;
      const fy = Array.isArray(fp) ? fp[1] : (fp.y ?? dikeY(fx, 'normal') + 4);
      const fa = (Array.isArray(fp) ? 0.65 : (fp.alpha ?? 0.68));
      const fs = (Array.isArray(fp) ? 1 : (fp.scale ?? 1));
      if (fa <= 0.01) continue;
      smudgeShadow(ctx, fx, fy + 2, 7.5 * fs, 2.8 * fs, {
        color: PALETTE.espresso,
        alpha: fa * 0.72,
        angle: -0.05,
        seed: seed + 600 + i * 7,
        t,
      });
      inkDot(ctx, fx, fy + 1.5, 2.8 * fs, {
        color: PALETTE.ink,
        alpha: fa * 0.55,
        seed: seed + 700 + i * 11,
        t,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Iconic Solitary Crooked Wind-Sculpted Coastal Willow Tree
// ---------------------------------------------------------------------------
export function drawWillow(ctx, x, y, t, {
  season = 'mist',
  wind = 0.2,
  leafDensity = 1,
  snowCover = 0,
  scale = 1,
  seed = 77,
} = {}) {
  const st = getSeasonStyle(season);
  const dens = clamp(leafDensity);
  const snow = clamp(snowCover);
  const rnd = mulberry32((seed | 0) * 5113 + 3);
  const wGust = wind + Math.sin(t * 0.85 + seed) * (0.08 + wind * 0.18) + Math.sin(t * 2.05) * wind * 0.09;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 1. Anchoring thumb-rubbed charcoal ground shadow under trunk & roots
  smudgeShadow(ctx, 18, 6, 82, 16, {
    color: PALETTE.ink,
    alpha: st.key === 'winter' ? 0.26 : 0.3,
    angle: 0.04,
    seed: seed + 1,
    t,
  });

  // 2. Crooked wind-sculpted trunk spine (leaning gracefully right toward the bay)
  const trunkFlex = wGust * 5.5;
  const spine = [
    [0, 6],
    [10, -34],
    [26 + trunkFlex * 0.2, -78],
    [34 + trunkFlex * 0.45, -124],
    [28 + trunkFlex * 0.7, -166],
    [36 + trunkFlex, -206],
  ];
  const widths = [23, 17, 14, 11.5, 9.2, 6.2];

  const leftSide = [];
  const rightSide = [];
  for (let i = 0; i < spine.length; i++) {
    const p = spine[i];
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(spine.length - 1, i + 1)];
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const w = widths[i];
    leftSide.push([p[0] + nx * w, p[1] + ny * w]);
    rightSide.push([p[0] - nx * w, p[1] - ny * w]);
  }
  const trunkPoly = [
    [-30, 12],
    [-16, 4],
    ...leftSide,
    ...rightSide.slice().reverse(),
    [22, 6],
    [36, 13],
    [12, 9],
    [-10, 10],
  ];

  washPoly(ctx, trunkPoly, {
    color: PALETTE.espresso,
    alpha: 0.95,
    seed: seed + 2,
    feather: false,
    grainAlpha: 0.24,
    t,
    boil: 0.7,
    edgeBloom: 0.14,
    gradDir: [-12, -200, 32, 10, PALETTE.ink],
  });
  inkPath(ctx, leftSide, {
    t,
    seed: seed + 3,
    width: 2.6,
    color: PALETTE.ink,
    alpha: 0.92,
    boil: 0.85,
    taper: true,
    doublePass: true,
  });
  inkPath(ctx, rightSide, {
    t,
    seed: seed + 4,
    width: 2.2,
    color: PALETTE.ink,
    alpha: 0.88,
    boil: 0.85,
    taper: true,
    doublePass: true,
  });

  const roots = [
    [[-12, 3], [-28, 9], [-44, 15]],
    [[14, 4], [32, 10], [48, 17]],
    [[2, 3], [8, 11], [15, 16]],
  ];
  for (let i = 0; i < roots.length; i++) {
    inkPath(ctx, roots[i], {
      t,
      seed: seed + 10 + i,
      width: 3.4 - i * 0.6,
      color: PALETTE.ink,
      alpha: 0.85,
      boil: 0.6,
      taper: true,
      doublePass: false,
    });
  }
  for (let i = 0; i < 4; i++) {
    const idx = i + 1;
    const bx = spine[idx][0] - 4 + (i % 2) * 7;
    const by = spine[idx][1];
    inkLine(ctx, bx, by + 16, bx + 4, by - 14, {
      t,
      seed: seed + 20 + i,
      width: 1.2,
      color: PALETTE.ink,
      alpha: 0.42,
      boil: 0.5,
      taper: true,
      doublePass: false,
    });
  }

  // 3. Sweeping crooked primary boughs & recursive secondary twigs
  const crown = spine[spine.length - 1];
  const midTrunk = spine[3];
  const boughSpecs = [
    { start: [crown[0] - 1, crown[1] + 18], ang: -0.34, len: 132, thick: 9.2, droop: 36, sub: 3 },
    { start: [crown[0], crown[1] + 2], ang: -0.78, len: 122, thick: 8.2, droop: 28, sub: 3 },
    { start: [crown[0] - 3, crown[1] + 6], ang: -1.42, len: 112, thick: 7.4, droop: 24, sub: 3 },
    { start: [midTrunk[0] - 6, midTrunk[1] - 16], ang: -2.28, len: 108, thick: 7.8, droop: 30, sub: 3 },
    { start: [midTrunk[0] + 6, midTrunk[1] - 8], ang: -0.14, len: 94, thick: 6.2, droop: 34, sub: 2 },
  ];

  const frondAnchors = [];
  const snowBoughs = [];

  for (let b = 0; b < boughSpecs.length; b++) {
    const bs = boughSpecs[b];
    const windBend = wGust * (0.22 + b * 0.03);
    const sway = Math.sin(t * 1.15 + b * 1.4 + seed) * (0.025 + wGust * 0.055);
    const a1 = bs.ang + windBend * 0.55 + sway;
    const p0 = bs.start;
    const p1 = [
      p0[0] + Math.cos(a1) * bs.len * 0.45,
      p0[1] + Math.sin(a1) * bs.len * 0.45 - 8,
    ];
    const p2 = [
      p0[0] + Math.cos(a1 + 0.16) * bs.len * 0.82 + wGust * 14,
      p0[1] + Math.sin(a1 + 0.16) * bs.len * 0.82 + bs.droop * 0.45,
    ];
    const p3 = [
      p0[0] + Math.cos(a1 + 0.3) * bs.len + wGust * 24,
      p0[1] + Math.sin(a1 + 0.3) * bs.len + bs.droop,
    ];

    const pts = [p0, p1, p2, p3];
    inkPath(ctx, pts, {
      t,
      seed: seed + 40 + b * 13,
      width: bs.thick,
      color: PALETTE.espresso,
      alpha: 0.94,
      boil: 0.85,
      taper: true,
      doublePass: true,
      maxStep: 24,
    });
    snowBoughs.push(pts);

    frondAnchors.push({ p: p1, len: 68 + rnd() * 44, phase: b * 1.1 });
    frondAnchors.push({ p: p2, len: 86 + rnd() * 54, phase: b * 1.7 + 0.6 });
    frondAnchors.push({ p: p3, len: 78 + rnd() * 48, phase: b * 2.1 + 1.2 });

    for (let s = 0; s < bs.sub; s++) {
      const u = 0.36 + (s / Math.max(1, bs.sub)) * 0.54;
      const sx = lerp(p1[0], p3[0], u);
      const sy = lerp(p1[1], p3[1], u);
      const side = (s % 2 === 0 ? -1 : 1);
      const sa = a1 + side * (0.42 + rnd() * 0.32) + windBend * 0.4;
      const slen = bs.len * (0.38 + rnd() * 0.22);
      const sm = [
        sx + Math.cos(sa) * slen * 0.55,
        sy + Math.sin(sa) * slen * 0.55 - 4,
      ];
      const se = [
        sx + Math.cos(sa + 0.24) * slen + wGust * 14,
        sy + Math.sin(sa + 0.24) * slen + 14 + rnd() * 14,
      ];
      inkPath(ctx, [[sx, sy], sm, se], {
        t,
        seed: seed + 120 + b * 29 + s * 7,
        width: bs.thick * 0.46,
        color: PALETTE.ink,
        alpha: 0.88,
        boil: 0.8,
        taper: true,
        doublePass: false,
      });
      snowBoughs.push([[sx, sy], sm, se]);
      frondAnchors.push({ p: sm, len: 62 + rnd() * 48, phase: b * 1.9 + s * 1.3 });
      frondAnchors.push({ p: se, len: 76 + rnd() * 58, phase: b * 2.5 + s * 0.9 });

      const ta = sa - side * (0.35 + rnd() * 0.25);
      const tlen = slen * 0.48;
      inkLine(ctx, sm[0], sm[1], sm[0] + Math.cos(ta) * tlen + wGust * 8, sm[1] + Math.sin(ta) * tlen + 5, {
        t,
        seed: seed + 240 + b * 31 + s * 11,
        width: 1.5,
        color: PALETTE.ink,
        alpha: 0.78,
        boil: 0.75,
        taper: true,
        doublePass: false,
      });
    }
  }

  // 4. Whisper-soft distributed leaf puffs spread gently ACROSS the hanging crown (x: -18..+145)
  // Low alpha (0.08–0.11) so there is NEVER a single round grey halo behind the left branches!
  if (dens > 0.08) {
    const leafPuffs = [
      { x: -12 + wGust * 8,  y: -178, rx: 46, ry: 34, ang: -0.15, col: st.leafColorB, a: 0.08 },
      { x: 24 + wGust * 14,  y: -214, rx: 56, ry: 36, ang: 0.05,  col: st.leafColorA, a: 0.095 },
      { x: 68 + wGust * 20,  y: -222, rx: 62, ry: 38, ang: 0.14,  col: st.leafColorB, a: 0.105 },
      { x: 110 + wGust * 28, y: -196, rx: 58, ry: 44, ang: 0.28,  col: st.leafColorA, a: 0.1 },
      { x: 138 + wGust * 34, y: -154, rx: 48, ry: 46, ang: 0.36,  col: st.leafColorB, a: 0.09 },
      { x: 86 + wGust * 24,  y: -152, rx: 54, ry: 42, ang: 0.2,   col: st.leafColorB, a: 0.085 },
      { x: 122 + wGust * 30, y: -102, rx: 38, ry: 48, ang: 0.18,  col: st.leafColorA, a: 0.08 },
    ];
    for (let i = 0; i < leafPuffs.length; i++) {
      const wp = leafPuffs[i];
      const swayX = Math.sin(t * 1.15 + i * 1.3) * (3 + wGust * 9);
      smudgeShadow(ctx, wp.x + swayX, wp.y, wp.rx, wp.ry, {
        color: wp.col,
        alpha: clamp(wp.a * dens * (st.key === 'autumn' ? 0.85 : 1.0)),
        angle: wp.ang + wGust * 0.16,
        seed: seed + 320 + i * 11,
        t,
      });
    }
  }

  // 5. Graceful hanging weeping willow fronds + calligraphic leaf flicks swaying in wind harmonics
  const frondCount = Math.round(lerp(12, frondAnchors.length, clamp(dens * 0.85 + 0.22)));
  for (let i = 0; i < frondCount; i++) {
    const fa = frondAnchors[i % frondAnchors.length];
    const strands = dens > 0.5 ? 3 : (dens > 0.2 ? 2 : 1);
    for (let k = 0; k < strands; k++) {
      const ox = (k - (strands - 1) * 0.5) * 8 + (rnd() - 0.5) * 6;
      const sx = fa.p[0] + ox;
      const sy = fa.p[1] + (rnd() - 0.5) * 5;
      const flen = fa.len * (0.7 + rnd() * 0.48) * (dens < 0.15 ? 0.58 : 1.0);
      const wave1 = Math.sin(t * (1.7 + wGust * 1.8) + fa.phase + k * 1.1) * (5 + wGust * 16);
      const wave2 = Math.cos(t * (2.6 + wGust * 1.5) + fa.phase * 1.4) * (3 + wGust * 11);
      const windPush = wGust * flen * 0.82;
      const drop = flen * clamp(1 - wGust * 0.34, 0.45, 1.0);

      const p0 = [sx, sy];
      const cp1 = [sx + windPush * 0.35 + wave1 * 0.45, sy + drop * 0.36];
      const cp2 = [sx + windPush * 0.78 + wave1 * 0.85, sy + drop * 0.72];
      const p1 = [sx + windPush + wave1 + wave2, sy + drop];

      inkCurve(ctx, p0, cp1, cp2, p1, {
        t,
        seed: seed + 400 + i * 19 + k * 5,
        width: dens > 0.2 ? 1.45 : 1.1,
        color: (i + k) % 3 === 0 ? st.leafColorB : PALETTE.espresso,
        alpha: lerp(0.42, 0.74, dens),
        boil: 0.75,
        taper: true,
        doublePass: false,
        steps: 9,
      });

      if (dens > 0.12) {
        const leafN = Math.round(lerp(3, 8, dens));
        for (let l = 1; l <= leafN; l++) {
          const u = l / (leafN + 0.5);
          const mu = 1 - u;
          const lx = mu * mu * mu * p0[0] + 3 * mu * mu * u * cp1[0] + 3 * mu * u * u * cp2[0] + u * u * u * p1[0];
          const ly = mu * mu * mu * p0[1] + 3 * mu * mu * u * cp1[1] + 3 * mu * u * u * cp2[1] + u * u * u * p1[1];
          const side = (l % 2 === 0 ? 1 : -1);
          const ldir = side * 0.48 + wGust * 0.65;
          const lLen = 5.5 + (l % 3) * 2.4;
          inkLine(ctx, lx, ly, lx + Math.cos(ldir + 1.15) * lLen + wGust * 4.5, ly + Math.sin(ldir + 1.15) * lLen, {
            t,
            seed: seed + 700 + i * 37 + k * 13 + l,
            width: 2.2,
            color: (l + i) % 2 === 0 ? st.leafColorA : st.leafColorB,
            alpha: clamp(dens * 0.8),
            boil: 0.55,
            taper: true,
            doublePass: false,
          });
        }
      } else if (st.key === 'thaw') {
        const bx = lerp(p0[0], p1[0], 0.55);
        const by = lerp(p0[1], p1[1], 0.55);
        inkDot(ctx, bx, by, 1.8, {
          color: PALETTE.sepiaLight,
          alpha: 0.66,
          seed: seed + 880 + i,
          t,
        });
      }
    }
  }

  // 6. Winter snow crust perched delicately along upper edges of crooked boughs & trunk
  if (snow > 0.08) {
    inkPath(ctx, leftSide.slice(1), {
      t,
      seed: seed + 920,
      width: 4.5 * snow,
      color: PALETTE.paper,
      alpha: clamp(0.88 * snow),
      boil: 0.55,
      taper: true,
      doublePass: false,
    });
    for (let i = 0; i < snowBoughs.length; i++) {
      const shifted = snowBoughs[i].map(p => [p[0], p[1] - 2.2]);
      inkPath(ctx, shifted, {
        t,
        seed: seed + 930 + i * 7,
        width: (i < 5 ? 3.8 : 2.1) * snow,
        color: PALETTE.paper,
        alpha: clamp(0.86 * snow),
        boil: 0.5,
        taper: true,
        doublePass: false,
      });
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Act III Swaying Tidal Reeds (grounded, clustered coastal sedge tuft softly dissolving into mist)
// ---------------------------------------------------------------------------
export function drawTidalReeds(ctx, t, {
  x0 = 60,
  x1 = 380,
  y = 746,
  wind = 0.2,
  count = 24,
  seed = 91,
} = {}) {
  const rnd = mulberry32((seed | 0) * 6311 + 19);
  const span = Math.max(40, Math.abs(x1 - x0));
  const clusterCount = Math.max(2, Math.min(4, Math.round(span / 110)));
  const clusters = [];
  for (let c = 0; c < clusterCount; c++) {
    const u = (c + 0.25 + rnd() * 0.45) / clusterCount;
    clusters.push({
      cx: lerp(x0, x1, u),
      cy: y + (rnd() - 0.5) * 18,
      spread: Math.min(42, 16 + rnd() * 28),
      depth: 0.65 + rnd() * 0.4,
    });
  }

  // Soft wet-silt grounding shadows under each sedge tuft
  for (let c = 0; c < clusters.length; c++) {
    const cl = clusters[c];
    smudgeShadow(ctx, cl.cx, cl.cy + 2, cl.spread * 1.1, 6.5 * cl.depth, {
      color: PALETTE.sepiaDark,
      alpha: 0.2,
      seed: seed + 20 + c,
      t,
    });
  }

  for (let i = 0; i < count; i++) {
    const cl = clusters[i % clusters.length];
    const rx = cl.cx + (rnd() - 0.5) * cl.spread * 1.6;
    const ry = cl.cy + (rnd() - 0.5) * 8;
    const h = (18 + Math.pow(rnd(), 1.25) * 48) * cl.depth;
    const phase = rnd() * Math.PI * 2;
    const sway = Math.sin(t * (1.35 + wind * 1.4) + phase) * (4 + wind * 13) + wind * h * 0.36;
    const fanLean = ((rx - cl.cx) / Math.max(10, cl.spread)) * (18 + rnd() * 14) + (rnd() - 0.35) * 14;
    const tipDroop = Math.abs(fanLean + sway) * 0.26 + h * 0.1;

    const p0 = [rx, ry];
    const cp1 = [rx + (fanLean + sway) * 0.3, ry - h * 0.48];
    const cp2 = [rx + (fanLean + sway) * 0.74, ry - h * 0.92];
    const p1 = [rx + fanLean + sway, ry - h + tipDroop];

    // Faint glassy wet-silt reflection tick
    inkCurve(
      ctx,
      [rx, ry + 1],
      [rx + (fanLean + sway) * 0.22, ry + h * 0.15],
      [rx + (fanLean + sway) * 0.45, ry + h * 0.27],
      [rx + (fanLean + sway) * 0.56, ry + h * 0.33],
      {
        t,
        seed: seed + 50 + i * 7,
        width: 0.85 * cl.depth,
        color: PALETTE.sepiaDark,
        alpha: 0.13,
        boil: 0.35,
        taper: true,
        doublePass: false,
        steps: 6,
      }
    );

    // Graceful arching tapered ink sedge blade
    inkCurve(ctx, p0, cp1, cp2, p1, {
      t,
      seed: seed + 150 + i * 13,
      width: (1.15 + rnd() * 0.8) * cl.depth,
      color: i % 3 === 0 ? PALETTE.sepiaDark : PALETTE.espresso,
      alpha: 0.52 + cl.depth * 0.24,
      boil: 0.6,
      taper: true,
      doublePass: false,
      steps: 9,
    });

    if (i % 5 === 0 && h > 28) {
      inkLine(ctx, p1[0] - 2, p1[1] + 2, p1[0] + Math.sign(fanLean + sway || 1) * 5, p1[1] - 2, {
        t,
        seed: seed + 300 + i,
        width: 2.5 * cl.depth,
        color: PALETTE.sepiaLight,
        alpha: 0.5,
        boil: 0.5,
        taper: true,
        doublePass: false,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Sweeping Autumn Sepia Leaves (pure deterministic wrap)
// ---------------------------------------------------------------------------
export function drawAutumnLeaves(ctx, t, {
  count = 20,
  vx = 160,
  vy = 30,
  wind = 0.5,
  alpha = 0.7,
  seed = 37,
} = {}) {
  if (count <= 0 || alpha <= 0.005) return;
  const rnd = mulberry32((seed | 0) * 7211 + 13);
  const spanX = DESIGN_W + 260;
  const spanY = DESIGN_H - 120;

  ctx.save();
  for (let i = 0; i < count; i++) {
    const startX = rnd() * spanX;
    const startY = rnd() * spanY;
    const speedScale = 0.65 + rnd() * 0.75;
    const freq = 1.4 + rnd() * 1.9;
    const phase = rnd() * Math.PI * 2;
    const size = 4.5 + rnd() * 5.0;

    const rawX = startX + t * vx * speedScale * (0.7 + wind * 0.6) + Math.sin(t * freq + phase) * 24;
    const rawY = startY + t * vy * speedScale + Math.cos(t * freq * 0.85 + phase) * (22 + wind * 18);
    const lx = (((rawX % spanX) + spanX) % spanX) - 130;
    const ly = (((rawY % spanY) + spanY) % spanY) + 40;

    const rot = Math.atan2(vy, vx) + Math.sin(t * (2.8 + rnd() * 2) + phase) * 0.9;
    const flip = Math.max(0.28, Math.abs(Math.cos(t * (3.1 + rnd() * 2.2) + phase)));
    const col = i % 3 === 0 ? PALETTE.espresso : (i % 3 === 1 ? PALETTE.sepiaDark : PALETTE.sepiaLight);

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.scale(1, flip);
    ctx.fillStyle = col;
    ctx.globalAlpha = clamp(alpha * (0.65 + rnd() * 0.35));
    ctx.beginPath();
    ctx.moveTo(-size, 0);
    ctx.quadraticCurveTo(0, -size * 0.42, size, 0);
    ctx.quadraticCurveTo(0, size * 0.38, -size, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Fine Atmospheric Multi-Depth Diagonal Ink Rain + Soft Bay Impact Rings
// ---------------------------------------------------------------------------
export function drawInkRain(ctx, t, {
  count = 95,
  angle = -0.22,
  intensity = 1,
  waterY = WATER_Y,
  seed = 44,
} = {}) {
  const k = clamp(intensity);
  if (k <= 0.01 || count <= 0) return;
  const rnd = mulberry32((seed | 0) * 4993 + 23);
  // Dense, gossamer multi-depth rain curtain (~180+ fine soft diagonal ink strokes at count=95)
  const totalDrops = Math.max(150, Math.round(count * 1.95)) * k;
  const dx = Math.sin(angle);
  const dy = Math.cos(angle);

  ctx.save();
  ctx.lineCap = 'round';
  // 1. Three atmospheric depth planes of fine, soft diagonal ink rain (never harsh needles!)
  for (let i = 0; i < totalDrops; i++) {
    const plane = i % 3; // 0: far veil, 1: mid fine, 2: near crisp-soft
    const speed = (plane === 2 ? 960 : (plane === 1 ? 740 : 560)) * (0.85 + rnd() * 0.3);
    const len = (plane === 2 ? 64 : (plane === 1 ? 46 : 32)) * (0.78 + rnd() * 0.44);
    const period = (DESIGN_H + 220) / (speed * dy);
    const phase = rnd() * period;
    const u = ((t + phase) % period) / period;

    const baseX = rnd() * (DESIGN_W + 520) - 180;
    const py = -110 + u * (DESIGN_H + 220);
    const px = baseX + (py * dx / dy);

    ctx.strokeStyle = plane === 2 ? PALETTE.espresso : (plane === 1 ? PALETTE.sepiaDark : PALETTE.sepiaLight);
    ctx.lineWidth = plane === 2 ? 0.92 : (plane === 1 ? 0.72 : 0.55);
    ctx.globalAlpha = (plane === 2 ? 0.21 : (plane === 1 ? 0.15 : 0.11)) * k;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + dx * len, py + dy * len);
    ctx.stroke();
  }

  // 2. Soft bay water impact rings strictly on open water (below shoreBottomY or right of SPIT_TIP_X)
  const ringPool = Math.round(24 * k);
  for (let i = 0; i < ringPool; i++) {
    const cycle = 1.25 + rnd() * 0.95;
    const offset = rnd() * cycle;
    const age = ((t + offset) % cycle) / cycle;
    const gen = Math.floor((t + offset) / cycle);
    const rRnd = mulberry32((seed | 0) * 1997 + i * 131 + gen * 977);

    const rxPos = lerp(60, DESIGN_W - 40, rRnd());
    const minWaterY = rxPos < SPIT_TIP_X ? shoreBottomY(rxPos) + 18 : waterY + 12;
    const depth = rRnd();
    const ry = lerp(minWaterY, DESIGN_H - 28, Math.pow(depth, 1.15));

    const maxR = lerp(18, 48, depth);
    const ease = 1 - Math.pow(1 - age, 2.2);
    const radX = 3 + ease * maxR;
    const radY = radX * 0.165;
    const fade = Math.pow(1 - age, 1.6) * smooth(clamp(age / 0.1)) * k;

    if (fade > 0.012) {
      // Single soft translucent archival water shimmer ring (no bright double ovals!)
      ctx.strokeStyle = i % 2 === 0 ? PALETTE.paper : PALETTE.espresso;
      ctx.lineWidth = lerp(1.3, 0.65, age);
      ctx.globalAlpha = fade * (i % 2 === 0 ? 0.26 : 0.22);
      ctx.beginPath();
      ctx.ellipse(rxPos, ry, radX, radY, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (age < 0.13) {
        const tickH = (1 - age / 0.13) * 5.2 * (0.6 + depth * 0.5);
        ctx.strokeStyle = PALETTE.paper;
        ctx.lineWidth = 0.85;
        ctx.globalAlpha = (1 - age / 0.13) * 0.28 * k;
        ctx.beginPath();
        ctx.moveTo(rxPos, ry);
        ctx.lineTo(rxPos - 1.2, ry - tickH);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Multi-Plane Drifting Winter Snow (3 atmospheric depth planes)
// ---------------------------------------------------------------------------
export function drawWinterSnow(ctx, t, {
  density = 1,
  wind = -24,
  alpha = 0.8,
  seed = 53,
} = {}) {
  const d = clamp(density, 0, 2);
  if (d <= 0.01 || alpha <= 0.005) return;
  const rnd = mulberry32((seed | 0) * 8429 + 31);

  const planes = [
    { n: Math.round(70 * d), vy: 34, vxScale: 0.6, rMin: 1.2, rMax: 2.3, a: 0.56 },
    { n: Math.round(52 * d), vy: 58, vxScale: 1.0, rMin: 2.2, rMax: 3.7, a: 0.82 },
    { n: Math.round(24 * d), vy: 92, vxScale: 1.45, rMin: 3.5, rMax: 5.5, a: 0.88 },
  ];

  const spanX = DESIGN_W + 240;
  const spanY = DESIGN_H + 160;

  ctx.save();
  for (let p = 0; p < planes.length; p++) {
    const pl = planes[p];
    for (let i = 0; i < pl.n; i++) {
      const sx = rnd() * spanX;
      const sy = rnd() * spanY;
      const r = lerp(pl.rMin, pl.rMax, rnd());
      const freq = 0.8 + rnd() * 1.3;
      const phase = rnd() * Math.PI * 2;
      const sway = Math.sin(t * freq + phase) * (14 + p * 8);

      const x = ((((sx + t * wind * pl.vxScale + sway) % spanX) + spanX) % spanX) - 120;
      const y = ((((sy + t * pl.vy * (0.8 + rnd() * 0.4)) % spanY) + spanY) % spanY) - 80;
      const fa = clamp(alpha * pl.a * (0.72 + rnd() * 0.28));

      if (p === 2) {
        const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
        g.addColorStop(0, rgba(PALETTE.paper, fa));
        g.addColorStop(0.65, rgba(PALETTE.paper, fa * 0.55));
        g.addColorStop(1, rgba(PALETTE.paper, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = PALETTE.paper;
        ctx.globalAlpha = fa;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.86, phase * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Distant Migrating Ink Birds Crossing Vast Negative Sky
// ---------------------------------------------------------------------------
export function drawMigratingBirds(ctx, t, {
  t0 = 42,
  t1 = 56,
  y0 = 200,
  y1 = 150,
  count = 7,
  alpha = 0.55,
  seed = 131,
} = {}) {
  const dur = Math.max(0.01, t1 - t0);
  const u = (t - t0) / dur;
  if (u < -0.05 || u > 1.05 || alpha <= 0.005) return;

  const rnd = mulberry32((seed | 0) * 3319 + 7);
  const env = smooth(clamp(u / 0.12)) * smooth(clamp((1 - u) / 0.12));
  if (env <= 0.005) return;

  const leadX = lerp(-120, DESIGN_W + 140, clamp(u, -0.05, 1.05));
  const leadY = lerp(y0, y1, clamp(u, 0, 1)) + Math.sin(u * Math.PI * 1.5) * 14;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = PALETTE.espresso;

  for (let i = 0; i < count; i++) {
    const rank = i === 0 ? 0 : Math.ceil(i / 2);
    const side = i % 2 === 0 ? 1 : -1;
    const ox = -rank * (28 + rnd() * 16) + (rnd() - 0.5) * 14;
    const oy = (i === 0 ? 0 : side * rank * (13 + rnd() * 9)) + Math.sin(t * 0.9 + i * 1.4) * 5;
    const bx = leadX + ox;
    const by = leadY + oy;

    const span = (8.5 + rnd() * 4.5) * (1 - rank * 0.06);
    const flapFreq = 5.2 + rnd() * 1.4;
    const flapPhase = rnd() * Math.PI * 2;
    const wingY = Math.sin(t * flapFreq + flapPhase) * span * 0.55;
    const ba = clamp(alpha * env * (0.72 + rnd() * 0.28));

    ctx.globalAlpha = ba;
    ctx.lineWidth = Math.max(1.0, 1.75 - rank * 0.12);
    ctx.beginPath();
    ctx.moveTo(bx - span, by - wingY);
    ctx.quadraticCurveTo(bx - span * 0.42, by - wingY * 0.4 - 2.6, bx, by);
    ctx.quadraticCurveTo(bx + span * 0.42, by - wingY * 0.4 - 2.6, bx + span, by - wingY);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Expanding Concentric Mirror-Water Ripples (Oar Strokes, Coda Leaf Drop)
// ---------------------------------------------------------------------------
export function drawRipples(ctx, t, cx, cy, {
  t0 = 0,
  t1 = 10,
  count = 5,
  maxRx = 180,
  color = PALETTE.espresso,
  strength = 1,
} = {}) {
  const dur = Math.max(0.01, t1 - t0);
  if (t < t0 || t > t1 || strength <= 0.005 || count <= 0) return;

  const progress = clamp((t - t0) / dur);
  const bf = boilFrame(t, 12);
  ctx.save();
  ctx.lineCap = 'round';

  for (let i = 0; i < count; i++) {
    const delay = (i / Math.max(1, count)) * 0.44;
    const localU = (progress - delay) / Math.max(0.15, 1 - delay);
    if (localU <= 0 || localU >= 1) continue;

    const ease = 1 - Math.pow(1 - localU, 2.25);
    const rx = lerp(6, maxRx, ease);
    const ry = rx * 0.145;
    const fade = Math.pow(1 - localU, 1.45) * smooth(clamp(localU / 0.08)) * strength;
    if (fade <= 0.008) continue;

    const segs = 28;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const wob = noise1D(s * 0.6 + i * 7.1 + bf * 0.13, 811 + i) * 1.1;
      pts.push([cx + Math.cos(a) * (rx + wob), cy + Math.sin(a) * (ry + wob * 0.2)]);
    }

    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = lerp(2.0, 0.85, localU);
    ctx.globalAlpha = clamp(fade * 0.34);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1] - 0.9);
    for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0], pts[s][1] - 0.9);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = lerp(1.9, 0.75, localU);
    ctx.globalAlpha = clamp(fade * 0.46);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0], pts[s][1]);
    ctx.stroke();
  }
  ctx.restore();
}
