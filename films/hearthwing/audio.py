#!/usr/bin/env python3
"""Hearthwing — score shaping + bespoke spatial dragon & environment sound design.
Writes audio/score_shaped.wav and audio/sfx.wav (48 kHz stereo float32) locked to plan.json beats.
Guarantees TRUE DIGITAL SILENCE across the Dusk hard cut (42.50 s - 45.10 s).
"""
import json
import math
import subprocess
import wave
from pathlib import Path
import numpy as np

SR = 48000
DUR = 60.0
N = int(DUR * SR)
SILENCE_START = 42.50
SILENCE_END = 45.10
RNG = np.random.default_rng(20261121)


def write_wav(path, stereo):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    x = np.clip(stereo, -0.98, 0.98)
    pcm = (x * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def one_pole_lp(x, fc):
    """Fast vectorized-ish / chunked 1-pole lowpass via FFT for exact frequency shaping."""
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = 1.0 / np.sqrt(1.0 + (freqs / max(fc, 1.0)) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * H, n=len(x))


def bandpass(x, f_lo, f_hi):
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = (1.0 / np.sqrt(1.0 + (f_lo / np.maximum(freqs, 1e-3)) ** 4)) * (
        1.0 / np.sqrt(1.0 + (freqs / max(f_hi, 1.0)) ** 4)
    )
    return np.fft.irfft(np.fft.rfft(x) * H, n=len(x))


def pink_noise(length):
    w = RNG.standard_normal(length)
    freqs = np.fft.rfftfreq(length, 1.0 / SR)
    scale = 1.0 / np.maximum(freqs, 18.0) ** 0.55
    scale[0] = 0.0
    y = np.fft.irfft(np.fft.rfft(w) * scale, n=length)
    return y / (np.std(y) + 1e-9)


def add_stereo(buf, t0, sig, gain=1.0, pan=0.0):
    i0 = int(round(t0 * SR))
    if i0 >= N:
        return
    if sig.ndim == 1:
        ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
        L = sig * math.cos(ang)
        R = sig * math.sin(ang)
        st = np.stack([L, R], axis=1)
    else:
        st = sig
    src_start = max(0, -i0)
    dst_start = max(0, i0)
    count = min(len(st) - src_start, N - dst_start)
    if count > 0:
        buf[dst_start:dst_start + count] += st[src_start:src_start + count] * gain


def simple_reverb(sig_mono, decay=1.8, wet=0.45):
    """Clean stereo algorithmic canyon/sky hall reverb via sparse exponentially decaying taps."""
    out_len = len(sig_mono) + int(decay * SR * 1.4)
    L = np.zeros(out_len, dtype=np.float64)
    R = np.zeros(out_len, dtype=np.float64)
    L[:len(sig_mono)] = sig_mono * (1.0 - wet * 0.4)
    R[:len(sig_mono)] = sig_mono * (1.0 - wet * 0.4)
    taps = [0.037, 0.061, 0.097, 0.143, 0.211, 0.293, 0.401, 0.547, 0.719, 0.937, 1.19]
    for k, dt in enumerate(taps):
        d = int(dt * SR)
        g = wet * math.exp(-dt / max(decay, 0.1)) * (0.55 if k % 2 == 0 else 0.45)
        sign = 1.0 if k % 3 else -1.0
        L[d:d + len(sig_mono)] += sig_mono * g * sign
        R[int(d * 1.07):int(d * 1.07) + len(sig_mono)] += sig_mono * g * (-sign)
    L = one_pole_lp(L, 2600.0)
    R = one_pole_lp(R, 2400.0)
    return np.stack([L, R], axis=1)


def wingbeat(dur=1.15, pitch_hz=58.0, distance=0.0):
    """Heavy leather dragon wingstroke: deep air displacement + cloth/leather sweep."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(np.pi * (t / dur) ** 0.72) ** 2.2
    # Low air thump
    freq = pitch_hz * (1.35 - 0.65 * (t / dur))
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    thump = np.sin(phase) * np.exp(-t * 4.5) * 0.65
    # Leathery wind whoosh
    hi_cut = 1400.0 * (1.0 - 0.65 * distance)
    whoosh = bandpass(pink_noise(n), 70.0, hi_cut) * env * 0.55
    # Ribbon flutter accent on downstroke
    flutter = bandpass(RNG.standard_normal(n), 900.0, 2600.0) * (np.sin(2 * np.pi * 16 * t) ** 2) * env * 0.09 * (1.0 - distance)
    sig = thump + whoosh + flutter
    if distance > 0.2:
        return simple_reverb(sig, decay=0.9 + distance * 1.2, wet=0.25 + distance * 0.45)
    return sig


def fire_breath(dur=2.0, bright=1.0):
    """Cel-anime dragon forge-fire ribbon: deep furnace roar + crackling sparks."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    attack = np.minimum(1.0, t / 0.16) ** 0.8
    release = np.minimum(1.0, (dur - t) / 0.55) ** 1.4
    env = attack * release
    roar = bandpass(pink_noise(n), 60.0, 520.0 + 900.0 * bright) * env * 0.85
    hiss = bandpass(RNG.standard_normal(n), 1400.0, 4800.0) * env * (0.28 * bright)
    # Crackles
    crackle_imp = (RNG.random(n) < 0.0028).astype(np.float64) * RNG.uniform(0.3, 1.0, n)
    crackle = bandpass(crackle_imp, 2000.0, 7000.0) * env * 2.8
    return simple_reverb(roar + hiss + crackle, decay=1.1, wet=0.28)


def dragon_call(dur=2.4, f0=146.83, distance=0.0):
    """Resonant mythic dragon voice (D-pentatonic harmonics + brass/cello formants, never synth-harsh)."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = (np.minimum(1.0, t / 0.35) ** 1.2) * (np.minimum(1.0, (dur - t) / 0.75) ** 1.6)
    # Expressive pitch arch: rise then noble fall
    f_curve = f0 * (0.94 + 0.14 * np.sin(np.pi * (t / dur) ** 0.75) + 0.008 * np.sin(2 * np.pi * 4.8 * t))
    ph = 2.0 * np.pi * np.cumsum(f_curve) / SR
    raw = (
        0.55 * np.sin(ph)
        + 0.38 * np.sin(2.0 * ph + 0.2)
        + 0.24 * np.sin(3.0 * ph)
        + 0.14 * np.sin(1.5 * ph)  # fifth overtone
        + 0.12 * np.sin(0.5 * ph)  # deep chest sub-octave
    )
    # Breath noise mixed into throat
    breath = bandpass(pink_noise(n), f0 * 0.8, f0 * 5.0) * 0.22
    voiced = (raw + breath) * env
    # Formant sculpting
    f_cut = 1600.0 * (1.0 - 0.55 * distance)
    sculpted = bandpass(voiced, 75.0, f_cut)
    return simple_reverb(sculpted, decay=1.4 + distance * 2.2, wet=0.35 + distance * 0.45)


def lightning_thunder(dur=3.4):
    """Sharp close crack + rolling deep storm thunder."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    crack = bandpass(RNG.standard_normal(n), 800.0, 6500.0) * np.exp(-t * 26.0) * 1.15
    boom = bandpass(pink_noise(n), 28.0, 260.0) * (np.exp(-t * 1.4) + 0.55 * np.exp(-((t - 0.42) ** 2) / 0.08))
    rumble = bandpass(pink_noise(n), 35.0, 180.0) * np.exp(-t * 0.75) * (0.6 + 0.4 * np.sin(2 * np.pi * 2.3 * t))
    return simple_reverb(crack + boom * 0.9 + rumble * 0.65, decay=1.9, wet=0.4)


def shape_score():
    raw = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", "audio/music/take2_intimate.mp3", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    )
    st = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
    out = np.zeros((N, 2), dtype=np.float64)
    m = min(len(st), N)
    out[:m] = st[:m]

    t = np.arange(N) / SR
    # Smooth dramatic gain envelope
    gain = np.ones(N, dtype=np.float64)
    # Soft dawn fade-in
    gain *= np.clip(t / 1.4, 0.0, 1.0) ** 0.8
    # Gentle lift in Dawn after waking (4-13s)
    gain *= 1.0 + 0.25 * np.clip((t - 4.0) / 6.0, 0.0, 1.0) * (1.0 - np.clip((t - 13.0) / 1.0, 0.0, 1.0))
    # Dusk decrescendo into true digital silence at 42.50 s
    dusk_fade = 1.0 - np.clip((t - 38.5) / 3.92, 0.0, 1.0) ** 1.3
    hard_cut_mask = np.where((t >= SILENCE_START - 0.04) & (t < SILENCE_END), 0.0, 1.0)
    # Micro 15ms de-click ramp right before silence & coming out of silence
    pre_ramp = np.clip((SILENCE_START - t) / 0.025, 0.0, 1.0)
    post_ramp = np.clip((t - SILENCE_END) / 1.6, 0.0, 1.0) ** 1.4
    dusk_env = np.where(t < SILENCE_START, np.minimum(dusk_fade, pre_ramp), np.where(t < SILENCE_END, 0.0, post_ramp))
    gain = np.where(t < 38.5, gain, dusk_env)
    # Radiant Night finale swell (+5 dB ~ 1.78x)
    night_boost = 1.0 + 0.82 * np.clip((t - 46.8) / 2.2, 0.0, 1.0)
    gain *= night_boost
    # Graceful end fade-out
    gain *= np.clip((DUR - t) / 2.4, 0.0, 1.0) ** 1.2

    out *= gain[:, None]
    # Hard guarantee exact zeros in the digital silence window
    s0, s1 = int(SILENCE_START * SR), int(SILENCE_END * SR)
    out[s0:s1] = 0.0
    write_wav("audio/score_shaped.wav", out)
    print("wrote audio/score_shaped.wav")


def build_sfx():
    sfx = np.zeros((N, 2), dtype=np.float64)

    # --- Movement I: Dawn (0 - 13s) ---
    # Deep volcanic crater stirring rumble (2.2 - 6.0s)
    n_r = int(4.0 * SR)
    tr = np.linspace(0, 4.0, n_r, endpoint=False)
    rumble = bandpass(pink_noise(n_r), 26.0, 130.0) * np.sin(np.pi * tr / 4.0) ** 1.5
    add_stereo(sfx, 2.2, rumble, gain=0.42, pan=-0.1)
    # Waking breath & stone snow slide
    add_stereo(sfx, 3.6, fire_breath(1.6, bright=0.45), gain=0.22, pan=-0.05)
    add_stereo(sfx, 5.2, dragon_call(2.4, f0=110.0, distance=0.25), gain=0.32, pan=0.0)
    # Heavy unfurling wingbeats rising into dawn
    for wt, p, g in [(6.2, -0.15, 0.50), (8.0, 0.05, 0.56), (9.8, 0.15, 0.52), (11.5, 0.25, 0.44)]:
        add_stereo(sfx, wt, wingbeat(1.3, 52.0, distance=0.15), gain=g, pan=p)

    # --- Movement II: Morning High Pass (13 - 25s) ---
    for wt, p, d, g in [
        (13.4, -0.45, 0.45, 0.34), (15.6, -0.1, 0.35, 0.38), (17.8, 0.35, 0.30, 0.40),
        (19.9, 0.15, 0.05, 0.58), (21.5, 0.0, 0.0, 0.65), (23.1, -0.1, 0.2, 0.55),
    ]:
        add_stereo(sfx, wt, wingbeat(1.15, 56.0, distance=d), gain=g, pan=p)

    # --- Movement III: Storm Squall & Breakthrough (25 - 37s) ---
    # Storm wind bed strictly inside clouds (24.5 - 32.8s)
    n_st = int(8.6 * SR)
    ts = np.linspace(0, 8.6, n_st, endpoint=False)
    storm_env = np.minimum(1.0, ts / 1.2) * np.minimum(1.0, (8.6 - ts) / 0.9)
    storm_L = bandpass(pink_noise(n_st), 65.0, 520.0) * storm_env * 0.26
    storm_R = bandpass(pink_noise(n_st), 75.0, 480.0) * storm_env * 0.26
    add_stereo(sfx, 24.4, np.stack([storm_L, storm_R], axis=1), gain=1.0)
    for wt in (25.8, 27.6, 29.4, 31.0):
        add_stereo(sfx, wt, wingbeat(1.0, 62.0, distance=0.1), gain=0.52, pan=RNG.uniform(-0.25, 0.25))
    # Exact Lightning strikes matching Blender keyframes (26.8s, 29.1s, 30.8s)
    add_stereo(sfx, 26.8, lightning_thunder(3.0), gain=0.62, pan=-0.35)
    add_stereo(sfx, 29.1, lightning_thunder(2.8), gain=0.68, pan=0.40)
    add_stereo(sfx, 30.8, lightning_thunder(3.2), gain=0.72, pan=-0.15)
    # 32.1s Cloud-ceiling breakthrough burst + triumphant ember flame arc
    add_stereo(sfx, 32.0, wingbeat(1.5, 44.0, distance=0.0), gain=0.75, pan=0.0)
    add_stereo(sfx, 32.6, fire_breath(2.8, bright=1.1), gain=0.58, pan=0.08)
    add_stereo(sfx, 33.4, dragon_call(2.4, f0=164.81, distance=0.15), gain=0.42, pan=0.0)

    # --- Movement IV: Dusk Call & Hard Cut on Digital Silence (37 - 47s) ---
    # Heavy stone perch settle
    add_stereo(sfx, 37.3, wingbeat(1.1, 46.0, distance=0.1), gain=0.46, pan=-0.2)
    # Soft lantern ignition breath
    add_stereo(sfx, 38.6, fire_breath(1.6, bright=0.65), gain=0.38, pan=-0.12)
    # Haunting dusk call across chasm (40.0 - 42.1s)
    add_stereo(sfx, 39.8, dragon_call(2.3, f0=146.83, distance=0.35), gain=0.46, pan=-0.05)
    # Three distant horizon answering calls after digital silence (45.3s, 45.9s, 46.5s)
    add_stereo(sfx, 45.3, dragon_call(1.9, f0=220.0, distance=0.85), gain=0.28, pan=-0.65)
    add_stereo(sfx, 45.9, dragon_call(2.0, f0=174.61, distance=0.82), gain=0.28, pan=0.55)
    add_stereo(sfx, 46.5, dragon_call(1.8, f0=293.66, distance=0.78), gain=0.26, pan=0.12)

    # --- Movement V: Night Flight of Lanterns (47 - 60s) ---
    # Three companions sweeping past camera (Gale, Bramble, Spark)
    add_stereo(sfx, 47.8, wingbeat(1.1, 74.0, distance=0.2), gain=0.46, pan=-0.55)
    add_stereo(sfx, 49.5, wingbeat(1.3, 48.0, distance=0.15), gain=0.52, pan=0.50)
    add_stereo(sfx, 51.0, wingbeat(0.85, 92.0, distance=0.2), gain=0.40, pan=-0.20)
    add_stereo(sfx, 51.3, fire_breath(1.6, bright=0.95), gain=0.34, pan=0.25)
    # Joyful harmonized flight calls & mountain beacon ignitions
    add_stereo(sfx, 52.4, dragon_call(2.5, f0=220.0, distance=0.45), gain=0.32, pan=-0.35)
    add_stereo(sfx, 53.6, fire_breath(2.6, bright=0.85), gain=0.44, pan=0.0)
    add_stereo(sfx, 54.4, dragon_call(2.8, f0=146.83, distance=0.50), gain=0.36, pan=0.20)
    add_stereo(sfx, 55.6, wingbeat(1.4, 54.0, distance=0.45), gain=0.34, pan=0.05)

    # HARD GUARANTEE: exact digital silence 42.50s - 45.10s (15ms micro-ramp before cut)
    s0, s1 = int(SILENCE_START * SR), int(SILENCE_END * SR)
    ramp_n = int(0.025 * SR)
    sfx[s0 - ramp_n:s0] *= np.linspace(1.0, 0.0, ramp_n)[:, None]
    sfx[s0:s1] = 0.0

    # Gentle end fade
    end_n = int(1.8 * SR)
    sfx[N - end_n:N] *= np.linspace(1.0, 0.0, end_n)[:, None]

    write_wav("audio/sfx.wav", sfx)
    print("wrote audio/sfx.wav")


if __name__ == "__main__":
    shape_score()
    build_sfx()
