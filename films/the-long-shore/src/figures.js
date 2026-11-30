// Articulated 2D hand-drawn ink & charcoal wash character rigs and props for "The Long Shore".
// Pure deterministic functions of time t and seeded noise (mulberry32 only, ZERO Math.random()).
// Single chromatic accent: PALETTE.slateDress (#5A7385) strictly ONLY on the girl/woman's dress.

import { clamp, lerp, smooth, mulberry32 } from './layers.js';
import {
  PALETTE,
  boilFrame,
  rgba,
  mixHex,
  noise1D,
  fbm1D,
  inkPath,
  inkLine,
  inkCurve,
  inkDot,
  washPoly,
  smudgeShadow,
} from './ink.js';

// ---------------------------------------------------------------------------
// Shared Anchors & Pure Kinematic Helpers
// ---------------------------------------------------------------------------

// Classic Dutch coastal bicycle geometry in local units at scale = 1, dir = 1.
// Origin (0, 0) is ground contact midpoint between front and rear tires.
export const BIKE_GEO = Object.freeze({
  wheelR: 21,
  rearHub: [-36, -21],
  frontHub: [36, -21],
  bb: [-4, -20],
  crankR: 9.5,
  seatCluster: [-15, -52],
  saddle: [-18, -61],
  headTop: [22, -55],
  headBot: [25, -45],
  barStem: [20, -64],
  barGrip: [11, -67],
});

// Shared rowing kinematics in boat-local coords (scale = 1, dir = 1: bow at +x, stern at -x, waterline y = 0).
// Rower sits facing the stern (-x, looking back toward the willow shore) while pulling boat toward +x.
export function getOarKinematics(oarPhase = 0) {
  const p = oarPhase;
  const s = Math.sin(p);
  const c = Math.cos(p);

  // Hand path: smooth elliptical rowing loop (catch toward stern -x, drive pull toward bow +x)
  const handX = 4 - c * 13.5;
  const handY = -33.5 - s * 4.5;

  // Oarlock pivot on gunwale
  const lockX = -4;
  const lockY = -25.5;

  // Oar shaft direction from hand through oarlock to blade
  const dx = lockX - handX;
  const dy = lockY - handY;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  // Blade extends 62 units past oarlock (visual foreshortened side-3/4 oar length)
  const bladeDist = 62;
  const rawBladeX = lockX + ux * bladeDist;
  const rawBladeY = lockY + uy * bladeDist;

  // Gentle vertical blade curve so pull dips cleanly beneath waterline (y = +5) and recovery clears (y = -11)
  const dip = clamp(s, -1, 1); // s > 0 during drive pull (hand high -> blade low in water)
  const bladeX = rawBladeX;
  const bladeY = lerp(-10, 6.5, smooth((dip + 1) * 0.5));
  const inWater = bladeY > -0.5;
  const submerge = clamp((bladeY + 0.5) / 7, 0, 1);

  // Entry/exit splash peaks just as blade bites or lifts out of water
  const entrySplash = Math.exp(-Math.pow((s - 0.18) / 0.24, 2));
  const exitSplash = Math.exp(-Math.pow((s + 0.08) / 0.22, 2)) * 0.7;
  const splashAmt = clamp(Math.max(entrySplash, exitSplash), 0, 1);

  // Torso lean for rower synced to pull/catch
  const torsoLean = -c * 0.26; // leans toward -x (stern) on catch, leans back toward +x (bow) on drive finish

  return {
    handX,
    handY,
    lockX,
    lockY,
    bladeX,
    bladeY,
    inWater,
    submerge,
    splashAmt,
    torsoLean,
    drive: clamp(s, 0, 1),
    // Near handle end extends slightly past hand
    gripEndX: handX - ux * 5,
    gripEndY: handY - uy * 5,
  };
}

// Analytical 2-bone Inverse Kinematics solver in 2D.
// bendDir: +1 or -1 controls which side the elbow/knee bends toward.
function solveIK(ax, ay, bx, by, L1, L2, bendDir = 1) {
  const dx = bx - ax;
  const dy = by - ay;
  const rawD = Math.hypot(dx, dy);
  const maxD = (L1 + L2) * 0.994;
  const minD = Math.abs(L1 - L2) + 0.05;
  const d = clamp(rawD, minD, maxD);

  const baseAng = Math.atan2(dy, dx);
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const ang = baseAng + bendDir * Math.acos(cosA);

  const jx = ax + Math.cos(ang) * L1;
  const jy = ay + Math.sin(ang) * L1;

  // Recompute reached end point if target exceeded reach
  const scaleEnd = rawD > maxD && rawD > 1e-4 ? maxD / rawD : 1;
  const ex = ax + dx * scaleEnd;
  const ey = ay + dy * scaleEnd;
  return { jx, jy, ex, ey };
}

// ---------------------------------------------------------------------------
// Offscreen Composite Helper for Smooth Non-X-Ray Alpha Fades (alpha < 0.995)
// ---------------------------------------------------------------------------
let _figScratch = null;
let _figScratchCtx = null;
const SCRATCH_W = 440;
const SCRATCH_H = 340;
const SCRATCH_OX = 220;
const SCRATCH_OY = 250;
const SCRATCH_RES = 1.5;

function withFigureTransform(ctx, x, y, scale, dir, alpha, leanAngle, drawLocalFn) {
  const a = clamp(alpha);
  if (a <= 0.002 || scale <= 0.002) return;

  if (a >= 0.995) {
    ctx.save();
    ctx.translate(x, y);
    if (leanAngle) ctx.rotate(leanAngle);
    ctx.scale(dir * scale, scale);
    drawLocalFn(ctx);
    ctx.restore();
    return;
  }

  // Homogeneous silhouette fade into mist (prevents overlapping limbs/coat x-ray bleed)
  if (!_figScratch) {
    _figScratch = document.createElement('canvas');
    _figScratch.width = Math.round(SCRATCH_W * SCRATCH_RES);
    _figScratch.height = Math.round(SCRATCH_H * SCRATCH_RES);
    _figScratchCtx = _figScratch.getContext('2d');
  }
  const octx = _figScratchCtx;
  octx.save();
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, _figScratch.width, _figScratch.height);
  octx.scale(SCRATCH_RES, SCRATCH_RES);
  octx.translate(SCRATCH_OX, SCRATCH_OY);
  drawLocalFn(octx);
  octx.restore();

  ctx.save();
  ctx.translate(x, y);
  if (leanAngle) ctx.rotate(leanAngle);
  ctx.scale(dir * scale, scale);
  ctx.globalAlpha *= a;
  ctx.drawImage(_figScratch, -SCRATCH_OX, -SCRATCH_OY, SCRATCH_W, SCRATCH_H);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Painterly Anatomical Primitives (Tapered Limbs, Sculpted Heads, Shoes)
// ---------------------------------------------------------------------------

// Build a tapered anatomical limb polygon from A -> B with widths wA -> wB and subtle organic swell
function drawTaperedLimb(ctx, ax, ay, bx, by, wA, wB, {
  color = PALETTE.espresso,
  outline = PALETTE.ink,
  t = 0,
  seed = 1,
  alpha = 0.94,
  swell = 0.14,
  outlineWidth = 1.25,
  outlineAlpha = 0.48,
  edgeBloom = 0.04,
} = {}) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.8) return;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const wMid = lerp(wA, wB, 0.45) * (1 + swell);

  const pts = [
    [ax + nx * wA * 0.5, ay + ny * wA * 0.5],
    [mx + nx * wMid * 0.54, my + ny * wMid * 0.54],
    [bx + nx * wB * 0.5, by + ny * wB * 0.5],
    [bx - nx * wB * 0.5, by - ny * wB * 0.5],
    [mx - nx * wMid * 0.46, my - ny * wMid * 0.46],
    [ax - nx * wA * 0.5, ay - ny * wA * 0.5],
  ];

  washPoly(ctx, pts, {
    color,
    alpha,
    seed,
    t,
    boil: 0.4,
    feather: false,
    grainAlpha: 0.12,
    edgeBloom,
  });
  inkPath(ctx, [pts[0], pts[1], pts[2]], {
    t,
    seed: seed + 3,
    width: outlineWidth,
    color: outline,
    alpha: alpha * outlineAlpha,
    boil: 0.5,
    taper: true,
    doublePass: false,
  });
  inkPath(ctx, [pts[5], pts[4], pts[3]], {
    t,
    seed: seed + 7,
    width: outlineWidth * 0.9,
    color: outline,
    alpha: alpha * outlineAlpha * 0.85,
    boil: 0.5,
    taper: true,
    doublePass: false,
  });
}

// Sculpted 2D silhouette shoe / boot anchored at ankle (ax, ay) pointing forward (+x with angle)
function drawShoe(ctx, ax, ay, angle = 0, {
  len = 11,
  height = 4.5,
  color = PALETTE.ink,
  t = 0,
  seed = 1,
} = {}) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const rot = (lx, ly) => [ax + lx * ca - ly * sa, ay + lx * sa + ly * ca];
  const pts = [
    rot(-len * 0.28, -height * 0.45),
    rot(len * 0.25, -height * 0.35),
    rot(len * 0.82, height * 0.18),
    rot(len * 0.88, height * 0.58),
    rot(-len * 0.26, height * 0.62),
    rot(-len * 0.36, height * 0.12),
  ];
  washPoly(ctx, pts, {
    color,
    alpha: 0.94,
    seed,
    t,
    boil: 0.35,
    feather: false,
    grainAlpha: 0.08,
    edgeBloom: 0.06,
  });
  inkPath(ctx, pts, {
    t,
    seed: seed + 5,
    width: 1.1,
    color: PALETTE.ink,
    alpha: 0.82,
    closed: true,
    boil: 0.4,
    taper: false,
    doublePass: false,
  });
}

// Sculpted minimalist 3/4 profile head (muted warm sepia-paper silhouette skin)
function drawProfileHead(ctx, hx, hy, rx, ry, tilt = 0, {
  faceColor = '#CEC3B1', // muted warm sepia-paper silhouette tone for unified distant readability
  shadowColor = PALETTE.sepiaDark,
  t = 0,
  seed = 1,
} = {}) {
  const ca = Math.cos(tilt);
  const sa = Math.sin(tilt);
  const rot = (lx, ly) => [hx + lx * ca - ly * sa, hy + lx * sa + ly * ca];

  // Expressive hand-drawn 3/4 skull silhouette: forehead -> subtle brow/nose hint -> chin -> jaw -> nape -> crown
  const skull = [
    rot(-rx * 0.15, -ry * 1.02),
    rot(rx * 0.68, -ry * 0.78),
    rot(rx * 0.94, -ry * 0.24),
    rot(rx * 1.06, ry * 0.06),   // gentle nose silhouette
    rot(rx * 0.86, ry * 0.46),
    rot(rx * 0.58, ry * 0.92),   // delicate chin
    rot(rx * 0.05, ry * 0.96),   // jaw
    rot(-rx * 0.52, ry * 0.62),  // nape
    rot(-rx * 0.94, ry * 0.02),  // back of skull
    rot(-rx * 0.78, -ry * 0.72),
  ];

  washPoly(ctx, skull, {
    color: faceColor,
    alpha: 0.95,
    seed,
    t,
    boil: 0.4,
    feather: false,
    grainAlpha: 0.1,
    edgeBloom: 0.06,
    gradDir: [
      rot(rx, -ry)[0], rot(rx, -ry)[1],
      rot(-rx, ry)[0], rot(-rx, ry)[1],
      mixHex(faceColor, shadowColor, 0.28),
    ],
  });

  // Delicate ink jaw/brow contour on front profile
  inkPath(ctx, [skull[1], skull[2], skull[3], skull[4], skull[5], skull[6]], {
    t,
    seed: seed + 11,
    width: 1.35,
    color: PALETTE.ink,
    alpha: 0.76,
    boil: 0.45,
    taper: true,
    doublePass: false,
  });

  return { rot, skull };
}

// ---------------------------------------------------------------------------
// 1. TALL MAN IN DEEP ESPRESSO COAT (`drawMan`)
// ---------------------------------------------------------------------------

export function drawMan(ctx, x, y, t, {
  scale = 1,
  pose = 'stand', // 'stand' | 'walk' | 'kneel' | 'row' | 'embrace' | 'walkTogether'
  phase = 0,
  dir = 1,
  wind = 0.15,
  alpha = 1,
  coatColor = PALETTE.espresso,
  seed = 11,
} = {}) {
  const localWind = wind * dir;

  withFigureTransform(ctx, x, y, scale, dir, alpha, 0, (c) => {
    const breath = Math.sin(t * 1.45 + seed * 0.3) * 0.9;
    const coatDark = mixHex(coatColor, PALETTE.ink, 0.46);
    const coatWarm = mixHex(coatColor, PALETTE.sepiaDark, 0.34);
    const trouserCol = mixHex(coatColor, PALETTE.ink, 0.64);

    // ---------------------------------------------------------
    // Special Pose: BOARD / ROWING (seamless settle into boat -> rowing)
    // `board` (phase 0..1) steps from stern edge (-62) onto thwart (15,-22),
    // ending pixel-identical to `row` at phase=0 so 13.96->14.00 s has zero pop!
    // ---------------------------------------------------------
    if (pose === 'row' || pose === 'board') {
      const isBoard = pose === 'board';
      const bu = isBoard ? smooth(clamp(phase, 0, 1)) : 1;
      const sitU = isBoard ? smooth(clamp((bu - 0.14) / 0.86, 0, 1)) : 1;
      const kin = getOarKinematics(isBoard ? 0 : phase);

      const seatX = isBoard ? lerp(-60, 15, bu) : 15;
      const seatY = isBoard ? lerp(-58, -22, sitU) : -22;
      const lean = isBoard ? lerp(0.18, kin.torsoLean, sitU) : kin.torsoLean;
      const torsoLen = 40;
      const shX = seatX + Math.sin(lean) * torsoLen;
      const shY = seatY - Math.cos(lean) * torsoLen + breath * 0.4;
      const headX = shX + Math.sin(lean * 0.75 - 0.12 * sitU) * 14.5;
      const headY = shY - Math.cos(lean * 0.75 - 0.12 * sitU) * 14.5;

      // Legs step cleanly over stern gunwale into braced rowing stance inside hull
      const stepArc = isBoard ? Math.sin(bu * Math.PI) * 12 : 0;
      const kneeX = isBoard ? lerp(seatX + 10, seatX - 18, sitU) : seatX - 18;
      const kneeY = isBoard ? lerp(seatY + 26 - stepArc, seatY - 6, sitU) : seatY - 6;
      const footX = isBoard ? lerp(seatX + 6, seatX - 31, sitU) : seatX - 31;
      const footY = isBoard ? lerp(seatY + 56 - stepArc * 0.8, seatY + 11, sitU) : seatY + 11;

      drawTaperedLimb(c, seatX - 2, seatY, kneeX, kneeY, 10.6, 8.0, {
        color: trouserCol, t, seed: seed + 1, outlineWidth: 1.15, outlineAlpha: 0.44, edgeBloom: 0.04,
      });
      inkDot(c, kneeX, kneeY, 4.0, { color: trouserCol, alpha: 0.94, seed: seed + 101, t });
      drawTaperedLimb(c, kneeX, kneeY, footX, footY, 7.6, 5.4, {
        color: trouserCol, t, seed: seed + 2, outlineWidth: 1.05, outlineAlpha: 0.44, edgeBloom: 0.04,
      });

      // Trailing leg while stepping over stern into boat (fades cleanly into seated pair by sitU=0.75)
      if (isBoard && sitU < 0.75) {
        const trailA = 1 - smooth(clamp((sitU - 0.35) / 0.4, 0, 1));
        const tKneeX = seatX - 10;
        const tKneeY = lerp(seatY + 28, seatY - 4, sitU);
        const tFootX = seatX - 18;
        const tFootY = lerp(seatY + 58, seatY + 10, sitU);
        drawTaperedLimb(c, seatX - 3, seatY, tKneeX, tKneeY, 10.2, 7.6, {
          color: trouserCol, t, seed: seed + 102, alpha: 0.9 * trailA, outlineWidth: 1.05, outlineAlpha: 0.4, edgeBloom: 0.04,
        });
        drawTaperedLimb(c, tKneeX, tKneeY, tFootX, tFootY, 7.2, 5.2, {
          color: trouserCol, t, seed: seed + 103, alpha: 0.9 * trailA, outlineWidth: 1.0, outlineAlpha: 0.4, edgeBloom: 0.04,
        });
      }

      // Hands transition smoothly from balancing on gunwale -> gripping oar handle
      const targetHandX = isBoard ? lerp(seatX + 14, kin.handX, sitU) : kin.handX;
      const targetHandY = isBoard ? lerp(seatY + 8, kin.handY, sitU) : kin.handY;

      // Far arm reaching to oar handle
      const farArm = solveIK(shX - 2, shY + 3, targetHandX - 3, targetHandY - 1, 21, 20, 1);
      drawTaperedLimb(c, shX - 2, shY + 3, farArm.jx, farArm.jy, 8.2, 6.4, {
        color: coatDark, t, seed: seed + 3, outlineAlpha: 0.45,
      });
      drawTaperedLimb(c, farArm.jx, farArm.jy, farArm.ex, farArm.ey, 6.2, 4.6, {
        color: coatDark, t, seed: seed + 4, outlineAlpha: 0.45,
      });

      // Espresso coat torso & draped lap tail (long coat standing -> draped seated)
      const backDx = Math.cos(lean);
      const backDy = Math.sin(lean);
      const windFlutter = fbm1D(t * 2.1 + seed, seed + 17) * (1.2 + Math.abs(localWind) * 3.5);
      const hemDrop = isBoard ? lerp(32, 12, sitU) : 12;
      const coatPts = [
        [shX - backDx * 5, shY - backDy * 5 - 3],
        [shX + backDx * 8.5, shY + backDy * 8.5 - 2],
        [seatX + 13 + windFlutter * 0.4, seatY - 6],
        [seatX + 15 + windFlutter, seatY + hemDrop],
        [seatX - 10, seatY + hemDrop],
        [seatX - 9, seatY - 4],
        [shX - backDx * 6.5, shY - backDy * 6.5 + 8],
      ];
      washPoly(c, coatPts, {
        color: coatColor,
        alpha: 0.96,
        seed: seed + 5,
        t,
        boil: 0.55,
        feather: true,
        grainAlpha: 0.16,
        edgeBloom: 0.12,
        gradDir: [shX + 10, shY, seatX - 10, seatY + hemDrop, coatDark],
      });
      // Warm sepia shoulder rim light
      inkPath(c, [coatPts[1], coatPts[2], coatPts[3]], {
        t, seed: seed + 6, width: 1.9, color: coatWarm, alpha: 0.55, boil: 0.6, taper: true, doublePass: false,
      });
      inkPath(c, coatPts, {
        t, seed: seed + 7, width: 1.65, color: PALETTE.ink, alpha: 0.85, closed: true, boil: 0.65, taper: false, doublePass: true,
      });

      // Head: looks forward while stepping in (bu < 0.42), then turns back toward shore (-x) as he sits
      const headDir = (isBoard && bu < 0.42) ? 1 : -1;
      c.save();
      c.translate(headX, headY);
      c.scale(headDir, 1);
      const { rot } = drawProfileHead(c, 0, 0, 6.4, 7.9, -lean * 0.45 * (-headDir) + 0.08, { t, seed: seed + 8 });
      // Wind-stirred espresso hair cap
      const hair = [
        rot(-6.8, -1.5), rot(-5.5, -7.8), rot(0.5, -9.2), rot(5.8, -6.5),
        rot(4.6, -3.2), rot(-0.5, -4.4), rot(-3.5, 1.5), rot(-6.4, 3.6),
      ];
      washPoly(c, hair, { color: PALETTE.ink, alpha: 0.94, seed: seed + 9, t, boil: 0.45, feather: false, grainAlpha: 0.1 });
      c.restore();

      // Near arm gripping oar handle (pixel-locked to getOarKinematics at bu=1!)
      const nearArm = solveIK(shX + 2, shY + 5, targetHandX, targetHandY, 21, 20, 1);
      drawTaperedLimb(c, shX + 2, shY + 5, nearArm.jx, nearArm.jy, 8.8, 6.8, {
        color: coatColor, t, seed: seed + 10, outlineAlpha: 0.45,
      });
      drawTaperedLimb(c, nearArm.jx, nearArm.jy, nearArm.ex, nearArm.ey, 6.6, 4.8, {
        color: coatColor, t, seed: seed + 11, outlineAlpha: 0.45,
      });
      inkDot(c, nearArm.ex, nearArm.ey, 2.7, { color: '#CEC3B1', alpha: 0.92, seed: seed + 12, t });
      return;
    }

    // ---------------------------------------------------------
    // Grounded Poses: stand, walk, kneel, embrace, walkTogether
    // ---------------------------------------------------------
    const isKneel = pose === 'kneel';
    const isWalk = pose === 'walk' || pose === 'walkTogether';
    const isEmbrace = pose === 'embrace';

    // Ground contact charcoal smudge shadow
    smudgeShadow(c, isKneel ? -4 : 0, 1.5, isKneel ? 26 : 19, 4.5, {
      color: PALETTE.ink, alpha: 0.26, seed: seed + 1, t,
    });

    // Core skeleton joint positions
    let hipX = 0, hipY = -66;
    let torsoAngle = 0.04; // slight forward coastal lean
    let headTilt = 0.06;
    let nearFootX = 3, nearFootY = 0, nearFootAng = 0;
    let farFootX = -5, farFootY = 0, farFootAng = 0;
    let nearHandX = 6, nearHandY = -58;
    let farHandX = -6, farHandY = -60;
    let walkSpeed = 0;

    if (isWalk) {
      walkSpeed = pose === 'walkTogether' ? 0.72 : 1.0;
      const stride = pose === 'walkTogether' ? 19 : 24;
      const p = phase;
      const s1 = Math.sin(p);
      const c1 = Math.cos(p);
      const s2 = Math.sin(p + Math.PI);
      const c2 = Math.cos(p + Math.PI);

      // Authentic double-frequency hip bob (highest at passing, lowest at contact)
      const bob = Math.abs(s1) * 3.6 - 2.4;
      hipY = -65 - bob;
      torsoAngle = 0.08 + Math.sin(p * 2) * 0.015;

      nearFootX = s1 * stride;
      nearFootY = Math.min(0, -Math.max(0, c1) * 7.5);
      nearFootAng = clamp(-c1 * 0.22, -0.25, 0.18);

      farFootX = s2 * stride;
      farFootY = Math.min(0, -Math.max(0, c2) * 7.5);
      farFootAng = clamp(-c2 * 0.22, -0.25, 0.18);

      // Counter-swinging arms
      const armSwing = pose === 'walkTogether' ? 11 : 17;
      nearHandX = -s1 * armSwing + 2;
      nearHandY = hipY + 7 + Math.abs(s1) * 2.5;
      if (pose === 'walkTogether') {
        // Gentle guiding arm curved softly near companion's shoulder/waist
        farHandX = 16 + Math.sin(p) * 2.5;
        farHandY = hipY - 16 + Math.cos(p) * 1.5;
        headTilt = 0.1;
      } else {
        farHandX = -s2 * armSwing - 2;
        farHandY = hipY + 8 + Math.abs(s2) * 2.5;
      }
    } else if (isKneel) {
      // Tender one-knee kneel beside child (reaching out to touch her shoulder)
      hipX = -6;
      hipY = -36;
      torsoAngle = 0.34;
      headTilt = 0.36;
      nearFootX = 15;
      nearFootY = -1;
      nearFootAng = 0.02;
      farFootX = -29;
      farFootY = -3;
      farFootAng = 0.65;
      // Near hand reaches warmly forward to child's shoulder
      nearHandX = 36 + Math.sin(t * 1.2 + seed) * 1.2;
      nearHandY = -56 + Math.cos(t * 1.1 + seed) * 0.9;
      // Far hand rests gently on his raised knee
      farHandX = 13;
      farHandY = -30;
    } else if (isEmbrace) {
      hipX = -2;
      hipY = -65;
      torsoAngle = 0.2;
      headTilt = 0.34;
      nearFootX = 8;
      nearFootY = 0;
      farFootX = -10;
      farFootY = 0;
      nearHandX = 24;
      nearHandY = -84;
      farHandX = 28;
      farHandY = -92;
    } else {
      // Poised coastal stand
      hipY = -66 + breath * 0.35;
      torsoAngle = 0.03 + localWind * 0.04;
      headTilt = 0.05 + Math.sin(t * 0.65 + seed) * 0.03;
      nearFootX = 5;
      farFootX = -6;
      nearHandX = 4;
      nearHandY = -57 + breath * 0.5;
      farHandX = -6;
      farHandY = -58 + breath * 0.5;
    }

    const torsoLen = 41;
    const shX = hipX + Math.sin(torsoAngle) * torsoLen;
    const shY = hipY - Math.cos(torsoAngle) * torsoLen + breath * 0.55;
    const neckX = shX + Math.sin(torsoAngle + 0.05) * 6;
    const neckY = shY - Math.cos(torsoAngle + 0.05) * 6;
    const headX = neckX + Math.sin(headTilt * 0.65) * 9.5;
    const headY = neckY - Math.cos(headTilt * 0.65) * 9.5;

    // 1. Far Leg (bendDir = -1 bends knee forward toward +x in Canvas y-down coords)
    const farLeg = isKneel
      ? { jx: -11, jy: -4.5, ex: farFootX, ey: farFootY }
      : solveIK(hipX - 2, hipY, farFootX, farFootY - 3, 33, 32, -1);
    drawTaperedLimb(c, hipX - 2, hipY, farLeg.jx, farLeg.jy, 11.8, 8.8, {
      color: trouserCol, t, seed: seed + 20, alpha: 0.94, outlineAlpha: 0.44, edgeBloom: 0.04,
    });
    inkDot(c, farLeg.jx, farLeg.jy, 4.3, { color: trouserCol, alpha: 0.94, seed: seed + 120, t });
    drawTaperedLimb(c, farLeg.jx, farLeg.jy, farLeg.ex, farLeg.ey, 8.5, 5.8, {
      color: trouserCol, t, seed: seed + 21, alpha: 0.94, outlineAlpha: 0.44, edgeBloom: 0.04,
    });
    drawShoe(c, farLeg.ex, farLeg.ey + 1.5, farFootAng, { len: 12, height: 4.6, t, seed: seed + 22 });

    // 2. Far Arm (behind torso)
    const farArm = solveIK(shX - 2, shY + 4, farHandX, farHandY, 24, 23, 1);
    drawTaperedLimb(c, shX - 2, shY + 4, farArm.jx, farArm.jy, 8.4, 6.4, {
      color: coatDark, t, seed: seed + 23, alpha: 0.92, outlineAlpha: 0.45,
    });
    drawTaperedLimb(c, farArm.jx, farArm.jy, farArm.ex, farArm.ey, 6.2, 4.6, {
      color: coatDark, t, seed: seed + 24, alpha: 0.92, outlineAlpha: 0.45,
    });
    inkDot(c, farArm.ex, farArm.ey, 2.5, { color: '#C9BFA9', alpha: 0.88, seed: seed + 25, t });

    // 3. Near Leg (visible below coat hem; fuller tapered trouser with seamless knee bridge)
    const nearLeg = isKneel
      ? { jx: 16, jy: -29, ex: nearFootX, ey: nearFootY - 3 }
      : solveIK(hipX + 2, hipY, nearFootX, nearFootY - 3, 33, 32, -1);
    drawTaperedLimb(c, hipX + 2, hipY, nearLeg.jx, nearLeg.jy, 12.2, 9.0, {
      color: trouserCol, t, seed: seed + 26, alpha: 0.96, outlineAlpha: 0.45, edgeBloom: 0.04,
    });
    inkDot(c, nearLeg.jx, nearLeg.jy, 4.5, { color: trouserCol, alpha: 0.96, seed: seed + 126, t });
    drawTaperedLimb(c, nearLeg.jx, nearLeg.jy, nearLeg.ex, nearLeg.ey, 8.8, 6.0, {
      color: trouserCol, t, seed: seed + 27, alpha: 0.96, outlineAlpha: 0.45, edgeBloom: 0.04,
    });
    drawShoe(c, nearLeg.ex, nearLeg.ey + 1.5, nearFootAng, { len: 12.5, height: 4.8, t, seed: seed + 28 });

    // 4. Long Tailored Espresso Coat with Physics-Driven Swaying Coat Tails
    const windPush = localWind * 22 - walkSpeed * 7.5;
    const coatHemY = isKneel ? -5 : -27;
    const coatBackPts = [];
    const coatFrontPts = [];
    const segs = 7;

    const shBackX = shX - Math.cos(torsoAngle) * 9.5;
    const shBackY = shY - Math.sin(torsoAngle) * 9.5 + 1;
    const shFrontX = shX + Math.cos(torsoAngle) * 8.5;
    const shFrontY = shY + Math.sin(torsoAngle) * 8.5 + 1;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const sway = Math.pow(u, 1.45);
      const flutter = (
        Math.sin(t * 3.4 - u * 2.8 + seed) * (1.2 + Math.abs(localWind) * 4.5) +
        fbm1D(t * 1.9 + u * 2.1 + seed, seed + 31) * (1.4 + Math.abs(localWind) * 3.5)
      ) * sway;

      const strideKickBack = isWalk ? Math.min(0, Math.sin(phase) * 7) * sway : 0;
      const strideKickFront = isWalk ? Math.max(0, Math.sin(phase) * 10) * sway : 0;

      // Back coat edge drapes organically out toward -x (or pools behind knee when kneeling)
      const baseBackX = isKneel
        ? lerp(shBackX, hipX - 24, u)
        : lerp(shBackX, hipX - 14 - Math.max(0, -windPush) * 0.65, u) + windPush * 0.55 * sway;
      const bx = baseBackX + flutter + strideKickBack;
      const by = lerp(shBackY, coatHemY, u) + (isKneel && u > 0.7 ? (u - 0.7) * 6 : 0);
      coatBackPts.push([bx, by]);

      // Front coat edge hangs cleanly with slight flare over thighs
      const baseFrontX = isKneel
        ? lerp(shFrontX, hipX + 14, u)
        : lerp(shFrontX, hipX + 11 + Math.max(0, windPush) * 0.5, u) + windPush * 0.3 * sway;
      const fx = baseFrontX + flutter * 0.55 + strideKickFront;
      const fy = lerp(shFrontY, isKneel ? -16 : coatHemY - 1, u);
      coatFrontPts.push([fx, fy]);
    }

    // Bottom coat hem connecting front -> split tail -> back
    const hemPts = [];
    const hemSteps = 5;
    for (let i = 1; i < hemSteps; i++) {
      const u = i / hemSteps;
      const lx = lerp(coatFrontPts[segs][0], coatBackPts[segs][0], u);
      const ly = lerp(coatFrontPts[segs][1], coatBackPts[segs][1], u);
      const ripple = Math.sin(u * Math.PI * 2 + t * 3.6 + seed) * (1.1 + Math.abs(localWind) * 2.2);
      const ventNotch = Math.abs(u - 0.62) < 0.14 ? -3.2 : 0; // tailored coat vent split
      hemPts.push([lx, ly + ripple + ventNotch]);
    }

    const coatPoly = [
      [neckX - 3.5, neckY + 2],
      ...coatFrontPts,
      ...hemPts,
      ...coatBackPts.slice().reverse(),
      [neckX - 5.5, neckY + 1],
    ];

    washPoly(c, coatPoly, {
      color: coatColor,
      alpha: 0.97,
      seed: seed + 35,
      t,
      boil: 0.55,
      feather: true,
      grainAlpha: 0.18,
      edgeBloom: 0.13,
      gradDir: [shBackX - 6, shBackY, shFrontX + 10, coatHemY, coatDark],
    });

    // Subtle charcoal core fold along back tail & lapel crease
    inkPath(c, [
      [lerp(shBackX, shFrontX, 0.32), shY + 14],
      [lerp(coatBackPts[4][0], coatFrontPts[4][0], 0.3), lerp(shY, coatHemY, 0.56)],
      [lerp(coatBackPts[segs][0], coatFrontPts[segs][0], 0.32), coatHemY - 2],
    ], {
      t, seed: seed + 37, width: 2.1, color: PALETTE.ink, alpha: 0.42, boil: 0.65, taper: true, doublePass: false,
    });

    // Soft warm sepia rim light along upper back/shoulder catching coastal sky
    inkPath(c, [coatBackPts[0], coatBackPts[1], coatBackPts[2], coatBackPts[3]], {
      t, seed: seed + 38, width: 1.9, color: coatWarm, alpha: 0.52, boil: 0.55, taper: true, doublePass: false,
    });

    // Expressive upturned espresso collar
    const collarPts = [
      [neckX - 6.5, neckY + 3],
      [neckX - 4.2, neckY - 3.2],
      [neckX + 4.8, neckY - 1.2],
      [neckX + 7.2, neckY + 5.5],
      [neckX + 1.2, neckY + 7.5],
    ];
    washPoly(c, collarPts, { color: coatDark, alpha: 0.95, seed: seed + 39, t, boil: 0.4, feather: false, grainAlpha: 0.1 });

    // Boiled double-pass calligraphic coat contour
    inkPath(c, coatPoly, {
      t, seed: seed + 40, width: 1.6, color: PALETTE.ink, alpha: 0.84, closed: true, boil: 0.65, taper: false, doublePass: true,
    });

    // 5. Head & Windswept Dark Espresso Hair
    const { rot } = drawProfileHead(c, headX, headY, 6.7, 8.3, headTilt, { t, seed: seed + 45 });
    const hairWisp = localWind * 2.8 + Math.sin(t * 2.8 + seed) * 0.8;
    const manHair = [
      rot(-7.2, -1.2),
      rot(-6.2, -7.8),
      rot(-0.5, -9.8),
      rot(5.5, -7.6),
      rot(7.2 + Math.max(0, hairWisp * 0.35), -4.5),
      rot(4.2, -3.5),
      rot(-0.8, -4.6),
      rot(-3.8, 0.8),
      rot(-6.5 + Math.min(0, hairWisp * 0.45), 3.4),
    ];
    washPoly(c, manHair, {
      color: PALETTE.ink, alpha: 0.96, seed: seed + 46, t, boil: 0.45, feather: false, grainAlpha: 0.12,
    });
    inkPath(c, [rot(-6.5, -6.5), rot(0, -9.6), rot(6.5, -6.2)], {
      t, seed: seed + 47, width: 1.4, color: coatWarm, alpha: 0.45, boil: 0.55, taper: true, doublePass: false,
    });

    // 6. Near Arm (in front of coat)
    const nearElbowDir = (isKneel || isEmbrace) ? 1 : 1;
    const nearArm = solveIK(shX + 1.5, shY + 5, nearHandX, nearHandY, 24, 23, nearElbowDir);
    drawTaperedLimb(c, shX + 1.5, shY + 5, nearArm.jx, nearArm.jy, 8.8, 6.6, {
      color: coatColor, t, seed: seed + 50, alpha: 0.96,
    });
    drawTaperedLimb(c, nearArm.jx, nearArm.jy, nearArm.ex, nearArm.ey, 6.4, 4.6, {
      color: coatColor, t, seed: seed + 51, alpha: 0.96,
    });
    // Expressive minimalist hand
    inkDot(c, nearArm.ex + 1.2, nearArm.ey + 0.5, 2.7, {
      color: '#CEC3B1', alpha: 0.94, seed: seed + 52, t,
    });
    if (isKneel) {
      // Gentle open palm curve resting on child's shoulder
      inkCurve(
        c,
        [nearArm.ex - 1, nearArm.ey],
        [nearArm.ex + 3, nearArm.ey - 1.5],
        [nearArm.ex + 5.5, nearArm.ey + 0.5],
        [nearArm.ex + 6.5, nearArm.ey + 2.8],
        { t, seed: seed + 53, width: 1.5, color: PALETTE.ink, alpha: 0.72, boil: 0.4, doublePass: false }
      );
    }
  });
}

// ---------------------------------------------------------------------------
// 2. GIRL / WOMAN ACROSS 4 LIFE STAGES (`drawWoman`)
// ---------------------------------------------------------------------------

// Smooth piecewise interpolation of anatomical & costume metrics across age 0.0 -> 1.0
function getWomanMetrics(age) {
  const a = clamp(age, 0, 1);
  // 4 life-stage anchors: child (0.0), youth (0.33), middle/winter (0.65), elder (1.0)
  const keys = [
    // a,    legL, torsoL, headRx, headRy, shW,  stoop, skirtL, flare, shawl, coat, cane, gray
    [0.00,  31,   23,     5.5,    6.5,    7.4,  0.00,  22,     14.5,  0.0,   0.0,  0.0,  0.00],
    [0.33,  57,   35,     6.0,    7.5,    9.2,  0.00,  45,     22.5,  0.0,   0.0,  0.0,  0.00],
    [0.65,  56,   34.5,   6.1,    7.5,    9.8,  0.10,  48,     20.5,  1.0,   0.0,  0.0,  0.14],
    [1.00,  48,   30,     5.9,    7.3,    9.0,  0.37,  43,     18.5,  0.0,   1.0,  1.0,  1.00],
  ];

  let i = 0;
  while (i < keys.length - 2 && a > keys[i + 1][0]) i++;
  const k0 = keys[i];
  const k1 = keys[i + 1];
  const u = smooth((a - k0[0]) / Math.max(1e-5, k1[0] - k0[0]));

  return {
    legLen: lerp(k0[1], k1[1], u),
    torsoLen: lerp(k0[2], k1[2], u),
    headRx: lerp(k0[3], k1[3], u),
    headRy: lerp(k0[4], k1[4], u),
    shW: lerp(k0[5], k1[5], u),
    stoop: lerp(k0[6], k1[6], u),
    skirtLen: lerp(k0[7], k1[7], u),
    flare: lerp(k0[8], k1[8], u),
    shawlAmt: lerp(k0[9], k1[9], u),
    coatAmt: lerp(k0[10], k1[10], u),
    caneAmt: lerp(k0[11], k1[11], u),
    hairGray: lerp(k0[12], k1[12], u),
  };
}

// Compute slate-blue dress palette (strictly PALETTE.slateDress family, softly aged but never brown)
function getDressColors(age, dressFade = 0, glow = 0) {
  const effFade = clamp(dressFade + Math.max(0, age - 0.45) * 0.24 - glow * 0.35, 0, 0.46);
  const main = mixHex(PALETTE.slateDress, '#6F808B', effFade);
  const shadow = mixHex(main, PALETTE.ink, 0.36);
  const light = mixHex(main, PALETTE.paper, 0.28 + glow * 0.16);
  return { main, shadow, light };
}

// Physics-driven multi-vertex slate-blue dress silhouette & watercolor folds
function drawSlateDress(ctx, {
  waistX, waistY, shX, shY, torsoAngle,
  skirtLen, flare, localWind, speed, phase, pose,
  dressColors, t, seed,
  drawBodice = true,
  backKnee = null, frontKnee = null,
}) {
  const segs = 8;
  const leftEdge = [];
  const rightEdge = [];

  // Wind billow + motion drag
  const windForce = localWind * 28 - speed * 11;
  const flutterAmp = 1.6 + Math.abs(localWind) * 7.2 + speed * 3.4;

  const wHalf = flare * 0.27;
  const hemY = waistY + skirtLen;

  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0 = waist (pinned), 1 = free hem
    const free = Math.pow(u, 1.38);
    const wave = (
      Math.sin(t * 4.4 - u * 3.1 + seed * 0.7) * 0.65 +
      Math.sin(t * 7.1 - u * 5.2 + seed * 1.9) * 0.35 +
      fbm1D(t * 2.2 + u * 2.5 + seed, seed + 13) * 0.55
    ) * flutterAmp * free;

    // Leg kick pushes hem dynamically during walk/run/pedal
    let kickBack = 0;
    let kickFront = 0;
    if (pose === 'walk' || pose === 'run' || pose === 'pushBike') {
      const kScale = pose === 'run' ? 14 : 7.5;
      kickBack = Math.min(0, Math.sin(phase) * kScale) * free;
      kickFront = Math.max(0, Math.sin(phase) * kScale) * free;
    } else if (pose === 'pedal') {
      // Skirt drapes over raised front knee and streams backward behind saddle
      kickFront = (frontKnee ? Math.max(0, frontKnee.jx - waistX - 4) * 0.55 : 10) * Math.sin(u * Math.PI * 0.85);
      kickBack = -14 * free;
    }

    const baseL = waistX - lerp(wHalf, flare * 0.72, Math.pow(u, 0.85));
    const baseR = waistX + lerp(wHalf, flare * 0.58, Math.pow(u, 0.85));

    const lx = baseL + windForce * 0.72 * free + wave + kickBack;
    const rx = baseR + windForce * 0.42 * free + wave * 0.62 + kickFront;
    const py = lerp(waistY, hemY, u) - Math.abs(windForce) * 0.08 * free;

    leftEdge.push([lx, py]);
    rightEdge.push([rx, py]);
  }

  // Multi-vertex fluttering bottom hem (11 vertices across hem width)
  const hemPts = [];
  const hemN = 10;
  for (let j = 0; j <= hemN; j++) {
    const v = j / hemN; // 0 = right (front), 1 = left (back)
    const hx = lerp(rightEdge[segs][0], leftEdge[segs][0], v);
    const hy = lerp(rightEdge[segs][1], leftEdge[segs][1], v);
    const ripple = (
      Math.sin(v * Math.PI * 3.0 + t * 5.2 + seed) * (1.2 + Math.abs(localWind) * 3.0 + speed * 1.4) +
      Math.cos(v * Math.PI * 5.0 - t * 3.7 + seed * 2) * 0.8
    );
    const lift = -Math.sin(v * Math.PI) * 1.6;
    hemPts.push([hx, hy + ripple + lift]);
  }

  // Full dress polygon (with bodice if not covered by shawl/coat)
  const perpX = Math.cos(torsoAngle);
  const perpY = Math.sin(torsoAngle);
  const poly = drawBodice
    ? [
        [shX - perpX * 5.5, shY - perpY * 5.5 + 1],
        [shX + perpX * 5.5, shY + perpY * 5.5 + 1],
        ...rightEdge,
        ...hemPts.slice(1, hemN),
        ...leftEdge.slice().reverse(),
      ]
    : [
        ...rightEdge,
        ...hemPts.slice(1, hemN),
        ...leftEdge.slice().reverse(),
      ];

  // Pass 1: Soft watercolor bleed & stippled slate-blue body
  washPoly(ctx, poly, {
    color: dressColors.main,
    alpha: 0.94,
    seed: seed + 41,
    t,
    boil: 0.55,
    feather: true,
    grainAlpha: 0.18,
    edgeBloom: 0.16,
    gradDir: [
      rightEdge[0][0] + 6, waistY - 8,
      leftEdge[segs][0] - 6, hemY,
      dressColors.shadow,
    ],
  });

  // Pass 2: Soft watercolor shadow pleat folds flowing from waist to hem
  for (let p = 0; p < 2; p++) {
    const frac = p === 0 ? 0.34 : 0.68;
    const pleat = [
      [lerp(rightEdge[0][0], leftEdge[0][0], frac), waistY + 2],
      [lerp(rightEdge[4][0], leftEdge[4][0], frac + 0.04), lerp(waistY, hemY, 0.5)],
      [lerp(rightEdge[segs][0], leftEdge[segs][0], frac + 0.08), hemY - 2],
      [lerp(rightEdge[segs][0], leftEdge[segs][0], frac - 0.06), hemY - 1],
      [lerp(rightEdge[4][0], leftEdge[4][0], frac - 0.04), lerp(waistY, hemY, 0.5)],
    ];
    washPoly(ctx, pleat, {
      color: dressColors.shadow,
      alpha: 0.28,
      seed: seed + 45 + p,
      t,
      boil: 0.5,
      feather: false,
      grainAlpha: 0.12,
      edgeBloom: 0.04,
    });
  }

  // Pass 3: Delicate sky-lit highlight on leading windward edge
  inkPath(ctx, [rightEdge[1], rightEdge[3], rightEdge[5], rightEdge[7]], {
    t, seed: seed + 48, width: 1.6, color: dressColors.light, alpha: 0.55, boil: 0.5, taper: true, doublePass: false,
  });

  // Pass 4: Boiled calligraphic ink outline on skirt & fluttering hem
  inkPath(ctx, leftEdge, {
    t, seed: seed + 49, width: 1.45, color: PALETTE.ink, alpha: 0.78, boil: 0.65, taper: true, doublePass: true,
  });
  inkPath(ctx, rightEdge, {
    t, seed: seed + 50, width: 1.4, color: PALETTE.ink, alpha: 0.74, boil: 0.65, taper: true, doublePass: false,
  });
  inkPath(ctx, hemPts, {
    t, seed: seed + 51, width: 1.45, color: PALETTE.ink, alpha: 0.8, boil: 0.7, taper: true, doublePass: true,
  });
}

// Expressive age-adaptive hair for girl/woman (bob -> flowing -> chignon -> silver-white elder bun)
function drawWomanHair(ctx, rot, rx, ry, age, hairGray, localWind, speed, t, seed) {
  const hairBase = mixHex(PALETTE.ink, PALETTE.paper, hairGray * 0.92);
  const hairShade = mixHex(PALETTE.espresso, PALETTE.sepiaLight, hairGray * 0.85);
  const windTail = localWind * 14 - speed * 8;
  const flutter = Math.sin(t * 4.6 + seed) * (1.2 + Math.abs(localWind) * 3.6 + speed * 2.2);

  if (age < 0.22) {
    // Childhood bobbed dark ink hair with nimble cheek curve & wind wisps
    const bob = [
      rot(-rx * 1.08, ry * 0.45),
      rot(-rx * 1.05, -ry * 0.68),
      rot(-rx * 0.15, -ry * 1.15),
      rot(rx * 0.82, -ry * 0.78),
      rot(rx * 0.78, -ry * 0.35),
      rot(rx * 0.12, -ry * 0.45),
      rot(-rx * 0.25, ry * 0.42),
      rot(-rx * 0.95 + Math.min(0, windTail * 0.35), ry * 0.88 + flutter * 0.25),
    ];
    washPoly(ctx, bob, { color: hairBase, alpha: 0.96, seed: seed + 60, t, boil: 0.45, feather: false, grainAlpha: 0.12 });
    inkPath(ctx, [
      rot(-rx * 0.9, ry * 0.3),
      rot(-rx * 1.35 + windTail * 0.35, ry * 0.65 + flutter * 0.35),
      rot(-rx * 1.65 + windTail * 0.55, ry * 0.95 + flutter * 0.55),
    ], { t, seed: seed + 61, width: 1.6, color: hairBase, alpha: 0.85, boil: 0.65, taper: true, doublePass: false });
  } else if (age < 0.55) {
    // Girlhood / youth: longer flowing wind-swept dark ink hair streaming behind
    const flowLen = lerp(12, 26, smooth((age - 0.18) / 0.32));
    const cap = [
      rot(-rx * 1.05, ry * 0.3),
      rot(-rx * 1.0, -ry * 0.75),
      rot(-rx * 0.1, -ry * 1.16),
      rot(rx * 0.82, -ry * 0.78),
      rot(rx * 0.72, -ry * 0.35),
      rot(rx * 0.05, -ry * 0.48),
      rot(-rx * 0.45, ry * 0.38),
    ];
    washPoly(ctx, cap, { color: hairBase, alpha: 0.96, seed: seed + 62, t, boil: 0.45, feather: false, grainAlpha: 0.12 });

    // Multi-vertex flowing hair ribbon draping softly with gravity & lifting dynamically in wind/speed
    const streamTop = [];
    const streamBot = [];
    const windLift = clamp(Math.abs(localWind) * 1.15 + speed * 0.65, 0, 1.35);
    for (let i = 0; i <= 5; i++) {
      const u = i / 5;
      const wv = Math.sin(t * 4.8 - u * 3.2 + seed) * (1.1 + windLift * 2.8) * u;
      // Calm air drapes gracefully down her back/shoulders; headwind/cycling streams backward
      const sx = -rx * 0.82 - flowLen * u * (0.28 + 0.58 * clamp(windLift, 0, 1)) + windTail * 0.42 * u;
      const gravityDrop = lerp(ry * 0.12, ry * 2.15, Math.pow(u, 0.92)) * (1 - clamp(windLift * 0.58, 0, 0.68));
      const sy = -ry * 0.1 + gravityDrop + wv + Math.sin(u * Math.PI) * 1.8;
      const thick = lerp(5.0, 0.95, u);
      streamTop.push(rot(sx, sy - thick * 0.5));
      streamBot.push(rot(sx, sy + thick * 0.5));
    }
    const streamPoly = [...streamTop, ...streamBot.reverse()];
    washPoly(ctx, streamPoly, { color: hairBase, alpha: 0.92, seed: seed + 63, t, boil: 0.55, feather: true, grainAlpha: 0.14 });
    // Wispy loose ink strand curving softly along the hair flow
    const tipX = -rx * 0.85 - flowLen * (0.35 + 0.62 * clamp(windLift, 0, 1)) + windTail * 0.52;
    const tipY = ry * lerp(1.95, 0.55, clamp(windLift * 0.7, 0, 1)) + flutter * 0.65;
    inkPath(ctx, [
      rot(-rx * 0.72, ry * 0.12),
      rot(lerp(-rx * 0.8, tipX, 0.55), lerp(ry * 0.35, tipY, 0.52) + flutter * 0.35),
      rot(tipX, tipY),
    ], { t, seed: seed + 64, width: 1.35, color: hairBase, alpha: 0.76, boil: 0.68, taper: true, doublePass: false });
  } else {
    // Middle years chignon -> Elder white-haired bun
    const cap = [
      rot(-rx * 1.05, ry * 0.2),
      rot(-rx * 1.0, -ry * 0.78),
      rot(-rx * 0.08, -ry * 1.14),
      rot(rx * 0.82, -ry * 0.76),
      rot(rx * 0.65, -ry * 0.36),
      rot(-rx * 0.08, -ry * 0.46),
      rot(-rx * 0.55, ry * 0.35),
    ];
    washPoly(ctx, cap, {
      color: hairBase,
      alpha: 0.96,
      seed: seed + 65,
      t,
      boil: 0.45,
      feather: false,
      grainAlpha: 0.14,
      gradDir: [rot(0, -ry)[0], rot(0, -ry)[1], rot(-rx, ry)[0], rot(-rx, ry)[1], hairShade],
    });
    // Gathered nape bun (catches pale coastal light in old age!)
    const bunCenter = rot(-rx * 1.18, ry * 0.14);
    const bunPts = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      bunPts.push([bunCenter[0] + Math.cos(ang) * 4.4, bunCenter[1] + Math.sin(ang) * 3.9]);
    }
    washPoly(ctx, bunPts, {
      color: hairBase, alpha: 0.96, seed: seed + 66, t, boil: 0.4, feather: false, grainAlpha: 0.14,
    });
    inkPath(ctx, bunPts, {
      t, seed: seed + 67, width: 1.2, color: hairGray > 0.5 ? PALETTE.sepiaDark : PALETTE.ink,
      alpha: 0.75, closed: true, boil: 0.45, taper: false, doublePass: false,
    });
    // Delicate silver/sepia contour lines across hair cap so white elder hair reads crisply against pale sky!
    inkPath(ctx, [rot(-rx * 1.0, -ry * 0.55), rot(-rx * 0.1, -ry * 1.12), rot(rx * 0.78, -ry * 0.7)], {
      t, seed: seed + 68, width: 1.25, color: hairGray > 0.5 ? PALETTE.sepiaDark : PALETTE.ink,
      alpha: 0.72, boil: 0.45, taper: true, doublePass: false,
    });
    // Wispy stray strand catching the coastal breeze
    inkPath(ctx, [
      rot(-rx * 0.95, ry * 0.35),
      rot(-rx * 1.35 + windTail * 0.25, ry * 0.55 + flutter * 0.35),
    ], { t, seed: seed + 69, width: 0.95, color: hairGray > 0.5 ? PALETTE.sepiaLight : PALETTE.ink, alpha: 0.65, boil: 0.6, taper: true, doublePass: false });
  }
}

export function drawWoman(ctx, x, y, t, {
  scale = 1,
  age = 0,
  pose = 'stand', // 'stand'|'walk'|'pedal'|'pushBike'|'restHandOnBow'|'curlInHull'|'riseYoung'|'run'|'embrace'
  phase = 0,
  dir = 1,
  wind = 0.15,
  alpha = 1,
  leanAngle = 0,
  dressFade = 0,
  seed = 23,
} = {}) {
  const localWind = wind * dir;

  withFigureTransform(ctx, x, y, scale, dir, alpha, leanAngle, (c) => {
    const breath = Math.sin(t * 1.55 + seed * 0.4) * 0.85;

    // ---------------------------------------------------------
    // Special Pose: CURL IN HULL (peacefully curled inside stranded rowboat)
    // Origin (0, 0) = boat waterline/silt contact point!
    // ---------------------------------------------------------
    if (pose === 'curlInHull') {
      const m = getWomanMetrics(age);
      const dressColors = getDressColors(age, dressFade * 0.45, 0.55);
      const coatCol = PALETTE.espresso;

      // Soft, tender hand-tinted slate-blue memory glow around curled dress inside dark hull
      smudgeShadow(c, 0, -23, 42, 18, {
        color: dressColors.main, alpha: 0.3 + Math.sin(t * 1.2) * 0.03, seed: seed + 1, t,
      });

      // Open espresso coat tucked warmly underneath/behind her shoulder so the slate-blue dress shines clearly above the gunwale
      if (m.coatAmt > 0.2 || m.shawlAmt > 0.2) {
        const coatBed = [
          [-26, -22 + breath * 0.2],
          [-14, -31.5 + breath * 0.4],
          [8, -28 + breath * 0.3],
          [16, -18],
          [-22, -16],
        ];
        washPoly(c, coatBed, {
          color: coatCol, alpha: 0.88, seed: seed + 6, t, boil: 0.5, feather: true, grainAlpha: 0.16,
        });
      }

      // Curled torso, hip & slate-blue dress lifted cleanly so the muted #5A7385 heartbeat reads unmistakably inside the clinker curve
      const dressCurlPts = [
        [-23, -24.5 + breath * 0.3],
        [-9, -35.5 + breath * 0.55],
        [11, -33.0 + breath * 0.45],
        [27, -25.0 + breath * 0.2],
        [31, -15.5],
        [16, -12.0],
        [-11, -13.0],
        [-26, -17.5],
      ];
      washPoly(c, dressCurlPts, {
        color: dressColors.main,
        alpha: 0.98,
        seed: seed + 2,
        t,
        boil: 0.5,
        feather: true,
        grainAlpha: 0.18,
        edgeBloom: 0.16,
        gradDir: [-6, -36, 16, -12, dressColors.shadow],
      });
      // Soft sky-lit watercolor rim along the upper curled dress arc
      inkPath(c, [[-18, -29.5], [-6, -34.8 + breath * 0.5], [12, -32.0 + breath * 0.4], [24, -25.5]], {
        t, seed: seed + 3, width: 2.6, color: dressColors.light, alpha: 0.72, boil: 0.5, taper: true, doublePass: false,
      });
      // Drapery fold creases inside curled skirt
      inkCurve(c, [-6, -28], [5, -24], [15, -21], [23, -17], {
        t, seed: seed + 4, width: 1.5, color: dressColors.shadow, alpha: 0.52, boil: 0.55, doublePass: false,
      });
      inkPath(c, dressCurlPts, {
        t, seed: seed + 5, width: 1.5, color: PALETTE.ink, alpha: 0.82, closed: true, boil: 0.55, taper: false, doublePass: true,
      });

      // Resting folded forearm & hand nestled beneath cheek
      drawTaperedLimb(c, -21, -23.5, -31, -20.5, 5.2, 3.8, { color: coatCol, t, seed: seed + 8, outlineWidth: 1.0 });
      inkDot(c, -30, -20.5, 2.4, { color: '#CEC3B1', alpha: 0.94, seed: seed + 9, t });

      // Head & white-haired elder bun nestled clearly above the inner thwart
      const { rot } = drawProfileHead(c, -29.5, -27.5 + breath * 0.3, m.headRx * 1.06, m.headRy * 1.06, -1.08, { t, seed: seed + 10 });
      drawWomanHair(c, rot, m.headRx * 1.06, m.headRy * 1.06, age, m.hairGray, localWind * 0.15, 0, t, seed + 11);

      // Subtle shoe tips tucked near front knee
      drawShoe(c, 25, -17, 0.32, { len: 8.8, height: 3.5, t, seed: seed + 12 });
      return;
    }

    // ---------------------------------------------------------
    // Special Pose: RISE YOUNG (smooth uncurl -> rise -> stand upright in memory)
    // phase: 0.0 (low/curled in hull) -> 0.5 (rising/kneeling) -> 1.0 (standing tall & radiant)
    // ---------------------------------------------------------
    const isRise = pose === 'riseYoung';
    const riseU = isRise ? smooth(clamp(phase, 0, 1)) : 1;

    // Metrics (if riseYoung is active, gently dissolve elder stoop as she rises)
    const m = getWomanMetrics(age);
    const effStoop = isRise ? m.stoop * (1 - riseU) : m.stoop;
    const dressColors = getDressColors(age, dressFade, isRise ? riseU * 0.25 : 0);

    const isWalk = pose === 'walk' || pose === 'walkTogether';
    const isRun = pose === 'run';
    const isPedal = pose === 'pedal';
    const isPush = pose === 'pushBike';
    const isBow = pose === 'restHandOnBow';
    const isEmbrace = pose === 'embrace';

    // Ground contact shadow (omitted on bike; fades in softly during riseYoung as feet land on silt)
    if (!isPedal) {
      const riseShadow = isRise ? smooth(clamp((phase - 0.54) / 0.36, 0, 1)) : 1;
      if (riseShadow > 0.02) {
        const shRx = isRise ? lerp(20, 16, riseU) : (isRun ? 17 : 15);
        smudgeShadow(c, isPush ? -22 : 0, 1.5, shRx, 3.8, {
          color: PALETTE.ink, alpha: 0.24 * riseShadow, seed: seed + 1, t,
        });
      }
    }

    const thighLen = m.legLen * 0.51;
    const shinLen = m.legLen * 0.49;
    const uArm = m.torsoLen * 0.56;
    const fArm = m.torsoLen * 0.54;

    let hipX = 0, hipY = -m.legLen;
    let torsoAngle = effStoop;
    let headTilt = effStoop * 0.72;
    let nearFootX = 3, nearFootY = 0, nearFootAng = 0;
    let farFootX = -4, farFootY = 0, farFootAng = 0;
    let nearHandX = 5, nearHandY = hipY + 4;
    let farHandX = -5, farHandY = hipY + 5;
    let speed = 0;
    let caneFootX = 18;
    let caneFootY = 0;
    let showCane = m.caneAmt > 0.22 && !isPedal && !isPush && !isRun && !isEmbrace && !isRise;

    if (isPedal) {
      // Locked directly to BIKE_GEO saddle & crank circle!
      speed = 1.05;
      hipX = BIKE_GEO.saddle[0] + 1;
      hipY = BIKE_GEO.saddle[1] - 2;
      torsoAngle = 0.28 + Math.max(0, -localWind) * 0.12;
      headTilt = 0.08;

      const crankA = phase;
      nearFootX = BIKE_GEO.bb[0] + Math.cos(crankA) * BIKE_GEO.crankR;
      nearFootY = BIKE_GEO.bb[1] + Math.sin(crankA) * BIKE_GEO.crankR - 2;
      nearFootAng = 0.08 + Math.sin(crankA) * 0.14;

      farFootX = BIKE_GEO.bb[0] + Math.cos(crankA + Math.PI) * BIKE_GEO.crankR;
      farFootY = BIKE_GEO.bb[1] + Math.sin(crankA + Math.PI) * BIKE_GEO.crankR - 2;
      farFootAng = 0.08 + Math.sin(crankA + Math.PI) * 0.14;

      nearHandX = BIKE_GEO.barGrip[0] + 1;
      nearHandY = BIKE_GEO.barGrip[1] + 1;
      farHandX = BIKE_GEO.barGrip[0] + 4;
      farHandY = BIKE_GEO.barGrip[1] - 1;
    } else if (isPush) {
      // Walking beside/slightly behind bicycle in snow, hands gripping handlebar & saddle
      speed = 0.58;
      const p = phase;
      const s1 = Math.sin(p);
      const c1 = Math.cos(p);
      const s2 = Math.sin(p + Math.PI);
      const c2 = Math.cos(p + Math.PI);
      const baseX = -24; // stands naturally just behind saddle & beside bike!
      hipX = baseX;
      hipY = -m.legLen + 1.5 - Math.abs(s1) * 2.5;
      torsoAngle = effStoop + 0.28;
      headTilt = effStoop * 0.6 + 0.18;

      const stride = 15;
      nearFootX = baseX + s1 * stride;
      nearFootY = Math.min(0, -Math.max(0, c1) * 6);
      nearFootAng = clamp(-c1 * 0.2, -0.22, 0.16);

      farFootX = baseX + s2 * stride;
      farFootY = Math.min(0, -Math.max(0, c2) * 6);
      farFootAng = clamp(-c2 * 0.2, -0.22, 0.16);

      // Hands reach smoothly onto bicycle handlebars & saddle!
      nearHandX = BIKE_GEO.saddle[0] + 2;
      nearHandY = BIKE_GEO.saddle[1] - 1;
      farHandX = BIKE_GEO.barGrip[0] - 2;
      farHandY = BIKE_GEO.barGrip[1] + 1;
    } else if (isWalk) {
      speed = lerp(0.85, 0.42, clamp(age, 0, 1));
      const p = phase;
      const s1 = Math.sin(p);
      const c1 = Math.cos(p);
      const s2 = Math.sin(p + Math.PI);
      const c2 = Math.cos(p + Math.PI);

      // Stride scales proportionally with leg length & slows delicately in old age
      const stride = m.legLen * lerp(0.42, 0.26, age);
      const lift = lerp(7.5, 3.6, age);
      const bob = Math.abs(s1) * lerp(3.2, 1.5, age) - 1.6;
      hipY = -m.legLen - bob;
      torsoAngle = effStoop + 0.06 + Math.sin(p * 2) * 0.015;
      headTilt = effStoop * 0.72 + 0.04;

      nearFootX = s1 * stride;
      nearFootY = Math.min(0, -Math.max(0, c1) * lift);
      nearFootAng = clamp(-c1 * 0.24, -0.26, 0.18);

      farFootX = s2 * stride;
      farFootY = Math.min(0, -Math.max(0, c2) * lift);
      farFootAng = clamp(-c2 * 0.24, -0.26, 0.18);

      const armSwing = m.torsoLen * lerp(0.44, 0.2, age);
      farHandX = -s2 * armSwing - 1;
      farHandY = hipY + 5 + Math.abs(s2) * 2;

      if (showCane) {
        // Elder plants wooden cane rhythmically forward with her step
        const caneSwing = Math.max(0, -s1);
        caneFootX = 16 + caneSwing * 10;
        caneFootY = -Math.max(0, -c1) * 3.5;
        nearHandX = caneFootX - 3;
        nearHandY = hipY + 4;
      } else {
        nearHandX = -s1 * armSwing + 2;
        nearHandY = hipY + 5 + Math.abs(s1) * 2;
      }
    } else if (isRun) {
      // Joyful buoyant reunion run across the glassy tidal flat
      speed = 1.45;
      const p = phase;
      const s1 = Math.sin(p);
      const c1 = Math.cos(p);
      const s2 = Math.sin(p + Math.PI);
      const c2 = Math.cos(p + Math.PI);

      const stride = m.legLen * 0.58;
      const bounce = Math.sin(p * 2 - 0.4) * 5.2;
      hipY = -m.legLen - 3 - bounce;
      torsoAngle = 0.26 + Math.sin(p * 2) * 0.03;
      headTilt = 0.05;

      nearFootX = s1 * stride;
      nearFootY = Math.min(0, -Math.max(0, c1) * 16) - Math.max(0, -s1) * 6;
      nearFootAng = clamp(-c1 * 0.45 - 0.1, -0.55, 0.35);

      farFootX = s2 * stride;
      farFootY = Math.min(0, -Math.max(0, c2) * 16) - Math.max(0, -s2) * 6;
      farFootAng = clamp(-c2 * 0.45 - 0.1, -0.55, 0.35);

      // Expressive lifted arms during joyful run
      const armSw = m.torsoLen * 0.62;
      nearHandX = -s1 * armSw + 6;
      nearHandY = hipY - 11 + c1 * 5;
      farHandX = -s2 * armSw + 4;
      farHandY = hipY - 12 + c2 * 5;
    } else if (isBow) {
      // Elder resting her weathered hand tenderly on the bow of the stranded rowboat
      hipX = -2;
      hipY = -m.legLen + 1;
      torsoAngle = effStoop + 0.18;
      headTilt = effStoop * 0.8 + 0.16;
      nearFootX = 5;
      farFootX = -7;
      // Lead hand reaches forward onto boat bow
      farHandX = 28;
      farHandY = -36 + breath * 0.4;
      // Near hand steadies herself on cane
      caneFootX = 8;
      caneFootY = 0;
      nearHandX = 7;
      nearHandY = hipY + 5;
    } else if (isEmbrace) {
      // Leaning gently into his arms
      hipX = 0;
      hipY = -m.legLen;
      torsoAngle = 0.14;
      headTilt = -0.14; // tilting softly up/into his shoulder
      nearFootX = 6;
      farFootX = -6;
      nearHandX = 20;
      nearHandY = hipY - m.torsoLen * 0.72;
      farHandX = 22;
      farHandY = hipY - m.torsoLen * 0.58;
    } else if (isRise) {
      // Smooth continuous metamorphosis from curled inside hull (0.0) -> rising tall inside hull (0.58) -> stepping cleanly over low rim onto wet silt (1.0)
      const riseBody = smooth(clamp(phase / 0.58, 0, 1));
      const stepU = smooth(clamp((phase - 0.52) / 0.48, 0, 1));
      const stepArc = Math.sin(stepU * Math.PI);

      hipX = lerp(-4, 0, riseBody);
      hipY = lerp(-23, -m.legLen, riseBody) - stepArc * 4.5;
      torsoAngle = lerp(0.46, 0.1, riseBody) + stepArc * 0.08;
      headTilt = lerp(0.14, -0.02, riseBody);

      // Feet remain tucked inside hull during riseBody, then front leg lifts smoothly over gunwale and lands on wet silt
      nearFootX = lerp(8, 14, riseBody) + stepArc * 8 - stepU * 8;
      nearFootY = lerp(-4, -2, riseBody) - stepArc * 13 + stepU * 2;
      nearFootAng = -stepArc * 0.22;

      farFootX = lerp(-14, -6, riseBody) - stepArc * 5;
      farFootY = lerp(-3, 0, riseBody) - Math.sin(clamp((stepU - 0.35) / 0.65, 0, 1) * Math.PI) * 7;

      // Graceful arms bracing lightly on gunwale while rising, then lifting free ready to run
      nearHandX = lerp(18, 9, riseBody) + stepArc * 6;
      nearHandY = lerp(-24, hipY + 1, riseBody) - stepArc * 6;
      farHandX = lerp(-6, -4, riseBody) - stepArc * 4;
      farHandY = lerp(-21, hipY + 3, riseBody) - stepArc * 4;
      speed = stepArc * 0.55;
    } else {
      // Poised coastal stand
      hipY = -m.legLen + breath * 0.3;
      torsoAngle = effStoop + localWind * 0.03;
      headTilt = effStoop * 0.65 + Math.sin(t * 0.7 + seed) * 0.03;
      nearFootX = 3.5;
      farFootX = -4.5;
      if (showCane) {
        caneFootX = 18;
        caneFootY = 0;
        nearHandX = 14.5;
        nearHandY = hipY + 4;
        farHandX = -3;
        farHandY = hipY + 7;
      } else {
        nearHandX = 3;
        nearHandY = hipY + 6 + breath * 0.4;
        farHandX = -4;
        farHandY = hipY + 6 + breath * 0.4;
      }
    }

    // Torso, waist, shoulder, neck, head coordinates
    const waistX = hipX + Math.sin(torsoAngle * 0.8) * (m.torsoLen * 0.25);
    const waistY = hipY - Math.cos(torsoAngle * 0.8) * (m.torsoLen * 0.25);
    const shX = hipX + Math.sin(torsoAngle) * m.torsoLen;
    const shY = hipY - Math.cos(torsoAngle) * m.torsoLen + breath * 0.45;
    const neckX = shX + Math.sin(torsoAngle + 0.08) * 5.2;
    const neckY = shY - Math.cos(torsoAngle + 0.08) * 5.2;
    const headX = neckX + Math.sin(headTilt * 0.6) * (m.headRy * 1.05);
    const headY = neckY - Math.cos(headTilt * 0.6) * (m.headRy * 1.05);

    const legColor = mixHex(PALETTE.espresso, PALETTE.ink, 0.42);
    const skinArmColor = m.coatAmt > 0.4 ? PALETTE.espresso : (m.shawlAmt > 0.4 ? '#221814' : '#CFC5B6');
    const sleeveColor = m.coatAmt > 0.35
      ? PALETTE.espresso
      : (m.shawlAmt > 0.35 ? '#201713' : dressColors.main);

    // 1. Far Leg
    const farLeg = solveIK(hipX - 1.5, hipY, farFootX, farFootY - 2.2, thighLen, shinLen, -1);
    drawTaperedLimb(c, hipX - 1.5, hipY, farLeg.jx, farLeg.jy, 7.2, 5.2, {
      color: legColor, t, seed: seed + 20, alpha: 0.88, outlineWidth: 1.05,
    });
    drawTaperedLimb(c, farLeg.jx, farLeg.jy, farLeg.ex, farLeg.ey, 5.0, 3.3, {
      color: legColor, t, seed: seed + 21, alpha: 0.88, outlineWidth: 1.0,
    });
    drawShoe(c, farLeg.ex, farLeg.ey + 1.2, farFootAng, {
      len: lerp(8, 10.5, smooth(age * 2.5)), height: 3.8, t, seed: seed + 22,
    });

    // 2. Far Arm (behind dress/torso)
    const farArmBend = isPedal || isPush || isBow || isEmbrace ? 1 : 1;
    const farArm = solveIK(shX - 1.5, shY + 3, farHandX, farHandY, uArm, fArm, farArmBend);
    drawTaperedLimb(c, shX - 1.5, shY + 3, farArm.jx, farArm.jy, 5.8, 4.4, {
      color: sleeveColor, t, seed: seed + 23, alpha: 0.9, outlineWidth: 1.05,
    });
    drawTaperedLimb(c, farArm.jx, farArm.jy, farArm.ex, farArm.ey, 4.2, 3.0, {
      color: skinArmColor, t, seed: seed + 24, alpha: 0.9, outlineWidth: 0.95,
    });
    inkDot(c, farArm.ex, farArm.ey, 2.0, { color: '#CEC3B1', alpha: 0.9, seed: seed + 25, t });

    // 3. Near Leg
    const nearLeg = solveIK(hipX + 1.5, hipY, nearFootX, nearFootY - 2.2, thighLen, shinLen, -1);
    drawTaperedLimb(c, hipX + 1.5, hipY, nearLeg.jx, nearLeg.jy, 7.6, 5.5, {
      color: legColor, t, seed: seed + 26, alpha: 0.92, outlineWidth: 1.1,
    });
    drawTaperedLimb(c, nearLeg.jx, nearLeg.jy, nearLeg.ex, nearLeg.ey, 5.3, 3.5, {
      color: legColor, t, seed: seed + 27, alpha: 0.92, outlineWidth: 1.05,
    });
    drawShoe(c, nearLeg.ex, nearLeg.ey + 1.2, nearFootAng, {
      len: lerp(8.2, 10.8, smooth(age * 2.5)), height: 3.9, t, seed: seed + 28,
    });

    // 4. Physics-Driven Slate-Blue Dress (THE SINGLE CHROMATIC HEARTBEAT)
    drawSlateDress(c, {
      waistX,
      waistY,
      shX,
      shY,
      torsoAngle,
      skirtLen: m.skirtLen,
      flare: m.flare,
      localWind,
      speed,
      phase,
      pose,
      dressColors,
      t,
      seed,
      drawBodice: m.shawlAmt < 0.65 && m.coatAmt < 0.65,
      backKnee: farLeg,
      frontKnee: nearLeg,
    });

    // 5a. Middle-Years / Winter Heavy Dark Charcoal-Espresso Shawl (age ~0.65)
    // Leaves the faded #5A7385 slate-blue skirt & hem clearly peeking below!
    if (m.shawlAmt > 0.08) {
      const sa = clamp(m.shawlAmt, 0, 1);
      const shawlDark = '#1A1411';
      const shawlMid = PALETTE.espresso;
      const windPush = localWind * 14 - speed * 6;
      const sw = Math.sin(t * 3.8 + seed) * (1.2 + Math.abs(localWind) * 3.2);
      const shawlBottomY = lerp(waistY - 4, waistY + m.skirtLen * 0.44, sa);
      const shawlPts = [
        [neckX - 5, neckY + 1],
        [neckX + 5.5, neckY + 2],
        [shX + 10.5, shY + 8],
        [waistX + 12 + windPush * 0.25, shawlBottomY - 3],
        [waistX + 2 + windPush * 0.35 + sw * 0.4, shawlBottomY + 4],
        [waistX - 14 + windPush * 0.65 + sw, shawlBottomY + 1],
        [shX - 13 + windPush * 0.25, shY + 11],
      ];
      washPoly(c, shawlPts, {
        color: shawlMid,
        alpha: 0.96 * sa,
        seed: seed + 70,
        t,
        boil: 0.55,
        feather: true,
        grainAlpha: 0.2,
        edgeBloom: 0.14,
        gradDir: [shX - 10, shY, waistX + 10, shawlBottomY, shawlDark],
      });
      // Shawl diagonal fold & soft fringe lines
      inkCurve(c, [neckX + 3, neckY + 4], [shX - 2, shY + 14], [waistX - 6, shawlBottomY - 4], [waistX - 12 + windPush * 0.5, shawlBottomY], {
        t, seed: seed + 71, width: 1.6, color: PALETTE.ink, alpha: 0.65 * sa, boil: 0.6, doublePass: false,
      });
      inkPath(c, shawlPts, {
        t, seed: seed + 72, width: 1.5, color: PALETTE.ink, alpha: 0.82 * sa, closed: true, boil: 0.6, taper: false, doublePass: true,
      });
    }

    // 5b. Elder Open Dark Espresso Coat (age ~1.0)
    // Open along the front so her faded #5A7385 slate-blue dress & fluttering hem remain visible!
    if (m.coatAmt > 0.08) {
      const ca = clamp(m.coatAmt, 0, 1);
      const windPush = localWind * 14 - speed * 5;
      const coatHemY = waistY + m.skirtLen * 0.84;
      const coatBack = [
        [neckX - 5.5, neckY + 1],
        [neckX + 4.5, neckY + 2],
        [shX + 5.5, shY + 10],
        [waistX + 2.5 + windPush * 0.2, lerp(shY, coatHemY, 0.55)],
        [waistX + 1.5 + windPush * 0.35, coatHemY - 2],
        [waistX - 16 + windPush * 0.65 + Math.sin(t * 3.1 + seed) * 1.4, coatHemY + 1],
        [waistX - 14 + windPush * 0.3, lerp(shY, coatHemY, 0.5)],
        [shX - 11.5, shY + 6],
      ];
      washPoly(c, coatBack, {
        color: PALETTE.espresso,
        alpha: 0.96 * ca,
        seed: seed + 75,
        t,
        boil: 0.55,
        feather: true,
        grainAlpha: 0.18,
        edgeBloom: 0.13,
        gradDir: [shX - 10, shY, waistX + 6, coatHemY, PALETTE.ink],
      });
      // Subtle sepia sky-rim on stooped back
      inkPath(c, [coatBack[7], coatBack[6], coatBack[5]], {
        t, seed: seed + 76, width: 1.7, color: PALETTE.sepiaDark, alpha: 0.48 * ca, boil: 0.55, taper: true, doublePass: false,
      });
      inkPath(c, coatBack, {
        t, seed: seed + 77, width: 1.5, color: PALETTE.ink, alpha: 0.84 * ca, closed: true, boil: 0.6, taper: false, doublePass: true,
      });
    }

    // 6. Head & Age-Adaptive Hair
    const { rot } = drawProfileHead(c, headX, headY, m.headRx, m.headRy, headTilt, { t, seed: seed + 80 });
    drawWomanHair(c, rot, m.headRx, m.headRy, age, m.hairGray, localWind, speed, t, seed + 81);

    // 7. Weathered Wooden Cane (Elder)
    if (showCane) {
      const caneTopX = nearHandX;
      const caneTopY = nearHandY;
      // Slender slightly curved sepia wooden cane shaft
      inkLine(c, caneTopX, caneTopY, caneFootX, caneFootY, {
        t, seed: seed + 85, width: 2.3, color: PALETTE.sepiaDark, alpha: 0.92 * m.caneAmt, boil: 0.55, taper: false, doublePass: true,
      });
      inkLine(c, caneTopX, caneTopY, caneFootX, caneFootY, {
        t, seed: seed + 86, width: 1.0, color: PALETTE.ink, alpha: 0.72 * m.caneAmt, boil: 0.45, taper: false, doublePass: false,
      });
      // Curved crook handle
      inkCurve(
        c,
        [caneTopX, caneTopY],
        [caneTopX + 0.5, caneTopY - 5.5],
        [caneTopX - 6.5, caneTopY - 5.5],
        [caneTopX - 6.8, caneTopY - 1.2],
        { t, seed: seed + 87, width: 2.1, color: PALETTE.espresso, alpha: 0.92 * m.caneAmt, boil: 0.4, taper: false, doublePass: false }
      );
    }

    // 8. Near Arm (in front of dress/shawl/coat)
    const nearArm = solveIK(shX + 1.2, shY + 4, nearHandX, nearHandY, uArm, fArm, 1);
    drawTaperedLimb(c, shX + 1.2, shY + 4, nearArm.jx, nearArm.jy, 6.2, 4.6, {
      color: sleeveColor, t, seed: seed + 90, alpha: 0.95, outlineWidth: 1.1,
    });
    drawTaperedLimb(c, nearArm.jx, nearArm.jy, nearArm.ex, nearArm.ey, 4.4, 3.1, {
      color: skinArmColor, t, seed: seed + 91, alpha: 0.95, outlineWidth: 1.0,
    });
    inkDot(c, nearArm.ex, nearArm.ey, 2.2, { color: '#CEC3B1', alpha: 0.94, seed: seed + 92, t });
  });
}

// ---------------------------------------------------------------------------
// 3. MINIMALIST INK BICYCLE (`drawBicycle`)
// ---------------------------------------------------------------------------

function drawSpokedWheel(ctx, cx, cy, r, rot, { t, seed, snowDust = 0 }) {
  // Hand-wobbled outer rim (20-vertex circle for true organic boiled ink circle)
  const rimPts = [];
  const N = 20;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    rimPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }

  // Thin outer tire & inner rim double-pass ink
  inkPath(ctx, rimPts, {
    t, seed: seed + 1, width: 2.6, color: PALETTE.ink, alpha: 0.9, closed: true, boil: 0.55, taper: false, doublePass: true,
  });

  // 10 delicate spinning spokes locked deterministically to rot = travelDist / radius
  const spokeCount = 10;
  for (let i = 0; i < spokeCount; i++) {
    const a = rot + (i / spokeCount) * Math.PI * 2;
    const ex = cx + Math.cos(a) * (r - 1.2);
    const ey = cy + Math.sin(a) * (r - 1.2);
    inkLine(ctx, cx, cy, ex, ey, {
      t, seed: seed + 10 + i, width: 0.85, color: PALETTE.espresso, alpha: 0.52, boil: 0.35, taper: false, doublePass: false, bow: 0.004,
    });
  }

  // Subtle hub dot
  inkDot(ctx, cx, cy, 2.5, { color: PALETTE.ink, alpha: 0.92, seed: seed + 30, t });

  // Curved thin mudguard arc over top-rear of tire
  const guardPts = [];
  for (let i = 0; i <= 8; i++) {
    const a = lerp(-Math.PI * 0.92, -Math.PI * 0.14, i / 8);
    guardPts.push([cx + Math.cos(a) * (r + 2.8), cy + Math.sin(a) * (r + 2.8)]);
  }
  inkPath(ctx, guardPts, {
    t, seed: seed + 32, width: 1.9, color: PALETTE.espresso, alpha: 0.84, boil: 0.45, taper: true, doublePass: false,
  });

  // Winter snow dusting along upper mudguard & tire rim
  if (snowDust > 0.05) {
    const snowPts = [];
    for (let i = 0; i <= 6; i++) {
      const a = lerp(-Math.PI * 0.78, -Math.PI * 0.24, i / 6);
      snowPts.push([cx + Math.cos(a) * (r + 3.6), cy + Math.sin(a) * (r + 3.6)]);
    }
    inkPath(ctx, snowPts, {
      t, seed: seed + 35, width: 2.6 * snowDust, color: PALETTE.paper, alpha: 0.88 * snowDust, boil: 0.5, taper: true, doublePass: false,
    });
  }
}

export function drawBicycle(ctx, x, y, t, {
  scale = 1,
  wheelRot = 0,
  tilt = 0,       // embankment slope angle in radians
  leanAngle = 0,  // parked lean against willow tree (subtle sideways lean perspective)
  dir = 1,
  snowDust = 0,
  alpha = 1,
  seed = 41,
} = {}) {
  const g = BIKE_GEO;

  withFigureTransform(ctx, x, y, scale, dir, alpha, tilt, (c) => {
    c.save();
    // Subtle perspective foreshortening when parked leaning against willow tree
    if (Math.abs(leanAngle) > 0.002) {
      c.transform(1, 0, Math.sin(leanAngle) * 0.28, Math.cos(leanAngle * 0.55), 0, 0);
    }

    // Soft charcoal ground shadow under both tires
    smudgeShadow(c, g.rearHub[0], 1.2, 16, 3.2, { color: PALETTE.ink, alpha: 0.25, seed: seed + 1, t });
    smudgeShadow(c, g.frontHub[0], 1.2, 16, 3.2, { color: PALETTE.ink, alpha: 0.25, seed: seed + 2, t });

    // Wheels
    drawSpokedWheel(c, g.rearHub[0], g.rearHub[1], g.wheelR, wheelRot, { t, seed: seed + 5, snowDust });
    drawSpokedWheel(c, g.frontHub[0], g.frontHub[1], g.wheelR, wheelRot, { t, seed: seed + 45, snowDust });

    // Subtle chain & rear rack luggage stay
    inkLine(c, g.rearHub[0], g.rearHub[1] - 2, g.bb[0], g.bb[1] - 4.5, {
      t, seed: seed + 80, width: 1.0, color: PALETTE.ink, alpha: 0.55, boil: 0.3, taper: false, doublePass: false,
    });
    inkLine(c, g.rearHub[0], g.rearHub[1] + 2, g.bb[0], g.bb[1] + 4.5, {
      t, seed: seed + 81, width: 1.0, color: PALETTE.ink, alpha: 0.55, boil: 0.3, taper: false, doublePass: false,
    });

    // Classic Dutch diamond / gentle step-through ink frame (double-pass calligraphic tubes)
    const frameOpts = { t, width: 2.3, color: PALETTE.ink, alpha: 0.92, boil: 0.5, taper: false, doublePass: true };
    // Chainstay (rear hub -> bottom bracket)
    inkLine(c, g.rearHub[0], g.rearHub[1], g.bb[0], g.bb[1], { ...frameOpts, seed: seed + 82, width: 1.9 });
    // Seatstay (rear hub -> seat cluster)
    inkLine(c, g.rearHub[0], g.rearHub[1], g.seatCluster[0], g.seatCluster[1], { ...frameOpts, seed: seed + 83, width: 1.8 });
    // Seat tube (bottom bracket -> saddle post)
    inkLine(c, g.bb[0], g.bb[1], g.saddle[0] + 1, g.saddle[1] + 2, { ...frameOpts, seed: seed + 84 });
    // Down tube (bottom bracket -> head tube bottom)
    inkLine(c, g.bb[0], g.bb[1], g.headBot[0], g.headBot[1], { ...frameOpts, seed: seed + 85 });
    // Gentle curved Dutch top tube (seat cluster -> head tube top)
    inkCurve(
      c,
      g.seatCluster,
      [lerp(g.seatCluster[0], g.headTop[0], 0.35), lerp(g.seatCluster[1], g.headTop[1], 0.35) + 5],
      [lerp(g.seatCluster[0], g.headTop[0], 0.72), lerp(g.seatCluster[1], g.headTop[1], 0.72) + 3],
      g.headTop,
      { ...frameOpts, seed: seed + 86, width: 2.0 }
    );
    // Head tube & slightly raked front fork (barStem -> headTop -> headBot -> frontHub)
    inkLine(c, g.barStem[0], g.barStem[1], g.headBot[0], g.headBot[1], { ...frameOpts, seed: seed + 87, width: 2.4 });
    inkCurve(
      c,
      g.headBot,
      [lerp(g.headBot[0], g.frontHub[0], 0.45), lerp(g.headBot[1], g.frontHub[1], 0.45)],
      [g.frontHub[0] - 4, g.frontHub[1] - 7],
      g.frontHub,
      { ...frameOpts, seed: seed + 88, width: 2.1 }
    );

    // Classic swept-back Dutch handlebars
    inkCurve(
      c,
      g.barStem,
      [g.barStem[0] + 1, g.barStem[1] - 5],
      [g.barGrip[0] + 6, g.barGrip[1] - 2],
      g.barGrip,
      { t, seed: seed + 89, width: 2.3, color: PALETTE.ink, alpha: 0.92, boil: 0.45, taper: false, doublePass: true }
    );
    // Dark handlebar grip
    inkLine(c, g.barGrip[0] + 3.5, g.barGrip[1] - 0.5, g.barGrip[0] - 2.5, g.barGrip[1] + 0.8, {
      t, seed: seed + 90, width: 3.6, color: PALETTE.espresso, alpha: 0.95, boil: 0.3, taper: false, doublePass: false,
    });

    // Sculpted espresso leather saddle
    const sadPts = [
      [g.saddle[0] - 8.5, g.saddle[1] - 1.2],
      [g.saddle[0] - 2, g.saddle[1] - 2.6],
      [g.saddle[0] + 7.5, g.saddle[1] - 0.4],
      [g.saddle[0] + 5.5, g.saddle[1] + 2.2],
      [g.saddle[0] - 7.0, g.saddle[1] + 2.6],
    ];
    washPoly(c, sadPts, { color: PALETTE.espresso, alpha: 0.96, seed: seed + 91, t, boil: 0.35, feather: false, grainAlpha: 0.14 });
    inkPath(c, sadPts, { t, seed: seed + 92, width: 1.2, color: PALETTE.ink, alpha: 0.86, closed: true, boil: 0.35, taper: false, doublePass: false });

    // Chainring, rotating cranks & pedals (locked to wheelRot!)
    const ringPts = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ringPts.push([g.bb[0] + Math.cos(a) * 5.2, g.bb[1] + Math.sin(a) * 5.2]);
    }
    inkPath(c, ringPts, { t, seed: seed + 93, width: 1.5, color: PALETTE.ink, alpha: 0.85, closed: true, boil: 0.35, taper: false, doublePass: false });

    for (let side = 0; side < 2; side++) {
      const ang = wheelRot + side * Math.PI;
      const px = g.bb[0] + Math.cos(ang) * g.crankR;
      const py = g.bb[1] + Math.sin(ang) * g.crankR;
      inkLine(c, g.bb[0], g.bb[1], px, py, {
        t, seed: seed + 94 + side, width: 1.7, color: PALETTE.ink, alpha: side === 0 ? 0.88 : 0.55, boil: 0.35, taper: false, doublePass: false,
      });
      // Horizontal pedal platform
      inkLine(c, px - 3.6, py, px + 3.6, py, {
        t, seed: seed + 96 + side, width: 2.3, color: PALETTE.espresso, alpha: side === 0 ? 0.92 : 0.6, boil: 0.3, taper: false, doublePass: false,
      });
    }

    // Snow caps on saddle & handlebars when snowDust > 0
    if (snowDust > 0.05) {
      inkPath(c, [
        [g.saddle[0] - 7, g.saddle[1] - 2.6],
        [g.saddle[0], g.saddle[1] - 3.8],
        [g.saddle[0] + 6, g.saddle[1] - 1.6],
      ], { t, seed: seed + 98, width: 2.8 * snowDust, color: PALETTE.paper, alpha: 0.9 * snowDust, boil: 0.45, taper: true, doublePass: false });
      inkPath(c, [
        [g.barGrip[0] - 2, g.barGrip[1] - 1.8],
        [g.barStem[0], g.barStem[1] - 4.2],
      ], { t, seed: seed + 99, width: 2.4 * snowDust, color: PALETTE.paper, alpha: 0.88 * snowDust, boil: 0.45, taper: true, doublePass: false });
    }

    c.restore();
  });
}

// ---------------------------------------------------------------------------
// 4. WEATHERED WOODEN ROWBOAT (`drawRowboat`)
// ---------------------------------------------------------------------------

// Internal elliptical ink water ripples around oar blade / moored hull
function drawLocalWaterRing(ctx, cx, cy, rx, ry, { t, seed, alpha = 0.45, color = PALETTE.sepiaDark }) {
  if (alpha <= 0.01 || rx < 2) return;
  const pts = [];
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  inkPath(ctx, pts, {
    t, seed, width: 1.35, color, alpha, closed: true, boil: 0.55, taper: false, doublePass: false,
  });
}

export function drawRowboat(ctx, x, y, t, {
  scale = 1,
  mode = 'floating', // 'floating' | 'moored' | 'stranded'
  dir = 1,
  oarPhase = 0,
  rowing = false,
  tilt = 0,
  alpha = 1,
  splash = true,
  layer = 'full',    // 'full' | 'back' | 'front' (allows sandwiching passenger cleanly inside hull)
  seed = 55,
} = {}) {
  const isStranded = mode === 'stranded';
  const isMoored = mode === 'moored';

  // Gentle water buoyancy when floating/moored; natural settled tilt when stranded in wet tidal silt
  const bobY = isStranded ? 0 : Math.sin(t * 1.35 + seed * 0.4) * 1.4;
  const rock = isStranded ? -0.095 : Math.sin(t * 1.05 + seed) * 0.018;
  const totalTilt = tilt + rock;

  withFigureTransform(ctx, x, y + bobY, scale, dir, alpha, totalTilt, (c) => {
    const kin = getOarKinematics(oarPhase);
    const drawBack = layer === 'full' || layer === 'back';
    const drawFront = layer === 'full' || layer === 'front';

    // Core skiff silhouette points (bow at +84, stern at -78, waterline at y = 0)
    const farGunwale = [
      [-74, -27], [-46, -24.5], [-10, -23.5], [30, -24.5], [64, -27.5], [84, -33.5],
    ];
    const nearGunwale = [
      [-78, -23.5], [-46, -20.5], [-6, -19.5], [34, -20.5], [66, -24], [84, -33.5],
    ];
    const keelLine = isStranded
      ? [[-64, 1], [-30, 5.5], [14, 6.2], [52, 4.5], [70, -5]]
      : [[-64, 3.5], [-28, 7.5], [16, 7.8], [54, 5.5], [73, -4]];

    // ---------------------------------------------------------
    // BACK LAYER: Far hull interior, thwarts, moored line, far oar
    // ---------------------------------------------------------
    if (drawBack) {
      // Soft underwater / wet-silt contact shadow beneath hull
      smudgeShadow(c, 4, isStranded ? 6.5 : 8.5, isStranded ? 78 : 74, isStranded ? 9.5 : 7, {
        color: isStranded ? PALETTE.espresso : PALETTE.ink,
        alpha: isStranded ? 0.34 : 0.22,
        seed: seed + 1,
        t,
      });

      // Far-side oar tip peeking past far gunwale during rowing
      if (rowing && !isStranded) {
        const farTipX = kin.bladeX + 18;
        const farTipY = kin.bladeY - 12;
        inkLine(c, kin.lockX + 6, kin.lockY - 2, farTipX, farTipY, {
          t, seed: seed + 4, width: 2.0, color: PALETTE.sepiaDark, alpha: 0.65, boil: 0.5, taper: true, doublePass: false,
        });
      }

      // Hull interior concavity (warm dark sepia timber depth)
      const interiorPoly = [
        ...farGunwale,
        ...nearGunwale.slice().reverse(),
      ];
      washPoly(c, interiorPoly, {
        color: PALETTE.sepiaDark,
        alpha: 0.94,
        seed: seed + 5,
        t,
        boil: 0.45,
        feather: false,
        grainAlpha: 0.18,
        edgeBloom: 0.1,
        gradDir: [0, -32, 0, -16, PALETTE.espresso],
      });

      // Subtle interior ribs
      for (let i = 0; i < 4; i++) {
        const rx = lerp(-50, 44, i / 3);
        inkLine(c, rx, -24, rx - 1.5, -19.5, {
          t, seed: seed + 10 + i, width: 1.2, color: PALETTE.ink, alpha: 0.45, boil: 0.35, taper: false, doublePass: false,
        });
      }

      // Wooden rowing thwarts (benches)
      for (const tx of [-38, 12]) {
        const bench = [
          [tx - 8, -24.5], [tx + 8, -24.5], [tx + 7, -20.5], [tx - 7, -20.5],
        ];
        washPoly(c, bench, {
          color: PALETTE.sepiaLight, alpha: 0.88, seed: seed + 15 + tx, t, boil: 0.35, feather: false, grainAlpha: 0.14,
        });
        inkPath(c, bench, {
          t, seed: seed + 16 + tx, width: 1.1, color: PALETTE.ink, alpha: 0.68, closed: true, boil: 0.35, taper: false, doublePass: false,
        });
      }

      // Far gunwale ink rail
      inkPath(c, farGunwale, {
        t, seed: seed + 18, width: 2.1, color: PALETTE.ink, alpha: 0.86, boil: 0.55, taper: true, doublePass: true,
      });

      // Moored bow rope draping down to shoreline bank
      if (isMoored) {
        inkCurve(
          c,
          [82, -31],
          [94, -18],
          [104, -7],
          [116, -2],
          { t, seed: seed + 19, width: 1.6, color: PALETTE.espresso, alpha: 0.82, boil: 0.6, taper: false, doublePass: false }
        );
      }
    }

    // ---------------------------------------------------------
    // FRONT LAYER: Clinker-planked outer hull, silt bury, near oar & splashes
    // ---------------------------------------------------------
    if (drawFront) {
      const hullPoly = [
        ...nearGunwale,
        ...keelLine.slice().reverse(),
      ];

      // Primary weathered espresso/sepia outer hull wash
      const hullTop = isStranded ? PALETTE.sepiaDark : mixHex(PALETTE.espresso, PALETTE.sepiaDark, 0.35);
      const hullBot = isStranded ? PALETTE.espresso : PALETTE.ink;
      washPoly(c, hullPoly, {
        color: hullTop,
        alpha: 0.97,
        seed: seed + 25,
        t,
        boil: 0.5,
        feather: true,
        grainAlpha: 0.22,
        edgeBloom: 0.14,
        gradDir: [0, -28, 0, 8, hullBot],
      });

      // Warm sun-bleached sepia highlight on upper bow plank
      const bowLight = [
        [24, -20.5], [64, -24], [83, -32.5], [76, -20], [32, -14],
      ];
      washPoly(c, bowLight, {
        color: PALETTE.sepiaLight, alpha: isStranded ? 0.36 : 0.22, seed: seed + 26, t, boil: 0.45, feather: false, grainAlpha: 0.16,
      });

      // 3 Hand-wobbled clinker plank strake lines curving from stern to bow
      for (let s = 1; s <= 3; s++) {
        const frac = s / 4;
        const strake = [];
        for (let i = 0; i < nearGunwale.length; i++) {
          const gPt = nearGunwale[i];
          const kIdx = Math.min(keelLine.length - 1, Math.floor((i / (nearGunwale.length - 1)) * (keelLine.length - 1)));
          const kPt = keelLine[kIdx];
          strake.push([
            lerp(gPt[0], kPt[0], frac * 0.72),
            lerp(gPt[1], kPt[1], frac),
          ]);
        }
        inkPath(c, strake, {
          t, seed: seed + 30 + s, width: 1.25, color: PALETTE.ink, alpha: 0.62, boil: 0.55, taper: true, doublePass: false,
        });
      }

      // Near gunwale lip & outer hull calligraphic silhouette
      inkPath(c, nearGunwale, {
        t, seed: seed + 35, width: 2.6, color: PALETTE.ink, alpha: 0.92, boil: 0.55, taper: true, doublePass: true,
      });
      inkPath(c, keelLine, {
        t, seed: seed + 36, width: 2.0, color: PALETTE.ink, alpha: 0.85, boil: 0.5, taper: true, doublePass: false,
      });
      // Stern transom edge
      inkLine(c, -78, -23.5, -64, keelLine[0][1], {
        t, seed: seed + 37, width: 2.1, color: PALETTE.ink, alpha: 0.88, boil: 0.5, taper: false, doublePass: true,
      });

      // Stranded mode: wet tidal silt lapping over the half-buried keel + idle weathered oar
      if (isStranded) {
        // Resting abandoned oar tucked along the tilted hull
        inkLine(c, -34, -22, 46, -6, {
          t, seed: seed + 40, width: 2.4, color: PALETTE.sepiaDark, alpha: 0.86, boil: 0.5, taper: false, doublePass: true,
        });
        const restBlade = [
          [42, -8], [62, -4.5], [64, -0.5], [44, -4.2],
        ];
        washPoly(c, restBlade, { color: PALETTE.sepiaLight, alpha: 0.85, seed: seed + 41, t, boil: 0.4, feather: false, grainAlpha: 0.16 });

        // Soft wet tidal silt mound burying the lower keel
        const siltBank = [
          [-78, 3], [-48, -1.5], [-8, 1.5], [34, 0], [66, -2], [86, 4.5], [72, 13], [-72, 12],
        ];
        washPoly(c, siltBank, {
          color: mixHex(PALETTE.sepiaLight, PALETTE.paper, 0.42),
          alpha: 0.82,
          seed: seed + 42,
          t,
          boil: 0.45,
          feather: true,
          grainAlpha: 0.18,
          edgeBloom: 0.08,
        });
        // Wet reflective silt edge line
        inkPath(c, [[-72, 3], [-36, 0], [8, 2.2], [54, 0.5], [80, 4]], {
          t, seed: seed + 43, width: 1.35, color: PALETTE.sepiaDark, alpha: 0.55, boil: 0.5, taper: true, doublePass: false,
        });
      } else {
        // Subtle glassy waterline gleam hugging the floating hull
        inkPath(c, [[-68, 4], [-26, 7.5], [20, 7.8], [62, 5.2], [78, 1]], {
          t, seed: seed + 44, width: 1.5, color: PALETTE.paper, alpha: 0.52, boil: 0.55, taper: true, doublePass: false,
        });
      }

      // Animated Rowing Oar, Splash Drops & Expanding Water Ripples
      if (rowing && !isStranded) {
        // Oarlock pin on near gunwale
        inkDot(c, kin.lockX, kin.lockY, 2.2, { color: PALETTE.ink, alpha: 0.9, seed: seed + 50, t });

        // Oar shaft from grip through oarlock to blade
        const shaftAngle = Math.atan2(kin.bladeY - kin.lockY, kin.bladeX - kin.lockX);
        const bladeBaseX = kin.bladeX - Math.cos(shaftAngle) * 16;
        const bladeBaseY = kin.bladeY - Math.sin(shaftAngle) * 16;

        inkLine(c, kin.gripEndX, kin.gripEndY, bladeBaseX, bladeBaseY, {
          t, seed: seed + 51, width: 2.7, color: PALETTE.sepiaDark, alpha: 0.94, boil: 0.45, taper: false, doublePass: true,
        });
        inkLine(c, kin.gripEndX, kin.gripEndY, bladeBaseX, bladeBaseY, {
          t, seed: seed + 52, width: 1.1, color: PALETTE.ink, alpha: 0.72, boil: 0.4, taper: false, doublePass: false,
        });

        // Tapered wooden oar blade
        const nx = -Math.sin(shaftAngle);
        const ny = Math.cos(shaftAngle);
        const bladePoly = [
          [bladeBaseX + nx * 1.4, bladeBaseY + ny * 1.4],
          [kin.bladeX + nx * 4.2, kin.bladeY + ny * 4.2],
          [kin.bladeX + Math.cos(shaftAngle) * 4, kin.bladeY + Math.sin(shaftAngle) * 4],
          [kin.bladeX - nx * 4.2, kin.bladeY - ny * 4.2],
          [bladeBaseX - nx * 1.4, bladeBaseY - ny * 1.4],
        ];
        washPoly(c, bladePoly, {
          color: PALETTE.sepiaLight, alpha: kin.inWater ? 0.72 : 0.94, seed: seed + 53, t, boil: 0.4, feather: false, grainAlpha: 0.14,
        });
        inkPath(c, bladePoly, {
          t, seed: seed + 54, width: 1.3, color: PALETTE.ink, alpha: kin.inWater ? 0.62 : 0.86, closed: true, boil: 0.45, taper: false, doublePass: false,
        });

        // Subtle concentric mirror ripples & calligraphic ink splash droplets at oar blade
        if (splash) {
          // Cycle phase 0..1 from blade entry to fadeout
          const cycleU = (((oarPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
          for (let r = 0; r < 2; r++) {
            const ageR = (cycleU + r * 0.22) % 1;
            const ringAlpha = Math.sin(clamp(ageR * 1.4, 0, 1) * Math.PI) * 0.48 * (1 - ageR * 0.65);
            const rx = lerp(6, 42, easeOutQuad(ageR));
            const ry = rx * 0.22;
            const rcx = kin.bladeX - ageR * 18;
            drawLocalWaterRing(c, rcx, 6.5, rx, ry, {
              t, seed: seed + 60 + r, alpha: ringAlpha, color: PALETTE.sepiaDark,
            });
          }

          // Delicate ink splash droplets when blade dips/exits water
          if (kin.splashAmt > 0.12) {
            const bf = boilFrame(t, 12);
            const rnd = mulberry32((seed | 0) * 911 + bf * 37);
            const dropCount = 5;
            for (let d = 0; d < dropCount; d++) {
              const spread = (rnd() - 0.5) * 26;
              const lift = (4 + rnd() * 14) * kin.splashAmt;
              const dx = kin.bladeX + spread;
              const dy = 4 - lift;
              inkDot(c, dx, dy, 1.0 + rnd() * 1.2, {
                color: d % 2 === 0 ? PALETTE.paper : PALETTE.sepiaDark,
                alpha: 0.72 * kin.splashAmt,
                seed: seed + 70 + d,
                t,
              });
            }
            // Tiny pale water break line at blade entry
            inkPath(c, [
              [kin.bladeX - 10, 5.5],
              [kin.bladeX, 3.2 - kin.splashAmt * 2.5],
              [kin.bladeX + 10, 5.8],
            ], {
              t, seed: seed + 78, width: 1.5, color: PALETTE.paper, alpha: 0.7 * kin.splashAmt, boil: 0.6, taper: true, doublePass: false,
            });
          }
        }
      }
    }
  });
}

function easeOutQuad(u) {
  const k = clamp(u, 0, 1);
  return 1 - (1 - k) * (1 - k);
}
