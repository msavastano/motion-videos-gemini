#!/usr/bin/env python3
"""The Long Shore — deterministic procedural coastal ambience & foley synthesizer.

Synthesizes audio/ambient_foley.wav (120.0 s, 48 kHz stereo 16-bit PCM) aligned
to beats.json and exact src/film.js animation timings, with 5 deliberate breathing
pockets of near-silence (*ma*).
Run from films/the-long-shore/: python audio.py
"""
import json
import math
import wave
from pathlib import Path

import numpy as np

SR = 48000
DUR = 120.0
N = int(round(DUR * SR))
SEED = 20261125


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


def snap_to(t_target, grid, max_shift=0.38):
    if not grid:
        return t_target
    best = min(grid, key=lambda x: abs(x - t_target))
    return best if abs(best - t_target) <= max_shift else t_target


# --- Procedural Sound Sculptors ---

def make_bay_water(rng, dur, bright=1.0):
    """Gentle coastal bay water lapping along the embankment."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    swell_l = 0.68 + 0.32 * np.sin(2 * math.pi * 0.32 * t + 0.3) * np.sin(2 * math.pi * 0.12 * t + 0.9)
    swell_r = 0.68 + 0.32 * np.sin(2 * math.pi * 0.33 * t + 0.8) * np.sin(2 * math.pi * 0.11 * t + 0.4)
    hi_cut = 480.0 + 680.0 * bright
    bed_l = bandpass(pink_noise(rng, n), 65.0, hi_cut) * swell_l * 0.30
    bed_r = bandpass(pink_noise(rng, n), 70.0, hi_cut * 0.95) * swell_r * 0.30
    laps_l = np.zeros(n, dtype=np.float64)
    laps_r = np.zeros(n, dtype=np.float64)
    cursor = 0.35
    while cursor < dur - 0.5:
        idx = int(cursor * SR)
        dlen = int(0.28 * SR)
        if idx + dlen < n:
            td = np.linspace(0, 0.28, dlen, endpoint=False)
            f0 = rng.uniform(230.0, 480.0) * (0.85 + 0.25 * bright)
            bubble = np.sin(2 * math.pi * (f0 + 170.0 * td) * td) * np.exp(-td * 22.0) * 0.07
            splash = bandpass(rng.standard_normal(dlen), 185.0, 900.0 * bright) * np.exp(-td * 16.0) * 0.21
            sig = bubble + splash
            pan = rng.uniform(-0.35, 0.35)
            laps_l[idx : idx + dlen] += sig * (0.6 - pan * 0.30)
            laps_r[idx : idx + dlen] += sig * (0.6 + pan * 0.30)
        cursor += rng.uniform(0.85, 2.15)
    return np.stack([bed_l + laps_l, bed_r + laps_r], axis=1)


def make_coastal_wind(rng, dur, f_lo=90.0, f_hi=480.0, gust_hz=0.14):
    """Balanced decorrelated coastal mist and seasonal wind bed."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    mod_l = 0.72 + 0.28 * np.sin(2 * math.pi * gust_hz * t + 0.3) * (0.75 + 0.25 * np.sin(2 * math.pi * 0.05 * t))
    mod_r = 0.72 + 0.28 * np.sin(2 * math.pi * (gust_hz * 1.03) * t + 0.8) * (0.75 + 0.25 * np.cos(2 * math.pi * 0.04 * t))
    wl = bandpass(pink_noise(rng, n), f_lo, f_hi) * mod_l * 0.29
    wr = bandpass(pink_noise(rng, n), f_lo * 1.03, f_hi * 0.97) * mod_r * 0.29
    return np.stack([wl, wr], axis=1)


def mooring_untie_and_step(rng):
    """Subtle rope/post friction + hollow wooden rowboat hull step at s01 end."""
    dur = 1.15
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    rope = bandpass(pink_noise(rng, n), 340.0, 1250.0) * np.exp(-t * 8.0) * 0.22
    t2 = np.maximum(0.0, t - 0.42)
    m = (t >= 0.42).astype(np.float64)
    hull = (np.sin(2 * math.pi * 92.0 * t2) * 0.45 + np.sin(2 * math.pi * 158.0 * t2) * 0.25) * np.exp(-t2 * 13.0) * m
    wood = bandpass(pink_noise(rng, n), 180.0, 740.0) * np.exp(-t2 * 22.0) * m * 0.30
    return simple_reverb(rope + hull + wood, decay=0.85, wet=0.28, lp_hz=1600.0)


def oar_stroke_with_drips(rng, distance=0.2):
    """Rhythmic wooden oarlock clack, smooth water pull, and glistening blade drips."""
    dur = 1.95
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    lock = bandpass(rng.standard_normal(n), 280.0, 940.0) * np.exp(-np.maximum(0.0, t - 0.03) * 34.0) * (t >= 0.03) * 0.26
    w_env = np.sin(math.pi * np.clip(t / 1.05, 0.0, 1.0)) ** 2.0
    hi = 1480.0 * (1.0 - 0.62 * distance)
    water = bandpass(pink_noise(rng, n), 95.0, hi) * w_env * 0.56
    # Trailing blade drips after stroke lift (0.95s..1.55s)
    drips = np.zeros(n, dtype=np.float64)
    for dt in (0.96, 1.14, 1.33, 1.52):
        idx = int(dt * SR)
        dlen = int(0.14 * SR)
        if idx + dlen < n:
            td = np.linspace(0, 0.14, dlen, endpoint=False)
            f0 = rng.uniform(760.0, 1380.0) * (1.0 - 0.25 * distance)
            drips[idx : idx + dlen] += np.sin(2 * math.pi * (f0 + 480.0 * td) * td) * np.exp(-td * 34.0) * 0.19
    sig = (lock + water + drips) * (1.0 - 0.45 * distance)
    return simple_reverb(sig, decay=0.85 + distance * 1.15, wet=0.26 + distance * 0.46, lp_hz=1900.0 * (1.0 - 0.45 * distance))


def autumn_leaf_skitter(rng, dur=2.2, pan_start=-0.6, pan_end=0.6):
    """Seeded dry sepia leaves sweeping across embankment & water."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(math.pi * (t / dur)) ** 1.4
    imp = (rng.random(n) < 0.0045).astype(np.float64) * rng.uniform(0.3, 1.0, n)
    rustle = bandpass(imp, 1500.0, 4900.0) * 3.0 + bandpass(pink_noise(rng, n), 1100.0, 3600.0) * 0.15
    sig = rustle * env
    pan = np.linspace(pan_start, pan_end, n)
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.stack([sig * np.cos(ang), sig * np.sin(ang)], axis=1)


def make_bicycle_ride(rng, t0=28.0, t1=37.6):
    """Smooth bicycle gravel hum + delicate spoke ticks locked to film.js smooth(win(t,28,37.6)) velocity."""
    dur = t1 - t0 + 0.8
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    u = np.clip(t / (t1 - t0), 0.0, 1.0)
    # Derivative of smoothstep 3u^2 - 2u^3 is 6u(1-u)
    vel = np.where(t <= (t1 - t0), 6.0 * u * (1.0 - u), 0.0)
    vel = np.clip(vel / 1.5, 0.0, 1.0)
    gravel = bandpass(pink_noise(rng, n), 140.0, 780.0) * (vel ** 1.1) * 0.34
    # Spoke / chain ticks accumulated via wheel phase
    wheel_phase = np.cumsum(vel) / SR * 7.2
    ticks = np.zeros(n, dtype=np.float64)
    prev_k = 0
    for idx in range(0, n, 48):
        k = int(wheel_phase[idx])
        if k > prev_k and vel[idx] > 0.08:
            prev_k = k
            tlen = min(int(0.025 * SR), n - idx)
            tt = np.linspace(0, tlen / SR, tlen, endpoint=False)
            f0 = rng.uniform(1180.0, 1680.0)
            ticks[idx : idx + tlen] += (
                np.sin(2 * math.pi * f0 * tt) * 0.14 + bandpass(rng.standard_normal(tlen), 900.0, 2600.0) * 0.25
            ) * np.exp(-tt * 140.0) * vel[idx]
    # Soft kickstand/brake settle right as she stops around t=37.6s
    stop_i = int((t1 - t0) * SR)
    if stop_i + int(0.3 * SR) < n:
        ts = np.linspace(0, 0.3, int(0.3 * SR), endpoint=False)
        ticks[stop_i : stop_i + len(ts)] += (
            bandpass(rng.standard_normal(len(ts)), 420.0, 1800.0) * np.exp(-ts * 32.0) * 0.24
            + np.sin(2 * math.pi * 640.0 * ts) * np.exp(-ts * 24.0) * 0.08
        )
    sig = gravel + ticks * 0.85
    pan = np.linspace(-0.55, 0.12, n)
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.stack([sig * np.cos(ang), sig * np.sin(ang)], axis=1)


def make_ink_rain(rng, dur=14.0):
    """Fine twilight rain curtain + discrete bay surface water-ring plips for s04."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    # Soft high-density diffuse patter (never harsh white hiss)
    pl = bandpass(pink_noise(rng, n), 780.0, 4400.0) * 0.24
    pr = bandpass(pink_noise(rng, n), 820.0, 4200.0) * 0.24
    # Discrete bay-surface plip rings matching drawInkRain water impacts
    cursor = 0.25
    while cursor < dur - 0.4:
        idx = int(cursor * SR)
        plen = int(0.11 * SR)
        if idx + plen < n:
            tp = np.linspace(0, 0.11, plen, endpoint=False)
            f0 = rng.uniform(540.0, 1380.0)
            ring = np.sin(2 * math.pi * (f0 + 420.0 * tp) * tp) * np.exp(-tp * 38.0) * 0.24
            pan = rng.uniform(-0.55, 0.55)
            pl[idx : idx + plen] += ring * (0.6 - pan * 0.35)
            pr[idx : idx + plen] += ring * (0.6 + pan * 0.35)
        cursor += rng.uniform(0.14, 0.42)
    # Distant soft migrating bird shimmer around 7.5-10.5s inside s04
    b_i = int(7.5 * SR)
    blen = int(1.6 * SR)
    if b_i + blen < n:
        tb = np.linspace(0, 1.6, blen, endpoint=False)
        bird = np.sin(2 * math.pi * 620.0 * tb) * np.sin(math.pi * tb / 1.6) ** 2 * 0.04
        pl[b_i : b_i + blen] += bird * 0.5
        pr[b_i : b_i + blen] += bird * 0.7
    return np.stack([one_pole_lp(pl, 5000.0), one_pole_lp(pr, 4900.0)], axis=1)


def snow_footstep(rng):
    """Muffled cold snow crunch under a winter boot."""
    dur = 0.24
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    heel = bandpass(pink_noise(rng, n), 75.0, 250.0) * np.exp(-t * 22.0) * 0.56
    crystal = bandpass(rng.standard_normal(n), 980.0, 2400.0) * np.sin(math.pi * np.clip(t / 0.16, 0.0, 1.0)) * np.exp(-t * 14.0) * 0.29
    return one_pole_lp(heel + crystal, 2200.0)


def snow_bike_drag(rng, dur=12.4):
    """Quiet muffled bicycle tire compression pushed through winter snow."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    u = t / dur
    vel = np.clip(6.0 * u * (1.0 - u) / 1.5, 0.0, 1.0)
    drag = bandpass(pink_noise(rng, n), 100.0, 420.0) * vel * 0.18
    pan = np.linspace(-0.52, 0.12, n)
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.stack([drag * np.cos(ang), drag * np.sin(ang)], axis=1)


def thaw_drip(rng):
    dur = 0.35
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    f0 = rng.uniform(860.0, 1580.0)
    ping = np.sin(2 * math.pi * (f0 + 480.0 * t) * t) * np.exp(-t * 24.0) * 0.26
    return simple_reverb(ping, decay=1.35, wet=0.55, lp_hz=2500.0)


def elder_step_and_cane(rng):
    """Slow frail boot step + weathered oak cane tap on thawing shore path."""
    dur = 0.65
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    boot = (
        bandpass(pink_noise(rng, n), 75.0, 240.0) * np.exp(-t * 24.0) * 0.34
        + np.sin(2 * math.pi * 88.0 * t) * np.exp(-t * 25.0) * 0.22
    )
    tc = np.maximum(0.0, t - 0.22)
    mask = (t >= 0.22).astype(np.float64)
    cane_click = bandpass(rng.standard_normal(n), 380.0, 1480.0) * np.exp(-tc * 62.0) * mask * 0.44
    earth_res = (np.sin(2 * math.pi * 132.0 * tc) + 0.45 * np.sin(2 * math.pi * 205.0 * tc)) * np.exp(-tc * 21.0) * mask * 0.25
    return simple_reverb(boot + cane_click + earth_res, decay=0.65, wet=0.28, lp_hz=1850.0)


def silt_footstep(rng):
    dur = 0.22
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    squish = bandpass(pink_noise(rng, n), 130.0, 720.0) * np.sin(math.pi * np.clip(t / 0.18, 0.0, 1.0)) * np.exp(-t * 14.0) * 0.42
    thud = np.sin(2 * math.pi * 86.0 * t) * np.exp(-t * 24.0) * 0.24
    return squish + thud


def hull_timber_creak(rng, dur=0.95, pitch=86.0):
    """Hollow weathered stranded rowboat hull groan as she climbs inside."""
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.sin(math.pi * (t / dur) ** 0.65) ** 1.6
    rate = rng.uniform(19.0, 32.0)
    imp = np.maximum(0.0, np.sin(2 * math.pi * rate * t + 1.4 * np.sin(2 * math.pi * 2.8 * t))) ** 8
    body = (
        0.55 * np.sin(2 * math.pi * pitch * t)
        + 0.35 * np.sin(2 * math.pi * (pitch * 2.11) * t)
        + 0.20 * np.sin(2 * math.pi * (pitch * 3.37) * t)
    )
    grain = bandpass(pink_noise(rng, n), 220.0, 980.0)
    sig = (body * 0.46 + grain * 0.72) * (0.25 + 0.75 * imp) * env
    return simple_reverb(sig, decay=1.05, wet=0.36, lp_hz=1450.0)


def hull_bow_touch(rng):
    dur = 0.55
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    thump = (np.sin(2 * math.pi * 102.0 * t) * 0.46 + np.sin(2 * math.pi * 165.0 * t) * 0.22) * np.exp(-t * 14.0)
    palm = bandpass(pink_noise(rng, n), 240.0, 960.0) * np.exp(-t * 24.0) * 0.25
    return simple_reverb(thump + palm, decay=0.85, wet=0.35, lp_hz=1400.0)


def shallow_water_step(rng):
    dur = 0.45
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    shimmer = bandpass(pink_noise(rng, n), 280.0, 1500.0) * np.sin(math.pi * np.clip(t / 0.35, 0.0, 1.0)) * np.exp(-t * 8.5) * 0.22
    return simple_reverb(shimmer, decay=1.4, wet=0.55, lp_hz=1800.0)


def coda_leaf_water_drop(rng):
    """Single dark willow leaf touching mirror water at t=111.5s -> concentric ripple tone."""
    dur = 2.6
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    # Soft water kiss + ascending harmonic droplet bell + spreading surface ripple
    kiss = bandpass(pink_noise(rng, n), 280.0, 1100.0) * np.exp(-t * 28.0) * 0.22
    f_drop = 640.0 + 480.0 * (1.0 - np.exp(-t * 26.0))
    drop = np.sin(2 * math.pi * np.cumsum(f_drop) / SR) * np.exp(-t * 14.5) * 0.42
    # Gentle low glassy surface resonance
    ripple = np.sin(2 * math.pi * 320.0 * t) * np.exp(-t * 3.8) * np.minimum(1.0, t / 0.02) * 0.08
    return simple_reverb(kiss + drop + ripple, decay=1.85, wet=0.58, lp_hz=2300.0)


def build():
    rng = np.random.default_rng(SEED)
    beats_path = Path("beats.json")
    if beats_path.is_file():
        beats_data = json.loads(beats_path.read_text(encoding="utf-8"))
        beats = beats_data.get("beats", [])
        hits = beats_data.get("hits", [])
        downbeats = beats_data.get("downbeats", [])
    else:
        beats, hits, downbeats = [], [], []

    buf = np.zeros((N, 2), dtype=np.float64)
    t = np.arange(N, dtype=np.float64) / SR

    # =========================================================================
    # 1. CONTINUOUS SEASONAL AMBIENCE LAYERS (Bay Water & Coastal Wind)
    # =========================================================================
    # s01-s02 (0-27.5s): Calm bay lapping + soft mist air, fading into Pocket 1 (24.5-28.0s)
    w_12 = make_bay_water(rng, 27.6, bright=0.85)
    env_12 = cos_fade_window(t[: len(w_12)], 0.0, 27.4, fade_in=0.8, fade_out=2.6)
    env_12 *= smooth_dip(t[: len(w_12)], 24.4, 27.6, depth=0.05, ramp=1.2)
    add_stereo(buf, 0.0, w_12 * env_12[:, None], gain=0.64)
    wind_12 = make_coastal_wind(rng, 27.6, f_lo=85.0, f_hi=390.0, gust_hz=0.12)
    add_stereo(buf, 0.0, wind_12 * env_12[:, None], gain=0.46)

    # s03 (28.0-42.0s): Autumn headwind gusts + bay lapping
    w_3 = make_bay_water(rng, 14.4, bright=1.05)
    env_3 = cos_fade_window(t[: len(w_3)], 0.0, 14.2, fade_in=0.9, fade_out=0.9)
    add_stereo(buf, 27.8, w_3 * env_3[:, None], gain=0.58)
    wind_3 = make_coastal_wind(rng, 14.4, f_lo=135.0, f_hi=960.0, gust_hz=0.19)
    add_stereo(buf, 27.8, wind_3 * env_3[:, None], gain=0.76)

    # s04 (42.0-56.0s): Fine twilight ink rain + bay lapping -> Pocket 2 ease (53.5-56.5s)
    w_4 = make_bay_water(rng, 14.4, bright=0.92)
    env_4 = cos_fade_window(t[: len(w_4)], 0.0, 14.2, fade_in=0.9, fade_out=1.6)
    env_4 *= smooth_dip(t[: len(w_4)], 11.4, 14.4, depth=0.12, ramp=1.1)
    add_stereo(buf, 41.8, w_4 * env_4[:, None], gain=0.52)
    rain_4 = make_ink_rain(rng, 14.4)
    add_stereo(buf, 41.8, rain_4 * env_4[:, None], gain=0.66)

    # s05 (56.0-70.0s): Stark winter inky water (dark LP) + icy wind -> Pocket 3 hush (67.5-70.2s)
    w_5 = make_bay_water(rng, 14.4, bright=0.42)
    env_5 = cos_fade_window(t[: len(w_5)], 0.0, 14.2, fade_in=1.0, fade_out=1.8)
    env_5 *= smooth_dip(t[: len(w_5)], 11.4, 14.4, depth=0.06, ramp=1.1)
    add_stereo(buf, 55.8, w_5 * env_5[:, None], gain=0.42)
    wind_5 = make_coastal_wind(rng, 14.4, f_lo=170.0, f_hi=720.0, gust_hz=0.13)
    add_stereo(buf, 55.8, wind_5 * env_5[:, None], gain=0.56)

    # s06 (70.0-84.0s): Spring thaw mist air + receding bay water fading out by 84.0s
    w_6 = make_bay_water(rng, 14.2, bright=0.88)
    t_6 = t[: len(w_6)]
    env_6_air = cos_fade_window(t_6, 0.0, 14.0, fade_in=1.0, fade_out=1.0)
    # Tide pulls far back across 70..84s (fade_out=4.5s!)
    env_6_wat = cos_fade_window(t_6, 0.0, 13.8, fade_in=1.0, fade_out=5.2)
    add_stereo(buf, 70.0, w_6 * env_6_wat[:, None], gain=0.54)
    wind_6 = make_coastal_wind(rng, 14.2, f_lo=95.0, f_hi=440.0, gust_hz=0.11)
    add_stereo(buf, 70.0, wind_6 * env_6_air[:, None], gain=0.48)

    # s07 (84.0-106.0s): Boundless silent tidal flat air (water absent!) + Pocket 4 (93.5-96.8s)
    wind_7 = make_coastal_wind(rng, 22.4, f_lo=75.0, f_hi=330.0, gust_hz=0.09)
    t_7 = t[: len(wind_7)]
    env_7 = cos_fade_window(t_7, 0.0, 22.2, fade_in=0.9, fade_out=1.2)
    env_7 *= smooth_dip(t_7, 9.5, 13.0, depth=0.05, ramp=0.9)  # 93.5-97.0s Pocket 4
    reun_lift = 1.0 + 0.50 * np.exp(-((t_7 - 16.5) ** 2) / 14.0)
    add_stereo(buf, 83.8, wind_7 * (env_7 * reun_lift)[:, None], gain=0.42)

    # s08 (106.0-118.4s): Mirror bay water returns calmly -> Pocket 5 silence (118.2-120.0s)
    w_8 = make_bay_water(rng, 12.6, bright=0.68)
    env_8 = cos_fade_window(t[: len(w_8)], 0.0, 12.2, fade_in=1.0, fade_out=2.2)
    add_stereo(buf, 106.0, w_8 * env_8[:, None], gain=0.48)
    wind_8 = make_coastal_wind(rng, 12.6, f_lo=75.0, f_hi=300.0, gust_hz=0.09)
    add_stereo(buf, 106.0, wind_8 * env_8[:, None], gain=0.30)

    # =========================================================================
    # 2. DISCRETE BEAT-LOCKED NARRATIVE FOLEY (Synced to film.js + beats.json)
    # =========================================================================
    # s01 (0-14s): Kneel cloth rustle (~3.4s) + untie mooring & boat step (12.1s)
    add_stereo(buf, snap_to(3.4, hits), shallow_water_step(rng) * 0.45, gain=0.45, pan=0.05)
    add_stereo(buf, snap_to(12.2, hits), mooring_untie_and_step(rng), gain=0.56, pan=0.26)

    # s02 (14-28s): Rhythmic wooden oar strokes + blade drips (oarPhase period ~2.46s)
    for tc, dist, pan, g in [
        (14.6, 0.12, 0.16, 0.62),
        (17.1, 0.34, 0.24, 0.54),
        (19.5, 0.58, 0.32, 0.44),
        (22.0, 0.80, 0.38, 0.32),
    ]:
        add_stereo(buf, snap_to(tc, hits), oar_stroke_with_drips(rng, distance=dist), gain=g, pan=pan)

    # s03 (28-42s): Uphill bicycle spokes + gravel hum + sweeping autumn leaves
    add_stereo(buf, 28.0, make_bicycle_ride(rng, t0=28.0, t1=37.6), gain=0.72)
    for tc, d, p0, p1, g in [
        (28.8, 2.3, 0.65, -0.55, 0.44),
        (32.5, 2.5, 0.55, -0.60, 0.48),
        (36.4, 2.2, 0.45, -0.45, 0.38),
        (39.8, 1.9, 0.30, -0.35, 0.28),
    ]:
        add_stereo(buf, snap_to(tc, downbeats or hits), autumn_leaf_skitter(rng, dur=d, pan_start=p0, pan_end=p1), gain=g)

    # s05 (56-70s): Muffled snow footsteps + slow bike push through snow (56.0-68.8s)
    add_stereo(buf, 56.0, snow_bike_drag(rng, dur=12.4), gain=0.72)
    snow_times = np.linspace(56.6, 68.2, 14)
    for k, tc in enumerate(snow_times):
        t_snap = snap_to(float(tc), beats or downbeats, max_shift=0.22)
        pan = -0.48 + 0.60 * (k / max(1, len(snow_times) - 1))
        add_stereo(buf, t_snap, snow_footstep(rng), gain=0.66 - 0.012 * k, pan=pan)

    # s06 (70-84s): Spring thaw drips + slow elderly wooden cane taps (70.0-82.8s)
    for tc, pan in [(71.8, -0.30), (74.6, 0.22), (77.5, -0.15), (80.4, 0.32)]:
        add_stereo(buf, snap_to(tc, beats or hits), thaw_drip(rng), gain=0.40, pan=pan)
    cane_times = [70.8, 72.5, 74.2, 75.9, 77.6, 79.3, 81.0, 82.4]
    for k, tc in enumerate(cane_times):
        t_snap = snap_to(tc, beats or hits, max_shift=0.32)
        add_stereo(buf, t_snap, elder_step_and_cane(rng), gain=0.76, pan=-0.32 + 0.06 * k)

    # s07 (84-106s): Wet silt steps -> bow touch -> stranded hull creak -> Pocket 4 -> reunion
    for k, tc in enumerate([84.6, 86.0, 87.3, 88.6]):
        add_stereo(buf, snap_to(tc, downbeats or beats), silt_footstep(rng), gain=0.74 - 0.05 * k, pan=-0.16 + 0.06 * k)
    add_stereo(buf, snap_to(89.6, beats or hits), hull_bow_touch(rng), gain=0.80, pan=0.04)
    add_stereo(buf, snap_to(92.0, downbeats or beats), hull_timber_creak(rng, dur=1.05, pitch=84.0), gain=0.72, pan=0.08)
    # Reunion run (99.8-101.5s) & shallow horizon walk together (103.0-105.6s)
    for k, tc in enumerate([100.1, 100.6, 101.1]):
        add_stereo(buf, tc, silt_footstep(rng), gain=0.48, pan=0.14 + 0.03 * k)
    for k, tc in enumerate([103.3, 104.2, 105.0]):
        add_stereo(buf, snap_to(tc, beats or hits, max_shift=0.25), shallow_water_step(rng), gain=0.52 - 0.09 * k, pan=0.22 + 0.05 * k)

    # s08 (106-120s): Coda leaf whisper (108.5s) + EXACT leaf water drop at T.codaLeafTouch = 111.50s
    add_stereo(buf, 108.4, autumn_leaf_skitter(rng, dur=1.4, pan_start=0.18, pan_end=0.28), gain=0.16)
    add_stereo(buf, 111.50, coda_leaf_water_drop(rng), gain=0.78, pan=0.28)

    # =========================================================================
    # 3. GLOBAL SILENCE POCKETS (*MA*) & ARCHIVAL PAPER FADEOUT (118.2-120.0s)
    # =========================================================================
    master_ma = np.ones(N, dtype=np.float64)
    master_ma *= smooth_dip(t, 24.5, 28.0, depth=0.05, ramp=0.8)   # Pocket 1: mirror-glass
    master_ma *= smooth_dip(t, 53.5, 56.5, depth=0.10, ramp=0.7)   # Pocket 2: rain-to-snow ease
    master_ma *= smooth_dip(t, 67.5, 70.2, depth=0.06, ramp=0.7)   # Pocket 3: winter stillness
    master_ma *= smooth_dip(t, 93.5, 96.8, depth=0.05, ramp=0.8)   # Pocket 4: curled in hull
    # Pocket 5: smooth fade matching T.paperFadeOut [118.2, 120.0] to digital 0.0
    fade_end = np.clip((119.1 - t) / 1.4, 0.0, 1.0)
    fade_end = 0.5 - 0.5 * np.cos(math.pi * fade_end)
    master_ma *= fade_end

    buf *= master_ma[:, None]
    buf[int(119.1 * SR) :] = 0.0

    buf = np.tanh(buf * 1.15) * 0.72
    write_wav("audio/ambient_foley.wav", buf)
    rms_db = 20.0 * math.log10(float(np.sqrt(np.mean(buf ** 2))) + 1e-12)
    pk_db = 20.0 * math.log10(float(np.max(np.abs(buf))) + 1e-12)
    print(f"wrote audio/ambient_foley.wav ({DUR:.1f}s, rms={rms_db:.1f} dBFS, peak={pk_db:.1f} dBFS)")


if __name__ == "__main__":
    build()
