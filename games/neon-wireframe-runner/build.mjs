#!/usr/bin/env node
/**
 * Zero-dependency bundler for SHATTER RUN: NEON WIREFRAME MANGA
 * Reads all ES modules in games/neon-wireframe-runner/src/,
 * scopes each cleanly into IIFE namespaces to avoid identifier collisions,
 * outputs a single self-contained games/neon-wireframe-runner/index.html,
 * and syntax-verifies the bundled ES module via `node --input-type=module --check`.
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
  { file: 'constants.js', id: '__MOD_constants' },
  { file: 'shaders.js', id: '__MOD_shaders' },
  { file: 'world-environment.js', id: '__MOD_world_environment' },
  { file: 'obstacles.js', id: '__MOD_obstacles' },
  { file: 'hero-runner.js', id: '__MOD_hero_runner' },
  { file: 'titan-boss.js', id: '__MOD_titan_boss' },
  { file: 'track-generator.js', id: '__MOD_track_generator' },
  { file: 'game-engine.js', id: '__MOD_game_engine' },
  { file: 'manga-fx.js', id: '__MOD_manga_fx' },
  { file: 'audio-engine.js', id: '__MOD_audio_engine' },
  { file: 'hud-ui.js', id: '__MOD_hud_ui' },
  { file: 'main.js', id: '__MOD_main' },
];

const FILE_TO_ID = new Map(MODULES.map((m) => [m.file, m.id]));

function resolveLocalModuleId(specifier) {
  const clean = specifier.replace(/^\.\//, '');
  if (FILE_TO_ID.has(clean)) return FILE_TO_ID.get(clean);
  if (FILE_TO_ID.has(`${clean}.js`)) return FILE_TO_ID.get(`${clean}.js`);
  return null;
}

function transformModule(code, filename) {
  const exportsList = [];
  let transformed = code.replace(/\r\n/g, '\n');

  // 1. Strip/rewrite static import declarations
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

      const nsMatch = trimmed.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (nsMatch) {
        return `const ${nsMatch[1]} = ${modId};`;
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
        return `const { ${bindings} } = ${modId};`;
      }

      if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
        return `const ${trimmed} = ${modId}.default;`;
      }
      throw new Error(`[build.mjs] Unsupported import syntax in ${filename}: ${fullMatch}`);
    }
  );

  // 2. Transform exports
  transformed = transformed.replace(/^\s*export\s+default\s+/gm, () => {
    exportsList.push('default: __defaultExport');
    return 'const __defaultExport = ';
  });

  transformed = transformed.replace(
    /^\s*export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/gm,
    (_, asyncKw, name) => {
      exportsList.push(name);
      return `${asyncKw || ''}function ${name}`;
    }
  );

  transformed = transformed.replace(
    /^\s*export\s+class\s+([A-Za-z_$][\w$]*)/gm,
    (_, name) => {
      exportsList.push(name);
      return `class ${name}`;
    }
  );

  transformed = transformed.replace(
    /^\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    (_, decl, name) => {
      exportsList.push(name);
      return `${decl} ${name}`;
    }
  );

  transformed = transformed.replace(/^\s*export\s*\{([\s\S]*?)\}\s*;?/gm, (_, inner) => {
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
  });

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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="icon" href="data:," />
  <title>SHATTER RUN · NEON WIREFRAME MANGA</title>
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
      color: #e0e8ff;
      font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace;
      -webkit-font-smoothing: antialiased;
      user-select: none;
      touch-action: none;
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

    #hud-root {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 20;
    }
  </style>
  <script type="importmap">
  {
    "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
    }
  }
  </script>
</head>
<body>
  <div id="canvas-container"></div>
  <div id="hud-root"></div>

  <script type="module">
import * as THREE from 'three';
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

  const scriptMatches = html.match(/<\/script>/gi) || [];
  if (scriptMatches.length !== 2) {
    console.error(
      `[build.mjs] Expected exactly 2 </script> tags (importmap + module), found ${scriptMatches.length}.`
    );
    process.exit(1);
  }

  const moduleBodyMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!moduleBodyMatch) {
    console.error('[build.mjs] Failed to extract <script type="module"> block for syntax check.');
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
