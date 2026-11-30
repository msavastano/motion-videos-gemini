// The Long Shore — 100% pure-code deterministic 24 fps 2D ink-and-charcoal animation.
// window.seek(t) paints frame t from scratch; zero carried state; seeded noise only.
import {
  getJSON, win, smooth, easeOut, lerp, clamp,
} from './layers.js';
import {
  DESIGN_W, DESIGN_H, PALETTE,
  inkPath, drawMirrorReflection, applyArchivalGrade, paperDip, mistBand,
} from './ink.js';
import {
  HORIZON_Y, WATER_Y, WILLOW_X, dikeY,
  drawSkyAndBay, drawEmbankment, drawWillow, drawTidalReeds,
  drawAutumnLeaves, drawInkRain, drawWinterSnow, drawMigratingBirds, drawRipples,
} from './world.js';
import {
  drawMan, drawWoman, drawBicycle, drawRowboat,
} from './figures.js';

// Subtle camera transform in 1920x1080 design space
function applyCamera(ctx, { zoom = 1, cx = DESIGN_W * 0.5, cy = DESIGN_H * 0.52 } = {}) {
  if (Math.abs(zoom - 1) < 1e-4 && Math.abs(cx - DESIGN_W * 0.5) < 0.5 && Math.abs(cy - DESIGN_H * 0.52) < 0.5) {
    return;
  }
  ctx.translate(DESIGN_W * 0.5, DESIGN_H * 0.52);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);
}

// Tracked minimalist serif typography (guarantees uniform kerning across browsers)
function drawTrackedText(ctx, text, x, y, tracking = 11) {
  let cursor = x;
  for (const ch of text) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + (ch === ' ' ? tracking * 0.35 : tracking);
  }
}

// Single dark falling leaf in Coda (s08) touching water at t = 111.5 s
function drawCodaLeaf(ctx, t, dropT0, touchT, endT) {
  if (t < dropT0 || t > endT) return;
  const u = clamp((t - dropT0) / Math.max(0.01, touchT - dropT0));
  const settled = t >= touchT;
  const xStart = 1265, yStart = 512;
  const xLand = 1388, yLand = WATER_Y + 18;

  const lx = settled
    ? xLand + (t - touchT) * 0.85
    : lerp(xStart, xLand, smooth(u)) + Math.sin(u * Math.PI * 3.0) * 22 * (1 - u * 0.5);
  const ly = settled
    ? yLand + Math.sin(t * 1.4) * 0.45
    : lerp(yStart, yLand, Math.pow(u, 1.12));
  const rot = settled ? -0.07 : Math.sin(u * Math.PI * 3.0) * 0.65 + u * 0.35;
  const fade = settled ? 1 - smooth(win(t, touchT + 4.8, endT)) : smooth(win(t, dropT0, dropT0 + 0.5));
  if (fade <= 0.01) return;

  // Clean 12 px slender tapered willow leaf silhouette (no blobby stroke)
  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate(rot);
  ctx.globalAlpha = fade * 0.92;
  ctx.fillStyle = PALETTE.espresso;
  ctx.beginPath();
  ctx.moveTo(-6.2, 0.8);
  ctx.bezierCurveTo(-2.2, -1.9, 2.4, -1.8, 6.4, -0.35);
  ctx.bezierCurveTo(2.4, 0.95, -2.0, 1.35, -6.2, 0.8);
  ctx.closePath();
  ctx.fill();

  // Delicate curved petiole stem & whisper midrib
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 0.55;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-8.2, 1.45);
  ctx.quadraticCurveTo(-3.0, 0.45, 5.2, -0.25);
  ctx.stroke();
  ctx.restore();
}

// Persistent winter snow footprints along embankment spline up to current foot position
function buildFootprints(startX, curX, step = 36) {
  const fps = [];
  for (let fx = startX; fx <= curX; fx += step) {
    const idx = Math.round((fx - startX) / step);
    const staggerY = idx % 2 === 0 ? 4 : 8;
    fps.push({
      x: fx,
      y: dikeY(fx, 'normal') + staggerY,
      alpha: 0.72,
      scale: 0.92,
    });
  }
  return fps;
}

// Embankment slope angle at x (radians)
function dikeSlope(x) {
  return Math.atan2(dikeY(x + 12, 'normal') - dikeY(x - 12, 'normal'), 24);
}

// Smooth warm archival paper breath centered on cut time tCut
function seamBreath(t, tCut, halfWin = 0.55, peak = 0.86) {
  const d = Math.abs(t - tCut);
  if (d >= halfWin) return 0;
  return smooth(1 - d / halfWin) * peak;
}

export async function boot(canvas) {
  const W = innerWidth, H = innerHeight, K = W / DESIGN_W;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';

  await Promise.all([
    document.fonts.load('400 68px Display'),
    document.fonts.load('400 italic 68px Display'),
    document.fonts.load('500 24px UI'),
  ]);

  const plan = await getJSON('plan.json');
  const S = Object.fromEntries(plan.shots.map(s => [s.id, s]));
  const DUR = plan.duration;

  const T = {
    shots: Object.fromEntries(plan.shots.map(s => [s.id, [s.start, s.end]])),
    codaLeafDrop: 106.8,
    codaLeafTouch: 111.5,
    codaRippleEnd: 116.8,
    title: [110.2, 118.2],
    paperFadeOut: [118.2, 120.0],
  };
  window.TIMING = T;

  function drawTitle(targetCtx, t) {
    const [a, b] = T.title;
    if (t < a || t > DUR) return;
    const enter = easeOut(win(t, a, a + 1.5));
    const exit = 1 - smooth(win(t, b, DUR - 0.15));
    const alpha = clamp(enter * exit) * 0.88;
    if (alpha <= 0.005) return;

    targetCtx.save();
    targetCtx.globalAlpha = alpha;
    targetCtx.fillStyle = PALETTE.espresso;
    targetCtx.font = '400 68px Display';
    targetCtx.textBaseline = 'alphabetic';
    const tx = 210;
    const ty = 265 + (1 - enter) * 12;
    drawTrackedText(targetCtx, 'THE LONG SHORE', tx, ty, 11);
    targetCtx.restore();
  }

  async function draw(t) {
    t = clamp(t, 0, DUR);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.setTransform(K, 0, 0, K, 0, 0);

    const willowY = dikeY(WILLOW_X, 'normal');

    if (t < S.s02.start) {
      // ---------------------------------------------------------------------
      // s01 (0.0–14.0 s): The Two Silhouettes & The Willow (still @ 6.0 s)
      // ---------------------------------------------------------------------
      applyCamera(ctx, { zoom: lerp(1.04, 1.00, smooth(win(t, 0, 5.0))), cx: 980, cy: 560 });

      drawSkyAndBay(ctx, t, { season: 'mist', mistAmount: 0.34, seed: 11 });
      const mooredX = 1326;
      const mooredY = WATER_Y;
      const boarding = t >= 12.2;
      const boardPhase = boarding ? clamp((t - 12.2) / 1.78, 0, 1) : 0;

      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'mist', wind: 0.14, leafDensity: 0.95, seed: 77 });
        drawRowboat(rCtx, mooredX, mooredY, t, { scale: 0.86, mode: 'floating', dir: 1, seed: 55 });
        if (boarding) {
          drawMan(rCtx, mooredX, mooredY, t, {
            scale: 0.86, pose: 'board', phase: boardPhase, dir: 1, wind: 0.14, seed: 11,
          });
        }
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.22, rippleAmp: 1.8, t, seed: 12 });

      drawEmbankment(ctx, t, { season: 'mist', seed: 101 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'mist', wind: 0.14, leafDensity: 0.95, seed: 77 });

      // Mooring tether gently untied & coiled back onto shoreline post (11.4–12.5 s)
      const postTopY = dikeY(1234, 'normal') - 18;
      if (t < 12.55) {
        const untieU = smooth(win(t, 11.4, 12.55));
        const tetherAlpha = 0.82 * (1 - untieU);
        const dropPt = [lerp(1260, 1242, untieU), lerp(mooredY - 19, postTopY + 18, untieU)];
        inkPath(ctx, [[1234, postTopY], [1245, postTopY + 11], dropPt], {
          t, seed: 19, width: 1.4, color: PALETTE.espresso, alpha: tetherAlpha, boil: 0.5, taper: false, doublePass: false,
        });
      }

      const girlX = 1094;
      drawWoman(ctx, girlX, dikeY(girlX, 'normal'), t, {
        scale: 0.86, age: 0.0, pose: 'stand', dir: 1, wind: 0.14, seed: 23,
      });

      if (!boarding) {
        drawRowboat(ctx, mooredX, mooredY, t, { scale: 0.86, mode: 'floating', dir: 1, seed: 55 });
        let manX = 1044;
        let manPose = 'stand';
        let manPhase = 0;
        if (t >= 3.0 && t < 9.4) {
          manX = lerp(1044, 1054, smooth(win(t, 3.0, 4.2)));
          manPose = 'kneel';
        } else if (t >= 9.4) {
          // Walk up cleanly to stern edge (1274.4 px matches pose:'board' phase=0) on neutral stride
          const wu = smooth(win(t, 9.4, 12.2));
          manX = lerp(1054, 1274.4, wu);
          manPose = 'walk';
          manPhase = (t - 9.4) * (4 * Math.PI / 2.8);
        }
        drawMan(ctx, manX, dikeY(manX, 'normal'), t, {
          scale: 0.86, pose: manPose, phase: manPhase, dir: 1, wind: 0.14, alpha: 1, seed: 11,
        });
      } else {
        // Step into skiff & settle onto rowing thwart pixel-identical to s02 pose:'row' phase=0
        drawRowboat(ctx, mooredX, mooredY, t, { scale: 0.86, mode: 'floating', dir: 1, layer: 'back', seed: 55 });
        drawMan(ctx, mooredX, mooredY, t, {
          scale: 0.86, pose: 'board', phase: boardPhase, dir: 1, wind: 0.14, alpha: 1, seed: 11,
        });
        drawRowboat(ctx, mooredX, mooredY, t, { scale: 0.86, mode: 'floating', dir: 1, layer: 'front', seed: 55 });
      }
    } else if (t < S.s03.start) {
      // ---------------------------------------------------------------------
      // s02 (14.0–28.0 s): Departure into Mist (still @ 20.0 s)
      // ---------------------------------------------------------------------
      const rowU = smooth(win(t, 14.0, 25.5));
      const mistAmt = lerp(0.36, 0.58, smooth(win(t, 14.0, 27.0)));
      applyCamera(ctx, { zoom: lerp(1.00, 1.03, rowU), cx: lerp(980, 1060, rowU), cy: 560 });

      drawSkyAndBay(ctx, t, { season: 'mist', mistAmount: mistAmt, seed: 13 });

      const boatX = lerp(1326, 1790, rowU);
      const boatY = lerp(WATER_Y, HORIZON_Y + 22, rowU);
      const boatScale = lerp(0.86, 0.56, rowU);
      const boatAlpha = 1 - smooth(win(t, 21.8, 25.4));
      const oarPhase = (t - 14.0) * 2.55;

      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'mist', wind: 0.12, leafDensity: 0.92, seed: 77 });
        if (boatAlpha > 0.02) {
          drawRowboat(rCtx, boatX, boatY, t, {
            scale: boatScale, mode: 'floating', dir: 1, oarPhase, rowing: true, alpha: boatAlpha, splash: false, seed: 55,
          });
          drawMan(rCtx, boatX, boatY, t, {
            scale: boatScale, pose: 'row', phase: oarPhase, dir: 1, wind: 0.12, alpha: boatAlpha, seed: 11,
          });
        }
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.21, rippleAmp: 2.0, t, seed: 22 });

      drawEmbankment(ctx, t, { season: 'mist', seed: 101 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'mist', wind: 0.12, leafDensity: 0.92, seed: 77 });

      const girlX = 1094;
      drawWoman(ctx, girlX, dikeY(girlX, 'normal'), t, {
        scale: 0.86, age: 0.0, pose: 'stand', dir: 1, wind: 0.12, seed: 23,
      });

      if (boatAlpha > 0.01) {
        drawRowboat(ctx, boatX, boatY, t, {
          scale: boatScale, mode: 'floating', dir: 1, oarPhase, rowing: true, alpha: boatAlpha, layer: 'back', seed: 55,
        });
        drawMan(ctx, boatX, boatY, t, {
          scale: boatScale, pose: 'row', phase: oarPhase, dir: 1, wind: 0.12, alpha: boatAlpha, seed: 11,
        });
        drawRowboat(ctx, boatX, boatY, t, {
          scale: boatScale, mode: 'floating', dir: 1, oarPhase, rowing: true, alpha: boatAlpha, layer: 'front', seed: 55,
        });
      }

      // Decelerating concentric wake ripples flattening back to mirror-glass
      drawRipples(ctx, t, 1520, WATER_Y + 4, {
        t0: 17.5, t1: 27.2, count: 5, maxRx: 175, color: PALETTE.sepiaDark, strength: 0.65,
      });
      drawRipples(ctx, t, 1690, HORIZON_Y + 26, {
        t0: 21.0, t1: 27.8, count: 4, maxRx: 140, color: PALETTE.sepiaDark, strength: 0.55,
      });
    } else if (t < S.s04.start) {
      // ---------------------------------------------------------------------
      // s03 (28.0–42.0 s): Autumn Headwind (still @ 35.0 s)
      // ---------------------------------------------------------------------
      const rideU = smooth(win(t, 28.0, 37.6));
      const windStr = 0.65 + Math.sin(t * 1.1) * 0.12;
      applyCamera(ctx, { zoom: lerp(1.12, 1.02, rideU), cx: lerp(860, 960, rideU), cy: 565 });

      drawSkyAndBay(ctx, t, { season: 'autumn', mistAmount: 0.28, seed: 31 });
      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'autumn', wind: windStr, leafDensity: 0.72, seed: 77 });
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.20, rippleAmp: 2.8, t, seed: 32 });

      drawEmbankment(ctx, t, { season: 'autumn', seed: 103 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'autumn', wind: windStr, leafDensity: 0.72, seed: 77 });

      const bikeScale = 0.87;
      if (t < 37.6) {
        const bx = lerp(310, 1055, rideU);
        const by = dikeY(bx, 'normal');
        const wheelRot = (bx - 310) / (21 * bikeScale);
        const tilt = dikeSlope(bx);
        drawBicycle(ctx, bx, by, t, { scale: bikeScale, wheelRot, tilt, dir: 1, seed: 41 });
        drawWoman(ctx, bx, by, t, {
          scale: bikeScale, age: 0.26, pose: 'pedal', phase: wheelRot, dir: 1, wind: -windStr, leanAngle: tilt, seed: 23,
        });
      } else {
        const parkX = 1068;
        drawBicycle(ctx, parkX, dikeY(parkX, 'normal'), t, {
          scale: bikeScale, wheelRot: 39, tilt: dikeSlope(parkX), leanAngle: 0.22, dir: 1, seed: 41,
        });
        const standX = lerp(1075, 1112, smooth(win(t, 37.6, 39.2)));
        drawWoman(ctx, standX, dikeY(standX, 'normal'), t, {
          scale: bikeScale, age: 0.26, pose: t < 39.0 ? 'walk' : 'stand', phase: (t - 37.6) * 4.5, dir: 1, wind: -windStr, seed: 23,
        });
      }

      drawAutumnLeaves(ctx, t, { count: 24, vx: -175, vy: 36, wind: 0.68, alpha: 0.76, seed: 37 });
    } else if (t < S.s05.start) {
      // ---------------------------------------------------------------------
      // s04 (42.0–56.0 s): Rain & Glassy Dusk (still @ 49.0 s)
      // ---------------------------------------------------------------------
      applyCamera(ctx, { zoom: lerp(1.00, 1.035, smooth(win(t, 42.0, 56.0))), cx: 970, cy: 560 });

      drawSkyAndBay(ctx, t, { season: 'dusk', mistAmount: 0.30, seed: 41 });
      drawMigratingBirds(ctx, t, { t0: 42.8, t1: 55.0, y0: 215, y1: 155, count: 7, alpha: 0.56, seed: 131 });

      const parkX = 1070;
      const womX = 1116;
      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'dusk', wind: 0.24, leafDensity: 0.48, seed: 77 });
        drawBicycle(rCtx, parkX, dikeY(parkX, 'normal'), t, {
          scale: 0.87, wheelRot: 12, tilt: dikeSlope(parkX), leanAngle: 0.24, dir: 1, seed: 41,
        });
        drawWoman(rCtx, womX, dikeY(womX, 'normal'), t, {
          scale: 0.87, age: 0.38, pose: 'stand', dir: 1, wind: -0.24, seed: 23,
        });
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.24, rippleAmp: 2.5, t, seed: 42 });

      drawEmbankment(ctx, t, { season: 'dusk', seed: 104 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'dusk', wind: 0.24, leafDensity: 0.48, seed: 77 });
      drawBicycle(ctx, parkX, dikeY(parkX, 'normal'), t, {
        scale: 0.87, wheelRot: 12, tilt: dikeSlope(parkX), leanAngle: 0.24, dir: 1, seed: 41,
      });
      drawWoman(ctx, womX, dikeY(womX, 'normal'), t, {
        scale: 0.87, age: 0.38, pose: 'stand', dir: 1, wind: -0.24, seed: 23,
      });

      drawInkRain(ctx, t, { count: 95, angle: -0.22, intensity: 0.92, waterY: WATER_Y, seed: 44 });
    } else if (t < S.s06.start) {
      // ---------------------------------------------------------------------
      // s05 (56.0–70.0 s): Stark Winter Snow (still @ 63.0 s)
      // ---------------------------------------------------------------------
      const walkU = smooth(win(t, 56.0, 68.8));
      const bx = lerp(340, 1055, walkU);
      const by = dikeY(bx, 'normal');
      const bikeScale = 0.88;
      const wheelRot = (bx - 340) / (21 * bikeScale);
      applyCamera(ctx, { zoom: lerp(1.10, 1.02, walkU), cx: lerp(860, 960, walkU), cy: 565 });

      drawSkyAndBay(ctx, t, { season: 'winter', mistAmount: 0.26, seed: 51 });
      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'winter', wind: 0.32, leafDensity: 0.03, snowCover: 0.95, seed: 77 });
      }, { axisY: WATER_Y, squash: 0.56, alpha: 0.16, rippleAmp: 1.6, t, seed: 52 });

      const footprints = buildFootprints(315, bx - 32, 36);
      drawEmbankment(ctx, t, { season: 'winter', snowCover: 1.0, footprints, seed: 105 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'winter', wind: 0.32, leafDensity: 0.03, snowCover: 0.95, seed: 77 });

      drawBicycle(ctx, bx, by, t, {
        scale: bikeScale, wheelRot, tilt: dikeSlope(bx), dir: 1, snowDust: 0.85, seed: 41,
      });
      drawWoman(ctx, bx, by, t, {
        scale: bikeScale,
        age: 0.65,
        pose: t < 68.8 ? 'pushBike' : 'stand',
        phase: (t - 56.0) * 3.6,
        dir: 1,
        wind: -0.32,
        leanAngle: dikeSlope(bx),
        dressFade: 0.12,
        seed: 23,
      });

      drawWinterSnow(ctx, t, { density: 1.05, wind: -28, alpha: 0.86, seed: 53 });
    } else if (t < S.s07.start) {
      // ---------------------------------------------------------------------
      // s06 (70.0–84.0 s): Spring Thaw & Aging (still @ 77.0 s)
      // ---------------------------------------------------------------------
      const walkU = smooth(win(t, 70.0, 82.8));
      const meltU = smooth(win(t, 70.0, 84.0));
      const tideRecede = lerp(0.06, 0.52, meltU);
      const mistAmt = lerp(0.42, 0.56, meltU);
      const wx = lerp(550, 1102, walkU);
      applyCamera(ctx, { zoom: lerp(1.06, 1.01, walkU), cx: lerp(900, 980, walkU), cy: 565 });

      drawSkyAndBay(ctx, t, { season: 'thaw', mistAmount: mistAmt, tideRecede, seed: 61 });
      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, {
          season: 'thaw', wind: 0.16, leafDensity: lerp(0.03, 0.10, meltU), snowCover: lerp(0.32, 0, win(t, 70, 78)), seed: 77,
        });
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.18 * (1 - tideRecede * 0.5), rippleAmp: 1.5, t, seed: 62 });

      drawEmbankment(ctx, t, { season: 'thaw', snowCover: 0.52, thawMelt: lerp(0.22, 0.94, meltU), seed: 106 });
      drawWillow(ctx, WILLOW_X, willowY, t, {
        season: 'thaw', wind: 0.16, leafDensity: lerp(0.03, 0.10, meltU), snowCover: lerp(0.32, 0, win(t, 70, 78)), seed: 77,
      });

      // Bicycle left behind beside the shore path
      const leftBikeX = 1054;
      drawBicycle(ctx, leftBikeX, dikeY(leftBikeX, 'normal'), t, {
        scale: 0.87, wheelRot: 8, tilt: dikeSlope(leftBikeX), leanAngle: 0.28, dir: 1, snowDust: lerp(0.18, 0, win(t, 70, 76)), seed: 41,
      });

      drawWoman(ctx, wx, dikeY(wx, 'normal'), t, {
        scale: 0.88,
        age: lerp(0.95, 1.0, win(t, 70, 75)),
        pose: t < 82.8 ? 'walk' : 'stand',
        phase: (t - 70.0) * 2.15,
        dir: 1,
        wind: -0.14,
        dressFade: 0.16,
        seed: 23,
      });
    } else if (t < S.s08.start) {
      // ---------------------------------------------------------------------
      // s07 (84.0–106.0 s): The Receded Sea & Reunion (still @ 96.0 s)
      // ---------------------------------------------------------------------
      const zoomIn = smooth(win(t, 84.0, 93.0));
      const zoomOut = smooth(win(t, 97.2, 105.2));
      const camZoom = lerp(1.02, 1.22, zoomIn) - 0.18 * zoomOut;
      const camCx = lerp(1030, 1245, smooth(win(t, 88.0, 95.5))) + lerp(0, 65, smooth(win(t, 97.5, 105.0)));
      const camCy = lerp(575, 622, zoomIn) - 28 * zoomOut;
      applyCamera(ctx, { zoom: camZoom, cx: camCx, cy: camCy });

      const mistSwirl = Math.sin(win(t, 92.2, 101.8) * Math.PI) * 0.34;
      drawSkyAndBay(ctx, t, { season: 'tidal', mistAmount: 0.36 + mistSwirl, tideRecede: 1.0, seed: 71 });

      // Delicate coastal reeds along far-left tidal margin, leaving vast luminous right horizon clear for the man's emergence
      drawTidalReeds(ctx, t, { x0: 40, x1: 390, y: 748, wind: 0.16, count: 14, seed: 91 });

      const boatX = 1170;
      const boatY = dikeY(boatX, 'tidalFlat') + 6;
      const boatScale = 0.96;

      // Determine woman state & man state across the 84–106 s reunion arc
      let wX = 680, wY = dikeY(680, 'tidalFlat'), wAge = 1.0, wPose = 'walk', wPhase = 0, wDir = 1, wAlpha = 1, wFade = 0.12;
      let inHull = false;

      if (t < 89.2) {
        const u = smooth(win(t, 84.0, 89.2));
        wX = lerp(680, 1072, u);
        wY = dikeY(wX, 'tidalFlat');
        wPose = 'walk';
        wPhase = (t - 84.0) * 2.25;
      } else if (t < 91.6) {
        wX = 1072;
        wY = dikeY(wX, 'tidalFlat');
        wPose = 'restHandOnBow';
      } else if (t < 93.2) {
        const u = smooth(win(t, 91.6, 93.2));
        wX = lerp(1072, boatX, u);
        wY = lerp(dikeY(1072, 'tidalFlat'), boatY, u);
        wPose = u < 0.55 ? 'walk' : 'curlInHull';
        wDir = u < 0.55 ? 1 : -1;
        wPhase = (t - 91.6) * 2.5;
        inHull = u >= 0.55;
      } else if (t < 97.0) {
        wX = boatX;
        wY = boatY;
        wPose = 'curlInHull';
        wDir = -1;
        inHull = true;
      } else if (t < 99.8) {
        // Linear 0..1 phase keeps riseBody (<0.58) inside hull cleanly past strip_98.00, then steps smoothly right over stern onto silt (1256)
        const u = clamp(win(t, 97.0, 99.8));
        const stepOutX = smooth(win(t, 98.18, 99.68));
        const liftOverStern = Math.sin(win(t, 97.9, 99.68) * Math.PI) * 17;
        wX = lerp(boatX, 1256, stepOutX);
        wY = lerp(boatY, dikeY(1256, 'tidalFlat'), smooth(win(t, 98.65, 99.68))) - liftOverStern;
        wAge = lerp(1.0, 0.30, smooth(u));
        wPose = 'riseYoung';
        wDir = 1;
        wPhase = u;
        wFade = lerp(0.12, 0, smooth(u));
        inHull = u < 0.58;
      } else if (t < 101.5) {
        const u = smooth(win(t, 99.8, 101.5));
        wX = lerp(1256, 1304, u);
        wY = dikeY(wX, 'tidalFlat');
        wAge = 0.30;
        wPose = 'run';
        wPhase = (t - 99.8) * 9.5;
        wFade = 0;
      } else if (t < 103.0) {
        wX = 1304;
        wY = dikeY(wX, 'tidalFlat');
        wAge = 0.30;
        wPose = 'embrace';
        wFade = 0;
      } else {
        const u = smooth(win(t, 103.0, 106.0));
        wX = lerp(1304, 1540, u);
        wY = lerp(dikeY(1304, 'tidalFlat'), HORIZON_Y + 26, u * 0.72);
        wAge = 0.30;
        wPose = 'walkTogether';
        wPhase = (t - 103.0) * 3.8;
        wAlpha = 1 - smooth(win(t, 103.8, 105.8));
        wFade = 0;
      }

      // Man silhouette emerging out of pale horizon light from t = 93.8 s onward
      let showMan = t >= 93.8;
      let mX = 1520, mY = dikeY(1520, 'tidalFlat'), mPose = 'walk', mPhase = 0, mDir = -1, mAlpha = 0, mScale = boatScale;
      if (showMan) {
        if (t < 101.5) {
          const u = smooth(win(t, 93.8, 101.2));
          mX = lerp(1545, 1332, u);
          mY = dikeY(mX, 'tidalFlat');
          mPose = t < 101.2 ? 'walk' : 'stand';
          mPhase = (t - 93.8) * 4.2;
          mAlpha = smooth(win(t, 93.8, 95.6));
          mDir = -1;
        } else if (t < 103.0) {
          mX = 1332;
          mY = dikeY(mX, 'tidalFlat');
          mPose = 'embrace';
          mDir = -1;
          mAlpha = 1;
        } else {
          const u = smooth(win(t, 103.0, 106.0));
          mX = lerp(1332, 1568, u);
          mY = lerp(dikeY(1332, 'tidalFlat'), HORIZON_Y + 26, u * 0.72);
          mPose = 'walkTogether';
          mPhase = (t - 103.0) * 3.8;
          mDir = 1;
          mAlpha = 1 - smooth(win(t, 103.8, 105.8));
          mScale = boatScale * lerp(1.0, 0.76, u);
        }
      }
      const wScaleEff = t >= 103.0 ? boatScale * lerp(1.0, 0.76, smooth(win(t, 103.0, 106.0))) : boatScale;

      // Mirror reflections across the wet glassy tidal silt
      drawMirrorReflection(ctx, (rCtx) => {
        drawRowboat(rCtx, boatX, boatY, t, { scale: boatScale, mode: 'stranded', dir: -1, seed: 55 });
        if (!inHull) {
          drawWoman(rCtx, wX, wY, t, {
            scale: wScaleEff, age: wAge, pose: wPose, phase: wPhase, dir: wDir, wind: -0.15, alpha: wAlpha, dressFade: wFade, seed: 23,
          });
        }
        if (showMan) {
          drawMan(rCtx, mX, mY, t, {
            scale: mScale, pose: mPose, phase: mPhase, dir: mDir, wind: 0.15, alpha: mAlpha, seed: 11,
          });
        }
      }, { axisY: boatY + 4, squash: 0.56, alpha: 0.22, rippleAmp: 1.2, t, fadeHeight: 210, seed: 72 });

      // Wet silt footprints behind the elder woman before climbing inside
      if (t < 96.5) {
        const endFpX = Math.min(wX - 18, 1055);
        for (let fx = 660; fx <= endFpX; fx += 38) {
          const fy = dikeY(fx, 'tidalFlat') + (Math.round(fx / 38) % 2 === 0 ? 2 : 6);
          ctx.save();
          ctx.fillStyle = PALETTE.sepiaDark;
          ctx.globalAlpha = 0.28 * (1 - smooth(win(t, 92.0, 96.5)));
          ctx.beginPath();
          ctx.ellipse(fx, fy, 7, 2.4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Draw boat + passenger cleanly sandwiched inside clinker hull when curled/rising
      drawRowboat(ctx, boatX, boatY, t, { scale: boatScale, mode: 'stranded', dir: -1, layer: 'back', seed: 55 });
      if (inHull) {
        drawWoman(ctx, wX, wY, t, {
          scale: wScaleEff, age: wAge, pose: wPose, phase: wPhase, dir: wDir, wind: -0.1, alpha: wAlpha, dressFade: wFade, seed: 23,
        });
      }
      drawRowboat(ctx, boatX, boatY, t, { scale: boatScale, mode: 'stranded', dir: -1, layer: 'front', seed: 55 });

      if (!inHull) {
        drawWoman(ctx, wX, wY, t, {
          scale: wScaleEff, age: wAge, pose: wPose, phase: wPhase, dir: wDir, wind: -0.15, alpha: wAlpha, dressFade: wFade, seed: 23,
        });
      }
      if (showMan) {
        drawMan(ctx, mX, mY, t, {
          scale: mScale, pose: mPose, phase: mPhase, dir: mDir, wind: 0.15, alpha: mAlpha, seed: 11,
        });
      }

      // Extra poetic mist swirl around the boat & emerging horizon silhouette
      if (t >= 92.0 && t <= 102.0) {
        mistBand(ctx, t, {
          y: boatY - 8, height: 110, alpha: mistSwirl * 0.85, color: PALETTE.paper, vx: 16, seed: 79,
        });
      }
    } else {
      // ---------------------------------------------------------------------
      // s08 (106.0–120.0 s): Coda & Title (still @ 115.5 s)
      // ---------------------------------------------------------------------
      applyCamera(ctx, { zoom: lerp(1.02, 1.00, smooth(win(t, 106.0, 114.0))), cx: 970, cy: 560 });

      drawSkyAndBay(ctx, t, { season: 'coda', mistAmount: 0.32, seed: 81 });
      drawMirrorReflection(ctx, (rCtx) => {
        drawWillow(rCtx, WILLOW_X, willowY, t, { season: 'coda', wind: 0.10, leafDensity: 0.46, seed: 77 });
      }, { axisY: WATER_Y, squash: 0.58, alpha: 0.22, rippleAmp: 1.5, t, seed: 82 });

      drawEmbankment(ctx, t, { season: 'coda', seed: 108 });
      drawWillow(ctx, WILLOW_X, willowY, t, { season: 'coda', wind: 0.10, leafDensity: 0.46, seed: 77 });

      // Single dark leaf dropping to touch water and trigger one fading concentric ripple (cleanly over open water)
      drawRipples(ctx, t, 1388, WATER_Y + 18, {
        t0: T.codaLeafTouch, t1: T.codaRippleEnd, count: 4, maxRx: 118, color: PALETTE.espresso, strength: 0.86,
      });
      drawCodaLeaf(ctx, t, T.codaLeafDrop, T.codaLeafTouch, T.codaRippleEnd + 0.8);
      drawTitle(ctx, t);
    }

    ctx.restore();

    // ---- Shared 12 fps archival cotton paper texture, grain & sepia vignette ----
    applyArchivalGrade(ctx, W, H, t, { vignette: 0.18, grainAmt: 0.036, paperAmt: 0.22 });

    // Gentle archival paper breaths at opening, seasonal cuts, reunion->coda, and closing
    const openFade = 1 - smooth(win(t, 0.0, 0.85));
    const closeFade = smooth(win(t, T.paperFadeOut[0], T.paperFadeOut[1]));
    const seamFade = Math.max(
      seamBreath(t, 28.0, 0.32, 0.28),
      seamBreath(t, 42.0, 0.32, 0.28),
      seamBreath(t, 56.0, 0.32, 0.28),
      seamBreath(t, 70.0, 0.32, 0.28),
      seamBreath(t, 84.0, 0.42, 0.44),
      seamBreath(t, 106.0, 0.42, 0.44),
    );
    const totalPaperDip = Math.max(openFade, closeFade, seamFade);
    if (totalPaperDip > 0.001) {
      paperDip(ctx, W, H, totalPaperDip, PALETTE.paper);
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
