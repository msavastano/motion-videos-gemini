import { BASE_SPEED, EVENTS, GAME_MODE, MAX_SPEED } from './constants.js';

// ============================================================================
// ZERO-ASSET PROCEDURAL WEB AUDIO SYNTHWAVE & SFX ENGINE
// D-minor cyberpunk synthwave (136..156 BPM) + crisp gameplay SFX
// Strictly silent & uninitialized until unlock() or setEnabled(true) on user gesture
// ============================================================================

const MIN_BPM = 136;
const MAX_BPM = 156;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// D-minor cyberpunk bass & arpeggio patterns (MIDI notes)
const RUN_BASS = [38, 38, 38, 41, 38, 43, 45, 43, 38, 38, 41, 43, 45, 43, 41, 40]; // D2..A2
const RUN_ARP = [62, 65, 69, 72, 74, 69, 65, 64, 62, 65, 69, 74, 77, 74, 69, 65];  // D4..F5

const DREAD_BASS = [38, 0, 38, 0, 34, 0, 34, 0, 33, 0, 33, 0, 36, 0, 37, 0];        // D2, Bb1, A1, C2, C#2
const DREAD_ARP = [62, 0, 63, 69, 0, 65, 0, 63, 62, 0, 69, 70, 0, 69, 63, 0];      // D4, Eb4 tension

const SHARD_PENTATONIC = [74, 77, 79, 81, 84, 86, 89, 91, 93]; // D5 minor pentatonic ascending
const EMBER_CHIMES = [74, 76, 78, 81, 83, 86, 88, 90]; // D5 major pentatonic rising chimes

function normalizeEventName(name) {
  if (!name) return '';
  switch (name) {
    case EVENTS.LANE_CHANGE:
    case 'LANE_CHANGE':
      return 'LANE_CHANGE';
    case EVENTS.JUMP:
    case 'JUMP':
      return 'JUMP';
    case EVENTS.FAST_FALL:
    case 'FAST_FALL':
      return 'FAST_FALL';
    case EVENTS.SLIDE:
    case 'SLIDE':
      return 'SLIDE';
    case EVENTS.LAND:
    case 'LAND':
      return 'LAND';
    case EVENTS.SHARD_COLLECT:
    case 'SHARD_COLLECT':
      return 'SHARD_COLLECT';
    case EVENTS.POWERUP_COLLECT:
    case 'POWERUP_COLLECT':
      return 'POWERUP_COLLECT';
    case EVENTS.NEAR_MISS:
    case 'NEAR_MISS':
      return 'NEAR_MISS';
    case EVENTS.STUMBLE:
    case 'STUMBLE':
      return 'STUMBLE';
    case EVENTS.SHIELD_BREAK:
    case 'SHIELD_BREAK':
      return 'SHIELD_BREAK';
    case EVENTS.CLIMAX:
    case 'CLIMAX':
      return 'CLIMAX';
    case EVENTS.CLIMAX_IMPACT:
    case 'CLIMAX_IMPACT':
      return 'CLIMAX_IMPACT';
    case EVENTS.TITAN_SURGE:
    case 'TITAN_SURGE':
      return 'TITAN_SURGE';
    case EVENTS.TITAN_SHOCKWAVE:
    case 'TITAN_SHOCKWAVE':
      return 'TITAN_SHOCKWAVE';
    case EVENTS.TITAN_SHATTER:
    case 'TITAN_SHATTER':
      return 'TITAN_SHATTER';
    case EVENTS.KATANA_SLASH:
    case 'KATANA_SLASH':
      return 'KATANA_SLASH';
    case EVENTS.SHATTER_CUT:
    case 'SHATTER_CUT':
      return 'SHATTER_CUT';
    case EVENTS.PHASE_BLINK:
    case 'PHASE_BLINK':
      return 'PHASE_BLINK';
    case EVENTS.TITAN_CORE_PARRY:
    case 'TITAN_CORE_PARRY':
      return 'TITAN_CORE_PARRY';
    case EVENTS.TITAN_CORE_HIT_BOSS:
    case 'TITAN_CORE_HIT_BOSS':
      return 'TITAN_CORE_HIT_BOSS';
    case EVENTS.TITAN_STAGGER:
    case 'TITAN_STAGGER':
      return 'TITAN_STAGGER';
    case EVENTS.TITAN_FINISHER:
    case 'TITAN_FINISHER':
      return 'TITAN_FINISHER';
    case EVENTS.WALL_RUN_START:
    case 'WALL_RUN_START':
      return 'WALL_RUN_START';
    case EVENTS.WALL_RUN_KICK:
    case 'WALL_RUN_KICK':
      return 'WALL_RUN_KICK';
    case EVENTS.GAMEOVER:
    case 'GAMEOVER':
      return 'GAMEOVER';
    default:
      return String(name);
  }
}

export function createGameAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuffer = null;

  // Continuous synth bed nodes
  let dreadOsc1 = null;
  let dreadOsc2 = null;
  let dreadFilter = null;
  let dreadGain = null;

  let riserOsc = null;
  let riserNoise = null;
  let riserNoiseFilter = null;
  let riserGain = null;

  let padOscs = [];
  let padFilter = null;
  let padGain = null;

  let enabled = false;
  let initialized = false;
  let stepAccum = 0;
  let stepCount = 0;
  let prevSimTime = -1;

  function buildNoiseBuffer(audioCtx) {
    const length = Math.floor(audioCtx.sampleRate * 2.0);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    const rng = mulberry32(4201337);
    for (let i = 0; i < length; i++) {
      data[i] = rng() * 2.0 - 1.0;
    }
    return buffer;
  }

  function ensureInitialized() {
    if (initialized) return true;
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
      noiseBuffer = buildNoiseBuffer(ctx);

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.0;
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // 1. Stumble / Titan Dread Sub Drone
      dreadFilter = ctx.createBiquadFilter();
      dreadFilter.type = 'lowpass';
      dreadFilter.frequency.value = 135;
      dreadFilter.Q.value = 2.8;

      dreadGain = ctx.createGain();
      dreadGain.gain.value = 0.0;

      dreadOsc1 = ctx.createOscillator();
      dreadOsc1.type = 'sawtooth';
      dreadOsc1.frequency.value = midiToFreq(26); // D1

      dreadOsc2 = ctx.createOscillator();
      dreadOsc2.type = 'triangle';
      dreadOsc2.frequency.value = midiToFreq(38) * 1.006; // slightly detuned D2

      dreadOsc1.connect(dreadFilter);
      dreadOsc2.connect(dreadFilter);
      dreadFilter.connect(dreadGain);
      dreadGain.connect(masterGain);

      dreadOsc1.start();
      dreadOsc2.start();

      // 2. Revenge Climax Plasma Riser
      riserGain = ctx.createGain();
      riserGain.gain.value = 0.0;

      riserOsc = ctx.createOscillator();
      riserOsc.type = 'sawtooth';
      riserOsc.frequency.value = 110;

      const riserOscFilter = ctx.createBiquadFilter();
      riserOscFilter.type = 'bandpass';
      riserOscFilter.frequency.value = 520;
      riserOscFilter.Q.value = 3.2;

      riserNoise = ctx.createBufferSource();
      riserNoise.buffer = noiseBuffer;
      riserNoise.loop = true;

      riserNoiseFilter = ctx.createBiquadFilter();
      riserNoiseFilter.type = 'bandpass';
      riserNoiseFilter.frequency.value = 600;
      riserNoiseFilter.Q.value = 4.5;

      const riserOscGain = ctx.createGain();
      riserOscGain.gain.value = 0.42;
      const riserNoiseGain = ctx.createGain();
      riserNoiseGain.gain.value = 0.55;

      riserOsc.connect(riserOscFilter);
      riserOscFilter.connect(riserOscGain);
      riserOscGain.connect(riserGain);

      riserNoise.connect(riserNoiseFilter);
      riserNoiseFilter.connect(riserNoiseGain);
      riserNoiseGain.connect(riserGain);

      riserGain.connect(masterGain);
      riserOsc.start();
      riserNoise.start();

      // 3. Peaceful Ember Dadd9 Pad (for Game Over)
      padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 900;
      padFilter.Q.value = 0.8;

      padGain = ctx.createGain();
      padGain.gain.value = 0.0;

      const padNotes = [50, 57, 64, 66];
      padOscs = padNotes.map((midi, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx < 2 ? 'triangle' : 'sine';
        osc.frequency.value = midiToFreq(midi) * (1 + (idx - 1.5) * 0.0025);
        const g = ctx.createGain();
        g.gain.value = idx < 2 ? 0.22 : 0.16;
        osc.connect(g);
        g.connect(padFilter);
        osc.start();
        return osc;
      });
      padFilter.connect(padGain);
      padGain.connect(masterGain);

      initialized = true;
      return true;
    } catch {
      initialized = false;
      return false;
    }
  }

  function silenceBeds() {
    if (!initialized || !ctx) return;
    const now = ctx.currentTime;
    dreadGain.gain.setTargetAtTime(0.0, now, 0.04);
    riserGain.gain.setTargetAtTime(0.0, now, 0.04);
    padGain.gain.setTargetAtTime(0.0, now, 0.06);
  }

  function setEnabled(nextEnabled) {
    const want = Boolean(nextEnabled);
    if (want) {
      if (!ensureInitialized()) {
        enabled = false;
        return false;
      }
      enabled = true;
      try {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        masterGain.gain.setTargetAtTime(0.64, ctx.currentTime, 0.04);
      } catch {
        // Ignore browser autoplay restrictions
      }
    } else {
      enabled = false;
      if (initialized && ctx) {
        try {
          masterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.04);
          silenceBeds();
        } catch {
          // Ignore
        }
      }
    }
    return enabled;
  }

  function unlock() {
    return setEnabled(true);
  }

  function isEnabled() {
    return enabled;
  }

  // ---- SEQUENCER SYNTH VOICES ----
  function playKick(now, punch = 1.0) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * (0.9 + 0.15 * punch), now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    g.gain.setValueAtTime(0.36 * punch, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  function playSnare(now, gainAmp = 0.15) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850, now);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmp, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);

    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(now, (now * 0.37) % 1.2, 0.17);
  }

  function playHat(now, gainAmp = 0.055) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7200, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmp, now);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.045);

    src.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    src.start(now, (now * 0.61) % 1.4, 0.055);
  }

  function playBassNote(now, midi, dur, cutoffStart, gainAmp) {
    if (!midi) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffStart, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + dur);
    filter.Q.value = 3.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function playArpNote(now, midi, dur, gainAmp, type = 'triangle') {
    if (!midi) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(midiToFreq(midi), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(midiToFreq(midi) * 2.0, now);
    filter.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainAmp, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  // ---- GAMEPLAY SFX VOICES ----
  function sfxLaneChange(now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.055);
    bp.frequency.exponentialRampToValueAtTime(900, now + 0.11);
    bp.Q.value = 3.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now, (now * 0.29) % 1.3, 0.13);
  }

  function sfxJump(now) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.13);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.17, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  function sfxFastFall(now) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1900, now);
    lp.frequency.exponentialRampToValueAtTime(240, now + 0.14);

    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

    osc.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  function sfxSlide(now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    bp.Q.value = 6.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);

    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now, (now * 0.53) % 1.2, 0.28);
  }

  function sfxShardCollect(now, combo = 0) {
    const idx = Math.max(0, combo) % SHARD_PENTATONIC.length;
    const freq = midiToFreq(SHARD_PENTATONIC[idx]);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.02, now + 0.09);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.16);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  function sfxPowerupCollect(now) {
    const chord = [62, 69, 74, 78, 86]; // D4, A4, D5, F#5, D6 heroic arpeggio
    for (let i = 0; i < chord.length; i++) {
      const t0 = now + i * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(chord[i]), t0);

      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.13, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.24);

      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    }
  }

  function sfxNearMiss(now) {
    // Razor-sharp anime metallic graze ping + air slice
    const freqs = [2093, 3136];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.12, now + 0.14);

      g.gain.setValueAtTime(i === 0 ? 0.13 : 0.07, now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.18);

      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.11, now);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(masterGain);
    src.start(now, (now * 0.71) % 1.2, 0.1);
  }

  function sfxStumble(now) {
    // Harsh Act II bit-glitch burst + dissonant crunch
    for (let i = 0; i < 3; i++) {
      const t0 = now + i * 0.042;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400 + i * 950, t0);
      bp.Q.value = 9.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24 * (1 - i * 0.2), t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.06);

      src.connect(bp);
      bp.connect(g);
      g.connect(masterGain);
      src.start(t0, (i * 0.23) % 1.2, 0.07);
    }

    const saw = ctx.createOscillator();
    const sg = ctx.createGain();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(155, now);
    saw.frequency.linearRampToValueAtTime(82, now + 0.18);
    sg.gain.setValueAtTime(0.22, now);
    sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
    saw.connect(sg);
    sg.connect(masterGain);
    saw.start(now);
    saw.stop(now + 0.22);
  }

  function sfxShieldBreak(now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1800, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(masterGain);
    src.start(now, 0.15, 0.38);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.3);
    og.gain.setValueAtTime(0.2, now);
    og.gain.exponentialRampToValueAtTime(0.0008, now + 0.32);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  function sfxClimaxStart(now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(3800, now + 0.48);
    bp.Q.value = 2.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.42);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);
    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now, 0.2, 0.56);
  }

  function sfxClimaxImpact(now) {
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.72);
    sg.gain.setValueAtTime(0.55, now);
    sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.85);
    sub.connect(sg);
    sg.connect(masterGain);
    sub.start(now);
    sub.stop(now + 0.88);

    const crack = ctx.createOscillator();
    const cg = ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(420, now);
    crack.frequency.exponentialRampToValueAtTime(62, now + 0.22);
    cg.gain.setValueAtTime(0.28, now);
    cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
    crack.connect(cg);
    cg.connect(masterGain);
    crack.start(now);
    crack.stop(now + 0.26);

    [1760, 2637].forEach((freq, idx) => {
      const ring = ctx.createOscillator();
      const rg = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(freq, now);
      rg.gain.setValueAtTime(idx === 0 ? 0.11 : 0.07, now);
      rg.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);
      ring.connect(rg);
      rg.connect(masterGain);
      ring.start(now);
      ring.stop(now + 0.58);
    });
  }

  function sfxTitanShatter(now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, now);
    hp.frequency.exponentialRampToValueAtTime(340, now + 0.95);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 1.05);

    src.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    src.start(now, 0.1, 1.1);

    const shardFreqs = [2349, 2960, 3520, 4186, 2637, 3136, 3951, 4698];
    for (let i = 0; i < shardFreqs.length; i++) {
      const t0 = now + i * 0.068;
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(shardFreqs[i], t0);
      osc.frequency.exponentialRampToValueAtTime(shardFreqs[i] * 0.94, t0 + 0.34);
      og.gain.setValueAtTime(0.068 * (1 - i * 0.07), t0);
      og.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.38);
      osc.connect(og);
      og.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    }
  }

  function sfxGameOver(now) {
    // Descending power-down sweep
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.72);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.frequency.exponentialRampToValueAtTime(120, now + 0.72);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.75);
    osc.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.78);

    // Peaceful rising ember chime tail
    [74, 81, 86].forEach((midi, idx) => {
      const t0 = now + 0.38 + idx * 0.16;
      const chime = ctx.createOscillator();
      const cg = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(midiToFreq(midi), t0);
      cg.gain.setValueAtTime(0.001, t0);
      cg.gain.linearRampToValueAtTime(0.065, t0 + 0.03);
      cg.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.85);
      chime.connect(cg);
      cg.connect(masterGain);
      chime.start(t0);
      chime.stop(t0 + 0.88);
    });
  }

  function sfxKatanaSlash(now, glassCannon = false) {
    // Razor-sharp anime katana blade swipe
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(glassCannon ? 4400 : 3200, now);
    bp.frequency.exponentialRampToValueAtTime(950, now + 0.14);
    bp.Q.value = 3.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(masterGain);
    src.start(now, (now * 0.53) % 1.1, 0.16);

    const blade = ctx.createOscillator();
    const bg = ctx.createGain();
    blade.type = 'triangle';
    blade.frequency.setValueAtTime(glassCannon ? 1760 : 1320, now);
    blade.frequency.exponentialRampToValueAtTime(320, now + 0.12);
    bg.gain.setValueAtTime(0.11, now);
    bg.gain.exponentialRampToValueAtTime(0.0006, now + 0.14);
    blade.connect(bg);
    bg.connect(masterGain);
    blade.start(now);
    blade.stop(now + 0.16);
  }

  function sfxShatterCut(now, justFrame = false) {
    // Crisp crystalline split + metallic ring on Just-Frame Cut
    sfxNearMiss(now);
    const ring = ctx.createOscillator();
    const rg = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(justFrame ? 2960 : 2217, now);
    ring.frequency.exponentialRampToValueAtTime(justFrame ? 3520 : 2489, now + 0.18);
    rg.gain.setValueAtTime(justFrame ? 0.16 : 0.10, now);
    rg.gain.exponentialRampToValueAtTime(0.0005, now + 0.24);
    ring.connect(rg);
    rg.connect(masterGain);
    ring.start(now);
    ring.stop(now + 0.26);
    if (justFrame) playKick(now, 0.72);
  }

  function sfxPhaseBlink(now) {
    // Electric holographic wireframe desync warp
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.24);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  function sfxCoreParry(now) {
    // Heroic high-voltage metallic sword deflection ping!
    playKick(now, 0.95);
    [1318, 2637, 3951].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.22);
      g.gain.setValueAtTime(0.12 / (idx + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.30);
    });
  }

  function onEvent(eventName, payload) {
    if (!enabled || !initialized || !ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const ev = normalizeEventName(eventName);

    switch (ev) {
      case 'LANE_CHANGE':
        sfxLaneChange(now);
        break;
      case 'JUMP':
        sfxJump(now);
        break;
      case 'FAST_FALL':
        sfxFastFall(now);
        break;
      case 'SLIDE':
        sfxSlide(now);
        break;
      case 'LAND':
        playKick(now, 0.42);
        break;
      case 'SHARD_COLLECT':
        sfxShardCollect(now, payload && typeof payload.combo === 'number' ? payload.combo : 0);
        break;
      case 'POWERUP_COLLECT':
        sfxPowerupCollect(now);
        break;
      case 'NEAR_MISS':
        sfxNearMiss(now);
        break;
      case 'STUMBLE':
        sfxStumble(now);
        break;
      case 'SHIELD_BREAK':
        sfxShieldBreak(now);
        break;
      case 'CLIMAX':
        sfxClimaxStart(now);
        break;
      case 'CLIMAX_IMPACT':
        sfxClimaxImpact(now);
        break;
      case 'TITAN_SURGE':
        playBassNote(now, 26, 0.45, 320, 0.24);
        break;
      case 'TITAN_SHOCKWAVE':
        playKick(now, 1.1);
        break;
      case 'TITAN_SHATTER':
        sfxTitanShatter(now);
        break;
      case 'KATANA_SLASH':
        sfxKatanaSlash(now, Boolean(payload && payload.glassCannon));
        break;
      case 'SHATTER_CUT':
        sfxShatterCut(now, Boolean(payload && payload.justFrame));
        break;
      case 'PHASE_BLINK':
        sfxPhaseBlink(now);
        break;
      case 'TITAN_CORE_PARRY':
        sfxCoreParry(now);
        break;
      case 'TITAN_CORE_HIT_BOSS':
        sfxClimaxImpact(now);
        break;
      case 'TITAN_STAGGER':
        sfxShieldBreak(now);
        playBassNote(now, 26, 0.55, 280, 0.28);
        break;
      case 'TITAN_FINISHER':
        sfxClimaxImpact(now);
        sfxTitanShatter(now + 0.08);
        break;
      case 'WALL_RUN_START':
        sfxJump(now);
        sfxLaneChange(now + 0.02);
        break;
      case 'WALL_RUN_KICK':
        sfxJump(now);
        sfxNearMiss(now);
        break;
      case 'GAMEOVER':
        sfxGameOver(now);
        break;
      default:
        break;
    }
  }

  function triggerStepMusic(now, stepIdx, stepDur, gameState) {
    const s16 = ((stepIdx % 16) + 16) % 16;
    const isDread =
      gameState.titanMode === 'chase' ||
      gameState.titanMode === 'boss' ||
      (gameState.agingAmount || 0) > 0.2;
    const isImplosion = gameState.climaxPhase === 'implosion' || (gameState.implosionAmount || 0) > 0.05;
    const isClimaxActive = gameState.climaxPhase === 'active';

    if (isImplosion) {
      if (s16 % 2 === 0) playKick(now, 0.9);
      if (s16 % 2 === 1) playSnare(now, 0.1);
      playBassNote(now, 38, stepDur * 0.85, 800 + (gameState.implosionAmount || 0) * 1400, 0.16);
      return;
    }

    if (isDread) {
      if (s16 === 0 || s16 === 6 || s16 === 10) playKick(now, 0.92);
      if (s16 === 4 || s16 === 12) playSnare(now, 0.13);
      if (s16 % 2 === 1) playHat(now, 0.042);
      const tightCutoff = 680 - (gameState.agingAmount || 0) * 260;
      playBassNote(now, DREAD_BASS[s16], stepDur * 1.5, Math.max(260, tightCutoff), 0.15);
      playArpNote(now, DREAD_ARP[s16], stepDur * 1.6, 0.052, 'sine');
      return;
    }

    // High-octane cyberpunk runner groove
    if (s16 % 4 === 0) playKick(now, isClimaxActive ? 1.1 : 0.95);
    if (s16 === 4 || s16 === 12) playSnare(now, isClimaxActive ? 0.18 : 0.14);
    if (s16 % 2 === 1) playHat(now, 0.052);
    const cutoff = isClimaxActive ? 1950 : 1380;
    playBassNote(now, RUN_BASS[s16], stepDur * 0.92, cutoff, 0.15);
    playArpNote(now, RUN_ARP[s16], stepDur * 1.35, isClimaxActive ? 0.08 : 0.06, 'triangle');
  }

  function update(gameState) {
    if (!enabled || !initialized || !ctx || !gameState) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const mode = gameState.mode;
    const simTime =
      typeof gameState.runTime === 'number'
        ? gameState.runTime
        : typeof gameState.simTime === 'number'
          ? gameState.simTime
          : 0;

    let dt = 0;
    if (typeof gameState.dt === 'number') {
      dt = gameState.dt;
    } else if (prevSimTime >= 0 && simTime >= prevSimTime) {
      dt = Math.min(0.1, simTime - prevSimTime);
    }
    prevSimTime = simTime;

    if (mode !== GAME_MODE.PLAYING) {
      dreadGain.gain.setTargetAtTime(0.0, now, 0.05);
      riserGain.gain.setTargetAtTime(0.0, now, 0.05);
      const ember = mode === GAME_MODE.GAMEOVER ? clamp(gameState.emberAmount || 0, 0, 1) : 0;
      padGain.gain.setTargetAtTime(ember > 0.05 ? 0.18 * ember : 0.0, now, 0.12);
      padFilter.frequency.setTargetAtTime(700 + ember * 1000, now, 0.1);
      return;
    }

    padGain.gain.setTargetAtTime(0.0, now, 0.06);

    // Dread sub-drone during Stumble / Titan Chase / Titan Boss
    const isChaseOrBoss = gameState.titanMode === 'chase' || gameState.titanMode === 'boss';
    const aging = clamp(gameState.agingAmount || 0, 0, 1);
    const dreadTarget = isChaseOrBoss ? (gameState.titanMode === 'boss' ? 0.2 : 0.15 + aging * 0.08) : 0.0;
    dreadGain.gain.setTargetAtTime(dreadTarget, now, 0.08);
    dreadFilter.frequency.setTargetAtTime(
      110 + Math.sin(simTime * 1.6) * 32 + aging * 90 + (gameState.implosionAmount || 0) * 140,
      now,
      0.06
    );

    // Plasma riser during Revenge Climax implosion
    const implosion = clamp(gameState.implosionAmount || 0, 0, 1);
    const riserActive = gameState.climaxPhase === 'implosion' || implosion > 0.02;
    riserGain.gain.setTargetAtTime(riserActive ? Math.pow(implosion, 1.2) * 0.24 : 0.0, now, 0.04);
    if (riserActive) {
      riserOsc.frequency.setTargetAtTime(95 + Math.pow(implosion, 2.0) * 680, now, 0.03);
      riserNoiseFilter.frequency.setTargetAtTime(380 + Math.pow(implosion, 1.8) * 3600, now, 0.03);
    }

    // Scale sequencer tempo subtly from 136 BPM up to 156 BPM with gameState.speed
    const speed = typeof gameState.speed === 'number' ? gameState.speed : BASE_SPEED;
    const speedT = clamp((speed - BASE_SPEED) / Math.max(1, MAX_SPEED - BASE_SPEED), 0, 1);
    const bpm = MIN_BPM + (MAX_BPM - MIN_BPM) * speedT;
    const stepDur = 60 / bpm / 4;

    if (dt > 0 && dt < 0.2) {
      stepAccum += dt / stepDur;
      const nextStep = Math.floor(stepAccum);
      if (nextStep > stepCount) {
        stepCount = nextStep;
        triggerStepMusic(now, stepCount, stepDur, gameState);
      }
    }
  }

  function dispose() {
    enabled = false;
    if (ctx) {
      try {
        ctx.close();
      } catch {
        // Ignore
      }
    }
    ctx = null;
    initialized = false;
  }

  return {
    setEnabled,
    isEnabled,
    unlock,
    onEvent,
    update,
    dispose,
  };
}
