#!/usr/bin/env python3
"""
Neon Wireframe Manga — Cinema-Grade 18.000s Audio Pipeline
Generates layered stereo SFX, shapes the Lyria 3 music score (with built-in
high-impact cyberpunk synthwave/taiko fallback if needed), and masters the final
48 kHz stereo soundtrack to -14 LUFS via two-pass ffmpeg loudnorm.

Outputs:
  films/neon-wireframe-manga/audio/score_shaped.wav
  films/neon-wireframe-manga/audio/sfx.wav
  films/neon-wireframe-manga/audio/premaster.wav
  films/neon-wireframe-manga/audio/master.wav   (exact 18.000s, 48kHz stereo, -14 LUFS)
"""

import argparse
import json
import math
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
DUR = 18.0
N = int(round(DUR * SR))  # 864,000 samples exact
RNG = np.random.default_rng(20261125)

# Key narrative timestamps (matching films/neon-wireframe-manga/src/app.js & hero.js)
T_PANEL_CUT_1 = 2.10
T_ACT2_CUT = 4.20
T_ACT3_CUT = 11.00
T_WHIP_SNAP = 13.42
T_VACUUM_START = 13.52
T_VACUUM_END = 13.64
T_IMPACT = 13.65
T_HITSTOP_BEATS = [13.65, 13.78, 13.96]  # Synced to Hold #1, Hold #2, Hold #3 in app.js
T_SHATTER_START = 13.85
T_EMBERS_START = 15.20
T_TAIL_FADE = 17.60


# =============================================================================
# CORE DSP UTILITIES (48 kHz float64 stereo)
# =============================================================================

def write_wav(path: Path, stereo: np.ndarray, bits: int = 24):
    path.parent.mkdir(parents=True, exist_ok=True)
    x = np.clip(stereo, -0.999, 0.999)
    if bits == 16:
        pcm = np.round(x * 32767.0).astype("<i2")
        with wave.open(str(path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
    else:
        # 24-bit signed little-endian PCM
        vals = np.round(x * 8388607.0).astype("<i4")
        raw = vals.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
        with wave.open(str(path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(3)
            wf.setframerate(SR)
            wf.writeframes(raw)


def smoothstep(e0, e1, x):
    u = np.clip((x - e0) / max(e1 - e0, 1e-9), 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def fft_lowpass(x: np.ndarray, fc: float, order: float = 4.0) -> np.ndarray:
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = 1.0 / np.sqrt(1.0 + (freqs / max(fc, 1.0)) ** (2.0 * order))
    return np.fft.irfft(np.fft.rfft(x) * H, n=len(x))


def fft_highpass(x: np.ndarray, fc: float, order: float = 4.0) -> np.ndarray:
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = 1.0 / np.sqrt(1.0 + (max(fc, 1.0) / np.maximum(freqs, 1e-3)) ** (2.0 * order))
    H[0] = 0.0
    return np.fft.irfft(np.fft.rfft(x) * H, n=len(x))


def fft_bandpass(x: np.ndarray, f_lo: float, f_hi: float, order: float = 3.0) -> np.ndarray:
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    hp = 1.0 / np.sqrt(1.0 + (max(f_lo, 1.0) / np.maximum(freqs, 1e-3)) ** (2.0 * order))
    lp = 1.0 / np.sqrt(1.0 + (freqs / max(f_hi, 1.0)) ** (2.0 * order))
    H = hp * lp
    H[0] = 0.0
    return np.fft.irfft(np.fft.rfft(x) * H, n=len(x))


def pink_noise(n: int) -> np.ndarray:
    w = RNG.standard_normal(n)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    scale = 1.0 / np.maximum(freqs, 16.0) ** 0.55
    scale[0] = 0.0
    y = np.fft.irfft(np.fft.rfft(w) * scale, n=n)
    return y / (np.std(y) + 1e-9)


def soft_clip(x: np.ndarray, drive: float = 1.0) -> np.ndarray:
    return np.tanh(x * drive) / math.tanh(max(drive, 1e-4))


def pan_mono(sig: np.ndarray, pan: float | np.ndarray) -> np.ndarray:
    """Constant-power stereo panning (-1 = L, 0 = C, +1 = R). Supports scalar or array pan."""
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.stack([sig * np.cos(ang), sig * np.sin(ang)], axis=1)


def add_stereo(buf: np.ndarray, t0: float, sig: np.ndarray, gain: float = 1.0, pan: float = 0.0):
    i0 = int(round(t0 * SR))
    if i0 >= len(buf):
        return
    st = pan_mono(sig, pan) if sig.ndim == 1 else sig
    src_start = max(0, -i0)
    dst_start = max(0, i0)
    count = min(len(st) - src_start, len(buf) - dst_start)
    if count > 0:
        buf[dst_start:dst_start + count] += st[src_start:src_start + count] * gain


def stereo_reverb(sig: np.ndarray, decay: float = 1.6, wet: float = 0.35, damp_hz: float = 4200.0) -> np.ndarray:
    """Lush wide stereo algorithmic plate/hall reverb via decorrelated multi-tap delays."""
    st = np.stack([sig, sig], axis=1) if sig.ndim == 1 else sig
    tail = int(decay * SR * 1.5)
    out_len = len(st) + tail
    L = np.zeros(out_len, dtype=np.float64)
    R = np.zeros(out_len, dtype=np.float64)
    dry = 1.0 - wet * 0.35
    L[:len(st)] = st[:, 0] * dry
    R[:len(st)] = st[:, 1] * dry
    taps = [0.019, 0.031, 0.047, 0.071, 0.103, 0.149, 0.211, 0.293, 0.389, 0.509, 0.659, 0.853, 1.091]
    for k, dt in enumerate(taps):
        dL = int(dt * SR)
        dR = int(dt * 1.063 * SR)
        g = wet * math.exp(-dt / max(decay, 0.1)) * (0.42 if k < 4 else 0.34)
        sL = 1.0 if (k % 2 == 0) else -1.0
        sR = -1.0 if (k % 3 == 0) else 1.0
        srcL = st[:, 0] if k % 2 == 0 else st[:, 1]
        srcR = st[:, 1] if k % 2 == 0 else st[:, 0]
        if dL + len(st) <= out_len:
            L[dL:dL + len(st)] += srcL * g * sL
        if dR + len(st) <= out_len:
            R[dR:dR + len(st)] += srcR * g * sR
    L = fft_lowpass(L, damp_hz, order=2.0)
    R = fft_lowpass(R, damp_hz * 0.94, order=2.0)
    return np.stack([L, R], axis=1)


# =============================================================================
# EXACT HERO BIOMECHANICAL STRIDE PHASE (from src/hero.js)
# =============================================================================

def hero_stride_phase(t: float) -> float:
    t = max(0.0, t)
    if t <= 4.0:
        return 10.2 * t
    D = 6.6
    u = min(t - 4.0, D)
    ramp = 9.0 * u + 1.2 * (D / math.pi) * math.sin((math.pi * u) / D)
    post = max(0.0, t - 10.6)
    return 10.2 * 4.0 + ramp + 7.8 * post


def compute_footstep_times(t_max: float = 10.85) -> list[tuple[float, int]]:
    """Returns exact (timestamp, foot_side) where foot_side is -1 (L) or +1 (R)."""
    steps = []
    # Find every t where hero_stride_phase(t) crosses k * pi
    max_phase = hero_stride_phase(t_max)
    k = 1
    while k * math.pi <= max_phase:
        target = k * math.pi
        lo, hi = 0.0, t_max
        for _ in range(30):
            mid = 0.5 * (lo + hi)
            if hero_stride_phase(mid) < target:
                lo = mid
            else:
                hi = mid
        t_step = 0.5 * (lo + hi)
        side = -1 if (k % 2 == 1) else 1
        steps.append((t_step, side))
        k += 1
    return steps


# =============================================================================
# LAYERED PROCEDURAL SFX SYNTHESIZERS
# =============================================================================

def sfx_footstep(aging: float = 0.0) -> np.ndarray:
    """Futuristic neon-grid boot strike morphing into heavy laboured metallic stomp as aging -> 1."""
    dur = 0.14 + 0.12 * aging
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)

    # 1. Sub-grid body thud (deeper & heavier with age)
    f0 = 135.0 - 52.0 * aging
    f_end = 54.0 - 20.0 * aging
    freq = f_end + (f0 - f_end) * np.exp(-t * (28.0 - 10.0 * aging))
    ph = 2.0 * np.pi * np.cumsum(freq) / SR
    thud = np.sin(ph) * np.exp(-t * (22.0 - 9.0 * aging)) * (0.55 + 0.45 * aging)

    # 2. Crisp cyber-boot sole tap on glowing wireframe rail
    tap_noise = fft_bandpass(RNG.standard_normal(n), 1400.0 - 500.0 * aging, 5800.0 - 2200.0 * aging)
    tap = tap_noise * np.exp(-t * (95.0 - 35.0 * aging)) * (0.52 - 0.15 * aging)

    # 3. Neon grid micro-spark / aged metallic scrape
    if aging < 0.35:
        spark_f = 2800.0 + RNG.uniform(-300, 600)
        spark = np.sin(2.0 * np.pi * spark_f * t) * np.exp(-t * 110.0) * 0.14
    else:
        # Brittle heavy drag scrape
        scrape = fft_bandpass(pink_noise(n), 320.0, 1450.0) * np.exp(-t * 14.0) * (0.35 * aging)
        creak = np.sin(2.0 * np.pi * (240.0 + 90.0 * np.sin(28.0 * t)) * t) * np.exp(-t * 18.0) * (0.16 * aging)
        spark = scrape + creak

    sig = soft_clip(thud + tap + spark, drive=1.4 + 0.7 * aging)
    return sig


def sfx_shard_peel_bed(t_start: float = 0.40, t_end: float = 4.10) -> np.ndarray:
    """Crystalline shimmering glass/data 'memory shard' peel whispers swirling across stereo."""
    dur = t_end - t_start
    n = int((dur + 0.6) * SR)
    buf = np.zeros((n, 2), dtype=np.float64)

    # D minor pentatonic / Dorian high crystalline chime frequencies
    scale = [587.33, 698.46, 880.00, 1046.50, 1174.66, 1318.51, 1396.91, 1760.00, 2093.00, 2349.32, 2637.02]

    # 44 sparkling shard peels swirling across the stereo field
    for k in range(44):
        u = k / 44.0
        t0 = u * (dur - 0.15) + RNG.uniform(0.0, 0.08)
        sdur = RNG.uniform(0.18, 0.48)
        sn = int(sdur * SR)
        ts = np.linspace(0, sdur, sn, endpoint=False)
        # Reversed-feel crystalline peel envelope (quick lift + shimmering tail)
        env = np.minimum(1.0, ts / 0.025) * np.exp(-ts * RNG.uniform(6.5, 13.0))

        f1 = float(RNG.choice(scale)) * RNG.uniform(0.996, 1.004)
        f2 = f1 * RNG.choice([1.5, 2.0, 2.756])  # crystal inharmonic shimmer
        tone = (
            0.55 * np.sin(2.0 * np.pi * f1 * ts)
            + 0.30 * np.sin(2.0 * np.pi * f2 * ts) * np.exp(-ts * 10.0)
            + 0.15 * np.sin(2.0 * np.pi * (f1 * 3.01) * ts) * np.exp(-ts * 16.0)
        )
        # Airy data-whisper peel noise
        air = fft_bandpass(RNG.standard_normal(sn), 3200.0, 10500.0) * np.sin(np.pi * ts / sdur) ** 1.8 * 0.24
        shard = (tone * 0.42 + air) * env

        # Swirl pan dynamically across L <-> R
        pan_start = math.sin(k * 1.37) * 0.85
        pan_end = -pan_start * 0.65
        pan_curve = np.linspace(pan_start, pan_end, sn)
        st = pan_mono(shard, pan_curve)
        add_stereo(buf, t0, st, gain=RNG.uniform(0.24, 0.46) * (0.65 + 0.55 * u))

    return stereo_reverb(buf, decay=0.95, wet=0.38, damp_hz=8500.0)


def sfx_katana_panel_whoosh(pan_dir: float = 1.0, intensity: float = 1.0) -> np.ndarray:
    """Sharp anime katana / manga-panel jump-cut whoosh (ズバァッ!)."""
    dur = 0.58
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    peak = 0.16  # Impact peak at 0.16s inside clip

    # 1. Fast Doppler air-slice sweep
    env_air = np.where(t < peak, (t / peak) ** 2.2, np.exp(-(t - peak) * 11.5))
    air_lo = fft_bandpass(pink_noise(n), 180.0, 1800.0) * env_air
    air_hi = fft_bandpass(RNG.standard_normal(n), 2400.0, 11000.0) * env_air

    # 2. Razor metallic katana steel shing
    f_blade = 3200.0 + 2600.0 * np.exp(-np.abs(t - peak) * 16.0)
    ph = 2.0 * np.pi * np.cumsum(f_blade) / SR
    steel = (
        0.48 * np.sin(ph)
        + 0.32 * np.sin(ph * 1.498)
        + 0.22 * np.sin(ph * 2.13)
    ) * np.exp(-np.maximum(0.0, t - peak) * 14.0) * smoothstep(peak - 0.08, peak, t)

    # 3. Tight manga-panel snap punch
    t_rel = np.maximum(0.0, t - peak)
    f_p = 48.0 + 180.0 * np.exp(-t_rel * 38.0)
    ph_p = 2.0 * np.pi * np.cumsum(f_p) / SR
    punch = np.where(t >= peak, np.sin(ph_p) * np.exp(-t_rel * 16.0), 0.0) * 0.72

    mono = soft_clip((air_lo * 0.75 + air_hi * 0.55 + steel * 0.42 + punch) * intensity, drive=1.5)
    pan_curve = np.linspace(-0.85 * pan_dir, 0.85 * pan_dir, n)
    return stereo_reverb(pan_mono(mono, pan_curve), decay=0.65, wet=0.22, damp_hz=6800.0)


def sfx_orbit_doppler_and_titan_dread(dur: float = 6.80) -> np.ndarray:
    """Act II sweeping 3D Orbit Camera Doppler whoosh + ominous sub-bass Titan dread rumble (ズゴゴ)."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    u = t / dur

    # Global envelope: immediate arrival at 4.20s, swells ominously toward 10.80s
    env_swell = smoothstep(0.0, 0.28, t) * (0.55 + 0.60 * (u ** 1.35)) * (1.0 - smoothstep(dur - 0.18, dur, t))

    # 1. Deep ominous sub-bass Titan dread (ズゴゴ): detuned sub harmonics + seismic modulation
    lfo = 1.0 + 0.16 * np.sin(2.0 * np.pi * (1.3 + 1.8 * u) * t)
    f_sub = (36.71 - 2.5 * u)  # D1 ~ 36.7 Hz sinking menacingly
    sub = (
        0.65 * np.sin(2.0 * np.pi * f_sub * t)
        + 0.42 * np.sin(2.0 * np.pi * (f_sub * 1.503) * t + 0.4)   # menacing fifth
        + 0.30 * np.sin(2.0 * np.pi * (f_sub * 2.008) * t + 1.1)   # detuned octave growl
        + 0.18 * np.sin(2.0 * np.pi * (f_sub * 2.985) * t)
    ) * lfo
    sub = soft_clip(sub, drive=1.8) * env_swell * 0.52

    # 2. Earth-rumble / monolithic stone & steel groan
    groan_L = fft_bandpass(pink_noise(n), 28.0, 175.0) * env_swell * 0.62
    groan_R = fft_bandpass(pink_noise(n), 32.0, 165.0) * env_swell * 0.62

    # 3. Sweeping 3D Orbit Camera stereo Doppler whoosh (orbits L -> R -> L smoothly)
    orbit_angle = 2.0 * np.pi * (0.75 * u) - 0.45
    orbit_pan = np.sin(orbit_angle) * 0.88
    doppler_mod = 0.65 + 0.35 * np.cos(orbit_angle)
    whoosh_src = fft_bandpass(pink_noise(n), 140.0, 1400.0) * doppler_mod * smoothstep(0.0, 0.35, t) * (1.0 - smoothstep(dur - 0.3, dur, t))
    # Add ghostly metallic resonant horn harmonic for Titan scale
    horn_f = 73.42 * (1.0 + 0.03 * np.cos(orbit_angle))
    horn = fft_bandpass(
        np.sin(2.0 * np.pi * horn_f * t) + 0.5 * np.sin(2.0 * np.pi * horn_f * 2.0 * t) + 0.3 * np.sin(2.0 * np.pi * horn_f * 3.0 * t),
        60.0, 420.0
    ) * env_swell * 0.20

    orbit_st = pan_mono(whoosh_src * 0.34 + horn, orbit_pan)
    dread_st = np.stack([sub + groan_L, sub + groan_R], axis=1)
    return dread_st + orbit_st


def sfx_aging_glitches_and_fractures(t_start: float = 5.00, t_end: float = 10.82) -> np.ndarray:
    """Escalating brittle wireframe fracture clicks & erratic digital glitch stutters across Act II."""
    dur = t_end - t_start
    n = int((dur + 0.4) * SR)
    buf = np.zeros((n, 2), dtype=np.float64)

    # Accelerating event density: sparse at 5.0s, intense frantic digital degradation at 10.5s
    t_cur = 0.05
    idx = 0
    while t_cur < dur - 0.08:
        prog = t_cur / dur
        gap = RNG.uniform(0.07, 0.28) * (1.45 - 1.05 * prog)
        pan = RNG.uniform(-0.88, 0.88)

        if idx % 3 != 0:
            # Brittle wireframe fracture click / snap
            cdur = RNG.uniform(0.025, 0.075)
            cn = int(cdur * SR)
            tc = np.linspace(0, cdur, cn, endpoint=False)
            snap = fft_bandpass(RNG.standard_normal(cn), 2200.0, 9500.0) * np.exp(-tc * 110.0)
            f_cr = RNG.uniform(1600.0, 4800.0)
            ring = (np.sin(2.0 * np.pi * f_cr * tc) + 0.6 * np.sin(2.0 * np.pi * f_cr * 1.63 * tc)) * np.exp(-tc * 65.0)
            sig = (snap * 0.72 + ring * 0.35)
            add_stereo(buf, t_cur, sig, gain=(0.22 + 0.44 * prog) * RNG.uniform(0.7, 1.2), pan=pan)
        else:
            # Erratic digital bit-crushed stutter glitch burst
            gdur = RNG.uniform(0.055, 0.14)
            gn = int(gdur * SR)
            tg = np.linspace(0, gdur, gn, endpoint=False)
            f_gl = RNG.choice([293.66, 440.0, 587.33, 880.0, 1174.66, 1760.0])
            raw = np.sign(np.sin(2.0 * np.pi * f_gl * tg + 3.0 * np.sin(2.0 * np.pi * 64.0 * tg)))
            # Sample-and-hold decimation for authentic cyberpunk glitch
            step = int(RNG.integers(14, 48))
            crushed = np.repeat(raw[::step], step)[:gn]
            # Rapid stutter gate
            gate_hz = RNG.uniform(28.0, 72.0)
            gate = (np.sin(2.0 * np.pi * gate_hz * tg) > 0.0).astype(np.float64)
            env = np.minimum(1.0, tg / 0.004) * np.minimum(1.0, (gdur - tg) / 0.008)
            sig = fft_bandpass(crushed * gate * env, 400.0, 6200.0)
            add_stereo(buf, t_cur, sig, gain=(0.18 + 0.34 * prog), pan=pan)

        t_cur += max(gap, 0.045)
        idx += 1

    return buf


def sfx_reverse_gravity_riser(dur: float = 2.52) -> np.ndarray:
    """Act IIIa (11.00s–13.52s): violent reverse-gravity vacuum suction & rising plasma harmonic riser."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    u = t / dur

    # Hard cut arrival burst at 11.00s (バァッ!)
    cut_boom = np.sin(2.0 * np.pi * np.cumsum(42.0 + 170.0 * np.exp(-t * 22.0)) / SR) * np.exp(-t * 9.5) * 0.85

    # 1. Rising plasma harmonic siren / singularity whine (exponential climb!)
    f_rise = 110.0 * (18.5 ** (u ** 1.45))
    ph1 = 2.0 * np.pi * np.cumsum(f_rise) / SR
    ph2 = 2.0 * np.pi * np.cumsum(f_rise * 1.498) / SR  # fifth harmonic
    ph3 = 2.0 * np.pi * np.cumsum(f_rise * 0.5) / SR    # sub harmonic
    plasma = (
        0.46 * np.sin(ph1)
        + 0.28 * np.sin(ph2)
        + 0.25 * np.tanh(2.2 * np.sin(ph3))
    ) * (u ** 1.75) * smoothstep(0.0, 0.06, u)

    # 2. Violent vacuum suction noise narrowing from wide stereo -> laser-focused center!
    suction_L = fft_bandpass(pink_noise(n), 120.0, 4800.0)
    suction_R = fft_bandpass(pink_noise(n), 140.0, 5200.0)
    # Time-varying highpass/brightening sweep via 3-band crossfade
    s_lo = fft_bandpass(pink_noise(n), 55.0, 450.0) * (1.0 - 0.5 * u)
    s_mid = fft_bandpass(pink_noise(n), 450.0, 2200.0) * (0.3 + 0.7 * u)
    s_hi = fft_bandpass(RNG.standard_normal(n), 2200.0, 11000.0) * (u ** 2.1)
    suction_mono = (s_lo + s_mid + s_hi) * (0.18 + 0.92 * (u ** 1.9))

    # Stereo width collapses from wide swirling edges (0.95) -> pinpoint singularity (0.0) at 13.52s
    swirl_pan = np.sin(2.0 * np.pi * (1.2 + 5.5 * (u ** 2.0)) * t) * (1.0 - u ** 1.6) * 0.92
    st = pan_mono(plasma * 0.52 + suction_mono * 0.55, swirl_pan)
    st[:, 0] += cut_boom + suction_L * (u ** 2.4) * 0.22
    st[:, 1] += cut_boom + suction_R * (u ** 2.4) * 0.22

    # 3. Accelerating shards screaming inward (reverse-envelope crystal streaks)
    for k in range(36):
        uk = (k / 36.0) ** 0.75
        tk = uk * (dur - 0.12)
        sd = 0.08 + 0.14 * (1.0 - uk)
        sn = int(sd * SR)
        ts = np.linspace(0, sd, sn, endpoint=False)
        # Reversed envelope (builds sharply then cuts off as shard slams into fist!)
        rev_env = ((ts / sd) ** 2.8) * np.minimum(1.0, (sd - ts) / 0.008)
        f_sh = (700.0 + 2600.0 * uk) * (1.0 + 0.45 * (ts / sd))
        ph_sh = 2.0 * np.pi * np.cumsum(f_sh) / SR
        sh_sig = (np.sin(ph_sh) * 0.55 + fft_bandpass(RNG.standard_normal(sn), 2800.0, 9500.0) * 0.35) * rev_env
        p_start = (1.0 if k % 2 == 0 else -1.0) * (0.95 - 0.55 * uk)
        p_end = 0.0
        add_stereo(st, tk, pan_mono(sh_sig, np.linspace(p_start, p_end, sn)), gain=0.22 + 0.32 * uk)

    # 4. Accelerating sub-taiko tension pulse rolling into 13.52s
    pulse_times = [0.25, 0.65, 1.00, 1.32, 1.60, 1.84, 2.04, 2.20, 2.33, 2.43]
    for j, pt in enumerate(pulse_times):
        pj = j / len(pulse_times)
        pn = int(0.18 * SR)
        tp = np.linspace(0, 0.18, pn, endpoint=False)
        fp = 58.0 + (110.0 + 80.0 * pj) * np.exp(-tp * 28.0)
        drum = np.sin(2.0 * np.pi * np.cumsum(fp) / SR) * np.exp(-tp * 14.0)
        add_stereo(st, pt, drum, gain=0.28 + 0.45 * pj, pan=0.0)

    # Crisp 15ms cut into the 13.52s vacuum micro-breath!
    cut_n = int(0.018 * SR)
    st[-cut_n:] *= np.linspace(1.0, 0.0, cut_n)[:, None]
    return soft_clip(st, drive=1.35)


def sfx_dutch_whip_snap() -> np.ndarray:
    """13.42s: Sharp Dutch-angle whip-snap right before micro-breath."""
    dur = 0.12
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    whip_f = 420.0 * (8.5 ** (t / dur))
    whip = np.sin(2.0 * np.pi * np.cumsum(whip_f) / SR) * np.sin(np.pi * t / dur) ** 1.5
    crack = fft_bandpass(RNG.standard_normal(n), 1800.0, 11500.0) * np.exp(-np.abs(t - 0.065) * 95.0)
    sig = soft_clip(whip * 0.55 + crack * 1.15, drive=1.8)
    return pan_mono(sig, np.linspace(-0.9, 0.9, n))


def sfx_vacuum_micro_breath(dur: float = 0.12) -> np.ndarray:
    """13.52s–13.64s: Classic anime near-silence vacuum drop — eerie -28 dB air inhale & hairline ping."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(np.pi * t / dur) ** 1.2
    # Ultra-quiet ghostly singularity ping + microscopic air suction
    ping = np.sin(2.0 * np.pi * 1760.0 * t) * np.exp(-t * 28.0) * 0.045
    breath = fft_bandpass(pink_noise(n), 600.0, 3200.0) * ((t / dur) ** 2.0) * 0.035
    return pan_mono((ping + breath) * env, 0.0)


def sfx_colossal_impact_and_hitstops() -> np.ndarray:
    """
    13.65s–16.40s (relative to 13.65s):
    - 0.00s (13.65s): COLOSSAL anime impact drop (sub-bass + titanium shockwave + plasma blast)
    - 0.00s, 0.13s, 0.31s (13.65s, 13.78s, 13.96s): 3 crisp hit-stop stutter-glitch beats!
    """
    dur = 2.80
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    buf = np.zeros((n, 2), dtype=np.float64)

    # 1. Seismic Anime Sub-Bass Drop (145 Hz -> 29 Hz)
    f_sub = 29.5 + 125.0 * np.exp(-t * 14.0) + 32.0 * np.exp(-t * 3.2)
    ph_sub = 2.0 * np.pi * np.cumsum(f_sub) / SR
    sub_env = np.minimum(1.0, t / 0.003) * np.exp(-t * 1.35)
    sub_drop = soft_clip(np.sin(ph_sub) + 0.35 * np.sin(2.0 * ph_sub), drive=2.2) * sub_env * 1.05

    # 2. Initial broadband kinetic slam + electric arc discharge
    crack = fft_bandpass(RNG.standard_normal(n), 300.0, 12000.0) * np.exp(-t * 28.0) * 1.10
    boom_L = fft_bandpass(pink_noise(n), 32.0, 420.0) * np.exp(-t * 1.55) * 0.92
    boom_R = fft_bandpass(pink_noise(n), 35.0, 400.0) * np.exp(-t * 1.50) * 0.92

    # 3. Colossal metallic/electric shockwave resonance (dark cyberpunk gong/anvil)
    modes = [(146.83, 1.0, 2.2), (220.0, 0.72, 2.8), (311.13, 0.58, 3.6),
             (466.16, 0.42, 4.5), (742.0, 0.35, 6.2), (1185.0, 0.28, 8.5), (1940.0, 0.22, 11.0)]
    metal = np.zeros(n, dtype=np.float64)
    for fm, amp, dec in modes:
        metal += amp * np.sin(2.0 * np.pi * fm * t * (1.0 - 0.03 * np.minimum(1.0, t))) * np.exp(-t * dec)
    metal = soft_clip(metal * 0.38, drive=1.7) * np.minimum(1.0, t / 0.002)

    buf[:, 0] += sub_drop + crack * 0.85 + boom_L + metal
    buf[:, 1] += sub_drop + crack * 0.85 + boom_R + metal

    # 4. 3 Crisp Hit-Stop Stutter-Glitch Beats (synced to Hold #1 13.65, Hold #2 13.78, Hold #3 13.96)
    hit_offsets = [0.00, 0.13, 0.31]
    hit_pans = [0.0, -0.45, 0.45]
    for k, (dt, hp) in enumerate(zip(hit_offsets, hit_pans)):
        hn = int(0.11 * SR)
        th = np.linspace(0, 0.11, hn, endpoint=False)
        # Re-triggered sub-punch + chromatic stereo glitch buzz
        f_re = 48.0 + 190.0 * np.exp(-th * 45.0)
        re_sub = np.sin(2.0 * np.pi * np.cumsum(f_re) / SR) * np.exp(-th * 24.0)
        buzz_f = 587.33 * (1.0 + 0.5 * k)
        buzz = np.sign(np.sin(2.0 * np.pi * buzz_f * th)) * (np.sin(2.0 * np.pi * 88.0 * th) > -0.1)
        buzz = fft_bandpass(buzz, 500.0, 7500.0) * np.exp(-th * 30.0) * 0.42
        transient = fft_bandpass(RNG.standard_normal(hn), 1400.0, 10500.0) * np.exp(-th * 110.0) * 0.85
        st_hit = pan_mono(soft_clip(re_sub * 0.85 + buzz + transient, drive=1.9), hp)
        add_stereo(buf, dt, st_hit, gain=0.88 if k > 0 else 0.72)

    return stereo_reverb(buf, decay=1.8, wet=0.32, damp_hz=5400.0)


def sfx_titan_shatter_cascade(dur: float = 2.55) -> np.ndarray:
    """13.85s–16.20s: Crystalline/wireframe Titan shatter explosion + seismic shockwave tail."""
    n = int((dur + 0.5) * SR)
    t = np.linspace(0, len(np.zeros(n)) / SR, n, endpoint=False)
    buf = np.zeros((n, 2), dtype=np.float64)

    # 1. Explosive glass-wall burst at onset (0.00s = 13.85s)
    burst_L = fft_bandpass(RNG.standard_normal(n), 1800.0, 12500.0) * np.exp(-t * 4.8) * 0.65
    burst_R = fft_bandpass(RNG.standard_normal(n), 2000.0, 13000.0) * np.exp(-t * 4.6) * 0.65
    buf[:, 0] += burst_L
    buf[:, 1] += burst_R

    # 2. Roaring seismic shockwave tail rolling outward
    roar_env = smoothstep(0.0, 0.08, t) * np.exp(-t * 1.15)
    roar_L = fft_bandpass(pink_noise(n), 34.0, 290.0) * roar_env * 0.72
    roar_R = fft_bandpass(pink_noise(n), 38.0, 270.0) * roar_env * 0.72
    buf[:, 0] += roar_L
    buf[:, 1] += roar_R

    # 3. 140 cascading stereo crystalline/wireframe shards raining & tinkling outward!
    for k in range(140):
        # Dense burst early, sparkling trailing debris across 0..2.35s
        u = (k / 140.0) ** 1.55
        t0 = u * 2.25 + RNG.uniform(0.0, 0.08)
        sd = RNG.uniform(0.05, 0.36) * (0.55 + 0.75 * u)
        sn = int(sd * SR)
        ts = np.linspace(0, sd, sn, endpoint=False)

        # Inharmonic glass/crystal resonant partials
        f0 = RNG.uniform(1450.0, 6800.0)
        r2 = RNG.uniform(1.52, 2.38)
        r3 = RNG.uniform(2.71, 3.85)
        dec = RNG.uniform(14.0, 42.0) * (1.2 - 0.55 * u)
        glass = (
            0.55 * np.sin(2.0 * np.pi * f0 * ts)
            + 0.32 * np.sin(2.0 * np.pi * f0 * r2 * ts) * np.exp(-ts * dec * 0.5)
            + 0.18 * np.sin(2.0 * np.pi * f0 * r3 * ts) * np.exp(-ts * dec)
        ) * np.exp(-ts * dec)
        click = fft_bandpass(RNG.standard_normal(sn), 3000.0, 12000.0) * np.exp(-ts * 180.0) * 0.55
        shard = (glass * 0.50 + click * (1.0 - 0.5 * u)) * np.minimum(1.0, ts / 0.0015)

        pan = RNG.uniform(-0.96, 0.96)
        amp = RNG.uniform(0.14, 0.36) * (1.15 - 0.65 * u)
        add_stereo(buf, t0, shard, gain=amp, pan=pan)

    return stereo_reverb(buf, decay=1.45, wet=0.40, damp_hz=9200.0)


def sfx_peaceful_embers_and_pad(dur: float = 3.00) -> np.ndarray:
    """
    15.00s–18.00s: Peaceful rising embers!
    Warm ethereal Dmaj9 / Dadd9 synth pad blooming gracefully + delicate ascending
    high-harmonic crystal chimes floating upward with a clean tail fade 17.60s–18.00s.
    """
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)

    # Smooth bloom-in (15.0->15.65s) and graceful fade-out (17.55->18.00s)
    pad_env = smoothstep(0.0, 0.72, t) * (1.0 - smoothstep(dur - 0.48, dur - 0.015, t))

    # Warm ethereal Dmaj9 chord voicing (D3, A3, E4, F#4, A4, C#5) with lush stereo chorus detune
    voicing = [
        (146.83, 0.28),  # D3
        (220.00, 0.24),  # A3
        (329.63, 0.20),  # E4 (warm 9th)
        (369.99, 0.22),  # F#4 (radiant major 3rd release from dark D minor!)
        (440.00, 0.18),  # A4
        (554.37, 0.14),  # C#5 (ethereal maj7)
    ]
    pad_L = np.zeros(n, dtype=np.float64)
    pad_R = np.zeros(n, dtype=np.float64)
    for k, (f, a) in enumerate(voicing):
        vibL = 0.0025 * np.sin(2.0 * np.pi * (0.45 + 0.11 * k) * t + k)
        vibR = 0.0025 * np.sin(2.0 * np.pi * (0.51 + 0.09 * k) * t + k + 1.4)
        pL = 2.0 * np.pi * np.cumsum(f * (1.0 - 0.003 + vibL)) / SR
        pR = 2.0 * np.pi * np.cumsum(f * (1.0 + 0.003 + vibR)) / SR
        # Warm soft triangle-sine harmonic blend
        wL = np.sin(pL) + 0.22 * np.sin(2.0 * pL) + 0.07 * np.sin(3.0 * pL)
        wR = np.sin(pR) + 0.22 * np.sin(2.0 * pR) + 0.07 * np.sin(3.0 * pR)
        pad_L += wL * a
        pad_R += wR * a

    # Airy celestial shimmer breath
    shimmer_L = fft_bandpass(pink_noise(n), 1800.0, 6400.0) * 0.045
    shimmer_R = fft_bandpass(pink_noise(n), 1900.0, 6800.0) * 0.045
    buf = np.stack([(pad_L + shimmer_L) * pad_env, (pad_R + shimmer_R) * pad_env], axis=1) * 0.42

    # Delicate ascending high-harmonic crystal chimes (rising embers floating skyward!)
    chime_notes = [
        (0.28, 1174.66, -0.55, 0.30),  # D6
        (0.55, 1318.51,  0.48, 0.28),  # E6
        (0.84, 1479.98, -0.35, 0.30),  # F#6
        (1.12, 1760.00,  0.60, 0.32),  # A6
        (1.42, 2217.46, -0.62, 0.26),  # C#7
        (1.68, 2349.32,  0.32, 0.28),  # D7
        (1.96, 2637.02, -0.22, 0.22),  # E7
        (2.22, 2959.96,  0.42, 0.18),  # F#7
    ]
    for ct, cf, cpan, cgain in chime_notes:
        cn = int(1.15 * SR)
        tc = np.linspace(0, 1.15, cn, endpoint=False)
        cenv = np.minimum(1.0, tc / 0.008) * np.exp(-tc * 3.4)
        chime = (
            0.62 * np.sin(2.0 * np.pi * cf * tc)
            + 0.28 * np.sin(2.0 * np.pi * (cf * 2.0) * tc) * np.exp(-tc * 5.0)
            + 0.12 * np.sin(2.0 * np.pi * (cf * 3.0) * tc) * np.exp(-tc * 8.0)
        ) * cenv
        add_stereo(buf, ct, chime, gain=cgain, pan=cpan)

    # Warm ember sparkle wisps
    for k in range(28):
        tk = 0.25 + (k / 28.0) * 2.25
        sn = int(0.18 * SR)
        ts = np.linspace(0, 0.18, sn, endpoint=False)
        f_sp = RNG.choice([1760.0, 2349.32, 2959.96, 3520.0]) * RNG.uniform(0.995, 1.005)
        sp = np.sin(2.0 * np.pi * f_sp * ts) * np.sin(np.pi * ts / 0.18) ** 2.0
        add_stereo(buf, tk, sp, gain=RNG.uniform(0.04, 0.10), pan=RNG.uniform(-0.85, 0.85))

    rev = stereo_reverb(buf, decay=1.4, wet=0.45, damp_hz=7600.0)[:n]
    # Enforce exact clean tail fade 17.60s -> 18.00s (relative 2.60s -> 3.00s)
    tail_mask = 1.0 - smoothstep(dur - 0.42, dur - 0.005, t)
    rev *= tail_mask[:, None]
    return rev


def sfx_neon_sprint_ambience(dur: float = 4.25) -> np.ndarray:
    """Act I (0.00s–4.20s): crisp neon grid sprint air rush + subtle high-tech cyan hum."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(dur - 0.18, dur, t))
    wind_L = fft_bandpass(pink_noise(n), 320.0, 3200.0) * 0.11
    wind_R = fft_bandpass(pink_noise(n), 360.0, 3400.0) * 0.11
    # Subtle cyber-grid harmonic hum pulsing slightly with speed lines
    pulse = 0.75 + 0.25 * np.sin(2.0 * np.pi * 6.5 * t)
    hum = (0.55 * np.sin(2.0 * np.pi * 146.83 * t) + 0.30 * np.sin(2.0 * np.pi * 293.66 * t)) * 0.045 * pulse
    return np.stack([(wind_L + hum) * env, (wind_R + hum) * env], axis=1)


# =============================================================================
# SCORE SHAPING (LYRIA 3 + DYNAMIC CINEMA AUTOMATION)
# =============================================================================

def load_audio_ffmpeg(path: Path, start_sec: float = 0.0, dur_sec: float = DUR) -> np.ndarray:
    cmd = [
        "ffmpeg", "-v", "error",
        "-ss", f"{start_sec:.4f}",
        "-i", str(path),
        "-t", f"{dur_sec:.4f}",
        "-ac", "2", "-ar", str(SR),
        "-f", "f32le", "-"
    ]
    raw = subprocess.check_output(cmd)
    st = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
    out = np.zeros((N, 2), dtype=np.float64)
    m = min(len(st), N)
    out[:m] = st[:m]
    return out


def shape_score(music_path: Path, offset_sec: float = 0.0, out_path: Path = None) -> np.ndarray:
    """
    Loads Lyria 3 music bed and applies cinema-grade dynamic narrative automation:
    - Immediate energetic punch at 0.00s (15ms micro-ramp, zero dead air)
    - Tight Act II pressure shaping (4.20s–11.00s) so Titan dread & glitches cut cleanly
    - Rising Act IIIa crescendo (11.00s–13.52s)
    - Classic anime micro-breath / vacuum drop (13.52s–13.64s): deep -34 dB duck!
    - Controlled impact ducking (13.65s–14.15s) so SFX sub-drop & hit-stops slam hard
    - Smooth lowpass + volume melt into peaceful rising embers pad (15.10s–18.00s)
    - Graceful tail fade to exact zero at 17.60s–18.00s
    """
    raw = load_audio_ffmpeg(music_path, start_sec=offset_sec, dur_sec=DUR)
    # Normalize raw music RMS cleanly so automation is predictable
    rms = math.sqrt(float(np.mean(raw ** 2)) + 1e-12)
    raw = raw * (0.18 / max(rms, 1e-6))

    t = np.arange(N, dtype=np.float64) / SR

    # Create a warm low-passed version for the Act IIIc peaceful outro melt
    raw_lp = np.stack([fft_lowpass(raw[:, 0], 680.0, order=2.0),
                       fft_lowpass(raw[:, 1], 680.0, order=2.0)], axis=1)
    # Crossfade raw -> warm muffled tail across 14.85s -> 15.65s
    lp_mix = smoothstep(14.85, 15.65, t)
    shaped = raw * (1.0 - lp_mix[:, None]) + raw_lp * (lp_mix[:, None] * 0.72)

    # Dynamic narrative gain envelope
    gain = np.ones(N, dtype=np.float64)

    # 1. Crisp 15ms entrance (immediate energy!)
    gain *= np.clip(t / 0.015, 0.0, 1.0)

    # 2. Act I (0.0–4.2s): high driving energy (1.05x), micro-dip around 2.10s panel whoosh
    gain *= 1.05 - 0.18 * np.exp(-((t - T_PANEL_CUT_1) / 0.14) ** 2)

    # 3. Act II (4.2–11.0s): slightly darker/tighter (-1.8 dB) so Titan dread rumble & orbit sweep own the low-mid
    act2_mask = smoothstep(4.15, 4.35, t) * (1.0 - smoothstep(10.90, 11.02, t))
    gain *= 1.0 - 0.20 * act2_mask

    # 4. Act IIIa (11.0–13.52s): relentless surge up to 1.28x!
    act3_surge = smoothstep(11.00, 13.40, t) * (1.0 - smoothstep(13.48, 13.52, t))
    gain *= 1.0 + 0.28 * act3_surge

    # 5. Micro-breath vacuum drop (13.52s–13.64s): plunge to 0.02 (-34 dB) with 15ms de-click ramps!
    vac_down = smoothstep(13.505, 13.522, t)
    vac_up = smoothstep(13.638, 13.655, t)
    vac_dip = vac_down * (1.0 - vac_up)
    gain *= (1.0 - 0.98 * vac_dip)

    # 6. Impact punch & hit-stop clarity (13.65s–14.30s): carve 3.5 dB right at slam so SFX sub owns the drop,
    #    then bloom back briefly before melting into ethereal embers!
    impact_duck = smoothstep(13.645, 13.66, t) * (1.0 - smoothstep(14.05, 14.45, t))
    gain *= (1.0 - 0.34 * impact_duck)

    # 7. Peaceful rising embers melt (15.00s–18.00s): recede smoothly underneath ethereal pad & chimes
    outro_drop = smoothstep(14.80, 15.85, t)
    gain *= (1.0 - 0.72 * outro_drop)

    # 8. Clean graceful tail fade (17.55s–18.00s -> exact 0.0)
    gain *= (1.0 - smoothstep(17.52, 17.985, t))

    shaped *= gain[:, None]
    if out_path:
        write_wav(out_path, shaped)
    return shaped


# =============================================================================
# FULL SFX TIMELINE ASSEMBLY
# =============================================================================

def build_sfx(out_path: Path) -> np.ndarray:
    sfx = np.zeros((N, 2), dtype=np.float64)

    # --- ACT I: MEMORY SHEDDING (0.00s – 4.00s) ---
    # 1. Crisp neon grid sprint ambience
    add_stereo(sfx, 0.00, sfx_neon_sprint_ambience(4.25), gain=0.75)

    # 2. Crystalline shimmering memory shard peels swirling across stereo (0.40s – 4.05s)
    add_stereo(sfx, 0.40, sfx_shard_peel_bed(0.40, 4.05), gain=0.82)

    # 3. Sharp anime katana / manga-panel jump-cut whoosh peaking tightly at ~2.10s!
    #    (sfx_katana_panel_whoosh peaks at 0.16s internal offset, so place at 2.10 - 0.16 = 1.94s)
    add_stereo(sfx, T_PANEL_CUT_1 - 0.16, sfx_katana_panel_whoosh(pan_dir=1.0, intensity=1.12), gain=0.95)

    # --- BIOMECHANICAL FOOTSTEPS (ACT I + ACT II: 0.00s – 10.82s) ---
    # Locked directly to _heroComputeStridePhase(t) from src/hero.js!
    steps = compute_footstep_times(10.80)
    for t_step, side in steps:
        if t_step < 4.0:
            aging = 0.0
            gain = 0.44
        else:
            aging = float(smoothstep(4.0, 10.6, t_step))
            gain = 0.42 + 0.24 * aging
        pan = side * (0.14 + 0.12 * aging)
        add_stereo(sfx, t_step, sfx_footstep(aging), gain=gain, pan=pan)

    # --- ACT II: ACCELERATED AGING & 3D ORBIT SHOT (4.00s – 11.00s) ---
    # 4. Dramatic manga jump cut into sweeping 3D Orbit Camera shot at 4.20s!
    add_stereo(sfx, T_ACT2_CUT - 0.16, sfx_katana_panel_whoosh(pan_dir=-1.0, intensity=1.22), gain=1.05)

    # 5. Sweeping 3D Orbit Doppler + ominous sub-bass Titan dread rumble (ズゴゴ) 4.20s – 10.95s
    add_stereo(sfx, T_ACT2_CUT, sfx_orbit_doppler_and_titan_dread(6.75), gain=0.88)

    # 6. Escalating brittle wireframe fracture clicks & erratic digital glitch stutters (5.00s – 10.82s)
    add_stereo(sfx, 5.00, sfx_aging_glitches_and_fractures(5.00, 10.82), gain=0.78)

    # --- ACT III: REVENGE, IMPLOSION & SHATTER (11.00s – 18.00s) ---
    # 7. Hard jump cut synced to camera-director 10.80s cut + 11.00s (バァッ!) reverse-gravity plasma riser
    add_stereo(sfx, 10.80 - 0.16, sfx_katana_panel_whoosh(pan_dir=1.0, intensity=1.18), gain=0.95)
    add_stereo(sfx, T_ACT3_CUT, sfx_reverse_gravity_riser(T_VACUUM_START - T_ACT3_CUT), gain=0.95)

    # 8. Sharp Dutch-angle whip-snap at 13.42s (peaks at ~13.48s right before vacuum drop!)
    add_stereo(sfx, T_WHIP_SNAP, sfx_dutch_whip_snap(), gain=1.05)

    # 9. Classic anime micro-breath / near-silence vacuum drop (13.52s – 13.64s)
    #    Hard-clean the SFX bus across 13.52s–13.64s (15ms de-click) so the void hits like a thunderclap!
    s_vac0 = int(round(T_VACUUM_START * SR))
    s_vac1 = int(round(T_VACUUM_END * SR))
    ramp = int(round(0.015 * SR))
    sfx[s_vac0 - ramp:s_vac0] *= np.linspace(1.0, 0.0, ramp)[:, None]
    sfx[s_vac0:s_vac1] = 0.0
    add_stereo(sfx, T_VACUUM_START, sfx_vacuum_micro_breath(T_VACUUM_END - T_VACUUM_START), gain=0.85)

    # 10. COLOSSAL anime impact hit-stop at 13.65s + 3 crisp hit-stop stutter-glitch beats!
    add_stereo(sfx, T_IMPACT, sfx_colossal_impact_and_hitstops(), gain=1.18)

    # 11. Crystalline / wireframe Titan shatter explosion (13.85s – 16.20s) + 14.32s reveal cut whoosh
    add_stereo(sfx, T_SHATTER_START, sfx_titan_shatter_cascade(2.45), gain=0.98)
    add_stereo(sfx, 14.32 - 0.16, sfx_katana_panel_whoosh(pan_dir=-1.0, intensity=0.72), gain=0.58)

    # 12. Peaceful rising embers: warm ethereal Dmaj9 pad + ascending crystal chimes (15.00s – 18.00s)
    add_stereo(sfx, 15.00, sfx_peaceful_embers_and_pad(3.00), gain=1.25)

    # Graceful tail fade guarantee 17.60s -> 18.00s
    t = np.arange(N, dtype=np.float64) / SR
    tail = 1.0 - smoothstep(T_TAIL_FADE, DUR - 0.005, t)
    sfx *= tail[:, None]

    # Gentle bus safety headroom limiter (preserves huge transient peak at 13.65s!)
    peak = float(np.max(np.abs(sfx)))
    if peak > 0.94:
        sfx = sfx * (0.94 / peak)

    write_wav(out_path, sfx)
    print(f"wrote {out_path} ({len(steps)} synced footsteps, peak={np.max(np.abs(sfx)):.3f})")
    return sfx


# =============================================================================
# TWO-PASS FFMPEG LOUDNORM MASTERING (-14 LUFS, -1.0 dBTP, 48kHz STEREO)
# =============================================================================

def mix_and_master(score_wav: Path, sfx_wav: Path, premaster_wav: Path, master_wav: Path,
                   score_db: float = -1.5, sfx_db: float = 0.5):
    """Mix score + SFX with ffmpeg, pad/trim to exact 18.000s, and apply two-pass EBU R128 loudnorm."""
    # Step 1: Mix stems into 32-bit float premaster at exact 18.000s
    filter_mix = (
        f"[0:a]volume={score_db:+.2f}dB,aresample={SR},apad=whole_dur={DUR:.3f},atrim=0:{DUR:.3f}[m];"
        f"[1:a]volume={sfx_db:+.2f}dB,aresample={SR},apad=whole_dur={DUR:.3f},atrim=0:{DUR:.3f}[s];"
        f"[m][s]amix=inputs=2:duration=first:normalize=0,atrim=0:{DUR:.3f},asetpts=PTS-STARTPTS[out]"
    )
    subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-i", str(score_wav),
        "-i", str(sfx_wav),
        "-filter_complex", filter_mix,
        "-map", "[out]",
        "-c:a", "pcm_f32le", "-ar", str(SR), "-ac", "2",
        str(premaster_wav)
    ], check=True)

    # Step 2: Two-pass EBU R128 loudnorm (I=-14, TP=-1.0, LRA=9)
    p1 = subprocess.run([
        "ffmpeg", "-hide_banner", "-i", str(premaster_wav),
        "-af", "loudnorm=I=-14:TP=-1.0:LRA=9:print_format=json",
        "-f", "null", "-"
    ], capture_output=True, text=True, check=True)

    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", p1.stderr, re.S)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm pass 1 JSON:\n{p1.stderr}")
    stats = json.loads(m.group(0))
    print(f"loudnorm pass 1: input_i={stats['input_i']} LUFS, input_tp={stats['input_tp']} dBTP, input_lra={stats['input_lra']} LU")

    ln2 = (
        f"loudnorm=I=-14:TP=-1.2:LRA=9:linear=true:"
        f"measured_I={stats['input_i']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']},"
        f"aresample={SR},apad=whole_dur={DUR:.3f},atrim=0:{DUR:.3f},"
        f"afade=t=out:st=17.88:d=0.12"
    )
    subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-i", str(premaster_wav),
        "-af", ln2,
        "-c:a", "pcm_s24le", "-ar", str(SR), "-ac", "2",
        str(master_wav)
    ], check=True)
    print(f"wrote {master_wav} (exact {DUR:.3f}s, 48kHz 24-bit stereo, mastered to -14 LUFS)")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--music", required=True, help="Path to chosen Lyria music file")
    ap.add_argument("--offset", type=float, default=0.0, help="Start offset in seconds into music file")
    ap.add_argument("--score-db", type=float, default=-1.5, help="Music bed mix gain in dB")
    ap.add_argument("--sfx-db", type=float, default=0.5, help="SFX bus mix gain in dB")
    ap.add_argument("--dir", default="films/neon-wireframe-manga/audio", help="Output audio directory")
    args = ap.parse_args()

    out_dir = Path(args.dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    score_wav = out_dir / "score_shaped.wav"
    sfx_wav = out_dir / "sfx.wav"
    premaster_wav = out_dir / "premaster.wav"
    master_wav = out_dir / "master.wav"

    shape_score(Path(args.music), offset_sec=args.offset, out_path=score_wav)
    print(f"wrote {score_wav}")
    build_sfx(sfx_wav)
    mix_and_master(score_wav, sfx_wav, premaster_wav, master_wav,
                   score_db=args.score_db, sfx_db=args.sfx_db)


if __name__ == "__main__":
    main()
