#!/usr/bin/env python3
"""Prepare extracted clip frame sequences and look-inspection frames for Still Water.

Run from films/still-water/ (or anywhere):
    python prep.py
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VIDEO_DIR = ROOT / "assets" / "gen" / "video"
CLIPS_DIR = ROOT / "prep" / "clips"
LOOK_DIR = ROOT / "prep" / "look"
MANIFEST = ROOT / "prep" / "clips.json"
TARGET_FPS = 24


def probe_clip(mp4: Path) -> tuple[float, float]:
    """Return (duration_seconds, fps) for an MP4 using ffprobe."""
    cmd = [
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=avg_frame_rate,r_frame_rate:format=duration",
        "-of", "json", str(mp4),
    ]
    out = subprocess.check_output(cmd, text=True)
    info = json.loads(out)
    dur = float(info["format"]["duration"])
    rate_str = info["streams"][0].get("avg_frame_rate") or info["streams"][0].get("r_frame_rate") or "24/1"
    num, den = (float(x) for x in rate_str.split("/")) if "/" in rate_str else (float(rate_str), 1.0)
    fps = num / den if den else float(TARGET_FPS)
    return dur, fps


def file_sig(mp4: Path) -> str:
    """Fast file signature using size + sha256 prefix so re-rolled clips always rebuild."""
    h = hashlib.sha256()
    with mp4.open("rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return f"{mp4.stat().st_size}:{h.hexdigest()[:16]}"


def extract_look_frame(src: Path, dest: Path, seek_args: list[str]) -> None:
    """Extract one PNG inspection frame using ffmpeg."""
    cmd = ["ffmpeg", "-v", "error", "-y", *seek_args, "-i", str(src), "-frames:v", "1", str(dest)]
    subprocess.run(cmd, check=True)


def prep_clip(mp4: Path) -> dict:
    """Extract 24 fps JPEG frames and start/mid/end look PNGs for one MP4 clip."""
    cid = mp4.stem
    out_dir = CLIPS_DIR / cid
    stamp_file = out_dir / ".stamp.json"
    sig = file_sig(mp4)
    start_png = LOOK_DIR / f"{cid}_start.png"
    mid_png = LOOK_DIR / f"{cid}_mid.png"
    end_png = LOOK_DIR / f"{cid}_end.png"

    if stamp_file.is_file() and start_png.is_file() and mid_png.is_file() and end_png.is_file():
        try:
            prev = json.loads(stamp_file.read_text(encoding="utf-8"))
            if prev.get("sig") == sig and (out_dir / "f000.jpg").is_file():
                existing = sorted(out_dir.glob("f*.jpg"))
                if len(existing) == prev.get("count") and prev.get("count", 0) > 0:
                    print(f"  {cid}: up-to-date ({prev['count']} frames, {prev['duration']:.2f}s)")
                    return {"count": prev["count"], "fps": TARGET_FPS, "duration": prev["duration"]}
        except (json.JSONDecodeError, OSError):
            pass

    dur, src_fps = probe_clip(mp4)
    out_dir.mkdir(parents=True, exist_ok=True)
    LOOK_DIR.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("f*.jpg"):
        old.unlink()

    vf_args = ["-vf", f"fps={TARGET_FPS}"] if abs(src_fps - TARGET_FPS) > 0.05 else []
    cmd = [
        "ffmpeg", "-v", "error", "-y", "-i", str(mp4),
        *vf_args, "-q:v", "2", "-start_number", "0", str(out_dir / "f%03d.jpg"),
    ]
    subprocess.run(cmd, check=True)
    frames = sorted(out_dir.glob("f*.jpg"))
    count = len(frames)
    if count == 0:
        sys.exit(f"error: no frames extracted for {mp4}")

    extract_look_frame(mp4, start_png, ["-ss", "0"])
    extract_look_frame(mp4, mid_png, ["-ss", f"{dur * 0.5:.3f}"])
    extract_look_frame(frames[-1], end_png, [])

    meta = {"sig": sig, "count": count, "fps": TARGET_FPS, "duration": round(dur, 4)}
    stamp_file.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"  {cid}: extracted {count} frames ({dur:.2f}s @ {src_fps:.2f}->{TARGET_FPS} fps)")
    return {"count": count, "fps": TARGET_FPS, "duration": round(dur, 4)}


def main() -> None:
    if not VIDEO_DIR.is_dir():
        sys.exit(f"error: missing video directory: {VIDEO_DIR}")
    mp4s = sorted(VIDEO_DIR.glob("*.mp4"))
    if not mp4s:
        sys.exit(f"error: no .mp4 clips found in {VIDEO_DIR}")

    print(f"Preparing {len(mp4s)} clip(s) from {VIDEO_DIR.relative_to(ROOT)}...")
    manifest = {}
    for mp4 in mp4s:
        manifest[mp4.stem] = prep_clip(mp4)

    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {MANIFEST.relative_to(ROOT)} ({len(manifest)} clips)")


if __name__ == "__main__":
    main()
