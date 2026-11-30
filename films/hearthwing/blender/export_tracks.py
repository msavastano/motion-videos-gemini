"""Export 2D camera-projected screen positions (0..1 from top-left, plus depth) for tracked 2D cel FX.
Run: blender -b blender/scene.blend --python blender/export_tracks.py
"""
import json
import os
import bpy
from bpy_extras.object_utils import world_to_camera_view

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "prep", "tracks.json"))
ANCHORS = [
    "Kagutsu.mouth",
    "Kagutsu.chest",
    "Shrine.fire",
    "Gale.chest",
    "Bramble.chest",
    "Spark.chest",
]

sc = bpy.context.scene
cam = sc.camera
out = {name: [] for name in ANCHORS}

for f in range(sc.frame_start, sc.frame_end + 1):
    sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    cam_ev = cam.evaluated_get(dg)
    for name in ANCHORS:
        obj = bpy.data.objects.get(name)
        if obj is None or obj.hide_render:
            out[name].append(None)
            continue
        ev = obj.evaluated_get(dg)
        p = world_to_camera_view(sc, cam_ev, ev.matrix_world.translation)
        out[name].append([round(float(p.x), 5), round(float(1.0 - p.y), 5), round(float(p.z), 4)])

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump({"fps": sc.render.fps, "first": sc.frame_start, "tracks": out}, fh)
print(f"wrote {OUT} ({sc.frame_end - sc.frame_start + 1} frames, {len(ANCHORS)} anchors)")
