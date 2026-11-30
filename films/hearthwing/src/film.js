// Hearthwing — deterministic 24 fps theatrical anime studio-hybrid compositor.
// window.seek(t) paints frame t from scratch; zero carried state; seeded noise only.
import {
  getJSON, loadImage, sequence, cover, kenBurns, keyed, win, smooth, easeInOut, easeOut, lerp, clamp,
  spring, SPRINGS, dip, vignette, grain, pad, mulberry32,
} from './layers.js';

const DESIGN_W = 1920, DESIGN_H = 1080;
const DRAFT = new URLSearchParams(location.search).has('draft');

// Lightning timestamps synced with Blender point lights and audio.py thunder strikes
const LIGHTNING_T = [26.8, 29.1, 30.8];

function lightningEnv(t) {
  let peak = 0;
  for (const lt of LIGHTNING_T) {
    const dt = t - lt;
    if (dt >= -0.04 && dt <= 0.45) {
      const a = Math.exp(-Math.pow(dt / 0.055, 2));
      const b = 0.65 * Math.exp(-Math.pow((dt - 0.14) / 0.07, 2));
      peak = Math.max(peak, a + b);
    }
  }
  return clamp(peak, 0, 1);
}

// Deterministic cel-shaded snow/ash/ember particles (pure function of t)
function drawParticles(ctx, t, {
  seed = 101, count = 80, vx = -220, vy = 110, sizeMin = 2, sizeMax = 6,
  color = '#eef4ff', streak = 0, alpha = 0.65, glowColor = null,
}) {
  const rnd = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x0 = rnd() * DESIGN_W;
    const y0 = rnd() * DESIGN_H;
    const depth = 0.4 + rnd() * 0.9;
    const phase = rnd() * Math.PI * 2;
    const sz = lerp(sizeMin, sizeMax, rnd()) * depth;
    const px = ((x0 + vx * depth * t + Math.sin(t * 1.4 + phase) * 28 * depth) % (DESIGN_W + 120) + (DESIGN_W + 120)) % (DESIGN_W + 120) - 60;
    const py = ((y0 + vy * depth * t + Math.cos(t * 1.1 + phase) * 18 * depth) % (DESIGN_H + 120) + (DESIGN_H + 120)) % (DESIGN_H + 120) - 60;
    const a = alpha * (0.45 + 0.55 * depth) * (0.7 + 0.3 * Math.sin(t * 4.0 + phase));
    ctx.globalAlpha = clamp(a, 0, 1);

    if (glowColor) {
      const g = ctx.createRadialGradient(px, py, 0, px, py, sz * 4.2);
      g.addColorStop(0, glowColor);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, sz * 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (streak > 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, sz * 0.48);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - vx * streak * depth, py - vy * streak * depth);
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, sz, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Tracked 2D cel-shaded anime dragon flame (overlapping billowing Ghibli / Trigger fire tongues & sparks)
function drawCelFireRibbon(ctx, origin, dirX, dirY, length, strength, t, seed = 77) {
  if (!origin || strength <= 0.01) return;
  const [ox, oy] = origin;
  const perpX = -dirY, perpY = dirX;
  const ang = Math.atan2(dirY, dirX);
  const count = 34;

  // Deterministic flowing flame puffs moving continuously outward along the jet
  const puffs = [];
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(seed * 31 + i * 97);
    const speed = 1.65 + rnd() * 0.55;
    const u = ((t * speed + i / count + rnd() * 0.15) % 1.0);
    const env = Math.sin(Math.pow(u, 0.55) * Math.PI);
    const curl = Math.sin(u * 8.5 - t * 14.0 + i * 0.7) * (10 + u * 52) * strength;
    const spread = (rnd() - 0.5) * (18 + u * 86) * strength;
    const dist = u * length * (0.65 + 0.35 * strength);
    const px = ox + dirX * dist + perpX * (curl + spread);
    const py = oy + dirY * dist + perpY * (curl + spread) - u * u * 34 * strength; // fire rises slightly
    const rx = (18 + u * 72) * (0.55 + 0.55 * env) * strength * (0.75 + 0.5 * rnd());
    const ry = rx * (0.48 + 0.25 * rnd());
    puffs.push({ x: px, y: py, rx, ry, u, rot: ang + (rnd() - 0.5) * 0.45, env });
  }
  puffs.sort((a, b) => b.u - a.u); // draw tail embers first, hottest muzzle core on top

  ctx.save();
  // 1. Warm additive atmospheric forge bloom around the flame plume
  ctx.globalCompositeOperation = 'screen';
  const bx = ox + dirX * length * 0.38, by = oy + dirY * length * 0.38;
  const bloom = ctx.createRadialGradient(bx, by, 14, bx, by, length * 0.72);
  bloom.addColorStop(0, `rgba(255, 168, 56, ${0.52 * strength})`);
  bloom.addColorStop(0.45, `rgba(235, 76, 22, ${0.24 * strength})`);
  bloom.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  ctx.globalCompositeOperation = 'source-over';

  // 2. Outer crimson-vermilion billowing flame silhouettes (clean cel edge, no chunky worm border)
  for (const p of puffs) {
    ctx.globalAlpha = clamp((1 - p.u * 0.72) * 0.92 * strength, 0, 1);
    ctx.fillStyle = p.u > 0.72 ? '#a82818' : '#d63d1a';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx * 1.15, p.ry * 1.12, p.rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Bright fiery amber-orange mid-tongues
  for (const p of puffs) {
    if (p.u > 0.86) continue;
    ctx.globalAlpha = clamp((1 - p.u * 0.78) * 0.96 * strength, 0, 1);
    ctx.fillStyle = '#f88b26';
    ctx.beginPath();
    ctx.ellipse(p.x - dirX * p.rx * 0.14, p.y - dirY * p.rx * 0.14, p.rx * 0.78, p.ry * 0.74, p.rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Blinding cream-gold incandescent core concentrated near dragon jaws
  for (const p of puffs) {
    if (p.u > 0.56) continue;
    ctx.globalAlpha = clamp((1 - p.u * 1.55) * strength, 0, 1);
    ctx.fillStyle = '#fff5c8';
    ctx.beginPath();
    ctx.ellipse(p.x - dirX * p.rx * 0.2, p.y - dirY * p.rx * 0.2, p.rx * 0.48, p.ry * 0.44, p.rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Detached incandescent sparks & ember flecks dancing around the plume
  const srnd = mulberry32(seed + Math.floor(t * 24) * 13);
  ctx.globalAlpha = 0.9 * strength;
  for (let k = 0; k < 28; k++) {
    const u = 0.12 + srnd() * 0.95;
    const dist = u * length * 1.1;
    const sx = ox + dirX * dist + perpX * (srnd() - 0.5) * (40 + u * 160);
    const sy = oy + dirY * dist + perpY * (srnd() - 0.5) * (40 + u * 160) - u * 40;
    const sr = (2.0 + srnd() * 5.5) * strength;
    ctx.fillStyle = k % 3 === 0 ? '#fff6cc' : '#ff9832';
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr * 2.1, sr * 0.65, ang + (srnd() - 0.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Warm cel shrine beacon glow (used in Dusk cliff lantern, Dusk extreme wide, and Night constellation)
function drawBeaconGlow(ctx, x, y, radius, intensity, t, seed = 1) {
  if (intensity <= 0.01) return;
  const flick = 0.88 + 0.12 * Math.sin(t * 11.3 + seed * 4.1) + 0.06 * Math.sin(t * 23.7 + seed);
  const r = radius * flick * intensity;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.8);
  g.addColorStop(0, `rgba(255, 240, 175, ${0.95 * intensity})`);
  g.addColorStop(0.22, `rgba(255, 152, 48, ${0.65 * intensity})`);
  g.addColorStop(0.6, `rgba(218, 72, 22, ${0.22 * intensity})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 3.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff8dc';
  ctx.beginPath();
  ctx.arc(x, y, Math.max(2.2, r * 0.24), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Tracked glowing ember ribbon trailing behind a flying dragon
function drawEmberTrail(ctx, trackArr, frameIdx, color = '#ffaa44', core = '#fff2c2', width = 8, count = 26) {
  if (!trackArr || !trackArr.length) return;
  ctx.save();
  for (let k = 0; k < count; k++) {
    const idx = frameIdx - k;
    if (idx < 0 || idx >= trackArr.length) continue;
    const pt = trackArr[idx];
    if (!pt || pt[2] <= 0) continue;
    const u = 1 - k / count;
    const x = pt[0] * DESIGN_W, y = pt[1] * DESIGN_H;
    const rnd = mulberry32(9000 + idx * 17 + k);
    const jx = (rnd() - 0.5) * (1 - u) * 26;
    const jy = (rnd() - 0.5) * (1 - u) * 26 - (1 - u) * 10;
    const r = Math.max(1.5, width * u * (0.65 + 0.5 * rnd()));
    ctx.globalAlpha = u * 0.72;
    ctx.fillStyle = k < 6 ? core : color;
    ctx.beginPath();
    ctx.arc(x + jx, y + jy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export async function boot(canvas) {
  const W = innerWidth, H = innerHeight, K = W / DESIGN_W;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';

  await Promise.all([
    document.fonts.load('600 112px Display'),
    document.fonts.load('500 28px UI'),
  ]);

  const plan = await getJSON('plan.json');
  const S = Object.fromEntries(plan.shots.map(s => [s.id, s]));
  const DUR = plan.duration;

  // Load 6 Nano Banana 2.1 gouache matte plates
  const [bgDawn, bgValley, bgStorm, bgStormBreak, bgDusk, bgNight] = await Promise.all([
    loadImage('assets/gen/images/bg_dawn.jpg'),
    loadImage('assets/gen/images/bg_valley.jpg'),
    loadImage('assets/gen/images/bg_storm.jpg'),
    loadImage('assets/gen/images/bg_storm_break.jpg'),
    loadImage('assets/gen/images/bg_dusk_wide.jpg'),
    loadImage('assets/gen/images/bg_night.jpg'),
  ]);

  // Load 3D screen-space tracks exported from Blender (optional graceful fallback before bake)
  let tracks = null;
  try { tracks = await getJSON('prep/tracks.json'); } catch { tracks = { tracks: {} }; }

  // Map film time t -> Blender sequence frame index (1-based: 1..1332)
  // Shots s01..s06 occupy frames 1..1020 (0..42.5s); s07_dusk_wide (42.5..47.0s) has 0 Blender frames;
  // s08_night_flight (47.0..60.0s) occupies frames 1021..1332.
  const bSeq1 = sequence({
    url: i => `prep/frames_1080/f${pad(i + 1)}.png`,
    count: 1020, fps: plan.fps, start: 0.0,
  });
  const bSeq2 = sequence({
    url: i => `prep/frames_1080/f${pad(1021 + i)}.png`,
    count: 312, fps: plan.fps, start: S.s08_night_flight.start,
  });

  function blenderFrameIndex(t) {
    if (t < S.s07_dusk_wide.start) return clamp(Math.floor(t * plan.fps + 1e-6), 0, 1019);
    if (t >= S.s08_night_flight.start) return 1020 + clamp(Math.floor((t - S.s08_night_flight.start) * plan.fps + 1e-6), 0, 311);
    return -1;
  }

  function trackPoint(name, fIdx) {
    const arr = tracks?.tracks?.[name];
    if (!arr || fIdx < 0 || fIdx >= arr.length) return null;
    const p = arr[fIdx];
    if (!p || p[2] <= 0) return null;
    return [p[0] * DESIGN_W, p[1] * DESIGN_H, p[2]];
  }

  window.TIMING = {
    dawn: [0, 13], valley: [13, 19.5], cloud_entry: [19.5, 25],
    squall: [25, 32], breakthrough: [32, 37], dusk_call: [37, 42.5],
    dusk_silence: [42.5, 47.0], night_flight: [47.0, 60.0],
    lightning: LIGHTNING_T,
  };

  function drawTitle(t) {
    const a = 55.8, b = 59.5;
    if (t < a || t > b) return;
    const u = spring(t - a, ...SPRINGS.heavy);
    const alpha = Math.min(win(t, a, a + 0.65), 1 - win(t, b - 0.65, b));
    ctx.save();
    ctx.globalAlpha = alpha;
    // Soft dark lower-left atmospheric scrim (full-canvas fill so gradient feathers to 0 with zero box edge!)
    const scGrad = ctx.createRadialGradient(260, DESIGN_H - 120, 40, 260, DESIGN_H - 120, 520);
    scGrad.addColorStop(0, 'rgba(8, 11, 24, 0.70)');
    scGrad.addColorStop(0.58, 'rgba(8, 11, 24, 0.28)');
    scGrad.addColorStop(1, 'rgba(8, 11, 24, 0)');
    ctx.fillStyle = scGrad;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    // Restrained off-center lower-left placement over the dark mountain ridge
    const tx = 112, ty = DESIGN_H - 132 + (1 - u) * 26;
    ctx.shadowColor = 'rgba(6, 9, 20, 0.92)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#fff5e0';
    ctx.font = '600 94px Display';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Hearthwing', tx, ty);
    ctx.fillStyle = '#ffaa44';
    ctx.fillRect(tx, ty + 20, 190 * u, 4);
    ctx.font = '500 22px UI';
    ctx.fillStyle = 'rgba(244, 236, 222, 0.88)';
    ctx.fillText('THE FLIGHT OF LANTERNS', tx, ty + 54);
    ctx.restore();
  }

  async function draw(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0c14';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(K, 0, 0, K, 0, 0);

    const fIdx = blenderFrameIndex(t);

    // =========================================================================
    // 1. PAINTED GOUACHE BACKGROUND LAYER (2.5D camera-matched motion)
    // =========================================================================
    if (t < S.s02_valley.start) {
      // Movement I — Dawn: crane rise & pullback matching Kagutsu waking
      kenBurns(ctx, bgDawn, t, 0, 13.0, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.15, z1: 1.01, from: [0.48, 0.62], to: [0.50, 0.44], ease: easeInOut,
      });
      // Soft golden dawn sunrise bloom at horizon
      const dawnGlow = 0.20 + 0.25 * smooth(win(t, 3.0, 11.5));
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(DESIGN_W * 0.74, DESIGN_H * 0.48, 40, DESIGN_W * 0.74, DESIGN_H * 0.48, 920);
      g.addColorStop(0, `rgba(255, 214, 146, ${dawnGlow})`);
      g.addColorStop(0.55, `rgba(244, 172, 108, ${dawnGlow * 0.35})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
      ctx.restore();
      drawParticles(ctx, t, { seed: 11, count: 55, vx: -150, vy: 55, sizeMin: 1.5, sizeMax: 3.6, color: '#fff3df', alpha: 0.45 });
    } else if (t < S.s03_cloud_entry.start) {
      // Movement II-A — Morning High Pass sweeping toward right-hand storm bank
      kenBurns(ctx, bgValley, t, 13.0, 19.5, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.02, z1: 1.14, from: [0.40, 0.56], to: [0.60, 0.46], ease: smooth,
      });
    } else if (t < S.s04_squall.start) {
      // Movement II-B — Tight tracking into storm bank on right
      kenBurns(ctx, bgValley, t, 19.5, 25.0, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.16, z1: 1.34, from: [0.66, 0.44], to: [0.80, 0.38], ease: easeInOut,
      });
      // Progressive slate storm-cast darkening as clouds swallow Kagutsu
      const cast = smooth(win(t, 21.0, 24.8));
      ctx.fillStyle = `rgba(22, 30, 48, ${0.52 * cast})`;
      ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    } else if (t < S.s05_breakthrough.start) {
      // Movement III-A — Inside the Storm Squall
      const lFlash = lightningEnv(t);
      const shX = Math.sin(t * 29.0) * 6 * (0.4 + 0.6 * lFlash);
      const shY = Math.cos(t * 23.0) * 5 * (0.4 + 0.6 * lFlash);
      ctx.save();
      ctx.translate(shX, shY);
      kenBurns(ctx, bgStorm, t, 25.0, 32.0, [-14, -14, DESIGN_W + 28, DESIGN_H + 28], {
        z0: 1.05, z1: 1.18, from: [0.46, 0.52], to: [0.56, 0.46], ease: smooth,
      });
      ctx.restore();
      // Internal cloud-pocket lightning illumination (localized radial glow, NEVER a flat flash)
      if (lFlash > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const lx = t < 28.0 ? DESIGN_W * 0.28 : (t < 30.0 ? DESIGN_W * 0.74 : DESIGN_W * 0.44);
        const ly = DESIGN_H * 0.32;
        const lg = ctx.createRadialGradient(lx, ly, 20, lx, ly, 980);
        lg.addColorStop(0, `rgba(232, 245, 255, ${0.82 * lFlash})`);
        lg.addColorStop(0.4, `rgba(135, 178, 235, ${0.38 * lFlash})`);
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
        ctx.restore();
      }
      drawParticles(ctx, t, { seed: 33, count: 140, vx: -920, vy: 420, sizeMin: 1.8, sizeMax: 4.5, color: '#dce9ff', streak: 0.042, alpha: 0.48 });
    } else if (t < S.s06_dusk_call.start) {
      // Movement III-B — Breakthrough above sunlit cloud tops
      kenBurns(ctx, bgStormBreak, t, 32.0, 37.0, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.18, z1: 1.02, from: [0.52, 0.64], to: [0.50, 0.42], ease: easeOut,
      });
      const sunBurst = smooth(win(t, 32.0, 33.4));
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const sg = ctx.createRadialGradient(DESIGN_W * 0.78, DESIGN_H * 0.32, 30, DESIGN_W * 0.78, DESIGN_H * 0.32, 1100);
      sg.addColorStop(0, `rgba(255, 232, 168, ${0.42 * sunBurst})`);
      sg.addColorStop(0.5, `rgba(255, 184, 96, ${0.18 * sunBurst})`);
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
      ctx.restore();
    } else if (t < S.s07_dusk_wide.start) {
      // Movement IV-A — Dusk Call on cliff shrine (locked serene camera during ma 41.0-42.5s)
      const uMove = smooth(win(t, 37.0, 40.9));
      cover(ctx, bgDusk, 0, 0, DESIGN_W, DESIGN_H, {
        zoom: lerp(1.18, 1.12, uMove), fx: lerp(0.32, 0.36, uMove), fy: lerp(0.46, 0.44, uMove),
      });
    } else if (t < S.s08_night_flight.start) {
      // Movement IV-B — HARD CUT ON DIGITAL SILENCE: Extreme Lonely Mountain Wide
      kenBurns(ctx, bgDusk, t, 42.5, 47.0, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.00, z1: 1.025, from: [0.50, 0.50], to: [0.51, 0.49], ease: smooth,
      });
      // One tiny solitary glowing beacon on the left crag peak
      drawBeaconGlow(ctx, DESIGN_W * 0.214, DESIGN_H * 0.478, 14, 0.95, t, 42);
      // Tiny dark silhouette of Kagutsu perched beside the flame
      ctx.save();
      ctx.fillStyle = '#181122';
      ctx.beginPath();
      ctx.ellipse(DESIGN_W * 0.204, DESIGN_H * 0.483, 12, 4.5, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Slow drifting valley twilight haze
      drawParticles(ctx, t, { seed: 44, count: 24, vx: -18, vy: -8, sizeMin: 2, sizeMax: 4, color: '#ffca82', alpha: 0.26 });

      // Three distant horizon sparks answering after digital silence (45.2s, 45.8s, 46.3s)
      const answers = [
        { t0: 45.15, x: 0.78, y: 0.415, col: '#b8dcff', core: '#ffffff' },  // Gale
        { t0: 45.75, x: 0.64, y: 0.455, col: '#ffbe66', core: '#fff5d6' },  // Bramble
        { t0: 46.25, x: 0.85, y: 0.375, col: '#ff7d40', core: '#fff0c8' },  // Spark
      ];
      for (let i = 0; i < answers.length; i++) {
        const a = answers[i];
        const u = easeOut(win(t, a.t0, a.t0 + 0.55));
        if (u > 0) {
          const driftX = (t - a.t0) * -18;
          const driftY = Math.sin((t - a.t0) * 5.0 + i) * 3.5;
          drawBeaconGlow(ctx, DESIGN_W * a.x + driftX, DESIGN_H * a.y + driftY, 7.5 + 3.5 * u, u, t, 70 + i);
        }
      }
    } else {
      // Movement V — Moonlit Night: Flight of Lanterns
      kenBurns(ctx, bgNight, t, 47.0, 60.0, [0, 0, DESIGN_W, DESIGN_H], {
        z0: 1.10, z1: 1.00, from: [0.47, 0.54], to: [0.50, 0.49], ease: easeInOut,
      });
      // Soft moonlight atmospheric aura around upper-right moon
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const mg = ctx.createRadialGradient(DESIGN_W * 0.79, DESIGN_H * 0.24, 30, DESIGN_W * 0.79, DESIGN_H * 0.24, 640);
      mg.addColorStop(0, 'rgba(205, 226, 255, 0.34)');
      mg.addColorStop(0.5, 'rgba(130, 162, 224, 0.12)');
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
      ctx.restore();

      // Winding constellation of mountain shrines igniting across the lower dark peaks (53.2s - 58.0s)
      const beacons = [
        [0.14, 0.865, 53.2], [0.24, 0.895, 53.8], [0.36, 0.845, 54.4],
        [0.49, 0.905, 55.0], [0.62, 0.860, 55.6], [0.76, 0.885, 56.2], [0.89, 0.835, 56.8],
      ];
      for (let i = 0; i < beacons.length; i++) {
        const [bx, by, bt] = beacons[i];
        const ign = easeOut(win(t, bt, bt + 0.75));
        if (ign > 0) drawBeaconGlow(ctx, DESIGN_W * bx, DESIGN_H * by, 14, ign, t, 200 + i);
      }
    }

    // =========================================================================
    // 2. BLENDER 3D RGBA DRAGON + SHRINE + CEL-CLOUD PASS
    // =========================================================================
    let bImg = null;
    try {
      if (bSeq1.active(t)) bImg = await bSeq1.at(t);
      else if (bSeq2.active(t)) bImg = await bSeq2.at(t);
    } catch {
      bImg = null; // Graceful fallback during BG-only look tests
    }
    if (bImg) {
      ctx.drawImage(bImg, 0, 0, DESIGN_W, DESIGN_H);
    }

    // =========================================================================
    // 3. SCREEN-TRACKED 2D CEL ANIME FX (Embers, Fire Breath, Snow, Lanterns)
    // =========================================================================
    if (fIdx >= 0) {
      const mouth = trackPoint('Kagutsu.mouth', fIdx);
      const chest = trackPoint('Kagutsu.chest', fIdx);
      const lanternFire = trackPoint('Shrine.fire', fIdx);

      // Dawn waking forge embers drifting from chest
      if (t >= 2.6 && t < 13.0) {
        drawEmberTrail(ctx, tracks?.tracks?.['Kagutsu.chest'], fIdx, '#ff9938', '#fff0b8', 6.5, 20);
        drawParticles(ctx, t, {
          seed: 19, count: 40, vx: -220, vy: -95, sizeMin: 1.8, sizeMax: 4.2,
          color: '#ffbe66', glowColor: 'rgba(255, 130, 40, 0.45)', alpha: 0.65 * win(t, 2.6, 5.0),
        });
      }

      // Storm driving foreground blizzard snow
      if (t >= 24.5 && t < 32.3) {
        const stA = Math.min(win(t, 24.5, 25.4), 1 - win(t, 31.8, 32.3));
        drawParticles(ctx, t, {
          seed: 39, count: 165, vx: -1350, vy: 580, sizeMin: 2.2, sizeMax: 5.5,
          color: '#e8f2ff', streak: 0.048, alpha: 0.62 * stA,
        });
      }

      // Storm Ceiling Breakthrough: Studio Trigger Cel Ribbon Fire Breath (32.6s - 35.6s)
      if (t >= 32.5 && t <= 35.8) {
        const fStr = Math.sin(win(t, 32.5, 35.8) * Math.PI);
        const orig = mouth ? [mouth[0] - 42, mouth[1] + 14] : [DESIGN_W * 0.56, DESIGN_H * 0.42];
        drawCelFireRibbon(ctx, orig, 0.88, -0.46, 800, fStr, t, 330);
        drawParticles(ctx, t, {
          seed: 35, count: 65, vx: 320, vy: -220, sizeMin: 2.2, sizeMax: 5.5,
          color: '#ffd98a', glowColor: 'rgba(255, 136, 36, 0.55)', alpha: 0.8 * fStr,
        });
      }

      // Dusk Shrine Brazier Ignition & Held Ma Glow (38.5s - 42.5s)
      if (t >= 38.4 && t < 42.5) {
        const bStr = Math.sin(win(t, 38.4, 40.3) * Math.PI);
        if (bStr > 0.01 && mouth && lanternFire) {
          const dx = lanternFire[0] - mouth[0], dy = lanternFire[1] - mouth[1];
          const dist = Math.hypot(dx, dy) || 1;
          drawCelFireRibbon(ctx, mouth, dx / dist, dy / dist, Math.min(dist * 1.05, 520), bStr * 0.62, t, 390);
        }
        const ign = easeOut(win(t, 39.0, 39.9));
        if (lanternFire && ign > 0) {
          drawBeaconGlow(ctx, lanternFire[0], lanternFire[1], 36, ign, t, 99);
        }
        // Gentle floating golden embers during the 1.5s ma stillness
        drawParticles(ctx, t, {
          seed: 41, count: 32, vx: -28, vy: -42, sizeMin: 1.8, sizeMax: 4.0,
          color: '#ffd485', glowColor: 'rgba(255, 148, 48, 0.45)', alpha: 0.58 * ign,
        });
      }

      // Night Flight of Lanterns: 4-Dragon Luminous Ember Trails & Sweeping Fire
      if (t >= 47.0) {
        drawEmberTrail(ctx, tracks?.tracks?.['Kagutsu.chest'], fIdx, '#ff9836', '#fff2be', 7.5, 28);
        drawEmberTrail(ctx, tracks?.tracks?.['Gale.chest'], fIdx, '#8fc8ff', '#eef8ff', 5.5, 24);
        drawEmberTrail(ctx, tracks?.tracks?.['Bramble.chest'], fIdx, '#88e09e', '#e8fff0', 6.0, 24);
        drawEmberTrail(ctx, tracks?.tracks?.['Spark.chest'], fIdx, '#ff6834', '#fff5b8', 6.5, 30);

        if (t >= 53.0 && t <= 56.8 && mouth) {
          const nStr = Math.sin(win(t, 53.0, 56.8) * Math.PI);
          drawCelFireRibbon(ctx, mouth, 0.55, 0.83, 460, nStr * 0.55, t, 540);
        }

        drawParticles(ctx, t, {
          seed: 55, count: 60, vx: -110, vy: -52, sizeMin: 1.5, sizeMax: 4.0,
          color: '#ffd68a', glowColor: 'rgba(255, 150, 52, 0.45)', alpha: 0.55,
        });
      }
    }

    // =========================================================================
    // 4. END TITLE & THEATRICAL FINISHING GRADE (24 Hz Grain + Vignette + Fades)
    // =========================================================================
    drawTitle(t);

    // Unified gentle warm-shadow cinematic color harmony
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    vignette(ctx, W, H, 0.30);
    grain(ctx, W, H, t, plan.fps, 0.042);
    // Clean fade-in from black at start and peaceful fade-out at end (ZERO dissolve on the Dusk hard cut!)
    dip(ctx, W, H, Math.max(1 - win(t, 0, 0.45), win(t, DUR - 0.85, DUR)));
  }

  window.seek = async t => { await draw(t); return true; };
  await draw(0);
  window.__ready = true;

  if (!navigator.webdriver) {
    const t0 = performance.now();
    const loop = async () => { await draw(((performance.now() - t0) / 1000) % DUR); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
}
