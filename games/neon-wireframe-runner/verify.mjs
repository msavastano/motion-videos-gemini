#!/usr/bin/env node
// ============================================================================
// SHATTER RUN: NEON WIREFRAME MANGA — HEADLESS PLAYWRIGHT QA VERIFICATION
// Runs all 10 gameplay/visual gates offline via local HTTP server + Three.js
// route interception, capturing 6 full-window 1280x720 screenshots.
// ============================================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');
const THREE_ROOT = path.join(WORKSPACE_ROOT, 'node_modules', 'three');
const QA_FRAMES_DIR = path.join(__dirname, 'qa-frames');

// Optional secondary artifact directory (--artifact-dir=<path> or QA_ARTIFACT_DIR)
const cliArtifactArg = process.argv.find((a) => a.startsWith('--artifact-dir='));
const ARTIFACT_DIR = cliArtifactArg
  ? cliArtifactArg.slice('--artifact-dir='.length)
  : process.env.QA_ARTIFACT_DIR || '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const safeRel = path.normalize(decodeURIComponent(reqUrl.pathname)).replace(/^([/\\])+/, '');
        const filePath = path.resolve(rootDir, safeRel);
        if (!filePath.startsWith(rootDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

async function stepSmooth(page, totalFrames, renderEachMax = 1) {
  return page.evaluate(
    ({ n, maxEach }) => {
      let state = null;
      if (maxEach <= 1) {
        state = window.__GAME__.step(n);
      } else if (n <= maxEach) {
        for (let i = 0; i < n; i++) {
          state = window.__GAME__.step(1);
        }
      } else {
        const bulk = n - maxEach;
        window.__GAME__.step(bulk);
        for (let i = 0; i < maxEach; i++) {
          state = window.__GAME__.step(1);
        }
      }
      return state;
    },
    { n: totalFrames, maxEach: renderEachMax }
  );
}

async function getGameSnapshot(page) {
  return page.evaluate(() => ({
    state: window.__GAME__.getState(),
    stats: window.__GAME__.getStats(),
    entities: window.__GAME__.getEntities(),
  }));
}

async function saveShot(page, filename) {
  fs.mkdirSync(QA_FRAMES_DIR, { recursive: true });
  const primaryPath = path.join(QA_FRAMES_DIR, filename);
  await page.screenshot({ path: primaryPath, type: 'png' });

  const savedPaths = [primaryPath];
  if (ARTIFACT_DIR) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    const artifactPath = path.join(ARTIFACT_DIR, filename);
    fs.copyFileSync(primaryPath, artifactPath);
    savedPaths.push(artifactPath);
  }
  return savedPaths;
}

/**
 * Simple deterministic lookahead lane/action chooser for safe automated cruising.
 */
async function autopilotStep(page, preferShards = true, stepFrames = 1) {
  const action = await page.evaluate((wantShards) => {
    const st = window.__GAME__.getState();
    if (st.mode !== 'playing') return null;
    const { obstacles, shards } = window.__GAME__.getEntities();
    const curLane = st.lane;

    function laneDanger(lane, zMin, zMax) {
      let worst = null;
      for (const o of obstacles) {
        if (!o.active || o.shattered || o.lane !== lane) continue;
        const front = o.z + o.length * 0.5;
        const rear = o.z - o.length * 0.5;
        if (front >= zMin && rear <= zMax) {
          if (o.type === 'ramp' || o.type === 'finisher_ramp' || o.type === 'wall_panel') continue;
          if (o.type === 'titan_core' && o.deflected) continue;
          if ((o.type === 'static_train' || o.type === 'oncoming_train') && st.playerY >= o.height - 0.5) {
            continue;
          }
          if (!worst || front > worst.front) {
            worst = { type: o.type, front, rear, z: o.z };
          }
        }
      }
      return worst;
    }

    const immediate = laneDanger(curLane, -24, 3.5);
    if (immediate) {
      if (
        (immediate.type === 'crystal_barrier' || immediate.type === 'drone' || immediate.type === 'titan_core') &&
        immediate.z >= -6.5 &&
        st.slashCooldown <= 0
      ) {
        return 'slash';
      }
      if ((immediate.type === 'hurdle' || immediate.type === 'titan_wave') && immediate.front > -14 && st.isGrounded) {
        return 'jump';
      }
      if (immediate.type === 'gate' && immediate.front > -16 && st.isGrounded && !st.isSliding) {
        return 'down';
      }
      // Switch only to an adjacent lane that has NO train alongside (prevents side-clip stumble)
      const adj = [curLane - 1, curLane + 1].filter((l) => l >= 0 && l <= 2);
      adj.sort((a, b) => {
        const dA = laneDanger(a, -32, 4.5) ? 1 : 0;
        const dB = laneDanger(b, -32, 4.5) ? 1 : 0;
        return dA - dB;
      });
      const best = adj[0];
      if (best !== undefined && !laneDanger(best, -26, 4.5)) {
        return best < curLane ? 'left' : 'right';
      }
    } else if (wantShards && st.isGrounded && !st.onTrainRoof) {
      // Gently steer toward nearby safe shard line (only adjacent lane with wide clearance)
      const shardScores = [0, 0, 0];
      for (const s of shards) {
        if (s.collected || s.z > -2 || s.z < -28 || s.y > 2.4) continue;
        shardScores[s.lane] += 1;
      }
      const adj = [curLane - 1, curLane + 1].filter((l) => l >= 0 && l <= 2);
      for (const l of adj) {
        if (shardScores[l] > shardScores[curLane] + 1 && !laneDanger(l, -34, 4.5)) {
          return l < curLane ? 'left' : 'right';
        }
      }
    }
    return null;
  }, preferShards);

  if (action === 'left') await page.keyboard.press('ArrowLeft');
  else if (action === 'right') await page.keyboard.press('ArrowRight');
  else if (action === 'jump') await page.keyboard.press('ArrowUp');
  else if (action === 'down') await page.keyboard.press('ArrowDown');
  else if (action === 'slash') await page.keyboard.press('KeyJ');

  return page.evaluate((n) => window.__GAME__.step(n), stepFrames);
}

async function launchChromium() {
  // Prefer hardware ANGLE GPU when available (10x faster than SwiftShader),
  // falling back cleanly to ANGLE SwiftShader if needed.
  const gpuArgs = [
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
  ];
  const swArgs = [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
  ];

  const attempts = [];
  if (process.env.CHROME_BIN) {
    attempts.push({ label: 'CHROME_BIN', opts: { headless: true, executablePath: process.env.CHROME_BIN, args: gpuArgs } });
  }
  attempts.push({ label: 'playwright-default-gpu', opts: { headless: true, args: gpuArgs } });
  attempts.push({ label: 'channel-chrome-gpu', opts: { headless: true, channel: 'chrome', args: gpuArgs } });
  attempts.push({ label: 'channel-chrome-swiftshader', opts: { headless: true, channel: 'chrome', args: swArgs } });
  attempts.push({ label: 'channel-msedge-gpu', opts: { headless: true, channel: 'msedge', args: gpuArgs } });

  const localAppData = process.env.LOCALAPPDATA || '';
  if (localAppData) {
    const msDir = path.join(localAppData, 'ms-playwright');
    if (fs.existsSync(msDir)) {
      const dirs = fs
        .readdirSync(msDir)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort()
        .reverse();
      for (const d of dirs) {
        const exe = path.join(msDir, d, 'chrome-win', 'chrome.exe');
        const exe64 = path.join(msDir, d, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(exe64)) {
          attempts.push({ label: d, opts: { headless: true, executablePath: exe64, args: swArgs } });
        } else if (fs.existsSync(exe)) {
          attempts.push({ label: d, opts: { headless: true, executablePath: exe, args: swArgs } });
        }
      }
    }
  }

  let lastErr = null;
  for (const a of attempts) {
    try {
      const b = await chromium.launch(a.opts);
      console.log(`[INFO] Launched Chromium via ${a.label}`);
      return b;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Unable to launch any Chromium binary');
}

// Optional gate filter (--gates=1,14) for fast targeted re-verification; defaults to all 14 gates
const cliGatesArg = process.argv.find((a) => a.startsWith('--gates='));
const GATE_FILTER = cliGatesArg
  ? new Set(cliGatesArg.slice('--gates='.length).split(',').map((s) => Number(s.trim())).filter(Boolean))
  : null;

async function runVerification() {
  const gateResults = [];
  const consoleErrors = [];
  const pageErrors = [];
  const webglWarnings = [];
  const failedRequests = [];
  const screenshots = {};

  let serverInfo = null;
  let browser = null;

  async function runGate(id, name, fn) {
    if (GATE_FILTER && !GATE_FILTER.has(id)) return;
    try {
      const detail = await fn();
      gateResults.push({ id, name, pass: true, detail: detail || 'OK' });
      console.log(`[PASS] Gate ${id} (${name}): ${detail || 'OK'}`);
    } catch (err) {
      gateResults.push({ id, name, pass: false, detail: err.message });
      console.error(`[FAIL] Gate ${id} (${name}): ${err.message}`);
    }
  }

  try {
    serverInfo = await startStaticServer(WORKSPACE_ROOT);
    const baseUrl = `http://127.0.0.1:${serverInfo.port}`;

    browser = await launchChromium();

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // Intercept Three.js CDN URLs and serve directly from local node_modules/three
    await page.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', async (route) => {
      const url = route.request().url();
      const rel = url.replace('https://cdn.jsdelivr.net/npm/three@0.170.0/', '');
      const localPath = path.resolve(THREE_ROOT, rel);
      if (!localPath.startsWith(THREE_ROOT) || !fs.existsSync(localPath)) {
        await route.fulfill({ status: 404, body: `Missing local Three.js asset: ${rel}` });
        return;
      }
      const body = fs.readFileSync(localPath);
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body,
      });
    });

    page.on('console', (msg) => {
      const type = msg.type();
      const text = msg.text();
      if (type === 'error') {
        consoleErrors.push(text);
      } else if (
        !/GPU stall due to ReadPixels/i.test(text) &&
        /shader|gl_error|invalid_operation|invalid_value|invalid_enum|out_of_memory|context lost|three\.webgl.*(error|fail)/i.test(text)
      ) {
        webglWarnings.push(`[${type}] ${text}`);
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });

    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText || 'failed'})`);
    });

    // =========================================================================
    // GATE 1: Runtime Hygiene & WebGL2 Init
    // =========================================================================
    await runGate(1, 'Runtime Hygiene', async () => {
      const targetUrl = `${baseUrl}/games/neon-wireframe-runner/index.html?seed=20261126&mute=1`;
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForFunction(() => window.__GAME_READY__ === true, { timeout: 20000 });

      // Freeze real-time rAF loop immediately for deterministic stepping
      const info = await page.evaluate(() => {
        window.__GAME__.setAutoLoop(false);
        window.__GAME__.step(1);
        const canvas = document.querySelector('#canvas-container canvas');
        const hasCanvas = Boolean(canvas && canvas.width > 0 && canvas.height > 0);
        const gl = canvas ? canvas.getContext('webgl2') || canvas.getContext('webgl') : null;
        const glErr = gl ? gl.getError() : -1;
        const rendererStr = gl ? gl.getParameter(gl.RENDERER) : 'none';
        const hasEmDash = /\u2014/.test(document.getElementById('hud-root')?.innerText || '');
        return {
          ready: window.__GAME_READY__ === true,
          hasCanvas,
          width: canvas?.width || 0,
          height: canvas?.height || 0,
          glVersion: gl ? gl.getParameter(gl.VERSION) : 'none',
          rendererStr,
          glErr,
          hasEmDash,
        };
      });

      assert(info.ready, 'window.__GAME_READY__ was not true');
      assert(info.hasCanvas, 'Canvas missing or zero-sized');
      assert(info.glErr === 0, `WebGL gl.getError() returned ${info.glErr}`);
      assert(!info.hasEmDash, 'Em-dash detected in Title HUD copy');
      assert(consoleErrors.length === 0, `console.error count=${consoleErrors.length}: ${consoleErrors.join('; ')}`);
      assert(pageErrors.length === 0, `pageerror count=${pageErrors.length}: ${pageErrors.join('; ')}`);
      assert(webglWarnings.length === 0, `WebGL warnings=${webglWarnings.join('; ')}`);
      assert(failedRequests.length === 0, `Failed requests: ${failedRequests.join('; ')}`);
      return `WebGL ready (${info.width}x${info.height}, ${info.glVersion}), 0 errors`;
    });

    // =========================================================================
    // GATE 2: Title -> Start
    // =========================================================================
    await runGate(2, 'Title -> Start', async () => {
      const before = await page.evaluate(() => window.__GAME__.getState());
      assert(before.mode === 'title', `Expected initial mode='title', got '${before.mode}'`);

      // Capture 01_title.png on Title screen
      screenshots['01_title.png'] = await saveShot(page, '01_title.png');

      // Start run via real Space key press (also verify #btn-start is visible first)
      const startVisible = await page.isVisible('#btn-start');
      assert(startVisible, '#btn-start is not visible on Title screen');
      await page.keyboard.press('Space');
      const after = await stepSmooth(page, 6);

      assert(after.mode === 'playing', `Expected mode='playing' after Space, got '${after.mode}'`);
      assert(after.distance > 0, `Expected distance > 0, got ${after.distance}`);
      assert(after.speed >= 36, `Expected speed >= 36, got ${after.speed}`);
      return `mode=playing, dist=${after.distance.toFixed(1)}m, speed=${after.speed.toFixed(1)}`;
    });

    // =========================================================================
    // GATE 3: Lane Switching & Clamping
    // =========================================================================
    await runGate(3, 'Lane Switching & Clamping', async () => {
      await page.keyboard.press('ArrowLeft');
      const left1 = await stepSmooth(page, 15);
      assert(left1.lane === 0, `Expected lane=0 after ArrowLeft, got ${left1.lane}`);
      assert(left1.playerX < -3.0, `Expected playerX < -3.0, got ${left1.playerX.toFixed(2)}`);

      // Clamping at left boundary
      await page.keyboard.press('ArrowLeft');
      const leftClamp = await stepSmooth(page, 5);
      assert(leftClamp.lane === 0, `Expected lane clamped at 0, got ${leftClamp.lane}`);

      // Double right to lane 2
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      const right2 = await stepSmooth(page, 18);
      assert(right2.lane === 2, `Expected lane=2 after ArrowRight x2, got ${right2.lane}`);
      assert(right2.playerX > 3.0, `Expected playerX > 3.0, got ${right2.playerX.toFixed(2)}`);

      // Return to center lane
      await page.keyboard.press('ArrowLeft');
      const center = await stepSmooth(page, 15);
      assert(center.lane === 1, `Expected return to lane=1, got ${center.lane}`);
      assert(Math.abs(center.playerX) < 0.5, `Expected center playerX near 0, got ${center.playerX.toFixed(2)}`);

      return `L0(x=${left1.playerX.toFixed(2)}) -> clamp L0 -> L2(x=${right2.playerX.toFixed(2)}) -> L1(x=${center.playerX.toFixed(2)})`;
    });

    // =========================================================================
    // GATE 4: Jump & Mid-Air Fast-Fall Slam
    // =========================================================================
    await runGate(4, 'Jump & Mid-Air Fast-Fall Slam', async () => {
      await page.keyboard.press('Space');
      const midAir = await stepSmooth(page, 12);
      assert(midAir.isAirborne === true, `Expected isAirborne=true after Space+12f, got ${midAir.isAirborne}`);
      assert(midAir.playerY > 2.0, `Expected playerY > 2.0 at jump apex, got ${midAir.playerY.toFixed(2)}`);

      await page.keyboard.press('ArrowDown');
      const landed = await stepSmooth(page, 15);
      assert(landed.playerY === 0, `Expected fast-fall to land at playerY=0, got ${landed.playerY.toFixed(3)}`);
      assert(landed.isSliding === true, `Expected fast-fall slam to chain landing slide, got isSliding=${landed.isSliding}`);
      return `apex y=${midAir.playerY.toFixed(2)}u -> slam y=${landed.playerY}, chained slide=${landed.isSliding}`;
    });

    // =========================================================================
    // GATE 5: Ground Slide & Recovery
    // =========================================================================
    await runGate(5, 'Ground Slide & Recovery', async () => {
      // Fresh grounded state with clear runway so slide & recovery are isolated cleanly
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(2);
      });
      await page.keyboard.press('ArrowDown');
      const sliding = await stepSmooth(page, 2);
      assert(sliding.isSliding === true, `Expected isSliding=true after ArrowDown, got ${sliding.isSliding}`);

      const recovered = await stepSmooth(page, 45);
      assert(recovered.isSliding === false, `Expected isSliding=false after 45 frames, got ${recovered.isSliding}`);
      assert(recovered.mode === 'playing', `Expected mode=playing after slide recovery, got ${recovered.mode}`);
      return `slide engaged -> recovered cleanly after 45f (dist=${recovered.distance.toFixed(1)}m)`;
    });

    // =========================================================================
    // GATE 6: Ramp + Train Rooftop Run
    // =========================================================================
    await runGate(6, 'Ramp + Train Rooftop Run', async () => {
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(1);
      });

      const openingInfo = await page.evaluate(() => {
        const { obstacles } = window.__GAME__.getEntities();
        const ramp = obstacles.find((o) => o.type === 'ramp');
        const train = ramp
          ? obstacles.find((o) => o.type === 'static_train' && o.lane === ramp.lane)
          : null;
        return {
          rampLane: ramp ? ramp.lane : -1,
          rampZ: ramp ? ramp.z : null,
          trainZ: train ? train.z : null,
        };
      });
      assert(openingInfo.rampLane >= 0, 'No ramp found in opening chunk (seed 20261126)');

      // Steer hero from lane 1 into rampLane via real keyboard inputs
      const targetLane = openingInfo.rampLane;
      if (targetLane === 0) await page.keyboard.press('ArrowLeft');
      else if (targetLane === 2) await page.keyboard.press('ArrowRight');

      let reachedRamp = false;
      let reachedRoof = false;
      let peakRoofY = 0;
      let roofShotCaptured = false;
      let roofFrames = 0;

      // Fast-forward safely until just before the ramp (~76 frames)
      await stepSmooth(page, 76, 1);

      for (let f = 0; f < 60; f++) {
        const batch = reachedRoof && !roofShotCaptured ? 2 : 5;
        const st = await page.evaluate((n) => window.__GAME__.step(n), batch);
        assert(st.mode === 'playing', `Died unexpectedly during Gate 6 at iter ${f} (cause=${st.deathCause})`);
        if (st.onRamp) reachedRamp = true;
        if (st.onTrainRoof && st.playerY >= 3.0) {
          reachedRoof = true;
          roofFrames += batch;
          peakRoofY = Math.max(peakRoofY, st.playerY);
          // Capture 03_jump_and_rooftop.png mid-rooftop with dynamic 'baa' popup!
          if (!roofShotCaptured && roofFrames >= 8) {
            await page.evaluate(() => window.__GAME__.triggerPopup('baa'));
            await stepSmooth(page, 4, 3);
            screenshots['03_jump_and_rooftop.png'] = await saveShot(page, '03_jump_and_rooftop.png');
            roofShotCaptured = true;
          }
        }
        // Once we've reached the roof and passed off the back of the train, break once back on y=0
        if (reachedRoof && !st.onTrainRoof && !st.onRamp && st.playerY === 0 && st.isGrounded) {
          break;
        }
      }

      const endState = await page.evaluate(() => window.__GAME__.getState());
      assert(reachedRamp, 'Hero never entered ramp surface');
      assert(reachedRoof, `Hero never reached train roof (peakRoofY=${peakRoofY.toFixed(2)})`);
      assert(peakRoofY >= 3.0, `Expected rooftop playerY >= 3.0, got ${peakRoofY.toFixed(2)}`);
      assert(roofShotCaptured, 'Failed to capture 03_jump_and_rooftop.png');
      assert(
        endState.playerY === 0 && !endState.onTrainRoof,
        `Hero did not return smoothly to y=0 after train (y=${endState.playerY}, onTrainRoof=${endState.onTrainRoof})`
      );

      return `lane=${targetLane}, ramp->roof y=${peakRoofY.toFixed(2)}u, returned cleanly to y=0`;
    });

    // =========================================================================
    // GATE 7: High-Speed Sprint & Shard Collection
    // =========================================================================
    await runGate(7, 'High-Speed Sprint & Shard Collection', async () => {
      const startSnap = await getGameSnapshot(page);
      const initialShards = startSnap.state.shards;
      const initialScore = startSnap.state.score;

      let sprintShotCaptured = false;
      let sawOncomingInFrame = false;

      // Cruise safely with autopilot up to ~280 frames (5 frames per decision tick)
      for (let f = 0; f < 56; f++) {
        const st = await autopilotStep(page, true, 5);
        assert(st.mode === 'playing', `Hero died during Gate 7 sprint at step ${f} (cause=${st.deathCause})`);

        if (!sprintShotCaptured && !st.isStumbling && st.titanMode === 'hidden' && st.shards > initialShards && f >= 4) {
          const sceneRichness = await page.evaluate(() => {
            const { obstacles, shards } = window.__GAME__.getEntities();
            let oncoming = 0;
            let hurdlesOrGates = 0;
            let trains = 0;
            let visShards = 0;
            for (const o of obstacles) {
              if (!o.active || o.shattered) continue;
              if (o.z < -8 && o.z > -72) {
                if (o.type === 'oncoming_train') oncoming++;
                else if (o.type === 'hurdle' || o.type === 'gate') hurdlesOrGates++;
                else if (o.type === 'static_train') trains++;
              }
            }
            for (const s of shards) {
              if (!s.collected && s.z < -4 && s.z > -55) visShards++;
            }
            return { oncoming, hurdlesOrGates, trains, visShards };
          });

          // Prefer a crisp, unobstructed sprint frame with oncoming/static trains, hurdles, & shards
          const isPrime =
            (sceneRichness.oncoming >= 1 && sceneRichness.visShards >= 3) ||
            (f >= 14 && (sceneRichness.trains + sceneRichness.oncoming >= 1) && sceneRichness.hurdlesOrGates >= 1 && sceneRichness.visShards >= 3);

          if (isPrime) {
            sawOncomingInFrame = sceneRichness.oncoming >= 1;
            await stepSmooth(page, 3, 3);
            screenshots['02_sprint_lane_dodge.png'] = await saveShot(page, '02_sprint_lane_dodge.png');
            sprintShotCaptured = true;
            break;
          }
        }
      }

      if (!sprintShotCaptured) {
        screenshots['02_sprint_lane_dodge.png'] = await saveShot(page, '02_sprint_lane_dodge.png');
        sprintShotCaptured = true;
      }

      const endState = await page.evaluate(() => window.__GAME__.getState());
      assert(endState.shards > 0, `Expected shards > 0, got ${endState.shards}`);
      assert(endState.score > initialScore, `Expected score > ${initialScore}, got ${endState.score}`);
      assert(endState.climaxGauge > 0, `Expected climaxGauge > 0, got ${endState.climaxGauge}`);

      return `shards=${endState.shards}, score=${endState.score}, climax=${endState.climaxGauge.toFixed(0)}%, speed=${endState.speed.toFixed(1)}, oncomingVisible=${sawOncomingInFrame}`;
    });

    // =========================================================================
    // GATE 8: Act II Stumble & Crimson Titan Chase
    // =========================================================================
    await runGate(8, 'Act II Stumble & Crimson Titan Chase', async () => {
      // Ensure we trigger stumble while alive & steer safely across 18 frames
      const ok = await page.evaluate(() => window.__GAME__.triggerStumble());
      assert(ok === true, 'triggerStumble() returned false');

      let st = null;
      for (let f = 0; f < 6; f++) {
        st = await autopilotStep(page, false, 3);
        assert(st.mode === 'playing', `Hero died during Gate 8 stumble at step ${f} (cause=${st.deathCause})`);
      }

      assert(st.isStumbling === true, `Expected isStumbling=true, got ${st.isStumbling}`);
      assert(st.agingAmount > 0.4, `Expected agingAmount > 0.4, got ${st.agingAmount.toFixed(3)}`);
      assert(st.titanMode === 'chase', `Expected titanMode='chase', got '${st.titanMode}'`);

      screenshots['04_stumble_titan_chase.png'] = await saveShot(page, '04_stumble_titan_chase.png');
      return `isStumbling=${st.isStumbling}, aging=${st.agingAmount.toFixed(2)}, titanMode=${st.titanMode}, titanZ=${st.titanZ.toFixed(2)}`;
    });

    // =========================================================================
    // GATE 9: Milestone Boss + Revenge Climax Hit-Stop & Titan Shatter
    // =========================================================================
    await runGate(9, 'Milestone Boss + Revenge Climax Shatter', async () => {
      const triggered = await page.evaluate(() => {
        const b = window.__GAME__.spawnBoss();
        const c = window.__GAME__.triggerClimax();
        return { b, c };
      });
      assert(triggered.b === true, 'spawnBoss() returned false');
      assert(triggered.c === true, 'triggerClimax() returned false');

      // Step through implosion (~33f) into impact hit-stop (~9f) and early shatter (>0.12)
      let sawImplosion = false;
      let sawImpactHitStop = false;
      let sawShatteredObstacles = false;
      let shatterShotCaptured = false;
      let st = null;

      // Advance 28 frames through implosion in a few safe steps, then fine-step through impact & shatter
      for (let f = 0; f < 4; f++) {
        st = await autopilotStep(page, false, 7);
        if (st.climaxPhase === 'implosion') sawImplosion = true;
      }

      for (let f = 0; f < 22; f++) {
        st = await autopilotStep(page, false, 2);
        if (st.climaxPhase === 'implosion') sawImplosion = true;
        if (st.climaxPhase === 'impact' || st.isHitStop) sawImpactHitStop = true;

        const shatteredNow = await page.evaluate(() => {
          const { obstacles } = window.__GAME__.getEntities();
          return obstacles.filter((o) => o.shattered).length;
        });
        if (shatteredNow > 0) sawShatteredObstacles = true;

        if (!shatterShotCaptured && st.titanShatterAmount > 0.16 && st.titansShattered >= 1) {
          screenshots['05_revenge_climax_shatter.png'] = await saveShot(page, '05_revenge_climax_shatter.png');
          shatterShotCaptured = true;
          break;
        }
      }

      assert(sawImplosion, 'Never observed climaxPhase="implosion"');
      assert(sawImpactHitStop, 'Never observed climax hit-stop / impact phase');
      assert(st.titanShatterAmount > 0.12, `Expected titanShatterAmount > 0.12, got ${st.titanShatterAmount.toFixed(3)}`);
      assert(st.titansShattered >= 1, `Expected titansShattered >= 1, got ${st.titansShattered}`);
      assert(shatterShotCaptured, 'Failed to capture 05_revenge_climax_shatter.png');

      // Verify stepping 60 more frames never freezes permanently
      const distBefore = st.distance;
      const after60 = await stepSmooth(page, 60, 1);
      assert(after60.distance > distBefore + 10, `Simulation appears frozen after climax: distBefore=${distBefore.toFixed(1)}, distAfter=${after60.distance.toFixed(1)}`);
      assert(after60.isHitStop === false, 'Hit-stop stayed stuck true after 60 frames');

      return `implosion->hitStop->shatter(${st.titanShatterAmount.toFixed(2)}), titansShattered=${st.titansShattered}, obsShattered=${sawShatteredObstacles}, +60f dist=${(after60.distance - distBefore).toFixed(1)}m`;
    });

    // =========================================================================
    // GATE 10: Game Over & Clean Restart
    // =========================================================================
    await runGate(10, 'Game Over & Clean Restart', async () => {
      await page.evaluate(() => window.__GAME__.forceGameOver());
      const goState = await stepSmooth(page, 25);
      assert(goState.mode === 'gameover', `Expected mode='gameover', got '${goState.mode}'`);
      assert(goState.emberAmount > 0.1, `Expected emberAmount > 0.1, got ${goState.emberAmount.toFixed(3)}`);

      // Check HUD copy for zero em-dashes on Game Over modal
      const goEmDash = await page.evaluate(() => /\u2014/.test(document.getElementById('hud-root')?.innerText || ''));
      assert(!goEmDash, 'Em-dash detected in Game Over HUD copy');

      screenshots['06_gameover_hud.png'] = await saveShot(page, '06_gameover_hud.png');

      // Click #btn-restart and verify full clean state reset
      await page.click('#btn-restart');
      const restarted = await stepSmooth(page, 10);

      assert(restarted.mode === 'playing', `Expected mode='playing' after restart, got '${restarted.mode}'`);
      assert(restarted.distance < 20, `Expected distance < 20 after restart, got ${restarted.distance.toFixed(1)}`);
      assert(restarted.shards === 0, `Expected shards === 0 after restart, got ${restarted.shards}`);
      assert(restarted.isStumbling === false, `Expected isStumbling === false, got ${restarted.isStumbling}`);
      assert(restarted.titanMode === 'hidden', `Expected titanMode === 'hidden', got '${restarted.titanMode}'`);
      assert(restarted.emberAmount === 0, `Expected emberAmount === 0, got ${restarted.emberAmount}`);
      assert(restarted.climaxPhase === 'none', `Expected climaxPhase === 'none', got '${restarted.climaxPhase}'`);

      return `gameover(ember=${goState.emberAmount.toFixed(2)}) -> #btn-restart -> clean playing(dist=${restarted.distance.toFixed(1)}m, shards=0, titan=hidden)`;
    });

    // =========================================================================
    // GATE 11 (v2 Rule 1): Katana Shatter-Cut & Just-Frame Hit-Stop
    // =========================================================================
    await runGate(11, 'v2 Katana Shatter-Cut & Just-Frame Cut', async () => {
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(2);
        // Spawn a crystal barrier right ahead in center lane + a hovering sentry drone slightly further
        window.__GAME__.spawnTarget('crystal_barrier', 1, -3.4);
        window.__GAME__.spawnTarget('drone', 1, -11.5);
      });
      const before = await page.evaluate(() => window.__GAME__.getState());
      await page.keyboard.press('KeyJ');
      const midSlash = await stepSmooth(page, 2, 2);

      assert(midSlash.isSlashing === true, `Expected isSlashing=true after KeyJ, got ${midSlash.isSlashing}`);
      assert(midSlash.justCuts >= 1, `Expected justCuts >= 1 on close crystal barrier, got ${midSlash.justCuts}`);
      assert(midSlash.slashCooldown <= 0.1, `Expected Just-Frame cooldown refund (<=0.1), got ${midSlash.slashCooldown.toFixed(3)}`);
      assert(midSlash.score > before.score + 300, `Expected Just-Frame score burst, before=${before.score}, after=${midSlash.score}`);

      screenshots['07_v2_katana_shatter_cut.png'] = await saveShot(page, '07_v2_katana_shatter_cut.png');
      return `justCuts=${midSlash.justCuts}, cooldownRefund=${midSlash.slashCooldown.toFixed(2)}s, score=${midSlash.score}, climax=${midSlash.climaxGauge.toFixed(0)}%`;
    });

    // =========================================================================
    // GATE 12 (v2 Rule 2): Wireframe Phase-Blink & Glass Cannon x2 Stance
    // =========================================================================
    await runGate(12, 'v2 Phase-Blink & Glass Cannon x2 + Slash Wave', async () => {
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(2);
        // Place an oncoming maglev train directly in front of hero in center lane!
        window.__GAME__.spawnTarget('oncoming_train', 1, -9.5);
      });
      // Activate Phase-Blink (KeyQ) to phase straight through the solid oncoming train!
      await page.keyboard.press('KeyQ');
      const phasing = await stepSmooth(page, 6, 3);
      assert(phasing.mode === 'playing', `Hero died while phasing through train (cause=${phasing.deathCause})`);
      assert(phasing.phaseActive === true, `Expected phaseActive=true during Phase-Blink, got ${phasing.phaseActive}`);
      assert(phasing.isGlassCannon === true, `Expected isGlassCannon=true after Phase-Blink aging cost, got ${phasing.isGlassCannon}`);
      assert(phasing.agingIntegrity >= 0.3, `Expected agingIntegrity >= 0.30, got ${phasing.agingIntegrity.toFixed(2)}`);
      assert(phasing.multiplier >= 2, `Expected Glass Cannon x2 multiplier (>=2), got x${phasing.multiplier}`);

      // Fire a Glass Cannon ranged Katana Energy Slash Wave while phasing!
      await page.keyboard.press('KeyJ');
      const waveState = await stepSmooth(page, 4, 2);
      const waveCount = await page.evaluate(() => window.__GAME__.getEntities().slashWaves.length);
      assert(waveCount >= 1, `Expected Glass Cannon slash to spawn Energy Slash Wave, got ${waveCount}`);

      screenshots['08_v2_phase_blink_glass_cannon.png'] = await saveShot(page, '08_v2_phase_blink_glass_cannon.png');
      return `phaseActive=${phasing.phaseActive}, glassCannon=true, mult=x${phasing.multiplier}, aging=${Math.round(phasing.agingIntegrity * 100)}%, slashWaves=${waveCount}`;
    });

    // =========================================================================
    // GATE 13 (v2 Rule 3): Oni Titan Duel — 3x Core Parry -> Stagger -> Finisher Ramp
    // =========================================================================
    await runGate(13, 'v2 Oni Titan Boss Duel (3x Parry -> Stagger -> Finisher)', async () => {
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(2);
        window.__GAME__.spawnBoss();
      });

      // Spawn & parry 3 Crimson Energy Cores screaming back into the Oni Titan!
      for (let p = 0; p < 3; p++) {
        await page.evaluate(() => {
          window.__GAME__.spawnTarget('titan_core', 1, -4.2);
        });
        await page.keyboard.press('KeyJ');
        await stepSmooth(page, 18, 2);
      }

      // Let the 3rd deflected core finish flying into Titan chest -> Stagger + Finisher Ramp!
      let staggeredState = null;
      for (let i = 0; i < 20; i++) {
        staggeredState = await stepSmooth(page, 2, 1);
        if (staggeredState.titanStaggered) break;
      }

      assert(staggeredState.parries >= 3, `Expected >= 3 core parries, got ${staggeredState.parries}`);
      assert(staggeredState.titanStaggered === true, `Expected titanStaggered=true after 3 deflected core hits (hits=${staggeredState.titanCoreHits})`);

      const hasFinisherRamp = await page.evaluate(() =>
        window.__GAME__.getEntities().obstacles.some((o) => o.type === 'finisher_ramp' && o.active)
      );
      assert(hasFinisherRamp, 'Expected Center-Lane Finisher Holo-Ramp to spawn on Titan Stagger');

      // Capture staggered kneeling Titan + glowing Center-Lane Finisher Ramp!
      screenshots['09_v2_titan_duel_parry_finisher.png'] = await saveShot(page, '09_v2_titan_duel_parry_finisher.png');

      // Advance up the Finisher Ramp to auto-trigger the playable Revenge Climax Finisher!
      let finishedState = staggeredState;
      for (let i = 0; i < 45; i++) {
        finishedState = await stepSmooth(page, 2, 1);
        if (finishedState.titansShattered >= 1) break;
      }
      assert(finishedState.titansShattered >= 1, `Expected Finisher Ramp to trigger Titan shatter (titansShattered=${finishedState.titansShattered})`);
      return `parries=${staggeredState.parries}, staggered=true, finisherRamp->titansShattered=${finishedState.titansShattered}, score=${finishedState.score}`;
    });

    // =========================================================================
    // GATE 14 (v2.1): Skyscraper Wall-Run, Wall-Kick & In-Game Rules Modal
    // =========================================================================
    await runGate(14, 'v2.1 Skyscraper Wall-Run & Rules Modal', async () => {
      await page.evaluate(() => {
        window.__GAME__.restart();
        window.__GAME__.step(2);
        // Spawn a glowing Left Skyscraper Wall-Run Billboard alongside Lane 0!
        window.__GAME__.spawnTarget('wall_panel', 0, -10.0);
      });

      // Move to Lane 0, jump airborne, then press Left to latch onto the neon wall!
      await page.keyboard.press('ArrowLeft');
      await stepSmooth(page, 12, 2);
      await page.keyboard.press('Space');
      await stepSmooth(page, 6, 2);
      await page.keyboard.press('ArrowLeft');
      const wallState = await stepSmooth(page, 10, 4);

      assert(wallState.isWallRunning === true, `Expected isWallRunning=true after airborne Left in Lane 0, got ${wallState.isWallRunning}`);
      assert(wallState.wallRunSide === -1, `Expected wallRunSide=-1 (Left wall), got ${wallState.wallRunSide}`);
      assert(wallState.playerX < -4.5, `Expected wall-running hero X < -4.5, got ${wallState.playerX.toFixed(2)}`);
      assert(wallState.playerY >= 2.6, `Expected wall-running hero Y >= 2.6, got ${wallState.playerY.toFixed(2)}`);

      screenshots['10_v2_wall_run.png'] = await saveShot(page, '10_v2_wall_run.png');

      // Press Space for explosive Wall-Kick Flip off the skyscraper!
      await page.keyboard.press('Space');
      const kicked = await stepSmooth(page, 6, 2);
      assert(kicked.isWallRunning === false, `Expected Wall-Kick to detach from wall, got isWallRunning=${kicked.isWallRunning}`);
      assert(kicked.vy > 5.0 || kicked.playerY > 3.8, `Expected upward Wall-Kick velocity/lift, y=${kicked.playerY.toFixed(2)}, vy=${kicked.vy.toFixed(2)}`);

      // Open in-game Rules & Keys modal with 'KeyH' and confirm auto-pause + zero em-dashes!
      await page.keyboard.press('KeyH');
      await page.waitForSelector('#rules-modal', { state: 'visible', timeout: 5000 });
      const modalCheck = await page.evaluate(() => {
        const st = window.__GAME__.getState();
        const text = document.getElementById('rules-modal')?.innerText || '';
        return {
          mode: st.mode,
          hasWallRun: /WALL-RUN/i.test(text),
          hasKatana: /SHATTER-CUT/i.test(text),
          hasEmDash: /\u2014/.test(text),
        };
      });
      assert(modalCheck.mode === 'paused', `Expected Rules modal to auto-pause active run, got mode='${modalCheck.mode}'`);
      assert(modalCheck.hasWallRun && modalCheck.hasKatana, 'Rules modal missing expected rule copy');
      assert(!modalCheck.hasEmDash, 'Em-dash found in Rules modal');

      screenshots['11_v2_rules_modal.png'] = await saveShot(page, '11_v2_rules_modal.png');

      // Close modal with KeyH and confirm clean auto-resume!
      await page.keyboard.press('KeyH');
      const resumed = await page.evaluate(() => window.__GAME__.getState());
      assert(resumed.mode === 'playing', `Expected closing Rules modal to auto-resume run, got mode='${resumed.mode}'`);

      return `wallRun(side=-1, x=${wallState.playerX.toFixed(2)}, y=${wallState.playerY.toFixed(2)}) -> wallKick(y=${kicked.playerY.toFixed(2)}) -> KeyH modal(auto-pause & resume)`;
    });

    // Final post-run hygiene verification (catch any runtime errors thrown in Gates 2..13)
    if (consoleErrors.length > 0 || pageErrors.length > 0 || webglWarnings.length > 0) {
      const g1 = gateResults.find((g) => g.id === 1);
      if (g1) {
        g1.pass = false;
        g1.detail = `Post-run errors detected: console=${consoleErrors.length}, page=${pageErrors.length}, webgl=${webglWarnings.length}`;
      }
      console.error('[FAIL] Post-run Runtime Hygiene violations:');
      consoleErrors.forEach((e) => console.error('  console.error:', e));
      pageErrors.forEach((e) => console.error('  pageerror:', e));
      webglWarnings.forEach((e) => console.error('  webgl:', e));
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (serverInfo && serverInfo.server) {
      await new Promise((resolve) => serverInfo.server.close(() => resolve()));
    }
  }

  console.log('\n================ QA SUMMARY ================');
  for (const g of gateResults) {
    console.log(`Gate ${String(g.id).padStart(2, '0')} | ${g.pass ? 'PASS' : 'FAIL'} | ${g.name} | ${g.detail}`);
  }
  console.log(`Errors: console=${consoleErrors.length}, pageerror=${pageErrors.length}, webgl=${webglWarnings.length}`);
  console.log('Screenshots:', JSON.stringify(screenshots, null, 2));

  const expectedCount = GATE_FILTER ? GATE_FILTER.size : 14;
  const allPassed =
    gateResults.length === expectedCount &&
    gateResults.every((g) => g.pass) &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    webglWarnings.length === 0;

  process.exit(allPassed ? 0 : 1);
}

runVerification().catch((err) => {
  console.error('Fatal verify.mjs error:', err);
  process.exit(1);
});
