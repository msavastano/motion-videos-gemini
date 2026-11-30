// Still Water — deterministic 24 fps hand-tinted 2D animation compositor.
// window.seek(t) paints frame t from scratch; zero carried state; seeded noise only.
import {
  getJSON, loadImage, sequence, cover, kenBurns, win, smooth, easeInOut, easeOut,
  lerp, clamp, grain, pad, mulberry32,
} from './layers.js';

const DESIGN_W = 1920, DESIGN_H = 1080;

// Restrained archival palette from docs/brief.md
const PALETTE = {
  paper: '#EFECE4',
  sepiaLight: '#8C735B',
  sepiaDark: '#6B5344',
  espresso: '#2B1E17',
  ink: '#14100E',
  paleBlue: '#C8D6DE',
  slateDress: '#5A7385',
};

const loadImageOptional = src => loadImage(src).catch(() => null);
const getJSONOptional = url => getJSON(url).catch(() => null);

// Warm espresso-sepia edge vignette (avoids cold gray darkening over bright archival paper)
const sepiaVigCache = new Map();
function sepiaVignette(ctx, W, H, strength = 0.16) {
  const key = `${W}x${H}x${strength}`;
  if (!sepiaVigCache.has(key)) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const r = Math.hypot(W, H) / 2;
    const grad = g.createRadialGradient(W * 0.5, H * 0.48, r * 0.48, W * 0.5, H * 0.5, r);
    grad.addColorStop(0, 'rgba(43, 30, 23, 0)');
    grad.addColorStop(0.72, `rgba(43, 30, 23, ${strength * 0.35})`);
    grad.addColorStop(1, `rgba(43, 30, 23, ${strength})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    sepiaVigCache.set(key, c);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sepiaVigCache.get(key), 0, 0);
  ctx.restore();
}

// 12 fps archival paper texture & fiber boil (fine cotton tooth + delicate micro-fibers)
const paperFiberTiles = [];
function paperBoil(ctx, W, H, t, amount = 0.22) {
  if (!paperFiberTiles.length) {
    for (let s = 0; s < 6; s++) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      const d = g.createImageData(256, 256);
      const rnd = mulberry32(4200 + s * 97);
      for (let i = 0; i < d.data.length; i += 4) {
        const n = (rnd() - 0.5) * 24;
        d.data[i] = clamp(246 + n, 215, 255);
        d.data[i + 1] = clamp(242 + n * 0.95, 210, 255);
        d.data[i + 2] = clamp(234 + n * 0.85, 200, 255);
        d.data[i + 3] = 255;
      }
      g.putImageData(d, 0, 0);
      g.lineWidth = 0.65;
      for (let k = 0; k < 65; k++) {
        const x = rnd() * 256, y = rnd() * 256;
        const ang = rnd() * Math.PI * 2;
        const len = 3 + rnd() * 9;
        g.strokeStyle = k % 3 === 0 ? 'rgba(107, 83, 68, 0.08)' : 'rgba(140, 115, 91, 0.09)';
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(
          x + Math.cos(ang + 0.3) * len * 0.5,
          y + Math.sin(ang + 0.3) * len * 0.5,
          x + Math.cos(ang) * len,
          y + Math.sin(ang) * len,
        );
        g.stroke();
      }
      paperFiberTiles.push(c);
    }
  }
  const f12 = Math.floor(t * 12 + 1e-6);
  const tile = paperFiberTiles[f12 % paperFiberTiles.length];
  const rnd = mulberry32(8100 + f12 * 31);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = amount;
  ctx.globalCompositeOperation = 'multiply';
  ctx.translate(-Math.floor(rnd() * 256), -Math.floor(rnd() * 256));
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
}

// Warm off-white paper fade (alpha 0 = clear, 1 = full #EFECE4 archival paper)
function paperDip(ctx, W, H, a) {
  if (a <= 0.001) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = clamp(a);
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// Unifying hand-tinted sepia & warm paper grade applied across stills and clips
function applyHandTintedGrade(ctx, W, H, t, isVideo = false) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = isVideo ? 0.13 : 0.09;
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, W, H);

  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.055;
  ctx.fillStyle = '#EFE6D8';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  sepiaVignette(ctx, W, H, 0.16);
  grain(ctx, W, H, t, 12, 0.036);
  paperBoil(ctx, W, H, t, 0.22);
}

// Soft layered coastal mist drifting horizontally or rising gently
function drawMistLayers(ctx, t, {
  seed = 11, count = 6, yMin = 0.42, yMax = 0.72, vx = -14, vy = 0,
  alpha = 0.22, color = PALETTE.paper,
} = {}) {
  const rnd = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x0 = rnd() * DESIGN_W;
    const y0 = lerp(yMin, yMax, rnd()) * DESIGN_H;
    const rx = 280 + rnd() * 420;
    const ry = 36 + rnd() * 64;
    const depth = 0.55 + rnd() * 0.75;
    const span = DESIGN_W + rx * 2;
    const px = ((x0 + vx * depth * t) % span + span) % span - rx;
    const py = y0 + vy * depth * t + Math.sin(t * 0.45 + i * 1.7) * 8;
    const a = alpha * (0.5 + 0.5 * Math.sin(t * 0.35 + i * 2.1));

    const grad = ctx.createRadialGradient(px, py, rx * 0.1, px, py, rx);
    grad.addColorStop(0, color === PALETTE.paleBlue ? `rgba(200, 214, 222, ${a})` : `rgba(239, 236, 228, ${a})`);
    grad.addColorStop(1, 'rgba(239, 236, 228, 0)');
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, ry / rx);
    ctx.translate(-px, -py);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Project normalized image coords (ix, iy in 0..1) into design canvas coords matching layers.js cover()
function coverPoint(img, zoom, fx, fy, ix, iy) {
  const iw = img.naturalWidth || img.videoWidth || DESIGN_W;
  const ih = img.naturalHeight || img.videoHeight || DESIGN_H;
  const s = Math.max(DESIGN_W / iw, DESIGN_H / ih) * zoom;
  const sw = DESIGN_W / s, sh = DESIGN_H / s;
  const sx = clamp(fx * iw - sw / 2, 0, iw - sw);
  const sy = clamp(fy * ih - sh / 2, 0, ih - sh);
  return [(ix * iw - sx) * s, (iy * ih - sy) * s];
}

// Subtle glassy mirror water glint lines
function drawWaterShimmer(ctx, t, { seed = 21, yMin = 0.68, yMax = 0.90, count = 16, alpha = 0.14 } = {}) {
  const rnd = mulberry32(seed);
  ctx.save();
  ctx.strokeStyle = PALETTE.paper;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rnd() * DESIGN_W;
    const y = lerp(yMin, yMax, rnd()) * DESIGN_H;
    const len = 28 + rnd() * 88;
    const phase = rnd() * Math.PI * 2;
    const osc = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.1 + phase));
    ctx.globalAlpha = alpha * osc;
    ctx.lineWidth = 0.8 + rnd() * 1.0;
    ctx.beginPath();
    ctx.moveTo(x + Math.sin(t * 0.4 + phase) * 5, y);
    ctx.lineTo(x + len + Math.sin(t * 0.4 + phase) * 5, y);
    ctx.stroke();
  }
  ctx.restore();
}

// Concentric ripples gently expanding and flattening to mirror-glass (Act I tail)
function drawWaterRipples(ctx, t, t0, t1, cx, cy, strength = 1.0) {
  const u = win(t, t0, t1);
  if (u <= 0 || u >= 1) return;
  const fade = Math.pow(1 - u, 1.35) * strength;
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const ringU = clamp(u * 1.25 - i * 0.12, 0, 1);
    if (ringU <= 0) continue;
    const rx = 28 + ringU * (180 + i * 48);
    const ry = rx * 0.18;
    ctx.globalAlpha = fade * (1 - ringU * 0.7) * 0.38;
    ctx.strokeStyle = i % 2 === 0 ? PALETTE.paper : PALETTE.sepiaLight;
    ctx.lineWidth = lerp(1.6, 0.6, ringU);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// Seeded dry sepia autumn leaves tumbling gently on wind (Act II Autumn)
function drawSepiaLeaves(ctx, t, { seed = 37, count = 20, vx = 165, vy = 32, alpha = 0.72 } = {}) {
  const rnd = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x0 = rnd() * DESIGN_W;
    const y0 = (0.18 + rnd() * 0.72) * DESIGN_H;
    const depth = 0.55 + rnd() * 0.75;
    const phase = rnd() * Math.PI * 2;
    const sz = (4.5 + rnd() * 4.5) * depth;
    const wSpan = DESIGN_W + 160;
    const hSpan = DESIGN_H + 120;
    const px = ((x0 + vx * depth * t + Math.sin(t * 1.9 + phase) * 32) % wSpan + wSpan) % wSpan - 80;
    const py = ((y0 + vy * depth * t + Math.cos(t * 2.4 + phase) * 24) % hSpan + hSpan) % hSpan - 60;
    const rot = t * (1.2 + rnd() * 1.8) + phase;
    const col = i % 3 === 0 ? PALETTE.espresso : (i % 3 === 1 ? PALETTE.sepiaDark : PALETTE.sepiaLight);

    ctx.save();
    ctx.globalAlpha = alpha * (0.45 + 0.55 * depth);
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = col;
    ctx.strokeStyle = PALETTE.espresso;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-sz * 1.35, 0);
    ctx.quadraticCurveTo(0, -sz * 0.85, sz * 1.35, 0);
    ctx.quadraticCurveTo(0, sz * 0.65, -sz * 1.35, 0);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-sz * 1.65, 0.12 * sz);
    ctx.lineTo(sz * 0.9, -0.04 * sz);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// Multi-plane deterministic winter snowfall (Act II Winter)
function drawWinterSnow(ctx, t, { seed = 53, alpha = 0.80 } = {}) {
  const planes = [
    { count: 110, vx: -16, vy: 30, sizeMin: 1.1, sizeMax: 1.9, a: 0.42, sway: 12 },
    { count: 72, vx: -30, vy: 52, sizeMin: 1.7, sizeMax: 2.9, a: 0.66, sway: 20 },
    { count: 28, vx: -46, vy: 78, sizeMin: 2.5, sizeMax: 3.8, a: 0.34, sway: 26 },
  ];
  ctx.save();
  planes.forEach((p, idx) => {
    const rnd = mulberry32(seed + idx * 131);
    for (let i = 0; i < p.count; i++) {
      const x0 = rnd() * DESIGN_W;
      const y0 = rnd() * DESIGN_H;
      const phase = rnd() * Math.PI * 2;
      const speedVar = 0.8 + rnd() * 0.4;
      const sz = lerp(p.sizeMin, p.sizeMax, rnd());
      const px = ((x0 + p.vx * speedVar * t + Math.sin(t * 1.3 + phase) * p.sway) % (DESIGN_W + 80) + (DESIGN_W + 80)) % (DESIGN_W + 80) - 40;
      const py = ((y0 + p.vy * speedVar * t + Math.cos(t * 0.9 + phase) * 8) % (DESIGN_H + 80) + (DESIGN_H + 80)) % (DESIGN_H + 80) - 40;

      ctx.globalAlpha = alpha * p.a * (0.75 + 0.25 * Math.sin(t * 2.1 + phase));
      ctx.fillStyle = '#FAF8F3';
      ctx.beginPath();
      ctx.arc(px, py, sz, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();
}

// Subtle warm cream pulse on the autumn piling lantern
function drawLanternPulse(ctx, x, y, t, alpha = 1.0) {
  if (alpha <= 0.01) return;
  const flick = 0.85 + 0.15 * Math.sin(t * 4.7) + 0.06 * Math.sin(t * 11.3);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const r = 36 * flick;
  const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
  grad.addColorStop(0, `rgba(239, 236, 228, ${0.44 * alpha * flick})`);
  grad.addColorStop(0.45, `rgba(140, 115, 91, ${0.18 * alpha * flick})`);
  grad.addColorStop(1, 'rgba(239, 236, 228, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Distant ink-washed V-formation of geese gliding across Spring Thaw sky (s08)
function drawGeeseV(ctx, t, t0, t1) {
  const u = win(t, t0, t1);
  if (u <= 0 || u >= 1) return;
  const leadX = lerp(DESIGN_W * 0.16, DESIGN_W * 0.86, smooth(u));
  const leadY = lerp(DESIGN_H * 0.26, DESIGN_H * 0.19, u) + Math.sin(u * Math.PI * 2) * 8;
  const env = Math.min(win(u, 0, 0.12), 1 - win(u, 0.86, 1.0));
  const offsets = [
    [0, 0, 1.0],
    [-26, 10, 0.92], [-28, -9, 0.94],
    [-54, 21, 0.86], [-58, -19, 0.88],
    [-84, 32, 0.80], [-88, -28, 0.82],
  ];
  ctx.save();
  ctx.strokeStyle = PALETTE.espresso;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  offsets.forEach(([ox, oy, sc], idx) => {
    const gx = leadX + ox;
    const gy = leadY + oy + Math.sin(t * 2.1 + idx * 0.8) * 1.8;
    const flap = Math.sin(t * 6.4 + idx * 0.95);
    const wingY = flap * 5.6 * sc;
    const wingSpan = 11.5 * sc;
    ctx.globalAlpha = env * lerp(0.66, 0.42, idx / offsets.length);
    ctx.lineWidth = 1.85 * sc;
    ctx.beginPath();
    ctx.moveTo(gx - wingSpan, gy - wingY);
    ctx.quadraticCurveTo(gx - wingSpan * 0.45, gy - wingY * 0.5 - 3.0 * sc, gx, gy);
    ctx.quadraticCurveTo(gx + wingSpan * 0.45, gy - wingY * 0.5 - 3.0 * sc, gx + wingSpan, gy - wingY);
    ctx.stroke();
  });
  ctx.restore();
}

// Minimalist hand-tinted origami paper boat drifting on Coda mirror water (code-only)
function drawPaperBoat(ctx, t, t0, t1) {
  const u = win(t, t0, t1);
  if (u <= 0) return;
  const su = smooth(u);
  const x = lerp(DESIGN_W * 0.635, DESIGN_W * 0.785, su);
  const bob = Math.sin(t * 1.45) * 1.8;
  const tilt = Math.sin(t * 1.1) * 0.022;
  const y = lerp(DESIGN_H * 0.735, DESIGN_H * 0.765, su) + bob;
  const sc = lerp(0.84, 0.72, u);
  const alpha = Math.min(win(t, t0, t0 + 0.9), 1);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(sc, sc);

  ctx.save();
  ctx.scale(1, -0.68);
  ctx.translate(0, -16);
  ctx.globalAlpha = alpha * 0.22;
  ctx.fillStyle = PALETTE.sepiaLight;
  ctx.beginPath();
  ctx.moveTo(-26, -3);
  ctx.lineTo(28, -3);
  ctx.lineTo(18, 8);
  ctx.lineTo(-19, 8);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-11, -3);
  ctx.lineTo(0, -21);
  ctx.lineTo(12, -3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = PALETTE.paper;
  ctx.lineWidth = 1.05;
  ctx.globalAlpha = alpha * 0.28;
  ctx.beginPath();
  ctx.moveTo(-22, 6);
  ctx.lineTo(-92 - u * 44, 15);
  ctx.moveTo(-20, 7);
  ctx.lineTo(-78 - u * 36, 3);
  ctx.stroke();
  ctx.restore();

  ctx.rotate(tilt);
  ctx.fillStyle = PALETTE.paper;
  ctx.strokeStyle = PALETTE.espresso;
  ctx.lineWidth = 1.45;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-27, -3);
  ctx.lineTo(29, -3);
  ctx.lineTo(18, 9);
  ctx.lineTo(-18, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(140, 115, 91, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-18, 9);
  ctx.lineTo(18, 9);
  ctx.lineTo(12, 3);
  ctx.lineTo(-14, 3);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PALETTE.paper;
  ctx.beginPath();
  ctx.moveTo(-12, -3);
  ctx.lineTo(0, -22);
  ctx.lineTo(13, -3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = PALETTE.sepiaDark;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(0, 9);
  ctx.stroke();

  ctx.restore();
}

// Tracked minimalist serif typography (guarantees exact spacing across browsers)
function drawTrackedText(ctx, text, x, y, tracking = 10) {
  let cursor = x;
  for (const ch of text) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + (ch === ' ' ? tracking * 0.35 : tracking);
  }
}

export async function boot(canvas) {
  const W = innerWidth, H = innerHeight, K = W / DESIGN_W;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';

  // Reusable offscreen layer for seamless memory cross-dissolves without internal alpha-reset artifacts
  const blendCanvas = document.createElement('canvas');
  blendCanvas.width = W;
  blendCanvas.height = H;
  const bCtx = blendCanvas.getContext('2d');
  bCtx.imageSmoothingQuality = 'high';

  await Promise.all([
    document.fonts.load('400 74px Display'),
    document.fonts.load('400 italic 74px Display'),
    document.fonts.load('500 24px UI'),
  ]);

  const [plan, beats, clipManifest] = await Promise.all([
    getJSON('plan.json'),
    getJSONOptional('beats.json'),
    getJSONOptional('prep/clips.json'),
  ]);
  const S = Object.fromEntries(plan.shots.map(s => [s.id, s]));
  const DUR = plan.duration;

  // Load all 14 Nano Banana 2K plates gracefully
  const imageIds = [
    's01_jetty_wide', 's02_paper_boat_hands', 's03_skiff_departure',
    's04_autumn_wind', 's05_autumn_lantern_wide', 's06_winter_snow',
    's07_winter_stillness', 's08_spring_thaw', 's09_elder_jetty_walk',
    's10_tidal_flat_boat', 's11_rowboat_curl', 's12_reunion_mist',
    's13_walk_into_light', 's14_coda_paper_boat',
  ];
  const imgs = Object.fromEntries(
    await Promise.all(imageIds.map(async id => [id, await loadImageOptional(`assets/gen/images/${id}.jpg`)]))
  );

  const clipSpecs = {
    c01_paper_boat: { start: S.s02.start, seconds: 6, filter: 'none' },
    c02_skiff_rowing: { start: S.s03.start, seconds: 8, filter: 'none' },
    c03_autumn_flutter: { start: S.s04.start, seconds: 8, filter: 'none' },
    c04_winter_waiting: { start: S.s06.start, seconds: 8, filter: 'none' },
    c05_elder_walk: { start: S.s09.start, seconds: 8, filter: 'none' },
    c06_boat_rest: { start: S.s11.start, seconds: 8, maxFrame: 144, holdZoom: 1.02, filter: 'none' },
    c07_reunion_rise: { start: S.s12.start, seconds: 8, maxFrame: 147, holdZoom: 1.02, filter: 'none' },
    c08_together_horizon: { start: S.s13.start, seconds: 8, maxFrame: 168, holdZoom: 1.015, filter: 'none' },
  };
  const clipSeqs = {};
  for (const [cid, spec] of Object.entries(clipSpecs)) {
    const info = clipManifest?.[cid];
    const count = info?.count ?? 0;
    const cappedCount = spec.maxFrame ? Math.min(count, spec.maxFrame + 1) : count;
    if (cappedCount > 0) {
      clipSeqs[cid] = sequence({
        url: i => `prep/clips/${cid}/f${pad(i, 3)}.jpg`,
        count: cappedCount,
        fps: info?.fps ?? 24,
        start: spec.start,
      });
    }
  }

  // Timing cues snapped to measured beats.json hits/downbeats where available
  const T = {
    shots: Object.fromEntries(plan.shots.map(s => [s.id, [s.start, s.end]])),
    acts: { act1: [0, 24], act2: [24, 68], act3: [68, 110], coda: [110, 120] },
    act1Hits: beats?.hits?.filter(h => h < 24) ?? [0.53, 7.35, 13.87, 21.82],
    celloEntry: 24.5551,
    ripplesSettle: [21.5, 24.0],
    geeseCross: [58.433, 67.1057],
    dissolves: {
      s11_s12: [90.2, 92.8],
      s12_s13: [98.4, 100.5],
    },
    codaBoat: [110.318, 118.4102],
    title: [111.0727, 118.4102],
    paperFadeOut: [118.4102, 120.0],
  };
  window.TIMING = T;

  async function drawClipOrFallback(targetCtx, cid, fallbackImgId, t, t0, t1, kbOpts) {
    const seq = clipSeqs[cid];
    const spec = clipSpecs[cid];
    if (seq) {
      try {
        const capSec = spec.maxFrame ? spec.maxFrame / seq.fps : spec.seconds - 1 / seq.fps;
        const holdU = t > t0 + capSec ? smooth(win(t, t0 + capSec, t1)) : 0;
        const zoom = spec.holdZoom ? lerp(1.0, spec.holdZoom, holdU) : 1.0;
        const frame = await seq.at(clamp(t, t0, t0 + capSec));
        targetCtx.save();
        if (spec.filter && spec.filter !== 'none') targetCtx.filter = spec.filter;
        cover(targetCtx, frame, 0, 0, DESIGN_W, DESIGN_H, { zoom });
        targetCtx.restore();
        return;
      } catch {
        // Fall back gracefully to approved first_frame still
      }
    }
    const img = imgs[fallbackImgId];
    if (img) {
      kenBurns(targetCtx, img, t, t0, t1, [0, 0, DESIGN_W, DESIGN_H], kbOpts);
    }
  }

  function drawTitle(targetCtx, t) {
    const [a, b] = T.title;
    if (t < a || t > DUR) return;
    const enter = easeOut(win(t, a, a + 1.4));
    const exit = 1 - smooth(win(t, b, DUR - 0.15));
    const alpha = clamp(enter * exit) * 0.86;
    if (alpha <= 0.005) return;

    targetCtx.save();
    targetCtx.globalAlpha = alpha;
    targetCtx.fillStyle = PALETTE.espresso;
    targetCtx.font = '400 72px Display';
    targetCtx.textBaseline = 'alphabetic';
    const tx = DESIGN_W * 0.16;
    const ty = DESIGN_H * 0.27 + (1 - enter) * 12;
    drawTrackedText(targetCtx, 'STILL WATER', tx, ty, 11);
    targetCtx.restore();
  }

  // Render a single shot ID into targetCtx (already scaled by K) at timeline time t
  async function drawShot(targetCtx, id, t) {
    if (id === 's01') {
      if (imgs.s01_jetty_wide) {
        kenBurns(targetCtx, imgs.s01_jetty_wide, t, S.s01.start, S.s01.end, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.00, z1: 1.055, from: [0.48, 0.52], to: [0.52, 0.54], ease: smooth,
        });
      }
      drawMistLayers(targetCtx, t, { seed: 11, count: 6, yMin: 0.48, yMax: 0.64, vx: -16, alpha: 0.16 });
      drawWaterShimmer(targetCtx, t, { seed: 12, yMin: 0.68, yMax: 0.90, count: 14, alpha: 0.14 });
    } else if (id === 's02') {
      await drawClipOrFallback(targetCtx, 'c01_paper_boat', 's02_paper_boat_hands', t, S.s02.start, S.s02.end, {
        z0: 1.01, z1: 1.05, from: [0.50, 0.50], to: [0.50, 0.52], ease: smooth,
      });
    } else if (id === 's03') {
      await drawClipOrFallback(targetCtx, 'c02_skiff_rowing', 's03_skiff_departure', t, S.s03.start, S.s03.end, {
        z0: 1.00, z1: 1.045, from: [0.46, 0.52], to: [0.56, 0.50], ease: smooth,
      });
      drawMistLayers(targetCtx, t, { seed: 14, count: 5, yMin: 0.40, yMax: 0.66, vx: -12, alpha: 0.20 });
      if (t >= T.ripplesSettle[0]) {
        const mistVeil = smooth(win(t, T.ripplesSettle[0], 23.5)) * 0.90;
        targetCtx.save();
        const mistGrad = targetCtx.createLinearGradient(DESIGN_W * 0.50, 0, DESIGN_W * 0.78, 0);
        mistGrad.addColorStop(0, 'rgba(235, 227, 211, 0)');
        mistGrad.addColorStop(0.55, `rgba(235, 227, 211, ${mistVeil * 0.65})`);
        mistGrad.addColorStop(1, `rgba(235, 227, 211, ${mistVeil})`);
        targetCtx.fillStyle = mistGrad;
        targetCtx.fillRect(DESIGN_W * 0.50, DESIGN_H * 0.25, DESIGN_W * 0.50, DESIGN_H * 0.68);
        targetCtx.restore();
        drawWaterRipples(targetCtx, t, T.ripplesSettle[0], T.ripplesSettle[1], DESIGN_W * 0.83, DESIGN_H * 0.78, 0.95);
      }
    } else if (id === 's04') {
      await drawClipOrFallback(targetCtx, 'c03_autumn_flutter', 's04_autumn_wind', t, S.s04.start, S.s04.end, {
        z0: 1.00, z1: 1.04, from: [0.48, 0.52], to: [0.52, 0.52], ease: smooth,
      });
      drawSepiaLeaves(targetCtx, t, { seed: 37, count: 18, vx: 155, vy: 28, alpha: 0.62 });
    } else if (id === 's05') {
      const kbU = smooth(win(t, S.s05.start, S.s05.end));
      const kbZoom = lerp(1.06, 1.00, kbU), kbFx = lerp(0.52, 0.50, kbU), kbFy = lerp(0.52, 0.50, kbU);
      if (imgs.s05_autumn_lantern_wide) {
        kenBurns(targetCtx, imgs.s05_autumn_lantern_wide, t, S.s05.start, S.s05.end, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.06, z1: 1.00, from: [0.52, 0.52], to: [0.50, 0.50], ease: smooth,
        });
      }
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'multiply';
      targetCtx.fillStyle = `rgba(140, 115, 91, ${lerp(0.02, 0.10, kbU)})`;
      targetCtx.fillRect(0, 0, DESIGN_W, DESIGN_H);
      targetCtx.restore();
      const [lx, ly] = imgs.s05_autumn_lantern_wide
        ? coverPoint(imgs.s05_autumn_lantern_wide, kbZoom, kbFx, kbFy, 0.597, 0.654)
        : [DESIGN_W * 0.597, DESIGN_H * 0.654];
      drawLanternPulse(targetCtx, lx, ly, t, 0.44);
      drawSepiaLeaves(targetCtx, t, { seed: 41, count: 16, vx: 120, vy: 20, alpha: 0.52 });
    } else if (id === 's06') {
      await drawClipOrFallback(targetCtx, 'c04_winter_waiting', 's06_winter_snow', t, S.s06.start, S.s06.end, {
        z0: 1.00, z1: 1.045, from: [0.50, 0.52], to: [0.51, 0.53], ease: smooth,
      });
      drawWinterSnow(targetCtx, t, { seed: 47, alpha: 0.58 });
    } else if (id === 's07') {
      if (imgs.s07_winter_stillness) {
        kenBurns(targetCtx, imgs.s07_winter_stillness, t, S.s07.start, S.s07.end, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.00, z1: 1.045, from: [0.50, 0.54], to: [0.50, 0.47], ease: smooth,
        });
      }
      const snowFade = lerp(0.86, 0.50, smooth(win(t, 54.5, S.s07.end)));
      drawMistLayers(targetCtx, t, { seed: 53, count: 5, yMin: 0.60, yMax: 0.76, vx: -10, alpha: 0.18, color: PALETTE.paleBlue });
      drawWinterSnow(targetCtx, t, { seed: 59, alpha: snowFade });
    } else if (id === 's08') {
      if (imgs.s08_spring_thaw) {
        kenBurns(targetCtx, imgs.s08_spring_thaw, t, S.s08.start, S.s08.end, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.05, z1: 1.00, from: [0.50, 0.56], to: [0.50, 0.44], ease: smooth,
        });
      }
      drawMistLayers(targetCtx, t, { seed: 61, count: 7, yMin: 0.50, yMax: 0.76, vx: 12, vy: -9, alpha: 0.25 });
      drawWaterShimmer(targetCtx, t, { seed: 64, yMin: 0.66, yMax: 0.90, count: 14, alpha: 0.16 });
      drawGeeseV(targetCtx, t, T.geeseCross[0], T.geeseCross[1]);
    } else if (id === 's09') {
      await drawClipOrFallback(targetCtx, 'c05_elder_walk', 's09_elder_jetty_walk', t, S.s09.start, S.s09.end, {
        z0: 1.00, z1: 1.04, from: [0.45, 0.54], to: [0.55, 0.54], ease: smooth,
      });
      drawMistLayers(targetCtx, t, { seed: 69, count: 4, yMin: 0.48, yMax: 0.72, vx: -10, alpha: 0.16 });
    } else if (id === 's10') {
      if (imgs.s10_tidal_flat_boat) {
        kenBurns(targetCtx, imgs.s10_tidal_flat_boat, t, S.s10.start, S.s10.end, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.05, z1: 1.00, from: [0.44, 0.52], to: [0.54, 0.50], ease: smooth,
        });
      }
      drawMistLayers(targetCtx, t, { seed: 77, count: 6, yMin: 0.44, yMax: 0.70, vx: 14, alpha: 0.20 });
      drawWaterShimmer(targetCtx, t, { seed: 79, yMin: 0.62, yMax: 0.90, count: 16, alpha: 0.16 });
    } else if (id === 's11') {
      await drawClipOrFallback(targetCtx, 'c06_boat_rest', 's11_rowboat_curl', t, S.s11.start, S.s11.end, {
        z0: 1.00, z1: 1.04, from: [0.50, 0.52], to: [0.50, 0.54], ease: smooth,
      });
      // Soft sky wash across y < 0.45 after 90.0 s to keep sky clean during dreamy dissolve
      if (t >= 90.0) {
        const skyWash = smooth(win(t, 90.0, 92.8)) * 0.55;
        targetCtx.save();
        const sg = targetCtx.createLinearGradient(0, 0, 0, DESIGN_H * 0.48);
        sg.addColorStop(0, `rgba(239, 236, 228, ${skyWash})`);
        sg.addColorStop(0.65, `rgba(200, 214, 222, ${skyWash * 0.45})`);
        sg.addColorStop(1, 'rgba(239, 236, 228, 0)');
        targetCtx.fillStyle = sg;
        targetCtx.fillRect(0, 0, DESIGN_W, DESIGN_H * 0.48);
        targetCtx.restore();
      }
      drawMistLayers(targetCtx, t, { seed: 85, count: 4, yMin: 0.48, yMax: 0.76, vx: -8, alpha: 0.18 });
    } else if (id === 's12') {
      await drawClipOrFallback(targetCtx, 'c07_reunion_rise', 's12_reunion_mist', t, S.s12.start, S.s12.end, {
        z0: 1.03, z1: 1.00, from: [0.52, 0.50], to: [0.48, 0.50], ease: smooth,
      });
      drawMistLayers(targetCtx, t, { seed: 93, count: 7, yMin: 0.36, yMax: 0.74, vx: 18, alpha: 0.24 });
      if (t >= 98.4) {
        const softVeil = smooth(win(t, 98.4, 100.5)) * 0.22;
        targetCtx.save();
        targetCtx.fillStyle = `rgba(239, 236, 228, ${softVeil})`;
        targetCtx.fillRect(0, 0, DESIGN_W, DESIGN_H);
        targetCtx.restore();
      }
    } else if (id === 's13') {
      await drawClipOrFallback(targetCtx, 'c08_together_horizon', 's13_walk_into_light', t, S.s13.start, S.s13.end, {
        z0: 1.00, z1: 1.045, from: [0.50, 0.54], to: [0.50, 0.47], ease: smooth,
      });
      drawMistLayers(targetCtx, t, { seed: 101, count: 6, yMin: 0.38, yMax: 0.68, vx: -10, alpha: 0.22 });
    } else if (id === 's14') {
      if (imgs.s14_coda_paper_boat) {
        kenBurns(targetCtx, imgs.s14_coda_paper_boat, t, S.s14.start, DUR, [0, 0, DESIGN_W, DESIGN_H], {
          z0: 1.035, z1: 1.00, from: [0.48, 0.52], to: [0.50, 0.50], ease: easeInOut,
        });
      }
      drawWaterShimmer(targetCtx, t, { seed: 112, yMin: 0.68, yMax: 0.92, count: 14, alpha: 0.14 });
      drawPaperBoat(targetCtx, t, T.codaBoat[0], T.codaBoat[1]);
      drawTitle(targetCtx, t);
    }
  }

  async function drawCrossDissolve(fromId, toId, t, a, b) {
    await drawShot(ctx, fromId, t);
    const mix = smooth(win(t, a, b));
    if (mix <= 0.001) return;
    bCtx.setTransform(1, 0, 0, 1, 0, 0);
    bCtx.clearRect(0, 0, W, H);
    bCtx.setTransform(K, 0, 0, K, 0, 0);
    await drawShot(bCtx, toId, t);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = mix;
    ctx.drawImage(blendCanvas, 0, 0);
    ctx.restore();
    ctx.setTransform(K, 0, 0, K, 0, 0);
  }

  async function draw(t) {
    t = clamp(t, 0, DUR);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(K, 0, 0, K, 0, 0);

    const activeShot = plan.shots.find(s => t >= s.start && t < s.end) || plan.shots[plan.shots.length - 1];
    const [d11a, d11b] = T.dissolves.s11_s12;
    const [d12a, d12b] = T.dissolves.s12_s13;

    if (t >= d11a && t < d11b) {
      await drawCrossDissolve('s11', 's12', t, d11a, d11b);
    } else if (t >= d12a && t < d12b) {
      await drawCrossDissolve('s12', 's13', t, d12a, d12b);
    } else {
      await drawShot(ctx, activeShot.id, t);
    }

    // Full luminous warm archival paper breath hiding the s13 -> s14 cut without cloud/jetty ghosting
    let paperBreath = 0;
    if (t >= 108.0 && t < 110.2) {
      paperBreath = smooth(win(t, 108.0, 109.6)) * 0.98;
    } else if (t >= 110.2 && t <= 111.5) {
      paperBreath = (1 - smooth(win(t, 110.2, 111.4))) * 0.98;
    }
    if (paperBreath > 0.001) {
      paperDip(ctx, W, H, paperBreath);
    }

    // ---- Shared archival grade, paper-ground fades, and 12 fps paper boil ----
    applyHandTintedGrade(ctx, W, H, t, activeShot?.method?.startsWith('video'));

    const openFade = 1 - smooth(win(t, 0.0, 0.75));
    const closeFade = smooth(win(t, T.paperFadeOut[0], T.paperFadeOut[1]));
    const fadeAmt = Math.max(openFade, closeFade);
    if (fadeAmt > 0.001) {
      paperDip(ctx, W, H, fadeAmt);
      grain(ctx, W, H, t, 12, 0.025 * fadeAmt);
      paperBoil(ctx, W, H, t, 0.14 * fadeAmt);
    }
  }

  window.seek = async t => {
    await draw(t);
    return true;
  };
  await draw(0);
  window.__ready = true;

  if (!navigator.webdriver) {
    const t0 = performance.now();
    const loop = async () => {
      await draw(((performance.now() - t0) / 1000) % DUR);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
