#!/usr/bin/env node
/**
 * Zero-dependency bundler for Neon Wireframe Manga (films/neon-wireframe-manga)
 * Reads src/{shaders,environment,manga-framing,hero,titan,app}.js,
 * scopes each module cleanly to prevent identifier collisions,
 * and outputs a single self-contained films/neon-wireframe-manga/index.html.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.join(__dirname, 'src');
const OUT_FILE = path.join(__dirname, 'index.html');

const MODULES = [
  { file: 'shaders.js', id: '__MOD_shaders' },
  { file: 'environment.js', id: '__MOD_environment' },
  { file: 'manga-framing.js', id: '__MOD_manga_framing' },
  { file: 'hero.js', id: '__MOD_hero' },
  { file: 'titan.js', id: '__MOD_titan' },
  { file: 'web-audio.js', id: '__MOD_web_audio' },
  { file: 'app.js', id: '__MOD_app' },
];

const FILE_TO_ID = new Map(MODULES.map((m) => [m.file, m.id]));

function resolveLocalModuleId(specifier) {
  const clean = specifier.replace(/^\.\//, '');
  if (FILE_TO_ID.has(clean)) return FILE_TO_ID.get(clean);
  if (FILE_TO_ID.has(`${clean}.js`)) return FILE_TO_ID.get(`${clean}.js`);
  return null;
}

/**
 * Transform an ES module source file into a self-contained IIFE body that returns its exports.
 * External 'three' / 'three/addons/*' imports are stripped (provided at top-level of <script type="module">).
 * Relative local imports are rewritten to destructure from the corresponding __MOD_* object.
 */
function transformModule(code, filename) {
  const exportsList = []; // entries of string like "foo" or "alias: local"
  let transformed = code;

  // Normalize CRLF -> LF
  transformed = transformed.replace(/\r\n/g, '\n');

  // 1. Strip/rewrite all static import declarations (supports multi-line imports)
  transformed = transformed.replace(
    /^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm,
    (fullMatch, clause, specifier) => {
      const trimmed = clause.trim();
      if (specifier === 'three') {
        if (/^\*\s+as\s+THREE$/.test(trimmed)) {
          return `// [bundled external] ${specifier}`;
        }
        const nsMatch = trimmed.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
        if (nsMatch) {
          return `const ${nsMatch[1]} = THREE;`;
        }
        const namedMatch = trimmed.match(/^\{([\s\S]*)\}$/);
        if (namedMatch) {
          const bindings = namedMatch[1]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((item) => {
              const asParts = item.split(/\s+as\s+/);
              return asParts.length === 2 ? `${asParts[0].trim()}: ${asParts[1].trim()}` : item;
            })
            .join(', ');
          return `const { ${bindings} } = THREE;`;
        }
        return `// [bundled external] ${specifier}`;
      }
      if (specifier.startsWith('three/')) {
        return `// [bundled external] ${specifier}`;
      }
      const modId = resolveLocalModuleId(specifier);
      if (!modId) {
        throw new Error(`[build.mjs] Unrecognized import "${specifier}" in ${filename}`);
      }
      // import * as Foo from './x.js'
      const nsMatch = trimmed.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (nsMatch) {
        return `const ${nsMatch[1]} = ${modId};`;
      }
      // import { a, b as c } from './x.js'
      const namedMatch = trimmed.match(/^\{([\s\S]*)\}$/);
      if (namedMatch) {
        const bindings = namedMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((item) => {
            const asParts = item.split(/\s+as\s+/);
            return asParts.length === 2 ? `${asParts[0].trim()}: ${asParts[1].trim()}` : item;
          })
          .join(', ');
        return `const { ${bindings} } = ${modId};`;
      }
      // import DefaultName from './x.js'
      if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
        return `const ${trimmed} = ${modId}.default;`;
      }
      throw new Error(`[build.mjs] Unsupported import syntax in ${filename}: ${fullMatch}`);
    }
  );

  // 2. Transform `export default ...`
  transformed = transformed.replace(
    /^\s*export\s+default\s+/gm,
    () => {
      exportsList.push('default: __defaultExport');
      return 'const __defaultExport = ';
    }
  );

  // 3. Transform `export async function name` / `export function name`
  transformed = transformed.replace(
    /^\s*export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/gm,
    (_, asyncKw, name) => {
      exportsList.push(name);
      return `${asyncKw || ''}function ${name}`;
    }
  );

  // 4. Transform `export class Name`
  transformed = transformed.replace(
    /^\s*export\s+class\s+([A-Za-z_$][\w$]*)/gm,
    (_, name) => {
      exportsList.push(name);
      return `class ${name}`;
    }
  );

  // 5. Transform `export const|let|var name =`
  transformed = transformed.replace(
    /^\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    (_, decl, name) => {
      exportsList.push(name);
      return `${decl} ${name}`;
    }
  );

  // 6. Transform `export { a, b as c };`
  transformed = transformed.replace(
    /^\s*export\s*\{([\s\S]*?)\}\s*;?/gm,
    (_, inner) => {
      const items = inner
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of items) {
        const asParts = item.split(/\s+as\s+/);
        if (asParts.length === 2) {
          exportsList.push(`${asParts[1].trim()}: ${asParts[0].trim()}`);
        } else {
          exportsList.push(item);
        }
      }
      return '';
    }
  );

  // Deduplicate export entries while preserving order
  const uniqueExports = [...new Set(exportsList)];
  const returnStmt =
    uniqueExports.length > 0 ? `return { ${uniqueExports.join(', ')} };` : 'return {};';

  return `// ---- MODULE: src/${filename} ----\nconst ${FILE_TO_ID.get(filename)} = (() => {\n${transformed}\n${returnStmt}\n})();`;
}

function buildHtml(bundledScript) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="data:," />
  <title>NEON WIREFRAME MANGA — 3-Act Cyberpunk Motion Sequence</title>
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000000;
      color: #e6f7ff;
      font-family: 'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace;
      -webkit-font-smoothing: antialiased;
      user-select: none;
    }

    #canvas-container {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      background: #000000;
    }

    #canvas-container canvas {
      display: block;
      width: 100%;
      height: 100%;
      outline: none;
    }

    /* Minimal translucent neon-wireframe HUD at bottom edge */
    #hud {
      position: fixed;
      left: 50%;
      bottom: 12px;
      transform: translateX(-50%);
      width: min(940px, calc(100vw - 28px));
      padding: 9px 14px 10px;
      background: rgba(0, 0, 0, 0.78);
      border: 1px solid rgba(0, 245, 255, 0.34);
      box-shadow:
        0 0 18px rgba(0, 245, 255, 0.12),
        inset 0 0 12px rgba(0, 245, 255, 0.05);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border-radius: 3px;
      z-index: 20;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    html.render-mode #hud {
      display: none !important;
    }

    .hud-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .hud-status {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .hud-act-pill {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.1em;
      padding: 3px 8px;
      border-radius: 2px;
      border: 1px solid currentColor;
      background: rgba(0, 0, 0, 0.6);
      white-space: nowrap;
      transition: color 0.2s ease, box-shadow 0.2s ease;
    }

    .hud-act-pill.act-1 {
      color: #00f5ff;
      box-shadow: 0 0 8px rgba(0, 245, 255, 0.28);
    }

    .hud-act-pill.act-2 {
      color: #e0e8ff;
      border-color: #ff00aa;
      box-shadow: 0 0 8px rgba(255, 0, 170, 0.3);
    }

    .hud-act-pill.act-3 {
      color: #ff2a2a;
      box-shadow: 0 0 10px rgba(255, 42, 42, 0.42);
    }

    #hud-time-label {
      font-size: 11px;
      letter-spacing: 0.08em;
      color: rgba(230, 247, 255, 0.86);
      white-space: nowrap;
    }

    #hud-hitstop-badge {
      display: none;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: #000000;
      background: #ff2a2a;
      padding: 2px 6px;
      border-radius: 2px;
      box-shadow: 0 0 10px rgba(255, 42, 42, 0.9);
    }

    #hud-hitstop-badge.active {
      display: inline-block;
    }

    #hud-orbit-hint {
      display: none;
      font-size: 10px;
      letter-spacing: 0.06em;
      color: #39ff14;
      opacity: 0.9;
    }

    #hud-orbit-hint.visible {
      display: inline-block;
    }

    .hud-controls {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }

    .hud-btn {
      appearance: none;
      background: rgba(0, 0, 0, 0.85);
      color: #00f5ff;
      border: 1px solid rgba(0, 245, 255, 0.52);
      padding: 4px 10px;
      font-family: inherit;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      border-radius: 2px;
      cursor: pointer;
      transition: background 0.15s ease, box-shadow 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }

    .hud-btn:hover {
      background: rgba(0, 245, 255, 0.16);
      box-shadow: 0 0 10px rgba(0, 245, 255, 0.35);
    }

    .hud-btn:active {
      transform: translateY(1px);
    }

    #btn-camera.is-orbit {
      color: #39ff14;
      border-color: rgba(57, 255, 20, 0.65);
      box-shadow: 0 0 10px rgba(57, 255, 20, 0.25);
    }

    #btn-audio {
      color: rgba(224, 232, 255, 0.72);
      border-color: rgba(224, 232, 255, 0.35);
    }

    #btn-audio.is-audio-on {
      color: #ff9900;
      border-color: rgba(255, 153, 0, 0.78);
      background: rgba(255, 153, 0, 0.14);
      box-shadow: 0 0 12px rgba(255, 153, 0, 0.32);
    }

    #btn-climax {
      color: #ff2a2a;
      border-color: rgba(255, 42, 42, 0.72);
      background: rgba(255, 42, 42, 0.1);
      box-shadow: 0 0 10px rgba(255, 42, 42, 0.22);
    }

    #btn-climax:hover {
      background: rgba(255, 42, 42, 0.26);
      color: #ffffff;
      box-shadow: 0 0 16px rgba(255, 42, 42, 0.55);
    }

    #btn-climax.pulse {
      animation: climaxPulse 0.45s ease-out;
    }

    @keyframes climaxPulse {
      0% { box-shadow: 0 0 24px rgba(255, 42, 42, 0.95); background: rgba(255, 42, 42, 0.45); }
      100% { box-shadow: 0 0 10px rgba(255, 42, 42, 0.22); background: rgba(255, 42, 42, 0.1); }
    }

    /* Timeline scrubber with colored Act I / II / III segments */
    .scrubber-wrap {
      position: relative;
      height: 18px;
      display: flex;
      align-items: center;
    }

    .scrubber-segments {
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      transform: translateY(-50%);
      height: 5px;
      display: flex;
      border-radius: 2px;
      overflow: hidden;
      pointer-events: none;
      background: rgba(255, 255, 255, 0.08);
    }

    .seg-1 {
      width: 22.222%;
      background: linear-gradient(90deg, rgba(0, 245, 255, 0.45), rgba(0, 245, 255, 0.92));
      border-right: 1px solid #000000;
    }

    .seg-2 {
      width: 38.889%;
      background: linear-gradient(90deg, rgba(224, 232, 255, 0.65), rgba(255, 0, 170, 0.85));
      border-right: 1px solid #000000;
    }

    .seg-3 {
      width: 38.889%;
      position: relative;
      background: linear-gradient(90deg, rgba(255, 0, 170, 0.78), rgba(255, 42, 42, 0.98) 42%, rgba(255, 153, 0, 0.65));
    }

    .impact-tick {
      position: absolute;
      left: 75.8%;
      top: 50%;
      transform: translate(-50%, -50%);
      width: 2px;
      height: 11px;
      background: #ffffff;
      box-shadow: 0 0 6px #ffffff, 0 0 10px #ff2a2a;
      pointer-events: none;
    }

    #timeline-scrubber {
      position: relative;
      width: 100%;
      height: 18px;
      appearance: none;
      -webkit-appearance: none;
      background: transparent;
      cursor: pointer;
      z-index: 2;
    }

    #timeline-scrubber:focus {
      outline: none;
    }

    #timeline-scrubber::-webkit-slider-runnable-track {
      height: 5px;
      background: transparent;
    }

    #timeline-scrubber::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 12px;
      height: 14px;
      margin-top: -4.5px;
      background: #ffffff;
      border: 1.5px solid #00f5ff;
      border-radius: 2px;
      box-shadow: 0 0 10px #00f5ff, 0 0 4px #ffffff;
      cursor: ew-resize;
    }

    #timeline-scrubber::-moz-range-track {
      height: 5px;
      background: transparent;
    }

    #timeline-scrubber::-moz-range-thumb {
      width: 12px;
      height: 14px;
      background: #ffffff;
      border: 1.5px solid #00f5ff;
      border-radius: 2px;
      box-shadow: 0 0 10px #00f5ff, 0 0 4px #ffffff;
      cursor: ew-resize;
    }
  </style>
  <script type="importmap">
  {
    "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/"
    }
  }
  </script>
</head>
<body>
  <div id="canvas-container"></div>

  <div id="hud" role="region" aria-label="Playback and Camera Controls">
    <div class="hud-top">
      <div class="hud-status">
        <span id="hud-act-label" class="hud-act-pill act-1">ACT I · MEMORY SHEDDING</span>
        <span id="hud-time-label">00.0s / 18.0s</span>
        <span id="hud-hitstop-badge">HIT-STOP</span>
        <span id="hud-orbit-hint">DRAG TO ORBIT · SCROLL TO ZOOM</span>
      </div>
      <div class="hud-controls">
        <button id="btn-play" class="hud-btn" type="button">❚❚ PAUSE</button>
        <button id="btn-camera" class="hud-btn" type="button">CAM: AUTO-DIRECTOR</button>
        <button id="btn-audio" class="hud-btn" type="button" aria-pressed="false">AUDIO: OFF</button>
        <button id="btn-climax" class="hud-btn" type="button">⚡ TRIGGER REVENGE CLIMAX</button>
      </div>
    </div>
    <div class="scrubber-wrap">
      <div class="scrubber-segments" aria-hidden="true">
        <div class="seg-1"></div>
        <div class="seg-2"></div>
        <div class="seg-3"></div>
      </div>
      <div class="impact-tick" title="Act III Impact Hit-Stop (13.6s)" aria-hidden="true"></div>
      <input
        id="timeline-scrubber"
        type="range"
        min="0"
        max="18"
        step="0.01"
        value="0"
        aria-label="Timeline Scrubber (0 to 18 seconds)"
      />
    </div>
  </div>

  <script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

${bundledScript}
  </script>
</body>
</html>
`;
}

function main() {
  const missing = [];
  for (const mod of MODULES) {
    const fullPath = path.join(SRC_DIR, mod.file);
    if (!fs.existsSync(fullPath)) missing.push(`src/${mod.file}`);
  }
  if (missing.length > 0) {
    console.error(`[build.mjs] Missing required source files:\n  - ${missing.join('\n  - ')}`);
    process.exit(1);
  }

  const blocks = MODULES.map((mod) => {
    const fullPath = path.join(SRC_DIR, mod.file);
    const source = fs.readFileSync(fullPath, 'utf8');
    return transformModule(source, mod.file);
  });

  const bundledScript = blocks.join('\n\n');
  const html = buildHtml(bundledScript);

  // Guard against any accidental stray </script> inside bundled JS strings
  const scriptMatches = html.match(/<\/script>/gi) || [];
  if (scriptMatches.length !== 2) {
    console.error(
      `[build.mjs] Expected exactly 2 </script> tags (importmap + module), found ${scriptMatches.length}. Check source files for literal '</script>'.`
    );
    process.exit(1);
  }

  // Syntax-verify the generated ES module script via Node's parser
  const moduleBodyMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!moduleBodyMatch) {
    console.error('[build.mjs] Failed to extract <script type="module"> block for syntax verification.');
    process.exit(1);
  }
  const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: moduleBodyMatch[1],
    encoding: 'utf8',
  });
  if (check.status !== 0) {
    console.error('[build.mjs] Bundled JS failed syntax check:\n', check.stderr);
    process.exit(1);
  }

  fs.writeFileSync(OUT_FILE, html, 'utf8');
  const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`[build.mjs] Built & syntax-verified ${OUT_FILE} (${kb} KB) from ${MODULES.length} modules.`);
}

main();
