// ============================================================================
// STANDALONE ZERO-ASSET WEB AUDIO SYNTH & SFX ENGINE
// Procedural cyberpunk synthwave bass/arpeggio + act-synced cinema SFX
// Strictly silent & uninitialized until user enables AUDIO: ON (or never in ?render=1)
// ============================================================================

const JUMP_CUT_TIMES = [2.10, 4.20, 10.80, 13.42, 14.32];
const BPM = 136;
const STEP_DUR = 60 / BPM / 4; // 16th-note step (~0.11029s)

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
const ACT1_BASS = [38, 38, 38, 41, 38, 43, 45, 43, 38, 38, 41, 43, 45, 43, 41, 40]; // D2..A2
const ACT1_ARP = [62, 65, 69, 72, 74, 69, 65, 64, 62, 65, 69, 74, 77, 74, 69, 65];  // D4..F5

const ACT2_BASS = [38, 0, 38, 0, 34, 0, 34, 0, 33, 0, 33, 0, 36, 0, 37, 0];          // D2, Bb1, A1, C2, C#2
const ACT2_ARP = [62, 0, 63, 69, 0, 65, 0, 63, 62, 0, 69, 70, 0, 69, 63, 0];        // D4, Eb4 tension

const EMBER_CHIMES = [74, 76, 78, 81, 83, 86, 88, 90]; // D5 major pentatonic rising chimes

export function createWebAudioEngine(options = {}) {
  const renderMode = Boolean(options.renderMode);

  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuffer = null;

  // Continuous bed nodes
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

  // Timeline event tracking
  let prevT = -1;
  let lastStepIndex = -1;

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
    if (initialized || renderMode) return initialized;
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

      // 1. Act II / IIIa Titan Dread Sub Drone
      dreadFilter = ctx.createBiquadFilter();
      dreadFilter.type = 'lowpass';
      dreadFilter.frequency.value = 135;
      dreadFilter.Q.value = 2.8;

      dreadGain = ctx.createGain();
      dreadGain.gain.value = 0.0;

      dreadOsc1 = ctx.createOscillator();
      dreadOsc1.type = 'sawtooth';
      dreadOsc1.frequency.value = midiToFreq(26); // D1 (36.71 Hz)

      dreadOsc2 = ctx.createOscillator();
      dreadOsc2.type = 'triangle';
      dreadOsc2.frequency.value = midiToFreq(38) * 1.006; // slightly detuned D2

      dreadOsc1.connect(dreadFilter);
      dreadOsc2.connect(dreadFilter);
      dreadFilter.connect(dreadGain);
      dreadGain.connect(masterGain);

      dreadOsc1.start();
      dreadOsc2.start();

      // 2. Act IIIa Reverse-Gravity Plasma Riser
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

      // 3. Act IIId Peaceful Ember Dadd9 Pad
      padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 900;
      padFilter.Q.value = 0.8;

      padGain = ctx.createGain();
      padGain.gain.value = 0.0;

      const padNotes = [50, 57, 64, 66]; // D3, A3, E4, F#4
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

  // ---- ONE-SHOT SYNTH VOICES ----

  function playKick(now, punch = 1.0) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * (0.9 + 0.15 * punch), now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    g.gain.setValueAtTime(0.38 * punch, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  function playSnare(now, gainAmp = 0.16) {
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

  function playHat(now, gainAmp = 0.065) {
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
    filter.frequency.exponentialRampToValueAtTime(170, now + dur);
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

  function playShardShimmer(now, stepIdx, shedAmount) {
    const freq = 2200 + ((stepIdx * 397) % 2400);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.032 * shedAmount, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  function playAgingGlitch(now, agingAmount, stepIdx) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400 + ((stepIdx * 719) % 3400), now);
    bp.Q.value = 11.0;

    const g = ctx.createGain();
    const amp = 0.12 * agingAmount;
    g.gain.setValueAtTime(amp, now);
    g.gain.setValueAtTime(0.002, now + 0.025);
    g.gain.setValueAtTime(amp * 0.75, now + 0.042);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);

    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now, (stepIdx * 0.19) % 1.3, 0.1);
  }

  function playJumpCutWhoosh(now, isClimaxCut = false) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isClimaxCut ? 320 : 240, now);
    bp.frequency.exponentialRampToValueAtTime(isClimaxCut ? 3800 : 2400, now + 0.09);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.24);
    bp.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isClimaxCut ? 0.28 : 0.19, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);

    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now, (now * 0.43) % 1.2, 0.28);

    // Subtle sub punch under every jump cut
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isClimaxCut ? 120 : 92, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    sg.gain.setValueAtTime(isClimaxCut ? 0.24 : 0.14, now);
    sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    sub.connect(sg);
    sg.connect(masterGain);
    sub.start(now);
    sub.stop(now + 0.2);
  }

  function playImpactDrop(now) {
    // Massive Act IIIb hit-stop bass drop + anime metallic impact crack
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

    // Punchy saw transient crack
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

    // Anime crystalline impact ring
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

  function playTitanShatter(now) {
    // Wide crystalline explosion crash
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

    // Cascading high glass-shard chimes
    const shardFreqs = [2349, 2960, 3520, 4186, 2637, 3136, 3951, 4698];
    for (let i = 0; i < shardFreqs.length; i++) {
      const t0 = now + i * 0.075;
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(shardFreqs[i], t0);
      osc.frequency.exponentialRampToValueAtTime(shardFreqs[i] * 0.94, t0 + 0.34);
      og.gain.setValueAtTime(0.065 * (1 - i * 0.07), t0);
      og.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.38);
      osc.connect(og);
      og.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    }
  }

  function playEmberChime(now, stepIdx, emberAmount) {
    const midi = EMBER_CHIMES[stepIdx % EMBER_CHIMES.length];
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToFreq(midi), now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.055 * (0.35 + 0.65 * emberAmount), now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.85);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.88);
  }

  function triggerStepMusic(now, stepIdx, state) {
    const s16 = ((stepIdx % 16) + 16) % 16;
    const t = state.t;

    if (t < 4.0) {
      // ACT I: High-octane cyberpunk sprint pulse
      if (s16 % 4 === 0) playKick(now, 0.95);
      if (s16 === 4 || s16 === 12) playSnare(now, 0.14);
      if (s16 % 2 === 1) playHat(now, 0.055);
      playBassNote(now, ACT1_BASS[s16], STEP_DUR * 0.92, 1350, 0.16);
      playArpNote(now, ACT1_ARP[s16], STEP_DUR * 1.4, 0.065, 'triangle');
      if (s16 % 3 === 0) playShardShimmer(now, stepIdx, state.shedAmount);
    } else if (t < 11.0) {
      // ACT II: Half-time dread orbit + aging glitches
      if (s16 === 0 || s16 === 10) playKick(now, 0.85);
      if (s16 === 8) playSnare(now, 0.12);
      if (s16 % 4 === 2) playHat(now, 0.035);
      playBassNote(now, ACT2_BASS[s16], STEP_DUR * 1.8, 720 - state.agingAmount * 260, 0.15);
      playArpNote(now, ACT2_ARP[s16], STEP_DUR * 1.9, 0.052, 'sine');
      if (state.agingAmount > 0.15 && (s16 === 6 || s16 === 13 || s16 === 15)) {
        playAgingGlitch(now, state.agingAmount, stepIdx);
      }
    } else if (t < 13.52) {
      // ACT IIIa: Accelerating implosion tension build
      const urgency = clamp((t - 11.0) / 2.52, 0, 1);
      if (urgency > 0.65 ? s16 % 2 === 0 : s16 % 4 === 0) {
        playKick(now, 0.75 + urgency * 0.35);
      }
      if (urgency > 0.45 && s16 % 2 === 1) {
        playSnare(now, 0.06 + urgency * 0.12);
      }
      playBassNote(now, 38, STEP_DUR * 0.85, 650 + urgency * 1400, 0.14 + urgency * 0.06);
    } else if (t >= 14.85) {
      // ACT IIId: Peaceful rising ember chimes
      if (s16 % 3 === 0) {
        playEmberChime(now, Math.floor(stepIdx / 3), Math.max(0.25, state.emberAmount));
      }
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
    if (renderMode) {
      enabled = false;
      return false;
    }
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
        masterGain.gain.setTargetAtTime(0.68, ctx.currentTime, 0.05);
      } catch {
        // Ignore autoplay restrictions cleanly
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

  function onSeek(t) {
    prevT = t;
    lastStepIndex = Math.floor(t / STEP_DUR);
  }

  function update(state, isPlaying) {
    if (renderMode || !enabled || !initialized || !ctx) return;

    if (!isPlaying) {
      silenceBeds();
      prevT = state.t;
      lastStepIndex = Math.floor(state.t / STEP_DUR);
      return;
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const t = state.t;

    // Detect clean forward progression (ignore loop wrap or big seek jumps)
    const dt = prevT >= 0 ? t - prevT : 0;
    const forwardSmall = dt > 0 && dt < 0.25;

    // 1. Update continuous act-synced synth beds
    const dreadTarget =
      state.act === 2
        ? 0.14 + state.agingAmount * 0.11
        : state.act === 3 && t < 13.55
          ? 0.22 * (1 - clamp((t - 13.35) / 0.2, 0, 1))
          : 0.0;
    dreadGain.gain.setTargetAtTime(dreadTarget, now, 0.08);
    dreadFilter.frequency.setTargetAtTime(
      115 + Math.sin(t * 1.4) * 35 + state.agingAmount * 95 + state.implosionAmount * 140,
      now,
      0.06
    );

    const riserActive = t >= 10.95 && t <= 13.56;
    const riserProg = riserActive ? clamp((t - 11.0) / 2.52, 0, 1) : 0;
    const riserTarget = riserActive ? Math.pow(riserProg, 1.3) * 0.26 : 0.0;
    riserGain.gain.setTargetAtTime(riserTarget, now, 0.04);
    if (riserActive) {
      riserOsc.frequency.setTargetAtTime(95 + Math.pow(riserProg, 2.0) * 680, now, 0.03);
      riserNoiseFilter.frequency.setTargetAtTime(380 + Math.pow(riserProg, 1.8) * 3600, now, 0.03);
    }

    const padTarget = t >= 14.9 ? clamp((t - 14.9) / 1.4, 0, 1) * 0.24 : 0.0;
    padGain.gain.setTargetAtTime(padTarget, now, 0.12);
    padFilter.frequency.setTargetAtTime(700 + state.emberAmount * 1100, now, 0.1);

    // 2. Step-quantized bass/arp/drums/glitches/chimes
    const currStep = Math.floor(t / STEP_DUR);
    if (forwardSmall && currStep > lastStepIndex) {
      triggerStepMusic(now, currStep, state);
      lastStepIndex = currStep;
    } else if (!forwardSmall) {
      lastStepIndex = currStep;
    }

    // 3. Exact cinema SFX triggers on timeline crossings
    if (forwardSmall) {
      for (let i = 0; i < JUMP_CUT_TIMES.length; i++) {
        const cutT = JUMP_CUT_TIMES[i];
        if (prevT < cutT && t >= cutT) {
          playJumpCutWhoosh(now, cutT >= 13.4);
        }
      }
      if (prevT < 13.54 && t >= 13.54) {
        playImpactDrop(now);
      }
      if (prevT < 13.72 && t >= 13.72) {
        playTitanShatter(now);
      }
    }

    prevT = t;
  }

  function isEnabled() {
    return enabled;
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
    onSeek,
    update,
    dispose,
  };
}
