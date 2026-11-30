// Tactile hand-drawn 2D ink, charcoal wash, and archival paper engine for "The Long Shore".
// Pure deterministic functions of time t and seeded noise (mulberry32 only, ZERO Math.random()).
import { clamp, lerp, smooth, mulberry32 } from './layers.js';

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

export const PALETTE = Object.freeze({
  paper: '#EFECE4',
  sepiaLight: '#8C735B',
  sepiaDark: '#6B5344',
  espresso: '#2B1E17',
  ink: '#14100E',
  paleBlue: '#C8D6DE',
  slateDress: '#5A7385', // STRICTLY reserved for the girl/woman's dress in figures.js
});

// Deterministic 12 fps hand-drawn boil step
export function boilFrame(t, fps = 12) {
  return Math.floor(Math.max(0, t) * fps + 1e-6);
}

// Color utilities
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex, alpha = 1) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha)})`;
}

export function mixHex(hexA, hexB, u) {
  const k = clamp(u);
  const [r0, g0, b0] = hexToRgb(hexA);
  const [r1, g1, b1] = hexToRgb(hexB);
  const r = Math.round(lerp(r0, r1, k));
  const g = Math.round(lerp(g0, g1, k));
  const b = Math.round(lerp(b0, b1, k));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// Fast deterministic integer hash -> [-1, 1]
function hash1(n) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x = (x ^ (x >>> 16)) >>> 0;
  return (x / 2147483647.5) - 1;
}

// Smooth 1D value noise in [-1, 1]
export function noise1D(x, seed = 1) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const s = (seed | 0) * 1619;
  return lerp(hash1(i + s), hash1(i + 1 + s), u);
}

// 3-octave 1D fBM in [-1, 1]
export function fbm1D(x, seed = 1) {
  return (
    noise1D(x, seed) * 0.58 +
    noise1D(x * 2.03 + 17.1, seed + 31) * 0.28 +
    noise1D(x * 4.11 + 43.7, seed + 73) * 0.14
  );
}

// ---------------------------------------------------------------------------
// Cached Procedural Textures (offscreen canvases built lazily once)
// ---------------------------------------------------------------------------
let _paperTiles = null;
let _stippleDarkTile = null;
let _stippleLightTile = null;
let _grainTiles = null;
const _vigCache = new Map();
const _tintStippleCache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 3 seamless 512x512 cold-press archival cotton paper tiles for 12 fps boil
function getPaperTiles() {
  if (_paperTiles) return _paperTiles;
  _paperTiles = [];
  const S = 512;
  for (let v = 0; v < 3; v++) {
    const c = makeCanvas(S, S);
    const g = c.getContext('2d');
    const img = g.createImageData(S, S);
    const d = img.data;
    const rnd = mulberry32(4100 + v * 997);

    // Pre-generate coarse cold-press dimple grid (seamless)
    const G = 32;
    const coarse = new Float32Array(G * G);
    for (let i = 0; i < coarse.length; i++) coarse[i] = rnd() * 2 - 1;
    const sampleCoarse = (px, py) => {
      const fx = (px / S) * G;
      const fy = (py / S) * G;
      const x0 = Math.floor(fx) % G;
      const y0 = Math.floor(fy) % G;
      const x1 = (x0 + 1) % G;
      const y1 = (y0 + 1) % G;
      const ux = fx - Math.floor(fx);
      const uy = fy - Math.floor(fy);
      const sx = ux * ux * (3 - 2 * ux);
      const sy = uy * uy * (3 - 2 * uy);
      const a = lerp(coarse[y0 * G + x0], coarse[y0 * G + x1], sx);
      const b = lerp(coarse[y1 * G + x0], coarse[y1 * G + x1], sx);
      return lerp(a, b, sy);
    };

    // Medium grain grid (seamless 128x128)
    const M = 128;
    const med = new Float32Array(M * M);
    for (let i = 0; i < med.length; i++) med[i] = rnd() * 2 - 1;

    for (let y = 0; y < S; y++) {
      const laid = Math.sin((y / S) * Math.PI * 64 + v * 0.7) * 1.8; // subtle laid paper rib
      const my = (y >> 2) & 127;
      for (let x = 0; x < S; x++) {
        const mx = (x >> 2) & 127;
        const cVal = sampleCoarse(x, y) * 7.5;
        const mVal = med[my * M + mx] * 5.2;
        const fine = (rnd() - 0.5) * 9.5;
        const n = cVal + mVal + fine + laid;
        // Neutral-warm archival paper base near white so multiply preserves luminosity
        const idx = (y * S + x) * 4;
        d[idx]     = clamp(Math.round(247 + n * 0.92), 205, 255);
        d[idx + 1] = clamp(Math.round(244 + n * 0.96), 200, 255);
        d[idx + 2] = clamp(Math.round(237 + n * 1.05), 190, 255);
        d[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    // Subtle cotton fibers and microscopic sepia archival flecks
    g.save();
    for (let i = 0; i < 160; i++) {
      const fx = rnd() * S;
      const fy = rnd() * S;
      const len = 5 + rnd() * 18;
      const ang = (rnd() - 0.5) * Math.PI;
      const warm = rnd() > 0.35;
      g.strokeStyle = warm ? `rgba(138,116,94,${0.04 + rnd() * 0.055})` : `rgba(255,252,244,${0.08 + rnd() * 0.08})`;
      g.lineWidth = 0.6 + rnd() * 0.8;
      g.beginPath();
      g.moveTo(fx, fy);
      g.quadraticCurveTo(
        fx + Math.cos(ang + 0.3) * len * 0.5,
        fy + Math.sin(ang + 0.3) * len * 0.5,
        fx + Math.cos(ang) * len,
        fy + Math.sin(ang) * len
      );
      g.stroke();
    }
    // Delicate archival flecks
    for (let i = 0; i < 65; i++) {
      const fx = rnd() * S;
      const fy = rnd() * S;
      const r = 0.45 + rnd() * 1.1;
      g.fillStyle = `rgba(92,70,52,${0.05 + rnd() * 0.08})`;
      g.beginPath();
      g.arc(fx, fy, r, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    _paperTiles.push(c);
  }
  return _paperTiles;
}

// Seamless 256x256 charcoal stipple & watercolor brush grain tile (monochrome alpha mask)
function getStippleTile(dark = true) {
  if (dark && _stippleDarkTile) return _stippleDarkTile;
  if (!dark && _stippleLightTile) return _stippleLightTile;

  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(dark ? 7717 : 8831);
  const img = g.createImageData(S, S);
  const d = img.data;

  // Coarse pigment granulation clusters
  const G = 16;
  const gran = new Float32Array(G * G);
  for (let i = 0; i < gran.length; i++) gran[i] = rnd();
  const sampleGran = (px, py) => {
    const fx = (px / S) * G;
    const fy = (py / S) * G;
    const x0 = Math.floor(fx) % G;
    const y0 = Math.floor(fy) % G;
    const x1 = (x0 + 1) % G;
    const y1 = (y0 + 1) % G;
    const ux = fx - Math.floor(fx);
    const uy = fy - Math.floor(fy);
    const a = lerp(gran[y0 * G + x0], gran[y0 * G + x1], ux);
    const b = lerp(gran[y1 * G + x0], gran[y1 * G + x1], ux);
    return lerp(a, b, uy);
  };

  const baseRGB = dark ? [34, 24, 18] : [245, 241, 232];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gr = sampleGran(x, y);
      const sp = rnd();
      // Paper-tooth stipple threshold produces authentic charcoal/wash granulation
      const density = clamp((gr * 0.65 + sp * 0.55 - 0.28) * 1.45, 0, 1);
      const idx = (y * S + x) * 4;
      d[idx] = baseRGB[0];
      d[idx + 1] = baseRGB[1];
      d[idx + 2] = baseRGB[2];
      d[idx + 3] = Math.round(density * (dark ? 155 : 120));
    }
  }
  g.putImageData(img, 0, 0);

  // Subtle directional dry-brush hair streaks (wrapped seamlessly)
  g.save();
  for (let i = 0; i < 90; i++) {
    const x0 = rnd() * S;
    const y0 = rnd() * S;
    const len = 18 + rnd() * 52;
    const ang = (rnd() - 0.5) * 0.22;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    g.strokeStyle = dark
      ? `rgba(28,20,15,${0.06 + rnd() * 0.11})`
      : `rgba(246,242,234,${0.08 + rnd() * 0.12})`;
    g.lineWidth = 0.7 + rnd() * 1.9;
    for (const ox of [-S, 0, S]) {
      g.beginPath();
      g.moveTo(x0 + ox, y0);
      g.lineTo(x0 + ox + dx, y0 + dy);
      g.stroke();
    }
  }
  g.restore();

  if (dark) _stippleDarkTile = c;
  else _stippleLightTile = c;
  return c;
}

// Tinted stipple tile cache for washPoly & smudgeShadow (capped at 16 colors)
function getTintedStipple(colorHex) {
  if (_tintStippleCache.has(colorHex)) return _tintStippleCache.get(colorHex);
  const src = getStippleTile(true);
  const c = makeCanvas(src.width, src.height);
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = colorHex;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  if (_tintStippleCache.size > 20) _tintStippleCache.clear();
  _tintStippleCache.set(colorHex, c);
  return c;
}

function getGrainTiles() {
  if (_grainTiles) return _grainTiles;
  _grainTiles = [];
  for (let s = 0; s < 4; s++) {
    const c = makeCanvas(256, 256);
    const g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    const d = img.data;
    const rnd = mulberry32(9200 + s * 313);
    for (let i = 0; i < d.length; i += 4) {
      const v = clamp(Math.round(128 + (rnd() - 0.5) * 190), 20, 235);
      d[i] = v;
      d[i + 1] = clamp(v - 2, 0, 255);
      d[i + 2] = clamp(v - 5, 0, 255);
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    _grainTiles.push(c);
  }
  return _grainTiles;
}

// ---------------------------------------------------------------------------
// Path Smoothing & Calligraphic Ink Primitives
// ---------------------------------------------------------------------------

// Subdivide sparse polylines so long strokes carry hand-drawn organic wobble
function subdividePoints(pts, maxStep = 26, closed = false) {
  if (pts.length < 2) return pts.slice();
  const out = [];
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.min(18, Math.ceil(dist / maxStep)));
    for (let s = 0; s < steps; s++) {
      const u = s / steps;
      out.push([lerp(a[0], b[0], u), lerp(a[1], b[1], u)]);
    }
  }
  if (!closed) out.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);
  return out;
}

// Apply deterministic static hand character + 12 fps hand-drawn boil along path normals
function wobblePoints(pts, t, seed, boilAmt, closed = false) {
  const n = pts.length;
  if (n < 2 || boilAmt <= 0.001) return pts;
  const f = boilFrame(t, 12);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[i > 0 ? i - 1 : (closed ? n - 1 : 0)];
    const next = pts[i < n - 1 ? i + 1 : (closed ? 0 : n - 1)];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;

    // Preserve pinned endpoints softly so connected strokes meet naturally
    const endPin = closed ? 1 : Math.sin(clamp(i / Math.max(1, n - 1)) * Math.PI) * 0.72 + 0.28;
    const staticWob = fbm1D(i * 0.42 + seed * 1.7, seed) * 0.55;
    const frameBoil = hash1(seed * 977 + i * 53 + f * 317) * 0.45;
    const disp = (staticWob + frameBoil) * boilAmt * endPin;
    const tang = hash1(seed * 613 + i * 29 + f * 191) * boilAmt * 0.22 * endPin;

    out[i] = [pts[i][0] + nx * disp + tx * tang, pts[i][1] + ny * disp + ty * tang];
  }
  return out;
}

// Trace smooth quadratic midpoint curve through points
function traceSmoothPath(ctx, pts, closed = false) {
  const n = pts.length;
  if (n < 2) return;
  ctx.beginPath();
  if (closed) {
    const m0x = (pts[n - 1][0] + pts[0][0]) * 0.5;
    const m0y = (pts[n - 1][1] + pts[0][1]) * 0.5;
    ctx.moveTo(m0x, m0y);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % n];
      ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
    if (n === 2) {
      ctx.lineTo(pts[1][0], pts[1][1]);
      return;
    }
    for (let i = 1; i < n - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
      const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
  }
}

// Build a variable-width calligraphic ink ribbon polygon (real brush/nib pressure taper)
function drawTaperedRibbon(ctx, pts, width, seed, boilF, taperStart = 0.2, taperEnd = 0.2) {
  const n = pts.length;
  if (n < 2) return;
  const left = new Array(n);
  const right = new Array(n);

  // Cumulative arc length for true proportional tapering
  const dists = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    dists[i] = dists[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  const total = dists[n - 1] || 1;

  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;

    const u = dists[i] / total;
    // Calligraphic pressure profile: tapered entry/exit + subtle organic nib swell
    const env = Math.pow(Math.max(0.02, Math.sin(u * Math.PI)), 0.42);
    const ends = u < 0.02 ? taperStart : (u > 0.98 ? taperEnd : 1);
    const swell = 0.78 + 0.34 * (0.5 + 0.5 * fbm1D(u * 4.5 + seed * 0.9, seed + 19));
    const boilW = 1 + hash1(seed * 419 + i * 37 + boilF * 131) * 0.08;
    const hw = Math.max(0.28, width * 0.5 * (taperStart * (1 - env) + env) * ends * swell * boilW);

    left[i] = [pts[i][0] + nx * hw, pts[i][1] + ny * hw];
    right[i] = [pts[i][0] - nx * hw, pts[i][1] - ny * hw];
  }

  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n - 1; i++) {
    const mx = (left[i][0] + left[i + 1][0]) * 0.5;
    const my = (left[i][1] + left[i + 1][1]) * 0.5;
    ctx.quadraticCurveTo(left[i][0], left[i][1], mx, my);
  }
  ctx.lineTo(left[n - 1][0], left[n - 1][1]);
  ctx.lineTo(right[n - 1][0], right[n - 1][1]);
  for (let i = n - 2; i > 0; i--) {
    const mx = (right[i][0] + right[i - 1][0]) * 0.5;
    const my = (right[i][1] + right[i - 1][1]) * 0.5;
    ctx.quadraticCurveTo(right[i][0], right[i][1], mx, my);
  }
  ctx.lineTo(right[0][0], right[0][1]);
  ctx.closePath();
  ctx.fill();
}

export function inkPath(ctx, pts, {
  t = 0,
  seed = 1,
  width = 2,
  color = PALETTE.ink,
  alpha = 0.9,
  closed = false,
  boil = 1.2,
  taper = true,
  doublePass = true,
  maxStep = 28,
} = {}) {
  if (!pts || pts.length < 2 || alpha <= 0.002) return;
  const sub = subdividePoints(pts, maxStep, closed);
  const w1 = wobblePoints(sub, t, seed, boil, closed);
  const bf = boilFrame(t, 12);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (taper && !closed && width >= 1.15) {
    // Primary calligraphic ink ribbon
    ctx.fillStyle = color;
    ctx.globalAlpha = clamp(alpha);
    drawTaperedRibbon(ctx, w1, width, seed, bf);

    // Subtle charcoal/ghost-nib edge double pass
    if (doublePass) {
      const w2 = wobblePoints(sub, t, seed + 137, boil * 1.25 + 0.35, closed);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.65, width * 0.48);
      ctx.globalAlpha = clamp(alpha * 0.32);
      traceSmoothPath(ctx, w2, false);
      ctx.stroke();
    }
  } else {
    // Smooth organic boiled ink stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = clamp(alpha);
    traceSmoothPath(ctx, w1, closed);
    ctx.stroke();

    if (doublePass) {
      const w2 = wobblePoints(sub, t, seed + 137, boil * 1.25 + 0.35, closed);
      ctx.lineWidth = Math.max(0.6, width * 0.55);
      ctx.globalAlpha = clamp(alpha * 0.34);
      traceSmoothPath(ctx, w2, closed);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function inkLine(ctx, x0, y0, x1, y1, opts = {}) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  if (dist < 0.5) return;
  const steps = Math.max(3, Math.min(16, Math.ceil(dist / 26)));
  const seed = opts.seed ?? 1;
  // Subtle natural hand bow along longer lines
  const bow = (opts.bow ?? 0.008) * Math.min(dist, 240) * hash1(seed * 733 + 11);
  const nx = -(y1 - y0) / dist;
  const ny = (x1 - x0) / dist;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const arc = Math.sin(u * Math.PI) * bow;
    pts.push([lerp(x0, x1, u) + nx * arc, lerp(y0, y1, u) + ny * arc]);
  }
  inkPath(ctx, pts, { ...opts, maxStep: 9999 });
}

export function inkCurve(ctx, p0, cp1, cp2, p1, opts = {}) {
  const steps = opts.steps ?? 16;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const mu = 1 - u;
    const x = mu * mu * mu * p0[0] + 3 * mu * mu * u * cp1[0] + 3 * mu * u * u * cp2[0] + u * u * u * p1[0];
    const y = mu * mu * mu * p0[1] + 3 * mu * mu * u * cp1[1] + 3 * mu * u * u * cp2[1] + u * u * u * p1[1];
    pts.push([x, y]);
  }
  inkPath(ctx, pts, { ...opts, maxStep: 9999 });
}

// Expressive charcoal dry-brush / ink blot dot
export function inkDot(ctx, x, y, r, { color = PALETTE.ink, alpha = 0.85, seed = 1, t = 0 } = {}) {
  const bf = boilFrame(t, 12);
  const rnd = mulberry32((seed | 0) * 7919 + bf * 101);
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = clamp(alpha);
  ctx.beginPath();
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rad = r * (0.78 + rnd() * 0.42);
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad * 0.86;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Watercolor Wash Polygons & Feathered Charcoal Smudges
// ---------------------------------------------------------------------------

export function washPoly(ctx, pts, {
  color = PALETTE.sepiaLight,
  alpha = 0.35,
  seed = 1,
  feather = true,
  grainAlpha = 0.14,
  t = 0,
  boil = 0.65,
  edgeBloom = 0.12,
  gradDir = null, // optional [x0, y0, x1, y1, colorEnd]
} = {}) {
  if (!pts || pts.length < 3 || alpha <= 0.002) return;
  const sub = subdividePoints(pts, 46, true);
  const organic = wobblePoints(sub, t, seed, boil, true);

  // Bounding box for subtle internal wash modulation & pattern alignment
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of organic) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rnd = mulberry32((seed | 0) * 4099 + 17);

  ctx.save();

  // Pass 1: Soft wet-paper feather under-bleed
  if (feather) {
    const bleedOffset = 2.2;
    for (let k = 0; k < 2; k++) {
      const ox = (rnd() - 0.5) * bleedOffset * 2;
      const oy = (rnd() - 0.5) * bleedOffset * 2;
      ctx.save();
      ctx.translate(cx + ox, cy + oy);
      ctx.scale(1.006 + k * 0.006, 1.008 + k * 0.006);
      ctx.translate(-cx, -cy);
      traceSmoothPath(ctx, organic, true);
      ctx.fillStyle = color;
      ctx.globalAlpha = clamp(alpha * (0.24 - k * 0.08));
      ctx.fill();
      ctx.restore();
    }
  }

  // Pass 2: Main pigment body with gentle organic wash gradation (never flat!)
  traceSmoothPath(ctx, organic, true);
  if (gradDir) {
    const g = ctx.createLinearGradient(gradDir[0], gradDir[1], gradDir[2], gradDir[3]);
    g.addColorStop(0, rgba(color, alpha * 0.92));
    g.addColorStop(1, rgba(gradDir[4] ?? color, alpha * 0.72));
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.fill();
  } else {
    const g = ctx.createLinearGradient(minX, minY, maxX, maxY);
    g.addColorStop(0, rgba(color, alpha * 0.84));
    g.addColorStop(0.55, rgba(color, alpha * 0.76));
    g.addColorStop(1, rgba(color, alpha * 0.96));
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.fill();
  }

  // Pass 3: Clipped procedural stipple/charcoal granulation + paper dry-brush tooth
  ctx.save();
  traceSmoothPath(ctx, organic, true);
  ctx.clip();

  const stipTile = getTintedStipple(color);
  const pat = ctx.createPattern(stipTile, 'repeat');
  if (pat) {
    const px = Math.floor(rnd() * 256);
    const py = Math.floor(rnd() * 256);
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = pat;
    ctx.globalAlpha = clamp(grainAlpha + alpha * 0.22);
    ctx.fillRect(minX - px - 8, minY - py - 8, (maxX - minX) + 16, (maxY - minY) + 16);
    ctx.restore();
  }

  // Subtle light paper-tooth break (dry brush showing archival cotton underneath)
  const lightTile = getStippleTile(false);
  const lPat = ctx.createPattern(lightTile, 'repeat');
  if (lPat) {
    const lx = Math.floor(rnd() * 256);
    const ly = Math.floor(rnd() * 256);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.fillStyle = lPat;
    ctx.globalAlpha = clamp(grainAlpha * 0.42);
    ctx.fillRect(minX - lx - 8, minY - ly - 8, (maxX - minX) + 16, (maxY - minY) + 16);
    ctx.restore();
  }

  // Watercolor pigment edge bloom (subtle darker capillary rim)
  if (edgeBloom > 0.005) {
    traceSmoothPath(ctx, organic, true);
    ctx.strokeStyle = color;
    ctx.lineWidth = feather ? 3.2 : 1.8;
    ctx.globalAlpha = clamp(alpha * edgeBloom * 2.2);
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();
}

// Soft thumb-rubbed feathered charcoal smudge shadow
export function smudgeShadow(ctx, x, y, rx, ry, {
  color = PALETTE.ink,
  alpha = 0.25,
  angle = 0,
  seed = 1,
  t = 0,
} = {}) {
  if (alpha <= 0.002 || rx <= 0.5 || ry <= 0.5) return;
  const rnd = mulberry32((seed | 0) * 6151 + 29);
  const bf = boilFrame(t, 12);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // 3 soft overlapping feathered charcoal lobes
  for (let i = 0; i < 3; i++) {
    const ox = (rnd() - 0.5) * rx * 0.28 + hash1(seed * 71 + i * 19 + bf) * 0.6;
    const oy = (rnd() - 0.5) * ry * 0.25;
    const lrx = rx * (0.76 + rnd() * 0.34);
    const lry = ry * (0.74 + rnd() * 0.34);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(lrx, lry);
    const grad = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    grad.addColorStop(0, rgba(color, alpha * (0.58 - i * 0.12)));
    grad.addColorStop(0.55, rgba(color, alpha * (0.28 - i * 0.06)));
    grad.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Stippled charcoal tooth inside the smudge footprint
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
  ctx.clip();
  const stipTile = getTintedStipple(color);
  const pat = ctx.createPattern(stipTile, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.globalAlpha = clamp(alpha * 0.45);
    ctx.fillRect(-rx - 4, -ry - 4, rx * 2 + 8, ry * 2 + 8);
  }
  ctx.restore();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Atmospheric Sky Watercolor Wash & Drifting Mist Bands
// ---------------------------------------------------------------------------

export function skyWash(ctx, W, H, horizonY, {
  topColor = PALETTE.paleBlue,
  midColor = PALETTE.paper,
  horizonColor = PALETTE.paper,
  t = 0,
  seed = 1,
} = {}) {
  const rnd = mulberry32((seed | 0) * 3571 + 13);
  const skyBottom = Math.min(H, horizonY + 42);

  ctx.save();
  // Base luminous wet-on-wet sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, skyBottom);
  grad.addColorStop(0, topColor);
  grad.addColorStop(0.54, midColor);
  grad.addColorStop(0.92, horizonColor);
  grad.addColorStop(1, horizonColor);
  ctx.fillStyle = grad;
  ctx.fillRect(-450, -160, W + 1100, skyBottom + 160);

  // Subtle horizontal hand-brushed watercolor cloud washes (slow atmospheric drift)
  const drift = t * 4.5;
  for (let i = 0; i < 7; i++) {
    const span = W + 1500;
    const baseX = rnd() * span;
    const bx = (((baseX + drift * (0.35 + i * 0.14)) % span) + span) % span - 550;
    const by = horizonY * (0.1 + rnd() * 0.72);
    const rx = 280 + rnd() * 440;
    const ry = 36 + rnd() * 78;
    const tint = i % 2 === 0 ? topColor : horizonColor;
    const a = 0.07 + rnd() * 0.08;

    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(rx, ry);
    const cg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    cg.addColorStop(0, rgba(tint, a));
    cg.addColorStop(0.65, rgba(tint, a * 0.35));
    cg.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Luminous pale coastal glow pocket just above the horizon
  ctx.save();
  ctx.translate(W * 0.58, horizonY - 22);
  ctx.scale(W * 0.62, Math.max(80, horizonY * 0.28));
  const lum = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
  lum.addColorStop(0, rgba(PALETTE.paper, 0.34));
  lum.addColorStop(0.6, rgba(horizonColor, 0.12));
  lum.addColorStop(1, rgba(horizonColor, 0));
  ctx.fillStyle = lum;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft granulation wash tooth so the vast negative sky feels painted on cold-press cotton
  const tile = getTintedStipple(topColor);
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.save();
    ctx.fillStyle = pat;
    ctx.globalAlpha = 0.075;
    ctx.fillRect(-450, -160, W + 1100, skyBottom + 160);
    ctx.restore();
  }
  ctx.restore();
}

export function mistBand(ctx, t, {
  y = 660,
  height = 110,
  alpha = 0.22,
  color = PALETTE.paper,
  vx = -14,
  seed = 1,
} = {}) {
  if (alpha <= 0.002) return;
  const rnd = mulberry32((seed | 0) * 5381 + 41);
  const span = DESIGN_W + 1600;

  ctx.save();
  // Continuous soft horizon-hugging mist veil (overscanned for wide camera pans)
  const vGrad = ctx.createLinearGradient(0, y - height * 0.7, 0, y + height * 0.7);
  vGrad.addColorStop(0, rgba(color, 0));
  vGrad.addColorStop(0.45, rgba(color, alpha * 0.55));
  vGrad.addColorStop(0.62, rgba(color, alpha * 0.45));
  vGrad.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = vGrad;
  ctx.fillRect(-450, y - height * 0.7, DESIGN_W + 1100, height * 1.4);

  // Drifting organic watercolor mist puffs
  const count = 11;
  for (let i = 0; i < count; i++) {
    const speed = vx * (0.7 + rnd() * 0.65);
    const startX = rnd() * span;
    const x = (((startX + speed * t) % span) + span) % span - 600;
    const py = y + (rnd() - 0.5) * height * 0.55 + Math.sin(t * 0.35 + i * 1.7 + seed) * 5;
    const rx = 210 + rnd() * 340;
    const ry = height * (0.28 + rnd() * 0.38);
    const a = alpha * (0.38 + rnd() * 0.42);

    ctx.save();
    ctx.translate(x, py);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    g.addColorStop(0, rgba(color, a));
    g.addColorStop(0.55, rgba(color, a * 0.4));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Glassy Mirror-Water Reflection with Subtle Sine-Wave Ripple Displacement
// ---------------------------------------------------------------------------
let _refCanvas = null;
let _refCtx = null;
const REF_SCALE = 0.5; // half-res reflection buffer: 4x faster + authentic soft watery reflection feel
const REF_X0 = -200;
const REF_W = DESIGN_W + 700;

export function drawMirrorReflection(ctx, drawFn, {
  axisY = 708,
  squash = 0.62,
  alpha = 0.24,
  rippleAmp = 2.2,
  t = 0,
  fadeHeight = 310,
  seed = 1,
} = {}) {
  if (!drawFn || alpha <= 0.002) return;
  if (!_refCanvas) {
    _refCanvas = makeCanvas(Math.round(REF_W * REF_SCALE), Math.round(DESIGN_H * REF_SCALE));
    _refCtx = _refCanvas.getContext('2d');
  }

  // Render reflected subject into offscreen canvas in design coordinates (overscanned X)
  _refCtx.save();
  _refCtx.setTransform(1, 0, 0, 1, 0, 0);
  _refCtx.clearRect(0, 0, _refCanvas.width, _refCanvas.height);
  _refCtx.scale(REF_SCALE, REF_SCALE);
  _refCtx.translate(-REF_X0, 0);
  drawFn(_refCtx);
  _refCtx.restore();

  // Draw flipped, squashed horizontal wave strips below axisY
  const maxDst = Math.min(fadeHeight, DESIGN_H - axisY + 120);
  if (maxDst <= 2) return;
  const strips = 26;

  ctx.save();
  ctx.beginPath();
  ctx.rect(-450, axisY, DESIGN_W + 1100, maxDst + 80);
  ctx.clip();

  for (let i = 0; i < strips; i++) {
    const u0 = i / strips;
    const u1 = (i + 1) / strips;
    // Denser thin strips near shoreline, slightly wider deeper in water
    const d0 = maxDst * Math.pow(u0, 1.18);
    const d1 = maxDst * Math.pow(u1, 1.18);
    const dh = d1 - d0;
    if (dh < 0.4) continue;

    const srcTop = axisY - d1 / squash;
    const srcH = dh / squash;
    if (srcTop + srcH <= 0) continue;

    const clampedTop = Math.max(0, srcTop);
    const cutTop = clampedTop - srcTop;
    const effSrcH = srcH - cutTop;
    if (effSrcH <= 0.5) continue;
    const effDh = effSrcH * squash;

    const midDist = (d0 + d1) * 0.5;
    const distFrac = clamp(midDist / maxDst);
    const dx = (
      Math.sin(midDist * 0.095 - t * 2.15 + seed * 1.3) * 0.72 +
      Math.sin(midDist * 0.23 + t * 1.45 - seed * 0.7) * 0.28
    ) * rippleAmp * (0.28 + 1.05 * distFrac);

    const stripAlpha = alpha * Math.pow(1 - distFrac, 1.25);
    if (stripAlpha <= 0.003) continue;

    ctx.save();
    ctx.globalAlpha = clamp(stripAlpha);
    // Flip vertically onto destination strip [axisY + d0, axisY + d0 + effDh]
    ctx.translate(REF_X0 + dx, axisY + d0 + effDh);
    ctx.scale(1, -1);
    ctx.drawImage(
      _refCanvas,
      0, clampedTop * REF_SCALE, _refCanvas.width, effSrcH * REF_SCALE,
      0, 0, REF_W, effDh
    );
    ctx.restore();
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Full-Canvas Screen-Space Archival Grade & Paper Breath Dip
// ---------------------------------------------------------------------------

export function applyArchivalGrade(ctx, W, H, t, {
  vignette = 0.18,
  grainAmt = 0.04,
  paperAmt = 0.22,
} = {}) {
  const bf = boilFrame(t, 12);
  const rnd = mulberry32(bf * 8191 + 17);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // 1. 3-variant 12 fps cached archival cotton paper texture (multiply)
  if (paperAmt > 0.001) {
    const tiles = getPaperTiles();
    const tile = tiles[bf % tiles.length];
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      const ox = -Math.floor(rnd() * 96);
      const oy = -Math.floor(rnd() * 96);
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = clamp(paperAmt);
      ctx.translate(ox, oy);
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W + 128, H + 128);
      ctx.restore();
    }
  }

  // 2. Soft sepia-espresso edge vignette (cached per resolution & strength)
  if (vignette > 0.001) {
    const key = `${W}x${H}x${vignette.toFixed(3)}`;
    let vc = _vigCache.get(key);
    if (!vc) {
      vc = makeCanvas(W, H);
      const vg = vc.getContext('2d');
      const r = Math.hypot(W, H) * 0.5;
      const grad = vg.createRadialGradient(W * 0.5, H * 0.48, r * 0.46, W * 0.5, H * 0.5, r * 1.04);
      grad.addColorStop(0, 'rgba(43,30,23,0)');
      grad.addColorStop(0.68, `rgba(107,83,68,${(vignette * 0.28).toFixed(4)})`);
      grad.addColorStop(1, `rgba(43,30,23,${vignette.toFixed(4)})`);
      vg.fillStyle = grad;
      vg.fillRect(0, 0, W, H);
      if (_vigCache.size > 12) _vigCache.clear();
      _vigCache.set(key, vc);
    }
    ctx.drawImage(vc, 0, 0);
  }

  // 3. Subtle 12 fps deterministic charcoal/film grain
  if (grainAmt > 0.001) {
    const gTiles = getGrainTiles();
    const gTile = gTiles[bf % gTiles.length];
    const pat = ctx.createPattern(gTile, 'repeat');
    if (pat) {
      const ox = -Math.floor(rnd() * 256);
      const oy = -Math.floor(rnd() * 256);
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = clamp(grainAmt);
      ctx.translate(ox, oy);
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W + 256, H + 256);
      ctx.restore();
    }
  }

  ctx.restore();
}

export function paperDip(ctx, W, H, alpha, color = PALETTE.paper) {
  const a = clamp(alpha);
  if (a <= 0.001) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = a;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);

  // Preserve warm paper tooth during dips so transitions breathe like cotton paper
  const tile = getPaperTiles()[0];
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = a * 0.28;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
