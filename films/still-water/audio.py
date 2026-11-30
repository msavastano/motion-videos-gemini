#!/usr/bin/env python3
"""Still Water — deterministic procedural foley & coastal ambience generator.

Synthesizes audio/ambient_foley.wav (120.0 s, 48 kHz stereo 16-bit PCM) aligned
to beats.json and plan.json, with 5 deliberate breathing pockets of near-silence (*ma*).
Run from films/still-water/: python audio.py
"""
import json
import math
import wave
from pathlib import Path

import numpy as np

SR = 48000
DUR = 120.0
N = int(round(DUR * SR))
SEED = 20261124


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
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    h = 1.0 / np.sqrt(1.0 + (freqs / max(fc, 1.0)) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * h, n=len(x))


def bandpass(x, f_lo, f_hi):
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    h = (1.0 / np.sqrt(1.0 + (f_lo / np.maximum(freqs, 1e-3)) ** 4)) * (
        1.0 / np.sqrt(1.0 + (freqs / max(f_hi, 1.0)) ** 4)
    )
    return np.fft.irfft(np.fft.rfft(x) * h, n=len(x))


def pink_noise(rng, length):
    w = rng.standard_normal(length)
    freqs = np.fft.rfftfreq(length, 1.0 / SR)
    scale = 1.0 / np.maximum(freqs, 16.0) ** 0.55
    scale[0] = 0.0
    y = np.fft.irfft(np.fft.rfft(w) * scale, n=length)
    return y / (np.std(y) + 1e-9)


def cos_fade_window(t_arr, t0, t1, fade_in=0.6, fade_out=0.6):
    if t1 <= t0:
        return np.zeros_like(t_arr)
    fi = max(fade_in, 1e-4)
    fo = max(fade_out, 1e-4)
    up = np.clip((t_arr - t0) / fi, 0.0, 1.0)
    dn = np.clip((t1 - t_arr) / fo, 0.0, 1.0)
    up = 0.5 - 0.5 * np.cos(math.pi * up)
    dn = 0.5 - 0.5 * np.cos(math.pi * dn)
    return np.where((t_arr >= t0) & (t_arr <= t1), up * dn, 0.0)


def smooth_dip(t_arr, t0, t1, depth=0.05, ramp=0.5):
    """Smooth cosine duck/ma pocket: 1.0 outside, `depth` inside [t0+ramp, t1-ramp]."""
    in_r = np.clip((t_arr - t0) / max(ramp, 1e-4), 0.0, 1.0)
    out_r = np.clip((t1 - t_arr) / max(ramp, 1e-4), 0.0, 1.0)
    in_s = 0.5 - 0.5 * np.cos(math.pi * in_r)
    out_s = 0.5 - 0.5 * np.cos(math.pi * out_r)
    pocket = np.where((t_arr >= t0) & (t_arr <= t1), in_s * out_s, 0.0)
    return 1.0 - (1.0 - depth) * pocket


def add_stereo(buf, t0, sig, gain=1.0, pan=0.0):
    i0 = int(round(t0 * SR))
    if i0 >= N:
        return
    if sig.ndim == 1:
        ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
        st = np.stack([sig * math.cos(ang), sig * math.sin(ang)], axis=1)
    else:
        st = sig
    src_s = max(0, -i0)
    dst_s = max(0, i0)
    count = min(len(st) - src_s, N - dst_s)
    if count > 0:
        buf[dst_s : dst_s + count] += st[src_s : src_s + count] * gain


def simple_reverb(sig_mono, decay=1.4, wet=0.35, lp_hz=2400.0):
    taps = [0.029, 0.047, 0.073, 0.109, 0.163, 0.227, 0.311, 0.431, 0.587, 0.787]
    pad = int(max(decay * 1.6, taps[-1] * 1.15) * SR) + 64
    out_len = len(sig_mono) + pad
    L = np.zeros(out_len, dtype=np.float64)
    R = np.zeros(out_len, dtype=np.float64)
    dry = 1.0 - wet * 0.45
    L[: len(sig_mono)] = sig_mono * dry
    R[: len(sig_mono)] = sig_mono * dry
    for k, dt in enumerate(taps):
        d = int(dt * SR)
        g = wet * math.exp(-dt / max(decay, 0.08)) * (0.52 if k % 2 == 0 else 0.44)
        sign = 1.0 if k % 3 else -1.0
        n_l = min(len(sig_mono), out_len - d)
        if n_l > 0:
            L[d : d + n_l] += sig_mono[:n_l] * g * sign
        d_r = int(d * 1.08)
        n_r = min(len(sig_mono), out_len - d_r)
        if n_r > 0:
            R[d_r : d_r + n_r] += sig_mono[:n_r] * g * (-sign)
    return np.stack([one_pole_lp(L, lp_hz), one_pole_lp(R, lp_hz * 0.94)], axis=1)


def snap_to(t_target, grid, max_shift=0.5):
    if not grid:
        return t_target
    best = min(grid, key=lambda x: abs(x - t_target))
    return best if abs(best - t_target) <= max_shift else t_target


# --- Procedural Sound Sculptors ---

def make_water_lapping(rng, dur, bright=1.0):
    """Gentle water lapping against weathered wooden pilings (no harsh surf)."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    # Slow balanced wave swells
    swell_l = 0.68 + 0.32 * np.sin(2 * math.pi * 0.34 * t + 0.4) * np.sin(2 * math.pi * 0.13 * t + 0.9)
    swell_r = 0.68 + 0.32 * np.sin(2 * math.pi * 0.35 * t + 0.9) * np.sin(2 * math.pi * 0.12 * t + 0.4)
    hi_cut = 520.0 + 750.0 * bright
    bed_l = bandpass(pink_noise(rng, n), 65.0, hi_cut) * swell_l * 0.32
    bed_r = bandpass(pink_noise(rng, n), 70.0, hi_cut * 0.95) * swell_r * 0.32
    # Soft piling droplets / wood-lap ticks
    laps_l = np.zeros(n, dtype=np.float64)
    laps_r = np.zeros(n, dtype=np.float64)
    cursor = 0.4
    while cursor < dur - 0.6:
        idx = int(cursor * SR)
        dlen = int(0.28 * SR)
        if idx + dlen < n:
            td = np.linspace(0, 0.28, dlen, endpoint=False)
            f0 = rng.uniform(240.0, 520.0) * (0.85 + 0.25 * bright)
            bubble = np.sin(2 * math.pi * (f0 + 180.0 * td) * td) * np.exp(-td * 22.0) * 0.08
            splash = bandpass(rng.standard_normal(dlen), 190.0, 950.0 * bright) * np.exp(-td * 16.0) * 0.24
            sig = bubble + splash
            pan = rng.uniform(-0.35, 0.35)
            laps_l[idx : idx + dlen] += sig * (0.6 - pan * 0.30)
            laps_r[idx : idx + dlen] += sig * (0.6 + pan * 0.30)
        cursor += rng.uniform(0.9, 2.2)
    return np.stack([bed_l + laps_l, bed_r + laps_r], axis=1)


def make_coastal_wind(rng, dur, f_lo=90.0, f_hi=460.0, gust_hz=0.14):
    """Distant coastal mist and seasonal wind bed (decorrelated stereo pink noise)."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    mod_l = 0.72 + 0.28 * np.sin(2 * math.pi * gust_hz * t + 0.3) * (0.75 + 0.25 * np.sin(2 * math.pi * 0.05 * t))
    mod_r = 0.72 + 0.28 * np.sin(2 * math.pi * (gust_hz * 1.03) * t + 0.8) * (0.75 + 0.25 * np.cos(2 * math.pi * 0.04 * t))
    wl = bandpass(pink_noise(rng, n), f_lo, f_hi) * mod_l * 0.30
    wr = bandpass(pink_noise(rng, n), f_lo * 1.03, f_hi * 0.97) * mod_r * 0.30
    return np.stack([wl, wr], axis=1)


def paper_fold_gesture(rng, dur=0.38, crisp=1.0):
    """Close-miked tactile paper folding rustle + gentle finger crease press."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = (np.minimum(1.0, t / 0.03) ** 0.7) * np.exp(-t * (5.2 if crisp > 0.7 else 7.5))
    # Fiber rustle (crisp dry rag paper)
    fibers = bandpass(rng.standard_normal(n), 1100.0, 4400.0) * env * 0.42 * crisp
    # Subtle micro-crinkle envelope modulation
    crinkle_mod = 0.65 + 0.35 * np.sin(2 * math.pi * 24.0 * t + rng.uniform(0, 6.28))
    # Warm thumb/palm paper thump
    palm = bandpass(pink_noise(rng, n), 110.0, 320.0) * np.exp(-t * 18.0) * 0.32
    return fibers * crinkle_mod + palm


def timber_creak(rng, dur=0.75, pitch=95.0):
    """Weathered jetty piling or wooden skiff timber groan."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(math.pi * (t / dur) ** 0.65) ** 1.6
    # Stick-slip impulse pulses
    rate = rng.uniform(22.0, 38.0)
    imp = np.maximum(0.0, np.sin(2 * math.pi * rate * t + 1.5 * np.sin(2 * math.pi * 3.1 * t))) ** 8
    body = (
        0.55 * np.sin(2 * math.pi * pitch * t)
        + 0.35 * np.sin(2 * math.pi * (pitch * 2.13) * t)
        + 0.20 * np.sin(2 * math.pi * (pitch * 3.41) * t)
    )
    grain = bandpass(pink_noise(rng, n), 240.0, 1100.0)
    sig = (body * 0.45 + grain * 0.75) * (0.25 + 0.75 * imp) * env
    return simple_reverb(sig, decay=0.85, wet=0.30, lp_hz=1500.0)


def oar_stroke(rng, distance=0.2):
    """Wooden oarlock clack + smooth mist-veiled water pull."""
    dur = 1.45
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    # Oarlock wood tap at t=0.04s
    lock = bandpass(rng.standard_normal(n), 280.0, 950.0) * np.exp(-np.maximum(0.0, t - 0.04) * 32.0) * (t >= 0.04) * 0.25
    # Water pull sweep peaking around t=0.35s
    w_env = np.sin(math.pi * np.clip(t / 1.1, 0.0, 1.0)) ** 2.0
    hi = 1500.0 * (1.0 - 0.65 * distance)
    water = bandpass(pink_noise(rng, n), 95.0, hi) * w_env * 0.55
    sig = (lock + water) * (1.0 - 0.48 * distance)
    return simple_reverb(sig, decay=0.8 + distance * 1.1, wet=0.25 + distance * 0.45, lp_hz=1800.0 * (1.0 - 0.45 * distance))


def autumn_leaf_skitter(rng, dur=2.2, pan_start=-0.6, pan_end=0.6):
    """Seeded dry sepia leaves skittering across timber & water in gusts."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(math.pi * (t / dur)) ** 1.4
    # Granular dry leaf micro-bursts
    imp = (rng.random(n) < 0.0045).astype(np.float64) * rng.uniform(0.3, 1.0, n)
    rustle = bandpass(imp, 1600.0, 5200.0) * 3.2 + bandpass(pink_noise(rng, n), 1200.0, 3800.0) * 0.16
    sig = rustle * env
    pan = np.linspace(pan_start, pan_end, n)
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.stack([sig * np.cos(ang), sig * np.sin(ang)], axis=1)


def lantern_set_down(rng):
    """Wooden lantern base resting softly on a weathered jetty piling + faint brass clink."""
    dur = 0.45
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    wood = (
        np.sin(2 * math.pi * (115.0 + 45.0 * np.exp(-t * 45.0)) * t) * np.exp(-t * 22.0) * 0.45
        + bandpass(pink_noise(rng, n), 180.0, 720.0) * np.exp(-t * 36.0) * 0.35
    )
    glass = (
        np.sin(2 * math.pi * 1680.0 * t) * 0.06 + np.sin(2 * math.pi * 2430.0 * t) * 0.04
    ) * np.exp(-np.maximum(0.0, t - 0.025) * 18.0) * (t >= 0.025)
    return simple_reverb(wood + glass, decay=0.6, wet=0.22, lp_hz=1800.0)


def snow_footstep(rng):
    """Muffled cold snow crunch under a soft winter boot."""
    dur = 0.24
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    heel = bandpass(pink_noise(rng, n), 75.0, 260.0) * np.exp(-t * 22.0) * 0.55
    crystal = bandpass(rng.standard_normal(n), 1000.0, 2500.0) * np.sin(math.pi * np.clip(t / 0.16, 0.0, 1.0)) * np.exp(-t * 14.0) * 0.30
    return one_pole_lp(heel + crystal, 2200.0)


def thaw_drip(rng):
    """Spring thaw melting ice droplet ping in open mist."""
    dur = 0.35
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    f0 = rng.uniform(920.0, 1650.0)
    ping = np.sin(2 * math.pi * (f0 + 520.0 * t) * t) * np.exp(-t * 24.0) * 0.26
    return simple_reverb(ping, decay=1.35, wet=0.55, lp_hz=2600.0)


def distant_geese(rng):
    """Soft, distant wind-carried goose calls across vast spring sky."""
    dur = 2.6
    n = int(dur * SR)
    sig = np.zeros(n, dtype=np.float64)
    offsets = [0.05, 0.34, 0.72, 1.15]
    for k, off in enumerate(offsets):
        i0 = int(off * SR)
        clen = int(0.24 * SR)
        if i0 + clen >= n:
            continue
        tc = np.linspace(0, 0.24, clen, endpoint=False)
        f0 = rng.uniform(430.0, 590.0) * (1.0 - 0.18 * (tc / 0.24))
        ph = 2 * math.pi * np.cumsum(f0) / SR
        honk = (0.65 * np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.15 * np.sin(3 * ph))
        honk = bandpass(honk, 380.0, 1150.0)
        env = np.sin(math.pi * (tc / 0.24)) ** 1.3
        sig[i0 : i0 + clen] += honk * env * (0.20 if k % 2 == 0 else 0.14)
    return simple_reverb(sig, decay=2.0, wet=0.72, lp_hz=1200.0)


def elder_step_and_cane(rng):
    """Pair of soft boot step + weathered oak cane tap on hollow jetty timber."""
    dur = 0.65
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    # Soft boot sole at t=0.0
    boot = (
        bandpass(pink_noise(rng, n), 70.0, 220.0) * np.exp(-t * 24.0) * 0.35
        + np.sin(2 * math.pi * 92.0 * t) * np.exp(-t * 26.0) * 0.22
    )
    # Wooden cane tap at t=0.22s
    tc = np.maximum(0.0, t - 0.22)
    mask = (t >= 0.22).astype(np.float64)
    cane_click = bandpass(rng.standard_normal(n), 420.0, 1550.0) * np.exp(-tc * 65.0) * mask * 0.45
    deck_res = (np.sin(2 * math.pi * 138.0 * tc) + 0.5 * np.sin(2 * math.pi * 212.0 * tc)) * np.exp(-tc * 19.0) * mask * 0.28
    return simple_reverb(boot + cane_click + deck_res, decay=0.65, wet=0.28, lp_hz=1850.0)


def silt_footstep(rng):
    """Damp wet-silt footstep on receded tidal flat (no splash, no wood)."""
    dur = 0.22
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    squish = bandpass(pink_noise(rng, n), 130.0, 740.0) * np.sin(math.pi * np.clip(t / 0.18, 0.0, 1.0)) * np.exp(-t * 14.0) * 0.42
    thud = np.sin(2 * math.pi * 88.0 * t) * np.exp(-t * 25.0) * 0.24
    return squish + thud


def hull_bow_touch(rng):
    """Hand resting gently on the scarred weathered bow of the stranded rowboat."""
    dur = 0.55
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    thump = (np.sin(2 * math.pi * 104.0 * t) * 0.45 + np.sin(2 * math.pi * 168.0 * t) * 0.22) * np.exp(-t * 14.0)
    palm = bandpass(pink_noise(rng, n), 240.0, 980.0) * np.exp(-t * 24.0) * 0.26
    return simple_reverb(thump + palm, decay=0.85, wet=0.35, lp_hz=1400.0)


def shallow_water_step(rng):
    """Light reflective water shimmer step during reunion walk into mirror horizon."""
    dur = 0.45
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    shimmer = bandpass(pink_noise(rng, n), 280.0, 1550.0) * np.sin(math.pi * np.clip(t / 0.35, 0.0, 1.0)) * np.exp(-t * 8.5) * 0.22
    return simple_reverb(shimmer, decay=1.4, wet=0.55, lp_hz=1800.0)


def build():
    rng = np.random.default_rng(SEED)
    beats_data = json.loads(Path("beats.json").read_text(encoding="utf-8"))
    beats = beats_data.get("beats", [])
    hits = beats_data.get("hits", [])
    downbeats = beats_data.get("downbeats", [])

    buf = np.zeros((N, 2), dtype=np.float64)
    t = np.arange(N, dtype=np.float64) / SR

    # =========================================================================
    # 1. CONTINUOUS SEASONAL AMBIENCE LAYERS (Water & Coastal Mist/Wind)
    # =========================================================================
    # Act I Water Lapping (0 - 23.2s; ducked subtly in s02 7.2-13.5s, fading into Pocket 2)
    w_act1 = make_water_lapping(rng, 24.0, bright=0.85)
    env_w1 = cos_fade_window(t[: int(24.0 * SR)], 0.0, 23.2, fade_in=0.7, fade_out=1.8)
    env_w1 *= smooth_dip(t[: int(24.0 * SR)], 7.1, 13.6, depth=0.32, ramp=0.45)
    add_stereo(buf, 0.0, w_act1 * env_w1[:, None], gain=0.68)

    # Act II Autumn Water + Swelling Coastal Gusts (24.0 - 41.0s)
    w_aut = make_water_lapping(rng, 17.5, bright=1.05)
    env_wa = cos_fade_window(t[: len(w_aut)], 0.0, 17.2, fade_in=0.9, fade_out=1.0)
    add_stereo(buf, 23.8, w_aut * env_wa[:, None], gain=0.62)

    wind_aut = make_coastal_wind(rng, 17.5, f_lo=130.0, f_hi=960.0, gust_hz=0.18)
    add_stereo(buf, 23.8, wind_aut * env_wa[:, None], gain=0.72)

    # Act II Winter Dark Water + Thin Cold Wind (41.0 - 57.5s -> Pocket 3 hush 53.5-57.5s)
    w_win = make_water_lapping(rng, 16.5, bright=0.45)
    env_ww = cos_fade_window(t[: len(w_win)], 0.0, 15.2, fade_in=0.9, fade_out=2.2)
    env_ww *= smooth_dip(t[: len(w_win)], 12.2, 16.5, depth=0.05, ramp=1.2)
    add_stereo(buf, 41.0, w_win * env_ww[:, None], gain=0.44)

    wind_win = make_coastal_wind(rng, 16.5, f_lo=170.0, f_hi=720.0, gust_hz=0.12)
    add_stereo(buf, 41.0, wind_win * env_ww[:, None], gain=0.58)

    # Act II Spring Thaw Air + Gentle Melt Water (57.5 - 68.0s)
    w_spr = make_water_lapping(rng, 10.8, bright=0.95)
    env_ws = cos_fade_window(t[: len(w_spr)], 0.0, 10.6, fade_in=1.1, fade_out=1.0)
    add_stereo(buf, 57.5, w_spr * env_ws[:, None], gain=0.56)

    wind_spr = make_coastal_wind(rng, 10.8, f_lo=100.0, f_hi=480.0, gust_hz=0.15)
    add_stereo(buf, 57.5, wind_spr * env_ws[:, None], gain=0.48)

    # Act III Jetty Water (68.0 - 76.2s ONLY — recedes completely at tidal flat 76.0s!)
    w_jet = make_water_lapping(rng, 8.6, bright=0.80)
    env_wj = cos_fade_window(t[: len(w_jet)], 0.0, 8.5, fade_in=0.8, fade_out=1.4)
    add_stereo(buf, 68.0, w_jet * env_wj[:, None], gain=0.52)

    # Act III Open Tidal-Flat Coastal Air (68.0 - 110.0s; Pocket 4 hush 89.0-92.8s)
    wind_flat = make_coastal_wind(rng, 42.2, f_lo=75.0, f_hi=340.0, gust_hz=0.09)
    t_flat = t[: len(wind_flat)]
    env_wf = cos_fade_window(t_flat, 0.0, 42.1, fade_in=0.8, fade_out=1.2)
    env_wf *= smooth_dip(t_flat, 20.8, 25.0, depth=0.05, ramp=0.9)  # 88.8-93.0s Pocket 4
    # Subtle luminous mist rise during reunion s12-s13 (92.8-108.5s)
    reun_lift = 1.0 + 0.55 * np.exp(-((t_flat - 29.0) ** 2) / 36.0)
    add_stereo(buf, 68.0, wind_flat * (env_wf * reun_lift)[:, None], gain=0.44)

    # Coda Mirror Water + Calm Coastal Air (110.0 - 118.8s -> Pocket 5 silence 118.5-120.0s)
    w_coda = make_water_lapping(rng, 9.0, bright=0.70)
    env_wc = cos_fade_window(t[: len(w_coda)], 0.0, 8.6, fade_in=0.8, fade_out=1.8)
    add_stereo(buf, 110.0, w_coda * env_wc[:, None], gain=0.52)

    wind_coda = make_coastal_wind(rng, 9.0, f_lo=75.0, f_hi=310.0, gust_hz=0.10)
    add_stereo(buf, 110.0, wind_coda * env_wc[:, None], gain=0.32)

    # =========================================================================
    # 2. DISCRETE BEAT-LOCKED NARRATIVE FOLEY
    # =========================================================================
    # Act I s01 (0-7.5s): Distant weathered jetty piling creaks
    for tc, pan in [(3.29, -0.22), (5.96, 0.18)]:
        add_stereo(buf, snap_to(tc, hits), timber_creak(rng, 0.75, 88.0), gain=0.42, pan=pan)

    # Act I s02 (7.5-13.5s): Crisp paper-folding rustles + gentle palm rest
    paper_cues = [
        (8.64, 0.44, 1.08, 1.05, -0.05),
        (9.42, 0.38, 1.02, 0.98, 0.04),
        (11.30, 0.36, 1.10, 1.08, 0.00),
        (12.16, 0.26, 0.65, 0.68, -0.04),
    ]
    for tc, d, cr, g, p in paper_cues:
        add_stereo(buf, snap_to(tc, hits), paper_fold_gesture(rng, dur=d, crisp=cr), gain=g, pan=p)

    # Act I s03 (13.5-21.5s): Skiff gunwale step + 3 receding oar strokes
    add_stereo(buf, snap_to(13.87, hits), timber_creak(rng, 0.65, 108.0), gain=0.46, pan=-0.06)
    for tc, dist, pan, g in [(15.21, 0.15, 0.04, 0.64), (17.37, 0.45, 0.12, 0.54), (19.23, 0.76, 0.18, 0.40)]:
        add_stereo(buf, snap_to(tc, hits), oar_stroke(rng, distance=dist), gain=g, pan=pan)

    # Act II Autumn s04-s05 (24.0-41.0s): Dry autumn leaves + lantern set-down on piling
    leaf_bursts = [
        (24.56, 2.4, -0.65, 0.55, 0.52),
        (27.53, 2.2, -0.45, 0.60, 0.50),
        (32.08, 2.5, -0.55, 0.45, 0.44),
        (35.14, 2.1, 0.10, 0.70, 0.38),
        (38.08, 1.9, -0.35, 0.30, 0.30),
    ]
    for tc, d, p0, p1, g in leaf_bursts:
        t_snap = snap_to(tc, downbeats or hits)
        add_stereo(buf, t_snap, autumn_leaf_skitter(rng, dur=d, pan_start=p0, pan_end=p1), gain=g)

    # Lantern placed onto timber piling in s04 (~30.56s downbeat)
    add_stereo(buf, snap_to(30.56, downbeats), lantern_set_down(rng), gain=0.72, pan=-0.12)

    # Act II Winter s06-s07 (41.0-53.5s): Muffled snow footsteps + faint cold timber settle
    for k, tc in enumerate([41.24, 42.92, 44.45, 45.95]):
        t_snap = snap_to(tc, downbeats)
        add_stereo(buf, t_snap, snow_footstep(rng), gain=0.72 - 0.06 * k, pan=-0.16 + 0.03 * k)
    add_stereo(buf, snap_to(50.50, downbeats), timber_creak(rng, 0.80, 78.0), gain=0.34, pan=0.20)

    # Act II Spring Thaw s08 (57.5-68.0s): Melting ice drips + distant soft goose calls
    for tc, pan in [(58.43, -0.32), (60.14, 0.25), (61.99, -0.15), (63.17, 0.38)]:
        add_stereo(buf, snap_to(tc, beats), thaw_drip(rng), gain=0.44, pan=pan)
    add_stereo(buf, snap_to(61.60, downbeats), distant_geese(rng), gain=0.68, pan=-0.28)
    add_stereo(buf, snap_to(64.74, downbeats), distant_geese(rng), gain=0.56, pan=0.28)

    # Act III Elder Jetty Walk s09 (68.0-76.0s): Slow frail boot step + wooden cane taps
    cane_times = [68.68, 70.38, 71.96, 73.53, 75.21]
    for k, tc in enumerate(cane_times):
        t_snap = snap_to(tc, beats)
        add_stereo(buf, t_snap, elder_step_and_cane(rng), gain=0.86, pan=-0.22 + 0.06 * k)

    # Act III Receded Tidal Flat s10 (76.0-84.5s): Wet silt footsteps (zero water splash)
    for k, tc in enumerate([77.59, 79.24, 80.91, 82.50, 83.94]):
        t_snap = snap_to(tc, downbeats)
        add_stereo(buf, t_snap, silt_footstep(rng), gain=0.84 - 0.05 * k, pan=-0.10 + 0.04 * k)

    # Act III Rowboat Curl s11 (84.5-89.0s -> Pocket 4 hush 89.0-92.8s): Bow touch + hull creak
    add_stereo(buf, snap_to(85.59, downbeats), hull_bow_touch(rng), gain=0.84, pan=0.05)
    add_stereo(buf, snap_to(87.09, downbeats), timber_creak(rng, 0.85, 92.0), gain=0.62, pan=0.02)
    add_stereo(buf, snap_to(88.42, hits), paper_fold_gesture(rng, dur=0.32, crisp=0.45), gain=0.42, pan=0.0)

    # Act III Reunion & Walk Into Light s12-s13 (92.8-108.5s): Gentle cloth rise + shallow mirror-water steps
    add_stereo(buf, snap_to(96.99, hits), paper_fold_gesture(rng, dur=0.36, crisp=0.40), gain=0.40, pan=0.0)
    for k, tc in enumerate([102.38, 103.97, 105.48, 106.97]):
        t_snap = snap_to(tc, downbeats)
        add_stereo(buf, t_snap, shallow_water_step(rng), gain=0.58 - 0.06 * k, pan=-0.04 + 0.02 * k)

    # Coda s14 (110.0-118.5s): Feather-light paper boat on mirror water whisper
    add_stereo(buf, snap_to(113.96, hits), paper_fold_gesture(rng, dur=0.42, crisp=0.55), gain=0.36, pan=0.16)

    # =========================================================================
    # 3. GLOBAL SILENCE POCKETS (*MA*) & ARCHIVAL FADEOUT SAFETY RAMP
    # =========================================================================
    # Pocket 2 (21.5-24.0s), Pocket 3 (53.5-57.5s), Pocket 4 (89.0-92.8s)
    master_ma = np.ones(N, dtype=np.float64)
    master_ma *= smooth_dip(t, 21.5, 24.0, depth=0.04, ramp=0.55)
    master_ma *= smooth_dip(t, 53.5, 57.5, depth=0.05, ramp=0.75)
    master_ma *= smooth_dip(t, 89.0, 92.8, depth=0.04, ramp=0.65)
    # Pocket 5 (118.5-120.0s): Smooth cosine fade to exact digital 0.0 at 119.0-120.0s
    fade_end = np.clip((119.0 - t) / 1.4, 0.0, 1.0)
    fade_end = 0.5 - 0.5 * np.cos(math.pi * fade_end)
    master_ma *= fade_end

    buf *= master_ma[:, None]
    # Hard guarantee exact zeros over final 1.0s archival paper fadeout (119.0-120.0s)
    buf[int(119.0 * SR) :] = 0.0

    # Gentle soft-knee safety ceiling & clean level staging (~-22 to -20 LUFS)
    buf = np.tanh(buf * 1.15) * 0.72
    write_wav("audio/ambient_foley.wav", buf)
    rms_db = 20.0 * math.log10(float(np.sqrt(np.mean(buf ** 2))) + 1e-12)
    pk_db = 20.0 * math.log10(float(np.max(np.abs(buf))) + 1e-12)
    print(f"wrote audio/ambient_foley.wav ({DUR:.1f}s, rms={rms_db:.1f} dBFS, peak={pk_db:.1f} dBFS)")


if __name__ == "__main__":
    build()
