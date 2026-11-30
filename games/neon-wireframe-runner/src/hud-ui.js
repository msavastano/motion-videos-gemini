import { CLIMAX_MAX, GAME_MODE } from './constants.js';

// ============================================================================
// NEON WIREFRAME MANGA HUD & OVERLAY UI
// Anti-cliche discipline: pure #000000 translucent glass, razor-sharp 1px neon
// borders, chamfered corners, monospace typography, ZERO em-dashes in copy.
// ============================================================================

const STYLE_ID = 'shatter-run-hud-styles';

function toCssColor(colorHex, fallback = '#00f5ff') {
  if (typeof colorHex === 'string' && colorHex.trim()) return colorHex;
  if (typeof colorHex === 'number' && Number.isFinite(colorHex)) {
    return '#' + (colorHex >>> 0).toString(16).padStart(6, '0');
  }
  return fallback;
}

function injectScopedStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sr-hud-root {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 20;
      font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', 'Courier New', monospace;
      color: #e0e8ff;
      user-select: none;
      -webkit-user-select: none;
      overflow: hidden;
    }

    .sr-panel {
      background: rgba(0, 0, 0, 0.78);
      border: 1px solid #00f5ff;
      box-shadow: 0 0 14px rgba(0, 245, 255, 0.16), inset 0 0 12px rgba(0, 245, 255, 0.06);
      clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
      backdrop-filter: blur(4px);
    }

    .sr-panel-magenta {
      border-color: #ff00aa;
      box-shadow: 0 0 14px rgba(255, 0, 170, 0.18), inset 0 0 12px rgba(255, 0, 170, 0.06);
    }

    .sr-panel-crimson {
      border-color: #ff2a2a;
      box-shadow: 0 0 16px rgba(255, 42, 42, 0.25), inset 0 0 12px rgba(255, 42, 42, 0.08);
    }

    .sr-btn {
      pointer-events: auto;
      cursor: pointer;
      font-family: inherit;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #00f5ff;
      background: rgba(0, 0, 0, 0.88);
      border: 1px solid #00f5ff;
      padding: 8px 16px;
      font-size: 12px;
      clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
      transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
    }

    .sr-btn:hover {
      background: rgba(0, 245, 255, 0.16);
      color: #ffffff;
    }

    .sr-btn:active {
      transform: translateY(1px);
    }

    .sr-btn-primary {
      font-size: 15px;
      padding: 13px 28px;
      color: #000000;
      background: #00f5ff;
      border-color: #00f5ff;
      box-shadow: 0 0 20px rgba(0, 245, 255, 0.42);
    }

    .sr-btn-primary:hover {
      background: #ffffff;
      border-color: #ffffff;
      color: #000000;
    }

    .sr-btn-magenta {
      color: #ff00aa;
      border-color: #ff00aa;
    }

    .sr-btn-magenta:hover {
      background: rgba(255, 0, 170, 0.2);
      color: #ffffff;
    }

    .sr-btn-green {
      color: #39ff14;
      border-color: #39ff14;
    }

    .sr-btn-green:hover {
      background: rgba(57, 255, 20, 0.18);
      color: #ffffff;
    }

    .sr-btn-crimson {
      color: #ff2a2a;
      border-color: #ff2a2a;
    }

    .sr-btn-crimson:hover {
      background: rgba(255, 42, 42, 0.22);
      color: #ffffff;
    }

    /* ---- TITLE OVERLAY ---- */
    .sr-title-wrap {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 44px 20px 38px;
    }

    .sr-title-header {
      text-align: center;
      padding: 18px 34px;
      background: rgba(0, 0, 0, 0.72);
      border: 1px solid #00f5ff;
      clip-path: polygon(16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%, 0 16px);
      box-shadow: 0 0 28px rgba(0, 245, 255, 0.18);
    }

    .sr-title-main {
      margin: 0;
      font-size: clamp(32px, 5.2vw, 60px);
      font-weight: 800;
      letter-spacing: 0.16em;
      color: #00f5ff;
      text-shadow: 0 0 18px rgba(0, 245, 255, 0.6), 2px 2px 0 #ff00aa;
      line-height: 1.05;
    }

    .sr-title-sub {
      margin: 8px 0 0;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.32em;
      color: #ff00aa;
    }

    .sr-title-footer {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
    }

    .sr-title-actions {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      justify-content: center;
    }

    .sr-keystrip {
      padding: 8px 18px;
      font-size: 11px;
      letter-spacing: 0.1em;
      color: #e0e8ff;
      background: rgba(0, 0, 0, 0.8);
      border: 1px solid rgba(0, 245, 255, 0.55);
      clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
      text-align: center;
    }

    .sr-best-line {
      font-size: 12px;
      letter-spacing: 0.14em;
      color: #39ff14;
      background: rgba(0, 0, 0, 0.78);
      border: 1px solid rgba(57, 255, 20, 0.6);
      padding: 4px 12px;
    }

    /* ---- IN-RUN HUD ---- */
    .sr-play-hud {
      position: absolute;
      inset: 0;
    }

    .sr-top-left {
      position: absolute;
      top: 16px;
      left: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 300px;
    }

    .sr-score-card {
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .sr-score-row {
      display: flex;
      align-items: baseline;
      gap: 12px;
    }

    .sr-score-val {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #00f5ff;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }

    .sr-mult {
      font-size: 14px;
      font-weight: 800;
      color: #39ff14;
      border: 1px solid #39ff14;
      padding: 2px 6px;
    }

    .sr-meta-row {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      color: #e0e8ff;
    }

    .sr-sector-pill {
      display: inline-block;
      align-self: flex-start;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #00f5ff;
      background: rgba(0, 0, 0, 0.8);
      border: 1px solid rgba(0, 245, 255, 0.65);
      clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px);
    }

    .sr-notice {
      align-self: flex-start;
      padding: 5px 12px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.12em;
      background: rgba(0, 0, 0, 0.85);
      border: 1px solid #ff00aa;
      color: #ff00aa;
      opacity: 0;
      transform: translateX(-6px);
      transition: opacity 0.14s ease, transform 0.14s ease;
    }

    .sr-notice.is-visible {
      opacity: 1;
      transform: translateX(0);
    }

    .sr-top-right {
      position: absolute;
      top: 16px;
      right: 16px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }

    .sr-tr-controls {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .sr-shard-pill {
      padding: 7px 12px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #ff9900;
      border-color: #ff9900;
      font-variant-numeric: tabular-nums;
    }

    .sr-power-list {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 5px;
    }

    .sr-power-chip {
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      background: rgba(0, 0, 0, 0.84);
      border: 1px solid #00f5ff;
      color: #00f5ff;
      font-variant-numeric: tabular-nums;
    }

    .sr-power-chip.is-hover { border-color: #00f5ff; color: #00f5ff; pointer-events: auto; cursor: pointer; }
    .sr-power-chip.is-magnet { border-color: #ff00aa; color: #ff00aa; }
    .sr-power-chip.is-mult { border-color: #39ff14; color: #39ff14; }

    .sr-warn-badge {
      padding: 5px 12px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #ff2a2a;
      background: rgba(0, 0, 0, 0.88);
      border: 1px solid #ff2a2a;
      animation: srPulseWarn 0.45s infinite alternate;
    }

    /* ---- BOTTOM CENTER CLIMAX GAUGE ---- */
    .sr-bottom-center {
      position: absolute;
      bottom: 18px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      width: min(360px, 76vw);
    }

    .sr-climax-btn {
      display: none;
      padding: 6px 14px;
      font-size: 11px;
      letter-spacing: 0.14em;
      border-color: #ff00aa;
      color: #ffffff;
      background: rgba(0, 0, 0, 0.9);
      animation: srPulseClimax 0.5s infinite alternate;
    }

    .sr-climax-btn.is-ready {
      display: inline-block;
    }

    .sr-climax-shell {
      width: 100%;
      padding: 5px 8px;
      background: rgba(0, 0, 0, 0.82);
      border: 1px solid #00f5ff;
      clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
    }

    .sr-climax-head {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #e0e8ff;
      margin-bottom: 4px;
    }

    .sr-climax-track {
      width: 100%;
      height: 6px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }

    .sr-climax-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #00f5ff, #ff00aa);
      box-shadow: 0 0 10px #00f5ff;
      transition: width 0.08s linear;
    }

    .sr-climax-shell.is-ready {
      border-color: #ff00aa;
      box-shadow: 0 0 18px rgba(255, 0, 170, 0.38);
    }

    .sr-climax-shell.is-ready .sr-climax-fill {
      background: linear-gradient(90deg, #00f5ff, #ff2a2a);
    }

    /* ---- MODAL OVERLAYS (PAUSE & GAME OVER) ---- */
    .sr-modal-backdrop {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.55);
      pointer-events: auto;
    }

    .sr-modal {
      width: min(440px, 90vw);
      padding: 24px 26px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .sr-modal-title {
      margin: 0;
      font-size: 24px;
      font-weight: 800;
      letter-spacing: 0.18em;
      color: #00f5ff;
      text-align: center;
    }

    .sr-modal-title.is-crimson {
      color: #ff2a2a;
      text-shadow: 0 0 14px rgba(255, 42, 42, 0.45);
    }

    .sr-modal-actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .sr-stats-grid {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 8px 16px;
      padding: 12px 14px;
      border: 1px solid rgba(0, 245, 255, 0.35);
      background: rgba(0, 0, 0, 0.65);
      font-size: 12px;
      letter-spacing: 0.08em;
    }

    .sr-stat-label {
      color: #9bb4c8;
    }

    .sr-stat-val {
      color: #ffffff;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }

    .sr-stat-val.is-cyan { color: #00f5ff; }
    .sr-stat-val.is-green { color: #39ff14; }
    .sr-stat-val.is-amber { color: #ff9900; }
    .sr-stat-val.is-magenta { color: #ff00aa; }

    .sr-retry-hint {
      text-align: center;
      font-size: 11px;
      letter-spacing: 0.12em;
      color: #9bb4c8;
    }

    @keyframes srPulseWarn {
      from { box-shadow: 0 0 6px rgba(255, 42, 42, 0.35); }
      to { box-shadow: 0 0 18px rgba(255, 42, 42, 0.85); }
    }

    @keyframes srPulseClimax {
      from { border-color: #00f5ff; box-shadow: 0 0 8px rgba(0, 245, 255, 0.45); }
      to { border-color: #ff2a2a; box-shadow: 0 0 16px rgba(255, 42, 42, 0.75); }
    }

    .sr-rules-backdrop {
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgba(0, 0, 0, 0.84);
      pointer-events: auto;
      z-index: 40;
    }

    .sr-rules-modal {
      width: min(880px, 96vw);
      max-height: 90vh;
      overflow-y: auto;
      padding: 22px 24px;
      background: rgba(0, 0, 0, 0.94);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .sr-rules-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(0, 245, 255, 0.35);
      padding-bottom: 10px;
    }

    .sr-rules-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #00f5ff;
    }

    .sr-rules-grid {
      display: grid;
      grid-template-columns: minmax(260px, 0.95fr) minmax(300px, 1.15fr);
      gap: 18px;
    }

    @media (max-width: 720px) {
      .sr-rules-grid { grid-template-columns: 1fr; }
    }

    .sr-rules-col {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .sr-rules-sec {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.16em;
      color: #ff00aa;
      border-left: 2px solid #ff00aa;
      padding-left: 8px;
      margin-bottom: 2px;
    }

    .sr-key-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 5px 8px;
      background: rgba(0, 245, 255, 0.04);
      border: 1px solid rgba(0, 245, 255, 0.18);
      font-size: 11.5px;
    }

    .sr-key-cap {
      color: #00f5ff;
      font-weight: 800;
      white-space: nowrap;
      letter-spacing: 0.06em;
    }

    .sr-key-desc {
      color: #d6e6f5;
      text-align: right;
    }

    .sr-rule-card {
      padding: 8px 10px;
      background: rgba(0, 0, 0, 0.72);
      border: 1px solid rgba(0, 245, 255, 0.32);
      border-left-width: 3px;
      font-size: 11.5px;
      line-height: 1.45;
      color: #d6e6f5;
    }

    .sr-rule-card.is-silver { border-color: rgba(224, 232, 255, 0.55); border-left-color: #e0e8ff; }
    .sr-rule-card.is-green { border-color: rgba(57, 255, 20, 0.45); border-left-color: #39ff14; }
    .sr-rule-card.is-crimson { border-color: rgba(255, 42, 42, 0.55); border-left-color: #ff2a2a; }

    .sr-rule-name {
      font-weight: 800;
      letter-spacing: 0.1em;
      margin-bottom: 3px;
      color: #00f5ff;
    }

    .sr-rule-card.is-silver .sr-rule-name { color: #e0e8ff; }
    .sr-rule-card.is-green .sr-rule-name { color: #39ff14; }
    .sr-rule-card.is-crimson .sr-rule-name { color: #ff2a2a; }

    .sr-rules-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid rgba(0, 245, 255, 0.25);
      padding-top: 10px;
      font-size: 11px;
      color: #9bb4c8;
    }
  `;
  document.head.appendChild(style);
}

export function createHudUI(rootEl, callbacks = {}) {
  injectScopedStyles();

  const wrap = document.createElement('div');
  wrap.className = 'sr-hud-root';

  // ---- 1. TITLE OVERLAY ----
  const titleOverlay = document.createElement('div');
  titleOverlay.className = 'sr-title-wrap';
  titleOverlay.innerHTML = `
    <div class="sr-title-header">
      <h1 class="sr-title-main">SHATTER RUN</h1>
      <div class="sr-title-sub">NEON WIREFRAME MANGA · v2.1</div>
    </div>
    <div class="sr-title-footer">
      <div class="sr-best-line" data-role="title-best" style="display:none;"></div>
      <div class="sr-title-actions">
        <button id="btn-start" class="sr-btn sr-btn-primary" type="button">[ START RUN ]</button>
        <button id="btn-title-rules" class="sr-btn sr-btn-green" data-role="title-rules" type="button">[ ? RULES & KEYS ]</button>
        <button class="sr-btn sr-btn-magenta" data-role="title-audio" type="button">[ AUDIO: OFF ]</button>
      </div>
      <div class="sr-keystrip">A/D LANE · W/SPACE JUMP · S SLIDE/SLAM · J SLASH · Q PHASE · AIR+OUT WALL-RUN · H RULES</div>
    </div>
  `;
  wrap.appendChild(titleOverlay);

  // ---- 2. IN-RUN PLAY HUD ----
  const playHud = document.createElement('div');
  playHud.className = 'sr-play-hud';
  playHud.style.display = 'none';
  playHud.innerHTML = `
    <div class="sr-top-left">
      <div class="sr-panel sr-score-card">
        <div class="sr-score-row">
          <span class="sr-score-val" data-role="score">000000</span>
          <span class="sr-mult" data-role="mult">x1</span>
        </div>
        <div class="sr-meta-row">
          <span data-role="dist">0000m</span>
          <span data-role="combo" style="color:#ff00aa;">COMBO 0</span>
        </div>
      </div>
      <div class="sr-sector-pill" data-role="sector">SECTOR 01 · NEON AVENUE</div>
      <div class="sr-notice" data-role="notice"></div>
    </div>

    <div class="sr-top-right">
      <div class="sr-tr-controls">
        <div class="sr-panel sr-shard-pill" data-role="shards">SHARDS 0</div>
        <button id="btn-audio" class="sr-btn sr-btn-magenta" data-role="hud-audio" type="button">[AUDIO: OFF]</button>
        <button id="btn-hud-rules" class="sr-btn sr-btn-green" data-role="hud-rules" type="button">[?]</button>
        <button id="btn-pause" class="sr-btn" data-role="hud-pause" type="button">[PAUSE]</button>
      </div>
      <div class="sr-power-list">
        <div class="sr-power-chip is-wall" data-role="pwr-wall" style="display:none;color:#39ff14;border-color:#39ff14;"></div>
        <div class="sr-power-chip is-glass" data-role="pwr-glass" style="display:none;color:#e0e8ff;border-color:#e0e8ff;"></div>
        <button class="sr-power-chip is-hover" data-role="pwr-hover" type="button" style="display:none;"></button>
        <div class="sr-power-chip is-magnet" data-role="pwr-magnet" style="display:none;"></div>
        <div class="sr-power-chip is-mult" data-role="pwr-mult" style="display:none;"></div>
        <div class="sr-warn-badge" data-role="warn-badge" style="display:none;"></div>
      </div>
    </div>

    <div class="sr-bottom-center">
      <button id="btn-climax" class="sr-btn sr-climax-btn" data-role="btn-climax" type="button">[SHIFT · TRIGGER CLIMAX]</button>
      <div class="sr-climax-shell" data-role="climax-shell">
        <div class="sr-climax-head">
          <span data-role="action-strip">[J] SLASH · [Q] PHASE</span>
          <span>REVENGE CLIMAX <strong data-role="climax-pct">0%</strong></span>
        </div>
        <div class="sr-climax-track">
          <div class="sr-climax-fill" data-role="climax-fill"></div>
        </div>
      </div>
    </div>
  `;
  wrap.appendChild(playHud);

  // ---- 3. PAUSE OVERLAY ----
  const pauseOverlay = document.createElement('div');
  pauseOverlay.className = 'sr-modal-backdrop';
  pauseOverlay.style.display = 'none';
  pauseOverlay.innerHTML = `
    <div class="sr-panel sr-modal">
      <h2 class="sr-modal-title">PAUSED</h2>
      <div class="sr-modal-actions">
        <button id="btn-resume" class="sr-btn sr-btn-primary" data-role="pause-resume" type="button">[ RESUME ]</button>
        <button id="btn-pause-rules" class="sr-btn sr-btn-green" data-role="pause-rules" type="button">[ ? RULES & KEYS ]</button>
        <button class="sr-btn sr-btn-magenta" data-role="pause-audio" type="button">[ AUDIO: OFF ]</button>
        <button id="btn-pause-restart" class="sr-btn sr-btn-crimson" data-role="pause-restart" type="button">[ RESTART ]</button>
      </div>
    </div>
  `;
  wrap.appendChild(pauseOverlay);

  // ---- 4. GAME OVER OVERLAY ----
  const gameoverOverlay = document.createElement('div');
  gameoverOverlay.className = 'sr-modal-backdrop';
  gameoverOverlay.style.display = 'none';
  gameoverOverlay.innerHTML = `
    <div class="sr-panel sr-panel-crimson sr-modal">
      <h2 class="sr-modal-title is-crimson">SIGNAL SHATTERED</h2>
      <div class="sr-stats-grid">
        <span class="sr-stat-label">FINAL SCORE</span><span class="sr-stat-val is-cyan" data-role="go-score">0</span>
        <span class="sr-stat-label">BEST SCORE</span><span class="sr-stat-val is-green" data-role="go-best">0</span>
        <span class="sr-stat-label">DISTANCE</span><span class="sr-stat-val" data-role="go-dist">0m</span>
        <span class="sr-stat-label">MEMORY SHARDS</span><span class="sr-stat-val is-amber" data-role="go-shards">0</span>
        <span class="sr-stat-label">MAX COMBO</span><span class="sr-stat-val is-magenta" data-role="go-combo">0</span>
        <span class="sr-stat-label">JUST CUTS / PARRIES</span><span class="sr-stat-val is-cyan" data-role="go-cuts">0 / 0</span>
        <span class="sr-stat-label">NEAR MISSES</span><span class="sr-stat-val is-cyan" data-role="go-nearmiss">0</span>
        <span class="sr-stat-label">TITANS SHATTERED</span><span class="sr-stat-val is-green" data-role="go-titans">0</span>
      </div>
      <button id="btn-restart" class="sr-btn sr-btn-primary" data-role="go-restart" type="button">[ RUN AGAIN ]</button>
      <div class="sr-retry-hint">[SPACE / ENTER] INSTANT RETRY</div>
    </div>
  `;
  wrap.appendChild(gameoverOverlay);

  // ---- 5. IN-GAME RULES & KEYS MODAL (H / ?) ----
  const rulesOverlay = document.createElement('div');
  rulesOverlay.id = 'rules-modal';
  rulesOverlay.className = 'sr-rules-backdrop';
  rulesOverlay.innerHTML = `
    <div class="sr-panel sr-rules-modal">
      <div class="sr-rules-head">
        <span class="sr-rules-title">SHATTER RUN v2.1 · CONTROLS & COMBAT RULES</span>
        <button id="btn-close-rules" class="sr-btn sr-btn-crimson" data-role="rules-close" type="button">[ CLOSE ]</button>
      </div>
      <div class="sr-rules-grid">
        <div class="sr-rules-col">
          <div class="sr-rules-sec">CONTROLS</div>
          <div class="sr-key-row"><span class="sr-key-cap">A / D · LEFT / RIGHT</span><span class="sr-key-desc">Switch Lanes / Wall-Kick</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">W / UP / SPACE</span><span class="sr-key-desc">Jump / Train Roof Hop / Wall-Kick</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">S / DOWN</span><span class="sr-key-desc">Katana Slide / Mid-Air Fast-Fall Slam</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">AIR + LEFT (L0) / RIGHT (L2)</span><span class="sr-key-desc">Latch Skyscraper Wall-Run</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">J / Z / LEFT-CLICK</span><span class="sr-key-desc">Katana Shatter-Cut / Core Parry</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">Q / X / RIGHT-CLICK</span><span class="sr-key-desc">Wireframe Phase-Blink</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">F</span><span class="sr-key-desc">Katana Hover-Dash (1-Hit Shield)</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">SHIFT / E / DOUBLE-TAP</span><span class="sr-key-desc">Revenge Climax (at 100%)</span></div>
          <div class="sr-key-row"><span class="sr-key-cap">H · P / ESC · M</span><span class="sr-key-desc">Rules · Pause · Synth Audio</span></div>
        </div>
        <div class="sr-rules-col">
          <div class="sr-rules-sec">SIGNATURE RULES</div>
          <div class="sr-rule-card">
            <div class="sr-rule-name">1. KATANA SHATTER-CUT</div>
            Slice through Crystal Barriers (diagonal fault seams) and Sentry Drones. Close Just-Frame Cuts trigger hit-stop, refund slash cooldown, award +450, and cool Aging by 14%.
          </div>
          <div class="sr-rule-card is-silver">
            <div class="sr-rule-name">2. PHASE-BLINK & GLASS CANNON x2</div>
            Blink into ghost wireframe to pass straight through solid trains (+34% Aging). Glass Cannon doubles multiplier (up to x16), triples near-miss Climax, and launches ranged Slash Waves. 100% Aging = Overload.
          </div>
          <div class="sr-rule-card is-green">
            <div class="sr-rule-name">3. SKYSCRAPER WALL-RUNS</div>
            While airborne in Lane 0 (press Left) or Lane 2 (press Right) beside glowing neon wall billboards to sprint sideways at +18% speed. Press Jump or inward for a Wall-Kick Flip.
          </div>
          <div class="sr-rule-card is-crimson">
            <div class="sr-rule-name">4. ONI TITAN BOSS DUEL</div>
            Slash incoming Crimson Energy Cores to parry them back into the Titan (3 hits -> Stagger). Ride the Center-Lane Finisher Holo-Ramp for a +3000 Revenge Climax shatter!
          </div>
        </div>
      </div>
      <div class="sr-rules-foot">
        <span>TIP: Ride Holo-Ramps onto train roofs and chain Just-Frame Cuts to stay cool in Glass Cannon Mode.</span>
        <span>PRESS [H] OR [ESC] TO CLOSE</span>
      </div>
    </div>
  `;
  wrap.appendChild(rulesOverlay);

  if (rootEl) {
    rootEl.appendChild(wrap);
  }

  // Element cache
  const q = (el, role) => el.querySelector(`[data-role="${role}"]`);
  const els = {
    titleBest: q(titleOverlay, 'title-best'),
    titleAudio: q(titleOverlay, 'title-audio'),
    titleRules: q(titleOverlay, 'title-rules'),
    startBtn: titleOverlay.querySelector('#btn-start'),

    score: q(playHud, 'score'),
    mult: q(playHud, 'mult'),
    dist: q(playHud, 'dist'),
    combo: q(playHud, 'combo'),
    sector: q(playHud, 'sector'),
    notice: q(playHud, 'notice'),
    shards: q(playHud, 'shards'),
    hudAudio: q(playHud, 'hud-audio'),
    hudRules: q(playHud, 'hud-rules'),
    hudPause: q(playHud, 'hud-pause'),
    pwrWall: q(playHud, 'pwr-wall'),
    pwrGlass: q(playHud, 'pwr-glass'),
    pwrHover: q(playHud, 'pwr-hover'),
    pwrMagnet: q(playHud, 'pwr-magnet'),
    pwrMult: q(playHud, 'pwr-mult'),
    warnBadge: q(playHud, 'warn-badge'),
    btnClimax: q(playHud, 'btn-climax'),
    climaxShell: q(playHud, 'climax-shell'),
    actionStrip: q(playHud, 'action-strip'),
    climaxPct: q(playHud, 'climax-pct'),
    climaxFill: q(playHud, 'climax-fill'),

    pauseResume: q(pauseOverlay, 'pause-resume'),
    pauseRules: q(pauseOverlay, 'pause-rules'),
    pauseAudio: q(pauseOverlay, 'pause-audio'),
    pauseRestart: q(pauseOverlay, 'pause-restart'),
    rulesClose: q(rulesOverlay, 'rules-close'),

    goScore: q(gameoverOverlay, 'go-score'),
    goBest: q(gameoverOverlay, 'go-best'),
    goDist: q(gameoverOverlay, 'go-dist'),
    goShards: q(gameoverOverlay, 'go-shards'),
    goCombo: q(gameoverOverlay, 'go-combo'),
    goCuts: q(gameoverOverlay, 'go-cuts'),
    goNearMiss: q(gameoverOverlay, 'go-nearmiss'),
    goTitans: q(gameoverOverlay, 'go-titans'),
    goRestart: q(gameoverOverlay, 'go-restart'),
  };

  // Wire callbacks safely
  const safeCall = (fn) => {
    if (typeof fn === 'function') fn();
  };

  let rulesOpen = false;
  function setRulesOpen(next) {
    const want = Boolean(next);
    if (want === rulesOpen) return rulesOpen;
    rulesOpen = want;
    rulesOverlay.style.display = rulesOpen ? 'flex' : 'none';
    if (typeof callbacks.onRulesToggle === 'function') {
      callbacks.onRulesToggle(rulesOpen);
    }
    return rulesOpen;
  }

  function toggleRules() {
    return setRulesOpen(!rulesOpen);
  }

  function isRulesOpen() {
    return rulesOpen;
  }

  els.startBtn.addEventListener('click', () => safeCall(callbacks.onStart));
  els.titleAudio.addEventListener('click', () => safeCall(callbacks.onAudioToggle));
  els.titleRules.addEventListener('click', () => setRulesOpen(true));
  els.hudAudio.addEventListener('click', () => safeCall(callbacks.onAudioToggle));
  els.hudRules.addEventListener('click', () => setRulesOpen(true));
  els.hudPause.addEventListener('click', () => safeCall(callbacks.onPauseToggle));
  els.btnClimax.addEventListener('click', () => safeCall(callbacks.onClimax));
  els.pwrHover.addEventListener('click', () => safeCall(callbacks.onHover));
  els.pauseResume.addEventListener('click', () => safeCall(callbacks.onPauseToggle));
  els.pauseRules.addEventListener('click', () => setRulesOpen(true));
  els.pauseAudio.addEventListener('click', () => safeCall(callbacks.onAudioToggle));
  els.pauseRestart.addEventListener('click', () => safeCall(callbacks.onRestart));
  els.goRestart.addEventListener('click', () => safeCall(callbacks.onRestart));
  els.rulesClose.addEventListener('click', () => setRulesOpen(false));
  rulesOverlay.addEventListener('click', (e) => {
    if (e.target === rulesOverlay) setRulesOpen(false);
  });

  // Notice flash state
  let noticeTimer = 0;
  let lastSimTime = 0;
  let lastMode = '';

  function showNotice(text, colorHex) {
    const cssCol = toCssColor(colorHex, '#00f5ff');
    els.notice.textContent = String(text || '').replace(/[\u2014\u2013]/g, '-');
    els.notice.style.color = cssCol;
    els.notice.style.borderColor = cssCol;
    els.notice.classList.add('is-visible');
    noticeTimer = 1.15;
  }

  function update(gameState, audioEnabled) {
    const gs = gameState || {};
    const mode = gs.mode || GAME_MODE.TITLE;
    const simTime = typeof gs.runTime === 'number' ? gs.runTime : typeof gs.simTime === 'number' ? gs.simTime : 0;
    const dt = typeof gs.dt === 'number' ? gs.dt : Math.max(0, Math.min(0.1, simTime - lastSimTime));
    lastSimTime = simTime;

    if (noticeTimer > 0 && dt > 0) {
      noticeTimer = Math.max(0, noticeTimer - dt);
      if (noticeTimer <= 0) {
        els.notice.classList.remove('is-visible');
      }
    }

    if (mode !== lastMode) {
      lastMode = mode;
      titleOverlay.style.display = mode === GAME_MODE.TITLE ? 'flex' : 'none';
      playHud.style.display = mode === GAME_MODE.PLAYING ? 'block' : 'none';
      pauseOverlay.style.display = mode === GAME_MODE.PAUSED ? 'flex' : 'none';
      gameoverOverlay.style.display = mode === GAME_MODE.GAMEOVER ? 'flex' : 'none';
    }

    const audioLabel = audioEnabled ? 'ON' : 'OFF';
    els.titleAudio.textContent = `[ AUDIO: ${audioLabel} ]`;
    els.hudAudio.textContent = `[AUDIO: ${audioLabel}]`;
    els.pauseAudio.textContent = `[ AUDIO: ${audioLabel} ]`;

    if (mode === GAME_MODE.TITLE) {
      const best = Math.floor(gs.highScore || 0);
      if (best > 0) {
        els.titleBest.style.display = 'block';
        els.titleBest.textContent = `BEST RUN · ${best.toLocaleString()}`;
      } else {
        els.titleBest.style.display = 'none';
      }
      return;
    }

    if (mode === GAME_MODE.PLAYING) {
      const score = Math.floor(gs.score || 0);
      const mult = Math.max(1, Math.floor(gs.multiplier || 1));
      const dist = Math.floor(gs.distance || 0);
      const combo = Math.max(0, Math.floor(gs.combo || 0));
      const shards = Math.max(0, Math.floor(gs.shards || 0));
      const sectorName = String(gs.sectorName || `SECTOR 0${gs.sector || 1}`).replace(/[\u2014\u2013]/g, '·');

      els.score.textContent = String(score).padStart(6, '0');
      els.mult.textContent = `x${mult}`;
      els.dist.textContent = `${String(dist).padStart(4, '0')}m`;
      els.combo.textContent = `COMBO ${combo}`;
      els.sector.textContent = sectorName;
      els.shards.textContent = `SHARDS ${shards}`;

      // Power-ups, Wall-Run & Glass Cannon Aging Stance
      if (els.pwrWall) {
        if (gs.isWallRunning) {
          els.pwrWall.style.display = 'block';
          els.pwrWall.textContent = gs.wallRunSide < 0 ? 'WALL-RUN LEFT · +18%' : 'WALL-RUN RIGHT · +18%';
        } else {
          els.pwrWall.style.display = 'none';
        }
      }

      const agingPct = Math.round(Math.max(0, Math.min(1, gs.agingIntegrity || 0)) * 100);
      if (gs.isGlassCannon || agingPct >= 30) {
        els.pwrGlass.style.display = 'block';
        els.pwrGlass.textContent = `GLASS CANNON x2 · AGE ${agingPct}%`;
      } else if (agingPct > 0) {
        els.pwrGlass.style.display = 'block';
        els.pwrGlass.textContent = `AGING ${agingPct}%`;
      } else {
        els.pwrGlass.style.display = 'none';
      }

      const hoverT = gs.hoverTimer || 0;
      const hoverCharges = gs.hoverCharges || 0;
      if (gs.hoverActive || hoverT > 0) {
        els.pwrHover.style.display = 'block';
        els.pwrHover.textContent = `HOVER ${hoverT.toFixed(1)}s`;
      } else if (hoverCharges > 0) {
        els.pwrHover.style.display = 'block';
        els.pwrHover.textContent = `[F] HOVER x${hoverCharges}`;
      } else {
        els.pwrHover.style.display = 'none';
      }

      const magnetT = gs.magnetTimer || 0;
      if (magnetT > 0) {
        els.pwrMagnet.style.display = 'block';
        els.pwrMagnet.textContent = `MAGNET ${magnetT.toFixed(1)}s`;
      } else {
        els.pwrMagnet.style.display = 'none';
      }

      const multT = gs.multiplierTimer || 0;
      if (multT > 0) {
        els.pwrMult.style.display = 'block';
        els.pwrMult.textContent = `2X MULTI ${multT.toFixed(1)}s`;
      } else {
        els.pwrMult.style.display = 'none';
      }

      // Stumble / Titan Duel warning badge
      if (gs.titanMode === 'boss') {
        els.warnBadge.style.display = 'block';
        if (gs.titanStaggered) {
          els.warnBadge.textContent = 'TITAN STAGGERED · HIT CENTER RAMP';
        } else {
          const hits = gs.titanCoreHits || 0;
          const target = gs.titanParryTarget || 3;
          els.warnBadge.textContent = `TITAN DUEL · PARRY CORES ${hits}/${target}`;
        }
      } else if (gs.titanMode === 'chase' || (gs.stumbleTimer || 0) > 0) {
        els.warnBadge.style.display = 'block';
        els.warnBadge.textContent = 'STUMBLE · TITAN PURSUIT';
      } else {
        els.warnBadge.style.display = 'none';
      }

      // Action readiness strip (single-line compact Katana Slash / Phase-Blink status)
      if (els.actionStrip) {
        const slashLabel = (gs.slashCooldown || 0) > 0.02 ? '[J] SLASH..' : '[J] SLASH';
        const phaseLabel = gs.phaseActive
          ? '[Q] PHASING!'
          : (gs.phaseCooldown || 0) > 0.02
            ? '[Q] PHASE..'
            : '[Q] PHASE';
        els.actionStrip.textContent = `${slashLabel} · ${phaseLabel}`;
      }

      // Revenge Climax Gauge
      const climaxVal = Math.max(0, Math.min(CLIMAX_MAX, gs.climaxGauge || 0));
      const climaxPct = Math.round((climaxVal / CLIMAX_MAX) * 100);
      const isClimaxActive = gs.climaxPhase && gs.climaxPhase !== 'none';
      const isReady = !isClimaxActive && (Boolean(gs.climaxReady) || climaxVal >= CLIMAX_MAX);

      els.climaxPct.textContent = isClimaxActive ? 'ACTIVE' : `${climaxPct}%`;
      els.climaxFill.style.width = `${isClimaxActive ? 100 : climaxPct}%`;
      els.climaxShell.classList.toggle('is-ready', isReady || isClimaxActive);
      els.btnClimax.classList.toggle('is-ready', isReady);
      return;
    }

    if (mode === GAME_MODE.GAMEOVER) {
      els.goScore.textContent = Math.floor(gs.score || 0).toLocaleString();
      els.goBest.textContent = Math.floor(gs.highScore || 0).toLocaleString();
      els.goDist.textContent = `${Math.floor(gs.distance || 0).toLocaleString()}m`;
      els.goShards.textContent = Math.floor(gs.shards || 0).toLocaleString();
      els.goCombo.textContent = Math.floor(gs.maxCombo || gs.combo || 0).toLocaleString();
      if (els.goCuts) {
        els.goCuts.textContent = `${Math.floor(gs.justCuts || 0)} / ${Math.floor(gs.parries || 0)}`;
      }
      els.goNearMiss.textContent = Math.floor(gs.nearMisses || 0).toLocaleString();
      els.goTitans.textContent = Math.floor(gs.titansShattered || 0).toLocaleString();
    }
  }

  return {
    update,
    showNotice,
    setRulesOpen,
    toggleRules,
    isRulesOpen,
  };
}
