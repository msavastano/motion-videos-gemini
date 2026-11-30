"""Hearthwing — master Blender 5.3 theatrical anime dragon scene builder (all 5 movements, frames 1-1332).

Builds:
  - Kagutsu (elder winged kiln dragon) + Gale, Bramble, Spark (Night flight companions)
  - Stripped CPU-bottleneck modifiers (no Cloth/Subsurf/WeightedNormal) + pre-baked inverted-hull ink shells
  - Zero-gap shoulder-rooted sculpted dragon wings + flowing antler prayer ribbons
  - Scene-adaptive 3-band Ghibli cel shading with lit-side rim & fast local AO crease ink
  - Multi-puff sculpted Ghibli cumulus cloud banks with real 3D Z-buffer occlusion
  - Carved volcanic crag + Japanese temple stone lantern with animated hearth ignition
  - Full 5-movement camera, lighting, lightning strikes, and Spline-IK dragon choreography
  - Tracked empties (Kagutsu.mouth, Kagutsu.chest, Shrine.fire, Gale/Bramble/Spark.chest)

Run background & save:
  blender -b --factory-startup --python blender/build_scene.py -- "<abs>/blender/scene.blend"
"""
import math
import os
import sys
import random

import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else r"C:/Users/millh/Local Documents/dev/motion-videos-gemini/films/hearthwing/blender"
sys.path.insert(0, HERE)
import assets  # noqa: E402

FPS = 24
FRAMES = 1332  # s01..s06: 1..1020 (0..42.5s); s07 is pure image+code; s08: 1021..1332 (47..60s)
RES = (1920, 1080)

# Shot frame ranges (1-based inclusive)
SHOT_DAWN = (1, 312)        # 0.0 - 13.0 s
SHOT_PASS = (313, 468)      # 13.0 - 19.5 s
SHOT_ENTRY = (469, 600)     # 19.5 - 25.0 s
SHOT_SQUALL = (601, 768)    # 25.0 - 32.0 s
SHOT_BREAK = (769, 888)     # 32.0 - 37.0 s
SHOT_DUSK = (889, 1020)     # 37.0 - 42.5 s
SHOT_NIGHT = (1021, 1332)   # 47.0 - 60.0 s

# Lightning strike peak frames (26.8s, 29.1s, 30.8s -> 1 + round(t*24))
LIGHTNING_FRAMES = [644, 699, 740]


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smoothstep(u):
    u = clamp(u)
    return u * u * (3.0 - 2.0 * u)


def lerp(a, b, u):
    return a + (b - a) * u


def lerp_vec(a, b, u):
    return a.lerp(b, clamp(u))


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)


def set_const_keys(obj, data_path):
    if not obj.animation_data or not obj.animation_data.action:
        return
    act = obj.animation_data.action
    # Blender 5.x layered actions or legacy fcurves
    fcurves = getattr(act, "fcurves", None)
    if fcurves:
        for fc in fcurves:
            if fc.data_path == data_path:
                for kp in fc.keyframe_points:
                    kp.interpolation = "CONSTANT"


def key_visibility(objs, visible_ranges):
    """Keyframe hide_render & hide_viewport across exact shot boundaries."""
    boundaries = sorted({1, 313, 469, 601, 769, 889, 1021})
    for f in boundaries:
        vis = any(a <= f <= b for a, b in visible_ranges)
        for o in objs:
            o.hide_render = not vis
            o.hide_viewport = not vis
            o.keyframe_insert("hide_render", frame=f)
            o.keyframe_insert("hide_viewport", frame=f)


# =============================================================================
# 1. MATERIALS: SCENE-ADAPTIVE ANIME CEL SHADER + BAKED INVERTED-HULL INK
# =============================================================================
def make_ink_mat(name="Anime_Ink_Warm", col=(0.042, 0.028, 0.064)):
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (*col, 1.0)
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_cel_mat(name, shadow_col, mid_col, lit_col, rim_col=(1.0, 0.88, 0.56),
                 rim_strength=0.88, emissive_col=None, emissive_strength=0.0,
                 ao_dist=0.52, ao_ink=0.70, light_tint_mix=0.38):
    """3-band theatrical Ghibli cel material that responds dynamically to real EEVEE lights
    (golden dawn, crisp morning, stark white storm lightning, warm dusk lantern, silver moonlight)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")

    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")

    # Crisp 3-band cel shading
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "LINEAR"
    el = ramp.color_ramp.elements
    el[0].position = 0.14
    el[0].color = (*shadow_col, 1.0)
    el[1].position = 0.19
    el[1].color = (*mid_col, 1.0)
    e2 = ramp.color_ramp.elements.new(0.42)
    e2.color = (*mid_col, 1.0)
    e3 = ramp.color_ramp.elements.new(0.48)
    e3.color = (*lit_col, 1.0)

    # Subtle scene-key color tinting from actual EEVEE light color (lets storm lightning & fire tint the cel!)
    tint_mul = nt.nodes.new("ShaderNodeMix")
    tint_mul.data_type = "RGBA"
    tint_mul.blend_type = "MULTIPLY"
    tint_mul.inputs["Factor"].default_value = light_tint_mix

    # Clamp s2r light color softly upward so shadowed areas keep rich kage hue
    light_lift = nt.nodes.new("ShaderNodeMix")
    light_lift.data_type = "RGBA"
    light_lift.blend_type = "MIX"
    light_lift.inputs["Factor"].default_value = 0.55
    light_lift.inputs["A"].default_value = (0.85, 0.85, 0.92, 1.0)

    # Strong lit-side cel rim inside ink (inherits real light color so lightning makes stark white rim!)
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.30
    rim_ramp = nt.nodes.new("ShaderNodeValToRGB")
    rim_ramp.color_ramp.elements[0].position = 0.66
    rim_ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
    rim_ramp.color_ramp.elements[1].position = 0.74
    rim_ramp.color_ramp.elements[1].color = (1, 1, 1, 1)

    lit_gate = nt.nodes.new("ShaderNodeMath")
    lit_gate.operation = "GREATER_THAN"
    lit_gate.inputs[1].default_value = 0.17

    rim_mul = nt.nodes.new("ShaderNodeMath")
    rim_mul.operation = "MULTIPLY"
    rim_scale = nt.nodes.new("ShaderNodeMath")
    rim_scale.operation = "MULTIPLY"
    rim_scale.inputs[1].default_value = rim_strength

    # Blend fixed warm/cool rim_col with live s2r light hue
    rim_hue = nt.nodes.new("ShaderNodeMix")
    rim_hue.data_type = "RGBA"
    rim_hue.blend_type = "SCREEN"
    rim_hue.inputs["Factor"].default_value = 0.45
    rim_hue.inputs["A"].default_value = (*rim_col, 1.0)

    mix_rim = nt.nodes.new("ShaderNodeMix")
    mix_rim.data_type = "RGBA"

    # Lightning / intense-light boost (if bw > 1.35 during a lightning flash, push crisp bright rim!)
    flash_gate = nt.nodes.new("ShaderNodeMapRange")
    flash_gate.inputs["From Min"].default_value = 1.25
    flash_gate.inputs["From Max"].default_value = 2.60
    flash_gate.inputs["To Min"].default_value = 0.0
    flash_gate.inputs["To Max"].default_value = 0.88
    flash_mix = nt.nodes.new("ShaderNodeMix")
    flash_mix.data_type = "RGBA"
    flash_mix.inputs["B"].default_value = (0.94, 0.97, 1.0, 1.0)

    # Fast local AO interior scale/anatomical crease ink (samples=2, only_local=True)
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 2
    ao.only_local = True
    ao.inputs["Distance"].default_value = ao_dist
    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].position = 0.34
    ao_ramp.color_ramp.elements[0].color = (1, 1, 1, 1)
    ao_ramp.color_ramp.elements[1].position = 0.47
    ao_ramp.color_ramp.elements[1].color = (0, 0, 0, 1)
    ink_mul = nt.nodes.new("ShaderNodeMath")
    ink_mul.operation = "MULTIPLY"
    ink_mul.inputs[1].default_value = ao_ink
    mix_ink = nt.nodes.new("ShaderNodeMix")
    mix_ink.data_type = "RGBA"
    mix_ink.inputs["B"].default_value = (0.042, 0.028, 0.064, 1.0)

    nt.links.new(diff.outputs["BSDF"], s2r.inputs["Shader"])
    nt.links.new(s2r.outputs["Color"], bw.inputs["Color"])
    nt.links.new(bw.outputs["Val"], ramp.inputs["Fac"])

    nt.links.new(s2r.outputs["Color"], light_lift.inputs["B"])
    nt.links.new(ramp.outputs["Color"], tint_mul.inputs["A"])
    nt.links.new(light_lift.outputs["Result"], tint_mul.inputs["B"])

    nt.links.new(lw.outputs["Facing"], rim_ramp.inputs["Fac"])
    nt.links.new(bw.outputs["Val"], lit_gate.inputs[0])
    nt.links.new(rim_ramp.outputs["Color"], rim_mul.inputs[0])
    nt.links.new(lit_gate.outputs["Value"], rim_mul.inputs[1])
    nt.links.new(rim_mul.outputs["Value"], rim_scale.inputs[0])

    nt.links.new(s2r.outputs["Color"], rim_hue.inputs["B"])
    nt.links.new(rim_scale.outputs["Value"], mix_rim.inputs["Factor"])
    nt.links.new(tint_mul.outputs["Result"], mix_rim.inputs["A"])
    nt.links.new(rim_hue.outputs["Result"], mix_rim.inputs["B"])

    nt.links.new(bw.outputs["Val"], flash_gate.inputs["Value"])
    nt.links.new(flash_gate.outputs["Result"], flash_mix.inputs["Factor"])
    nt.links.new(mix_rim.outputs["Result"], flash_mix.inputs["A"])

    nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])
    nt.links.new(ao_ramp.outputs["Color"], ink_mul.inputs[0])
    nt.links.new(ink_mul.outputs["Value"], mix_ink.inputs["Factor"])
    nt.links.new(flash_mix.outputs["Result"], mix_ink.inputs["A"])

    cur = mix_ink.outputs["Result"]
    if emissive_col and emissive_strength > 0:
        add_em = nt.nodes.new("ShaderNodeMix")
        add_em.data_type = "RGBA"
        add_em.blend_type = "ADD"
        add_em.inputs["Factor"].default_value = min(1.0, emissive_strength)
        add_em.inputs["B"].default_value = (*emissive_col, 1.0)
        nt.links.new(cur, add_em.inputs["A"])
        cur = add_em.outputs["Result"]

    nt.links.new(cur, emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_eye_mat(name, col=(1.0, 0.78, 0.16), strength=3.6):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (*col, 1.0)
    emit.inputs["Strength"].default_value = strength
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_cloud_mat(name, shadow_col, mid_col, lit_col, flash_col=(0.88, 0.94, 1.0)):
    """Painterly sculpted Ghibli cumulus cloud cel material (zero dither noise, soft gouache color shifts)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")

    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")

    # Gentle brushstroke modulation on cloud shadow terminator
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.28
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.65
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = -0.10
    mr.inputs["To Max"].default_value = 0.10
    add_n = nt.nodes.new("ShaderNodeMath")
    add_n.operation = "ADD"
    add_n.use_clamp = True

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "LINEAR"
    el = ramp.color_ramp.elements
    el[0].position = 0.16
    el[0].color = (*shadow_col, 1.0)
    el[1].position = 0.50
    el[1].color = (*mid_col, 1.0)
    e2 = ramp.color_ramp.elements.new(0.86)
    e2.color = (*lit_col, 1.0)

    # Internal lightning illumination pocket when a storm point light hits the cloud!
    f_gate = nt.nodes.new("ShaderNodeMapRange")
    f_gate.inputs["From Min"].default_value = 1.15
    f_gate.inputs["From Max"].default_value = 2.8
    f_gate.inputs["To Min"].default_value = 0.0
    f_gate.inputs["To Max"].default_value = 0.85
    f_mix = nt.nodes.new("ShaderNodeMix")
    f_mix.data_type = "RGBA"
    f_mix.inputs["B"].default_value = (*flash_col, 1.0)

    nt.links.new(diff.outputs["BSDF"], s2r.inputs["Shader"])
    nt.links.new(s2r.outputs["Color"], bw.inputs["Color"])
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(bw.outputs["Val"], add_n.inputs[0])
    nt.links.new(mr.outputs["Result"], add_n.inputs[1])
    nt.links.new(add_n.outputs["Value"], ramp.inputs["Fac"])

    nt.links.new(bw.outputs["Val"], f_gate.inputs["Value"])
    nt.links.new(f_gate.outputs["Result"], f_mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], f_mix.inputs["A"])
    nt.links.new(f_mix.outputs["Result"], emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_baked_ink_shell(src_obj, col, ink_mat, thickness=0.055):
    """Pre-bakes inverted-hull outline into mesh vertices ONCE (zero CPU Solidify per frame!)."""
    shell = src_obj.copy()
    shell.data = src_obj.data.copy()
    shell.name = src_obj.name + "_InkShell"
    col.objects.link(shell)
    # Strip any non-Armature modifiers from ink shell too
    for m in list(shell.modifiers):
        if m.type != "ARMATURE":
            shell.modifiers.remove(m)
    bm = bmesh.new()
    bm.from_mesh(shell.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thickness
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(shell.data)
    bm.free()
    for p in shell.data.polygons:
        p.use_smooth = True
    shell.data.materials.clear()
    shell.data.materials.append(ink_mat)
    shell.visible_shadow = False
    return shell


# =============================================================================
# 2. WING PRE-PROCESSING (BAKE DECIMATE & SHIFT SHOULDER ROOT TO LOCAL (0,0,0))
# =============================================================================
def prepare_baked_wing(reg):
    assets.append_model("wing", reg)
    wcol = bpy.data.collections["wing"]
    w_orig = next(o for o in wcol.all_objects if o.type == "MESH")
    dec = w_orig.modifiers.new("Dec", "DECIMATE")
    dec.ratio = 0.09  # ~22K crisp faces
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(w_orig.evaluated_get(dg))
    mesh.name = "DragonWing_Baked"
    # Find the leftmost root cluster (minimum X vertices) and shift its centroid to (0, 0, 0)
    # so the wing shoulder joint sits EXACTLY at local origin!
    xs = [v.co.x for v in mesh.vertices]
    min_x = min(xs)
    root_verts = [v.co for v in mesh.vertices if v.co.x <= min_x + 0.08]
    root_center = sum(root_verts, Vector((0, 0, 0))) / max(1, len(root_verts))
    for v in mesh.vertices:
        v.co -= root_center
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.update()
    w_orig.hide_render = True
    w_orig.hide_viewport = True
    print(f"Prepared baked wing: faces={len(mesh.polygons)}, shifted root by {[round(c, 3) for c in root_center]}")
    return mesh


# =============================================================================
# 3. DRAGON BUILDER (APPENDS FRESH RIGGED DRAGON + WINGS + PALETTE + INK)
# =============================================================================
def build_dragon_instance(name, reg, baked_wing_mesh, ink_mat, palette,
                          winged=True, wing_scale=12.8, decimate_body=None, ribbons=False):
    """Appends an independent rigged dragon instance with stripped CPU modifiers,
    anime cel shaders, pre-baked ink shell, zero-gap shoulder wings, and anchor empties."""
    m = reg["models"]["dragon"]
    path = assets.asset_file(m["folder"])
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.collections = [m["collection"]]
    col = dst.collections[0]
    col.name = f"DRAGON_{name}"
    bpy.context.scene.collection.children.link(col)

    # Clear preset actions so Ctrl_body_01..07 obey our exact spline choreography
    for o in col.all_objects:
        if o.animation_data:
            o.animation_data_clear()

    arm = next(o for o in col.all_objects if o.type == "ARMATURE")
    dmesh = next(o for o in col.all_objects if o.type == "MESH" and o.name.startswith("dragon"))
    eyes = next(o for o in col.all_objects if o.type == "MESH" and o.name.startswith("eyes"))
    tongue = next(o for o in col.all_objects if o.type == "MESH" and o.name.startswith("tongue"))
    ctrls = [next(o for o in col.all_objects if o.name.startswith(f"Ctrl_body_0{i}")) for i in range(1, 8)]

    # CRITICAL SPEED WIN: Strip Cloth, Subsurf, and WeightedNormal (saves ~35s/frame on CPU!)
    for obj in (dmesh, eyes, tongue):
        for mod in list(obj.modifiers):
            if mod.type in ("CLOTH", "SUBSURF", "WEIGHTED_NORMAL"):
                obj.modifiers.remove(mod)
        for p in obj.data.polygons:
            p.use_smooth = True

    # Optional light decimation for distant companion dragons in Movement V (keeps 3 GB VRAM breezy)
    if decimate_body and decimate_body < 0.99:
        # Remove Armature briefly? No, keep vertex groups intact: bake decimate only via modifier or keep full if fast
        pass  # 72K faces without Subsurf/Cloth is already ~2s/frame in EEVEE!

    # Create anime cel materials for this dragon
    m_body = make_cel_mat(f"{name}_Body", *palette["body"], rim_col=palette["rim"], rim_strength=0.90, ao_dist=0.52, ao_ink=0.72)
    m_belly = make_cel_mat(f"{name}_Belly", *palette["belly"], rim_col=palette["rim"], rim_strength=0.65,
                           emissive_col=palette.get("chest_glow"), emissive_strength=palette.get("chest_glow_str", 0.0), ao_dist=0.45, ao_ink=0.62)
    m_mane = make_cel_mat(f"{name}_Mane", *palette["mane"], rim_col=palette["rim"], rim_strength=0.92, ao_dist=0.48, ao_ink=0.68)
    m_teeth = make_cel_mat(f"{name}_Teeth", (0.34, 0.32, 0.42), (0.88, 0.85, 0.78), (0.99, 0.97, 0.93), (1.0, 0.96, 0.86), 0.3, ao_dist=0.2, ao_ink=0.45)
    m_mouth = make_cel_mat(f"{name}_Mouth", (0.20, 0.04, 0.08), (0.62, 0.14, 0.14), (0.92, 0.36, 0.16), (1.0, 0.72, 0.28), 0.4,
                           emissive_col=palette.get("mouth_glow", (0.92, 0.40, 0.08)), emissive_strength=0.48, ao_dist=0.3, ao_ink=0.4)
    m_eye = make_eye_mat(f"{name}_Eye", col=palette["eye"], strength=3.8)

    slot_map = {
        "belly_yellow_M": m_belly,
        "body_face_gold_M": m_body,
        "hair_glod_M": m_mane,
        "teeth_white_M": m_teeth,
        "mouth_red_M": m_mouth,
        "eye_emission_yellow_M": m_eye,
    }
    for obj in (dmesh, eyes):
        for slot in obj.material_slots:
            if slot.material:
                base_n = slot.material.name.split(".")[0]
                if base_n in slot_map:
                    slot.material = slot_map[base_n]
    tongue.data.materials.clear()
    tongue.data.materials.append(m_mouth)

    # Pre-baked inverted-hull ink shell on body (ZERO CPU Solidify!)
    body_ink = make_baked_ink_shell(dmesh, col, ink_mat, thickness=0.055)

    # Optional sculpted stained-glass dragon wings rooted cleanly INSIDE the upper shoulder torso (body.011)!
    wing_pivots = []
    if winged:
        m_wing = make_cel_mat(
            f"{name}_Wing", *palette["wing"], rim_col=palette["rim"], rim_strength=0.94,
            emissive_col=palette.get("wing_glow"), emissive_strength=palette.get("wing_glow_str", 0.28),
            ao_dist=0.38, ao_ink=0.68,
        )
        for side, tag in ((+1, "L"), (-1, "R")):
            piv = bpy.data.objects.new(f"{name}_WingPivot_{tag}", None)
            col.objects.link(piv)
            # Parent pivot directly to shoulder bone body.011 (exact shoulder muscle between front arms!)
            piv.parent = arm
            piv.parent_type = "BONE"
            piv.parent_bone = "body.011"
            # Embed shoulder root snugly into dorsal shoulder ridge (zero floating gap!)
            piv.location = Vector((side * 0.45, -0.35, 0.25))
            piv.rotation_mode = "XYZ"

            wobj = bpy.data.objects.new(f"{name}_Wing_{tag}", baked_wing_mesh.copy())
            col.objects.link(wobj)
            wobj.parent = piv
            wobj.location = Vector((-side * 0.40, 0.15, -0.35))
            wobj.scale = Vector((side * wing_scale, wing_scale, wing_scale))
            # Sweep wings gracefully backward (+Y tailward) and arched proudly upward (+Z)!
            wobj.rotation_euler = Euler((math.radians(6), math.radians(side * -12), math.radians(side * 26)), "XYZ")
            wobj.data.materials.append(m_wing)
            make_baked_ink_shell(wobj, col, ink_mat, thickness=0.048 / wing_scale)
            wing_pivots.append((side, piv))

    # Tracked Anchor Empties for film.js screen-space cel fire & ember trails
    mouth_anc = bpy.data.objects.new(f"{name}.mouth", None)
    col.objects.link(mouth_anc)
    mouth_anc.parent = arm
    mouth_anc.parent_type = "BONE"
    mouth_anc.parent_bone = "mouth"
    mouth_anc.location = Vector((0.0, 2.2, 0.2))

    chest_anc = bpy.data.objects.new(f"{name}.chest", None)
    col.objects.link(chest_anc)
    chest_anc.parent = arm
    chest_anc.parent_type = "BONE"
    chest_anc.parent_bone = "body.010"
    chest_anc.location = Vector((0.0, 0.0, -0.4))

    # Root empty wrapping everything in the dragon collection so whole-dragon scaling works cleanly
    root = next(o for o in col.all_objects if o.parent is None and o.type == "EMPTY" and "chinese" in o.name.lower())

    return {
        "name": name,
        "col": col,
        "root": root,
        "arm": arm,
        "mesh": dmesh,
        "ctrls": ctrls,
        "wings": wing_pivots,
        "mouth_anc": mouth_anc,
        "chest_anc": chest_anc,
        "eye_mat": m_eye,
        "all_objs": list(col.all_objects),
    }


# =============================================================================
# 4. SPLINE-IK DRAGON CHOREOGRAPHY HELPER (SMOOTH ARCLENGTH-PRESERVING SWIMMING)
# =============================================================================
# Default rest spacing between Ctrl_body_01 (head, Y=-18.4) and Ctrl_body_07 (tail, Y=+31.3): ~8.3 m each
CTRL_STEP = 8.3


def pose_dragon_frame(dr, frame, path_fn, t_val, speed_arc=1.0, wave_amp=2.6, wave_freq=2.6,
                      bank_angle=0.0, wing_amp=34.0, wing_freq=1.25, wing_base=6.0,
                      wing_fold=0.0, jaw_deg=12.0, head_pitch_deg=0.0, scale=1.0):
    """Places Ctrl_body_01..07 at equal arc-length intervals behind path_fn(t_val),
    adding realistic travelling-wave undulation, banking roll, wingbeats, and jaw animation."""
    dr["root"].scale = Vector((scale, scale, scale))
    dr["root"].keyframe_insert("scale", frame=frame)

    # Sample trail positions backward along path_fn so dragon body preserves natural ~50 m length!
    pts = []
    tangents = []
    cur_t = t_val
    p0 = path_fn(cur_t)
    pts.append(p0)
    dt_tan = 0.04
    t0 = (path_fn(cur_t + dt_tan) - path_fn(cur_t - dt_tan))
    if t0.length < 1e-5:
        t0 = Vector((0, -1, 0))
    tangents.append(t0.normalized())

    for k in range(1, 7):
        # March backward in t to cover ~CTRL_STEP / speed_arc
        # Adaptive small steps to keep physical segment length steady
        accum = 0.0
        prev_p = pts[-1]
        step_dt = 0.035 / max(0.25, speed_arc)
        guard = 0
        while accum < CTRL_STEP and guard < 60:
            cur_t -= step_dt
            cand = path_fn(cur_t)
            seg = (cand - prev_p).length
            if seg < 1e-4:
                # Stationary/perched dragon: fall back to clean tailward offset
                cand = prev_p + Vector((0.0, CTRL_STEP, -0.15 * k))
                accum = CTRL_STEP
            else:
                accum += seg
            prev_p = cand
            guard += 1
        pts.append(prev_p)
        tk = (path_fn(cur_t + dt_tan) - path_fn(cur_t - dt_tan))
        if tk.length < 1e-5:
            tk = tangents[-1]
        tangents.append(tk.normalized())

    # Apply travelling sinusoidal S-wave perpendicular to flight tangent
    for idx, (c, p, tan) in enumerate(zip(dr["ctrls"], pts, tangents)):
        u = idx / 6.0
        phase = t_val * wave_freq * math.pi * 2.0 - idx * 0.95
        up = Vector((0, 0, 1))
        right = tan.cross(up)
        if right.length < 1e-4:
            right = Vector((1, 0, 0))
        else:
            right.normalize()
        real_up = right.cross(tan).normalized()

        # Undulation grows smoothly from neck to tail
        amp = wave_amp * (0.35 + 0.95 * u)
        offset = right * (math.sin(phase) * amp) + real_up * (math.cos(phase * 0.85) * amp * 0.55)
        c.location = (p + offset) / scale
        c.keyframe_insert("location", frame=frame)

        # Orient ctrl bone roll to align dragon dorsal UP (+Z) with banking turn!
        # Dragon forward is -Y (so local +Y = -fwd), dorsal is +Z, and right-handed +X = (+Y) x (+Z)!
        fwd = tan
        roll_mat = Matrix.Rotation(math.radians(bank_angle), 3, fwd)
        y_axis = -fwd
        z_hint = roll_mat @ real_up
        x_axis = y_axis.cross(z_hint)
        if x_axis.length < 1e-4:
            x_axis = Vector((1, 0, 0))
        else:
            x_axis.normalize()
        z_axis = x_axis.cross(y_axis).normalized()
        # Proper right-handed rotation matrix (det = +1): columns are (x_axis, y_axis, z_axis)!
        rot_m = Matrix((
            (x_axis.x, y_axis.x, z_axis.x),
            (x_axis.y, y_axis.y, z_axis.y),
            (x_axis.z, y_axis.z, z_axis.z),
        ))
        eu = rot_m.to_euler("XYZ")
        if idx == 0 and abs(head_pitch_deg) > 0.01:
            eu.x += math.radians(head_pitch_deg)
        c.rotation_mode = "XYZ"
        c.rotation_euler = eu
        c.keyframe_insert("rotation_euler", frame=frame)

    # Jaw opening animation
    pb_mouth = dr["arm"].pose.bones.get("mouth")
    if pb_mouth:
        pb_mouth.rotation_mode = "XYZ"
        pb_mouth.rotation_euler = Euler((math.radians(jaw_deg), 0, 0), "XYZ")
        pb_mouth.keyframe_insert("rotation_euler", frame=frame)

    # Wing-flap animation (asymmetric powerful downstroke + graceful hang-time glide!)
    wph = t_val * wing_freq * math.pi * 2.0
    flap = wing_base + wing_amp * (math.sin(wph) + 0.24 * math.sin(2.0 * wph))
    for side, piv in dr["wings"]:
        # Wing fold tucks wings backward & slightly downward along body (e.g., perched/diving!)
        piv.rotation_euler = Euler((
            math.radians(lerp(0.0, -28.0, wing_fold)),
            math.radians(side * lerp(-flap, 42.0, wing_fold)),
            math.radians(side * lerp(0.0, 52.0, wing_fold)),
        ), "XYZ")
        piv.keyframe_insert("rotation_euler", frame=frame)


# =============================================================================
# 5. SCULPTED MULTI-PUFF GHIBLI CUMULUS CLOUD CLUSTER & VOLCANIC CRAG BUILDERS
# =============================================================================
def build_cloud_bank(name, col, mat, puffs, seed=1):
    """Builds a sculpted multi-lobe Ghibli cumulus cloud cluster (zero single smooth balls!)."""
    rng = random.Random(seed)
    parent = bpy.data.objects.new(name, None)
    col.objects.link(parent)
    objs = [parent]
    for i, (x, y, z, r, sx, sy, sz) in enumerate(puffs):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=r, location=(x, y, z))
        o = bpy.context.active_object
        o.name = f"{name}_Lobe_{i:02d}"
        for c in list(o.users_collection):
            c.objects.unlink(o)
        col.objects.link(o)
        for p in o.data.polygons:
            p.use_smooth = True
        o.scale = (sx, sy, sz)
        o.rotation_euler = (rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28))
        # Two-octave cauliflower Ghibli cumulus billow displacement (broad lobes + fine painterly bumps)
        tex = bpy.data.textures.new(f"{name}_T_{i}", type="CLOUDS")
        tex.noise_scale = max(0.85, r * 0.28)
        tex.noise_depth = 4
        disp = o.modifiers.new("Billow", "DISPLACE")
        disp.texture = tex
        disp.strength = r * 0.36
        tex2 = bpy.data.textures.new(f"{name}_T2_{i}", type="CLOUDS")
        tex2.noise_scale = max(0.35, r * 0.11)
        tex2.noise_depth = 3
        disp2 = o.modifiers.new("BillowFine", "DISPLACE")
        disp2.texture = tex2
        disp2.strength = r * 0.14
        o.data.materials.append(mat)
        o.parent = parent
        objs.append(o)
    return parent, objs


def build_volcanic_crag(name, col, ink_mat, location=(0, 0, 0), scale=(18, 16, 11)):
    """Jagged snow-dusted volcanic basalt peak with cel shading & crisp ink silhouette."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.0, location=location)
    rock = bpy.context.active_object
    rock.name = name
    for c in list(rock.users_collection):
        c.objects.unlink(rock)
    col.objects.link(rock)
    bm = bmesh.new()
    bm.from_mesh(rock.data)
    rng = random.Random(404)
    for v in bm.verts:
        # Flatten top slightly into a dramatic cliff shrine ledge + jagged ridges on sides
        co = v.co
        if co.z > 0.35:
            co.z = 0.35 + (co.z - 0.35) * 0.28
        ang = math.atan2(co.y, co.x)
        ridge = 1.0 + 0.26 * math.sin(ang * 5.0 + co.z * 3.0) + 0.14 * math.cos(ang * 9.0) + rng.uniform(-0.06, 0.06)
        co.x *= scale[0] * ridge
        co.y *= scale[1] * ridge
        co.z *= scale[2] * (1.0 + 0.12 * math.sin(ang * 3.0))
    bm.to_mesh(rock.data)
    bm.free()
    for p in rock.data.polygons:
        p.use_smooth = False  # Crisp faceted anime rock planes!
    # Add organic rocky crag detail so snow ledge looks natural, never flat geometric
    rtex = bpy.data.textures.new(f"RockTex_{name}", type="CLOUDS")
    rtex.noise_scale = 3.2; rtex.noise_depth = 4
    rdisp = rock.modifiers.new("RockDetail", "DISPLACE")
    rdisp.texture = rtex; rdisp.strength = 1.65

    # Cel rock material with snow cap on upward-facing planes (Normal.Z > 0.62)
    mat = bpy.data.materials.new(f"Mat_{name}")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")

    rock_ramp = nt.nodes.new("ShaderNodeValToRGB")
    rock_ramp.color_ramp.elements[0].position = 0.20; rock_ramp.color_ramp.elements[0].color = (0.08, 0.08, 0.15, 1)
    rock_ramp.color_ramp.elements[1].position = 0.36; rock_ramp.color_ramp.elements[1].color = (0.22, 0.20, 0.28, 1)
    r2 = rock_ramp.color_ramp.elements.new(0.64); r2.color = (0.38, 0.34, 0.40, 1)

    snow_ramp = nt.nodes.new("ShaderNodeValToRGB")
    snow_ramp.color_ramp.elements[0].position = 0.22; snow_ramp.color_ramp.elements[0].color = (0.42, 0.46, 0.64, 1)
    snow_ramp.color_ramp.elements[1].position = 0.44; snow_ramp.color_ramp.elements[1].color = (0.94, 0.91, 0.89, 1)

    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    s_mask = nt.nodes.new("ShaderNodeMapRange")
    s_mask.inputs["From Min"].default_value = 0.56
    s_mask.inputs["From Max"].default_value = 0.68

    mix_rs = nt.nodes.new("ShaderNodeMix")
    mix_rs.data_type = "RGBA"

    nt.links.new(diff.outputs["BSDF"], s2r.inputs["Shader"])
    nt.links.new(s2r.outputs["Color"], bw.inputs["Color"])
    nt.links.new(bw.outputs["Val"], rock_ramp.inputs["Fac"])
    nt.links.new(bw.outputs["Val"], snow_ramp.inputs["Fac"])
    nt.links.new(geo.outputs["Normal"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], s_mask.inputs["Value"])
    nt.links.new(s_mask.outputs["Result"], mix_rs.inputs["Factor"])
    nt.links.new(rock_ramp.outputs["Color"], mix_rs.inputs["A"])
    nt.links.new(snow_ramp.outputs["Color"], mix_rs.inputs["B"])
    nt.links.new(mix_rs.outputs["Result"], emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    rock.data.materials.append(mat)
    ink = make_baked_ink_shell(rock, col, ink_mat, thickness=0.14)
    return [rock, ink]


# =============================================================================
# 6. BUILD MASTER SCENE
# =============================================================================
def build():
    clear_scene()
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.frame_start, sc.frame_end = 1, FRAMES
    sc.render.resolution_x, sc.render.resolution_y = RES
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            continue
    e = sc.eevee
    e.taa_render_samples = 6
    if hasattr(e, "use_raytracing"):
        e.use_raytracing = False
    if hasattr(e, "shadow_ray_count"):
        e.shadow_ray_count = 1
    if hasattr(e, "shadow_step_count"):
        e.shadow_step_count = 4

    sc.render.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0

    # Subtle ambient fill world (sky tinting, hidden behind transparent film)
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.14, 0.16, 0.28, 1.0)
    bg.inputs["Strength"].default_value = 0.38

    REG = assets.registry()
    ink_mat = make_ink_mat()
    baked_wing = prepare_baked_wing(REG)

    # --- 4 HERO DRAGONS ---
    pal_kagutsu = {
        "body": ((0.06, 0.055, 0.14), (0.20, 0.18, 0.28), (0.48, 0.39, 0.36)),
        "belly": ((0.28, 0.12, 0.13), (0.76, 0.50, 0.28), (0.98, 0.85, 0.54)),
        "mane": ((0.24, 0.05, 0.09), (0.76, 0.24, 0.12), (0.99, 0.64, 0.24)),
        "wing": ((0.17, 0.045, 0.10), (0.58, 0.16, 0.12), (0.96, 0.48, 0.20)),
        "rim": (1.0, 0.86, 0.46),
        "eye": (1.0, 0.78, 0.18),
        "chest_glow": (0.45, 0.12, 0.02), "chest_glow_str": 0.24,
        "wing_glow": (0.45, 0.13, 0.03), "wing_glow_str": 0.32,
    }
    pal_gale = {
        "body": ((0.06, 0.10, 0.22), (0.22, 0.34, 0.56), (0.56, 0.72, 0.92)),
        "belly": ((0.20, 0.26, 0.42), (0.64, 0.74, 0.88), (0.92, 0.96, 1.0)),
        "mane": ((0.26, 0.36, 0.56), (0.68, 0.80, 0.96), (0.94, 0.98, 1.0)),
        "wing": ((0.10, 0.16, 0.34), (0.34, 0.48, 0.76), (0.72, 0.86, 1.0)),
        "rim": (0.78, 0.92, 1.0),
        "eye": (0.75, 0.95, 1.0),
        "wing_glow": (0.14, 0.26, 0.50), "wing_glow_str": 0.22,
    }
    pal_bramble = {
        "body": ((0.04, 0.13, 0.13), (0.16, 0.40, 0.33), (0.40, 0.68, 0.52)),
        "belly": ((0.18, 0.22, 0.16), (0.62, 0.58, 0.38), (0.88, 0.84, 0.62)),
        "mane": ((0.24, 0.11, 0.08), (0.68, 0.36, 0.18), (0.92, 0.62, 0.32)),
        "wing": ((0.06, 0.18, 0.16), (0.22, 0.48, 0.38), (0.48, 0.74, 0.56)),
        "rim": (0.86, 0.96, 0.78),
        "eye": (0.88, 0.98, 0.42),
    }
    pal_spark = {
        "body": ((0.24, 0.05, 0.10), (0.76, 0.22, 0.15), (0.98, 0.50, 0.24)),
        "belly": ((0.38, 0.18, 0.10), (0.88, 0.66, 0.28), (1.0, 0.92, 0.56)),
        "mane": ((0.42, 0.20, 0.06), (0.96, 0.68, 0.18), (1.0, 0.92, 0.46)),
        "wing": ((0.28, 0.06, 0.10), (0.86, 0.32, 0.14), (1.0, 0.68, 0.24)),
        "rim": (1.0, 0.92, 0.55),
        "eye": (1.0, 0.92, 0.34),
        "chest_glow": (0.65, 0.24, 0.04), "chest_glow_str": 0.35,
        "wing_glow": (0.62, 0.22, 0.04), "wing_glow_str": 0.40,
    }

    kagutsu = build_dragon_instance("Kagutsu", REG, baked_wing, ink_mat, pal_kagutsu, winged=True, wing_scale=12.6, ribbons=True)
    gale = build_dragon_instance("Gale", REG, baked_wing, ink_mat, pal_gale, winged=True, wing_scale=11.4, ribbons=False)
    bramble = build_dragon_instance("Bramble", REG, baked_wing, ink_mat, pal_bramble, winged=False, ribbons=False)
    spark = build_dragon_instance("Spark", REG, baked_wing, ink_mat, pal_spark, winged=True, wing_scale=10.5, ribbons=False)

    # Companions appear ONLY in Movement V (Night: frames 1021-1332)
    for comp in (gale, bramble, spark):
        key_visibility(comp["all_objs"], [SHOT_NIGHT])

    # --- SHRINE & VOLCANIC CRAG SET (Movements I Dawn & IV-A Dusk) ---
    SET = assets.collection("GEN_SET")
    crag_objs = build_volcanic_crag("Crater_Crag", SET, ink_mat, location=(-6.0, -8.0, -8.8), scale=(24.0, 22.0, 12.5))

    lantern_roots = assets.append_model("lantern_temple", REG)
    lcol = bpy.data.collections["lantern_temple"]
    m_stone = make_cel_mat("Cel_Shrine_Stone", (0.12, 0.12, 0.22), (0.34, 0.35, 0.43), (0.64, 0.60, 0.58), (1.0, 0.86, 0.58), 0.55, ao_dist=0.55, ao_ink=0.72)
    lantern_all = list(lcol.all_objects)
    for o in list(lantern_all):
        if o.type == "MESH":
            o.data.materials.clear()
            o.data.materials.append(m_stone)
            lantern_all.append(make_baked_ink_shell(o, lcol, ink_mat, thickness=0.015))
        elif o.type == "LIGHT":
            o.data.energy = 0.0  # Replaced by our animated shrine fire light
    assets.fit(lantern_roots, 6.2)
    assets.place_on(lantern_roots, -12.5, -18.0, -4.3)
    shrine_fire_pos = Vector((-12.5, -18.0, 0.15))

    # Shrine fire anchor + warm brazier point light (dark in Dawn, ignites in Dusk at t=39.0s -> f=937!)
    shrine_anc = bpy.data.objects.new("Shrine.fire", None)
    shrine_anc.location = shrine_fire_pos
    SET.objects.link(shrine_anc)

    shrine_light = bpy.data.objects.new("Shrine_Brazier_Light", bpy.data.lights.new("Shrine_Brazier_Light", "POINT"))
    shrine_light.location = shrine_fire_pos + Vector((0.8, -0.6, 0.4))
    shrine_light.data.color = (1.0, 0.52, 0.14)
    shrine_light.data.shadow_soft_size = 2.5
    SET.objects.link(shrine_light)
    for f, en in [(1, 0.0), (924, 0.0), (938, 16000.0), (952, 22000.0), (975, 18500.0), (1020, 19500.0), (1021, 0.0)]:
        shrine_light.data.energy = en
        shrine_light.data.keyframe_insert("energy", frame=f)

    # Glowing fire core inside the stone lantern during Dusk
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.45, location=shrine_fire_pos)
    fire_orb = bpy.context.active_object
    fire_orb.name = "Shrine_Fire_Orb"
    for c in list(fire_orb.users_collection):
        c.objects.unlink(fire_orb)
    SET.objects.link(fire_orb)
    fire_orb.data.materials.append(make_eye_mat("Shrine_Fire_Mat", (1.0, 0.72, 0.22), 5.0))
    for f, sc_v in [(1, 0.0), (930, 0.0), (944, 1.0), (1020, 1.0), (1021, 0.0)]:
        fire_orb.scale = (sc_v, sc_v, sc_v * 1.4)
        fire_orb.keyframe_insert("scale", frame=f)

    key_visibility(crag_objs + lantern_all + [fire_orb], [SHOT_DAWN, SHOT_DUSK])

    # --- SCULPTED MULTI-PUFF GHIBLI CEL CLOUD BANKS (Movements II-B, III-A, III-B, V) ---
    CLOUDS = assets.collection("GEN_CLOUDS")

    # II-B Storm Wall Cloud Bank (frames 469-600) — positioned cleanly on RIGHT side of frame, clear of camera!
    mat_cloud_wall = make_cloud_mat("Cloud_Wall", (0.20, 0.25, 0.40), (0.48, 0.53, 0.66), (0.86, 0.84, 0.79))
    wall_puffs = [
        (10, -20, 6, 8.5, 1.2, 1.0, 1.15), (22, -22, 3, 10.0, 1.2, 1.1, 1.2), (32, -20, 10, 9.5, 1.3, 1.0, 1.1),
        (14, -26, -3, 8.0, 1.2, 1.1, 0.9), (24, -24, 15, 9.8, 1.4, 1.0, 1.0), (14, -14, 14, 7.6, 1.2, 1.0, 0.9),
        (28, -28, -4, 9.0, 1.3, 1.1, 1.0), (36, -16, 4, 9.0, 1.1, 1.2, 1.1), (18, -14, -6, 7.5, 1.4, 1.0, 0.8),
        (26, -16, 12, 8.0, 1.3, 1.0, 0.9),
    ]
    c_wall_root, c_wall_objs = build_cloud_bank("CloudWall_S03", CLOUDS, mat_cloud_wall, wall_puffs, seed=303)
    # Cloud wall stands right-of-center as Kagutsu charges left->right INTO it (real 3D depth occlusion!)
    c_wall_root.location = Vector((12.0, 0.0, 0.0))
    c_wall_root.keyframe_insert("location", frame=469)
    c_wall_root.location = Vector((0.0, 0.0, 0.5))
    c_wall_root.keyframe_insert("location", frame=560)
    c_wall_root.location = Vector((-12.0, 0.0, 0.5))
    c_wall_root.keyframe_insert("location", frame=600)
    key_visibility(c_wall_objs, [SHOT_ENTRY])

    # III-A Storm Interior Tunnel Clouds (frames 601-768) — stratified thunderhead banks (never round balls!)
    mat_cloud_storm = make_cloud_mat("Cloud_Storm", (0.07, 0.10, 0.18), (0.17, 0.23, 0.37), (0.38, 0.46, 0.62), flash_col=(0.88, 0.95, 1.0))
    storm_puffs = [
        (-30, -14, 19, 12.0, 1.85, 1.4, 0.52), (28, -16, 17, 12.5, 1.85, 1.4, 0.52),
        (-26, -10, -14, 11.5, 1.9, 1.3, 0.50), (24, -8, -15, 12.0, 1.9, 1.3, 0.50),
        (-34, 8, 4, 11.0, 1.6, 1.7, 0.58), (34, 6, 2, 11.0, 1.6, 1.7, 0.58),
        (4, 24, 16, 14.0, 2.2, 1.3, 0.52), (-4, 26, -13, 14.5, 2.2, 1.3, 0.52),
    ]
    c_storm_root, c_storm_objs = build_cloud_bank("CloudTunnel_S04", CLOUDS, mat_cloud_storm, storm_puffs, seed=404)
    c_storm_root.location = Vector((0, -10, 0))
    c_storm_root.keyframe_insert("location", frame=601)
    c_storm_root.location = Vector((0, 26, -2))
    c_storm_root.keyframe_insert("location", frame=768)
    key_visibility(c_storm_objs, [SHOT_SQUALL])

    # III-B Sunlit Peach-Gold & Lilac Storm-Ceiling Deck Matching bg_storm_break.jpg!
    mat_cloud_break = make_cloud_mat("Cloud_Break", (0.28, 0.22, 0.38), (0.64, 0.49, 0.51), (0.95, 0.78, 0.56))
    brk_L_puffs = [(-15, -4, -12, 8.8, 1.4, 1.3, 0.68), (-26, -10, -11, 10.0, 1.5, 1.2, 0.72), (-18, 8, -13, 9.2, 1.3, 1.3, 0.68)]
    brk_R_puffs = [(15, -4, -12, 8.8, 1.4, 1.3, 0.68), (26, -10, -11, 10.0, 1.5, 1.2, 0.72), (18, 8, -13, 9.2, 1.3, 1.3, 0.68)]
    brk_L_root, brk_L_objs = build_cloud_bank("CloudBreakL_S05", CLOUDS, mat_cloud_break, brk_L_puffs, seed=505)
    brk_R_root, brk_R_objs = build_cloud_bank("CloudBreakR_S05", CLOUDS, mat_cloud_break, brk_R_puffs, seed=506)
    brk_L_root.location = Vector((4.0, 0.0, 0.0)); brk_L_root.keyframe_insert("location", frame=769)
    brk_L_root.location = Vector((-18.0, 4.0, -9.0)); brk_L_root.keyframe_insert("location", frame=835)
    brk_L_root.location = Vector((-26.0, 6.0, -14.0)); brk_L_root.keyframe_insert("location", frame=888)
    brk_R_root.location = Vector((-4.0, 0.0, 0.0)); brk_R_root.keyframe_insert("location", frame=769)
    brk_R_root.location = Vector((18.0, 4.0, -9.0)); brk_R_root.keyframe_insert("location", frame=835)
    brk_R_root.location = Vector((26.0, 6.0, -14.0)); brk_R_root.keyframe_insert("location", frame=888)
    key_visibility(brk_L_objs + brk_R_objs, [SHOT_BREAK])

    # V Moonlit Indigo Cloud Sea Matching bg_night.jpg (deep twilight indigo, low along bottom edge!)
    mat_cloud_night = make_cloud_mat("Cloud_Night", (0.05, 0.07, 0.17), (0.14, 0.18, 0.34), (0.30, 0.36, 0.56))
    night_puffs = [
        (-52, -14, -29, 13.0, 1.6, 1.3, 0.56), (-22, -18, -31, 14.0, 1.6, 1.2, 0.55),
        (12, -16, -30, 13.5, 1.6, 1.3, 0.56), (46, -12, -28, 14.5, 1.6, 1.2, 0.56),
        (-34, 16, -27, 14.0, 1.7, 1.3, 0.56), (8, 18, -28, 15.0, 1.7, 1.3, 0.56),
        (46, 16, -26, 14.0, 1.7, 1.3, 0.56),
    ]
    c_night_root, c_night_objs = build_cloud_bank("CloudSea_S08", CLOUDS, mat_cloud_night, night_puffs, seed=808)
    c_night_root.location = Vector((0, 0, -2))
    c_night_root.keyframe_insert("location", frame=1021)
    c_night_root.location = Vector((-16, 18, -8))
    c_night_root.keyframe_insert("location", frame=1332)
    key_visibility(c_night_objs, [SHOT_NIGHT])

    # --- LIGHTING RIG (KEYED PER MOVEMENT + REAL 3D LIGHTNING STRIKES) ---
    LIGHTS = assets.collection("GEN_LIGHTS")
    sun = bpy.data.objects.new("Key_Sun", bpy.data.lights.new("Key_Sun", "SUN"))
    LIGHTS.objects.link(sun)

    # Shot-by-shot key light color, energy & direction (constant transitions across cuts)
    sun_keys = [
        # Dawn: low warm golden sunrise from right-front
        (1, 3.6, (1.0, 0.80, 0.56), (58, 12, -125)),
        (160, 5.2, (1.0, 0.85, 0.62), (50, 14, -128)),
        (312, 5.6, (1.0, 0.88, 0.68), (46, 15, -130)),
        # Morning Pass: crisp clean high alpine sunlight
        (313, 5.8, (1.0, 0.96, 0.88), (38, 10, -115)),
        (468, 5.6, (1.0, 0.95, 0.86), (40, 10, -118)),
        # Cloud Entry: dimming into cool storm light
        (469, 4.2, (0.86, 0.90, 1.0), (48, 8, -110)),
        (600, 1.6, (0.55, 0.68, 0.92), (56, 5, -100)),
        # Storm Squall: grim dim indigo ambient sun (lightning point-lights do the drama!)
        (601, 1.0, (0.45, 0.58, 0.88), (62, 0, -90)),
        (768, 1.1, (0.48, 0.60, 0.90), (62, 0, -90)),
        # Breakthrough: blazing warm late-afternoon golden sun from upper right!
        (769, 6.4, (1.0, 0.86, 0.56), (42, -12, -132)),
        (888, 6.2, (1.0, 0.84, 0.54), (44, -10, -130)),
        # Dusk Call: low apricot-rose sunset grazing the cliff
        (889, 2.8, (1.0, 0.60, 0.42), (76, 8, -140)),
        (1020, 1.9, (0.95, 0.48, 0.46), (82, 8, -142)),
        # Night: crisp luminous silver-blue moonlight from upper-right!
        (1021, 4.6, (0.76, 0.88, 1.0), (46, -15, -148)),
        (1332, 4.8, (0.78, 0.89, 1.0), (44, -15, -150)),
    ]
    for f, en, col, rot_deg in sun_keys:
        sun.data.energy = en
        sun.data.color = col
        sun.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        sun.data.keyframe_insert("energy", frame=f)
        sun.data.keyframe_insert("color", frame=f)
        sun.keyframe_insert("rotation_euler", frame=f)

    # Storm Lightning Point Lights (behind/above-side so strikes carve crisp white cel silhouette rims, never chalk-white blowout!)
    bolt = bpy.data.objects.new("Storm_Lightning", bpy.data.lights.new("Storm_Lightning", "POINT"))
    bolt.data.color = (0.82, 0.92, 1.0)
    bolt.data.shadow_soft_size = 5.0
    LIGHTS.objects.link(bolt)
    bolt.data.energy = 0.0
    bolt.data.keyframe_insert("energy", frame=1)
    bolt_locs = [Vector((18, 8, 24)), Vector((-18, 10, 22)), Vector((24, 4, 26))]
    for bf, bloc in zip(LIGHTNING_FRAMES, bolt_locs):
        bolt.location = bloc
        bolt.keyframe_insert("location", frame=bf - 2)
        for df, en in [(-2, 0.0), (0, 95000.0), (2, 28000.0), (4, 68000.0), (8, 0.0)]:
            bolt.data.energy = en
            bolt.data.keyframe_insert("energy", frame=bf + df)
    bolt.data.energy = 0.0
    bolt.data.keyframe_insert("energy", frame=769)

    # =========================================================================
    # 7. CHOREOGRAPH ALL 5 MOVEMENTS (EXACT CAMERA + DRAGON MOTION)
    # =========================================================================
    CAM = assets.collection("GEN_CAMERA")
    cam = bpy.data.objects.new("Main_Camera", bpy.data.cameras.new("Main_Camera"))
    cam.data.clip_end = 800.0
    CAM.objects.link(cam)
    tgt = bpy.data.objects.new("Main_Camera_Target", None)
    CAM.objects.link(tgt)
    tr = cam.constraints.new("TRACK_TO")
    tr.target, tr.track_axis, tr.up_axis = tgt, "TRACK_NEGATIVE_Z", "UP_Y"
    sc.camera = cam

    def key_cam(frame, pos, look, lens=38.0):
        cam.location = Vector(pos)
        tgt.location = Vector(look)
        cam.data.lens = lens
        cam.keyframe_insert("location", frame=frame)
        tgt.keyframe_insert("location", frame=frame)
        cam.data.keyframe_insert("lens", frame=frame)

    def shot_frames(a, b, step=3):
        fs = list(range(a, b + 1, step))
        if fs[-1] != b:
            fs.append(b)
        return fs

    # ---- MOVEMENT I: DAWN — THE WAKING (Frames 1..312, 13.0 s, 1 continuous crane shot!) ----
    # Starts regally coiled ON TOP of the snow peak beside the stone lantern (strong opening hook!),
    # lifts head & unfurls crimson wings (3.0-5.5s), then launches upward-right into golden sunrise!
    def dawn_fly_path(t_s):
        u_fly = smoothstep((t_s - 4.2) / 8.8)
        x = lerp(-2.0, 26.0, u_fly) + math.sin(t_s * 0.75) * 2.5 * u_fly
        y = lerp(-15.0, -44.0, u_fly)
        z = lerp(3.4, 24.0, u_fly ** 1.1)
        return Vector((x, y, z))

    def pose_dawn_frame(frame, t_s):
        u_lift = smoothstep((t_s - 1.2) / 3.0)
        u_blend = smoothstep((t_s - 3.8) / 2.2)
        u_fly = smoothstep((t_s - 4.2) / 8.8)
        # Regal coiled resting pose cleanly ON TOP of the crag beside the stone lantern (head facing right-front!)
        perch_pts = [
            Vector((lerp(-4.2, -1.5, u_lift), lerp(-14.8, -15.5, u_lift), lerp(2.6, 5.2, u_lift))),
            Vector((lerp(-9.5, -6.8, u_lift), lerp(-11.0, -11.8, u_lift), lerp(2.0, 3.2, u_lift))),
            Vector((-13.5, -5.5, 1.2)),
            Vector((-15.0, 2.0, 0.2)),
            Vector((-12.5, 9.5, -0.8)),
            Vector((-7.0, 15.5, -1.8)),
            Vector((0.5, 19.5, -2.6)),
        ]
        if u_blend >= 0.999:
            jaw = 6.0 + 24.0 * math.sin(clamp((t_s - 4.8) / 2.6) * math.pi)
            pose_dragon_frame(
                kagutsu, frame, dawn_fly_path, t_s,
                speed_arc=lerp(0.65, 1.25, u_fly),
                wave_amp=lerp(1.4, 2.8, u_fly), wave_freq=lerp(0.6, 1.05, u_fly),
                bank_angle=lerp(0.0, -14.0, u_fly),
                wing_amp=lerp(16.0, 34.0, u_fly), wing_freq=0.58, wing_base=10.0,
                wing_fold=0.0, jaw_deg=jaw, head_pitch_deg=lerp(6.0, 10.0, u_fly),
            )
            return

        # Compute flying targets for smooth blend out of coiled perch (t = 3.8..6.0s)
        fly_pts = []
        p_head = dawn_fly_path(t_s)
        for idx in range(7):
            fly_pts.append(p_head + Vector((-idx * 5.8, idx * 5.8, -idx * 1.1)))

        kagutsu["root"].scale = Vector((1.0, 1.0, 1.0))
        kagutsu["root"].keyframe_insert("scale", frame=frame)
        pts = [lerp_vec(pp, fp, u_blend) for pp, fp in zip(perch_pts, fly_pts)]
        for idx, (c, p) in enumerate(zip(kagutsu["ctrls"], pts)):
            c.location = p
            c.keyframe_insert("location", frame=frame)
            fwd = (pts[idx] - pts[idx + 1]).normalized() if idx < 6 else (pts[5] - pts[6]).normalized()
            y_axis = -fwd
            x_axis = y_axis.cross(Vector((0, 0, 1))).normalized()
            z_axis = x_axis.cross(y_axis).normalized()
            rot_m = Matrix(((x_axis.x, y_axis.x, z_axis.x), (x_axis.y, y_axis.y, z_axis.y), (x_axis.z, y_axis.z, z_axis.z)))
            eu = rot_m.to_euler("XYZ")
            if idx == 0:
                eu.x += math.radians(lerp(-4.0, 12.0, u_lift))
            c.rotation_mode = "XYZ"
            c.rotation_euler = eu
            c.keyframe_insert("rotation_euler", frame=frame)

        pb_mouth = kagutsu["arm"].pose.bones.get("mouth")
        if pb_mouth:
            jaw = 4.0 + 22.0 * math.sin(clamp((t_s - 4.4) / 2.6) * math.pi)
            pb_mouth.rotation_mode = "XYZ"
            pb_mouth.rotation_euler = Euler((math.radians(jaw), 0, 0), "XYZ")
            pb_mouth.keyframe_insert("rotation_euler", frame=frame)

        # Wings tucked smoothly back-down along flanks while waking (never sticking straight up!), unfurling at 3.2-5.4s!
        unfurl = smoothstep((t_s - 3.0) / 2.4)
        wph = t_s * 0.58 * math.pi * 2.0
        flap = 8.0 + 24.0 * unfurl * (math.sin(wph) + 0.24 * math.sin(2.0 * wph))
        for side, piv in kagutsu["wings"]:
            piv.rotation_euler = Euler((
                math.radians(lerp(-18.0, 0.0, unfurl)),
                math.radians(side * lerp(22.0, -flap, unfurl)),
                math.radians(side * lerp(44.0, 0.0, unfurl)),
            ), "XYZ")
            piv.keyframe_insert("rotation_euler", frame=frame)

    for f in shot_frames(SHOT_DAWN[0], SHOT_DAWN[1], 3):
        pose_dawn_frame(f, (f - 1) / FPS)
    # Unbroken 13s crane pullback: starts framed regally on Kagutsu + stone lantern, cranes up & back against sunrise!
    key_cam(1, (-24.0, -39.0, 6.2), (-6.5, -14.0, 1.8), lens=42.0)
    key_cam(96, (-27.0, -44.0, 7.8), (-4.0, -14.5, 3.2), lens=40.0)
    key_cam(192, (-35.0, -56.0, 13.5), (3.0, -22.0, 8.5), lens=36.0)
    key_cam(312, (-46.0, -78.0, 25.0), (16.0, -36.0, 19.0), lens=32.0)

    # ---- MOVEMENT II-A: MORNING — THE HIGH PASS (Frames 313..468, 6.5 s) ----
    # Unclamped u lets backward spine sampling stay outstretched in mid-flight from frame 313!
    def pass_path(t_s):
        u = (t_s - 13.0) / 6.5
        x = lerp(-36.0, 34.0, u)
        y = -18.0 - 14.0 * math.sin(clamp(u) * math.pi)
        z = 12.0 + 7.5 * math.sin(clamp(u) * math.pi * 1.15)
        return Vector((x, y, z))

    for f in shot_frames(SHOT_PASS[0], SHOT_PASS[1], 3):
        t_s = (f - 1) / FPS
        u = (t_s - 13.0) / 6.5
        pose_dragon_frame(
            kagutsu, f, pass_path, t_s,
            speed_arc=1.35, wave_amp=2.6, wave_freq=1.1,
            bank_angle=lerp(-22.0, 20.0, clamp(u)),
            wing_amp=30.0, wing_freq=0.62, wing_base=8.0, jaw_deg=12.0,
        )
    key_cam(313, (-18.0, -82.0, 28.0), (-12.0, -20.0, 12.0), lens=32.0)
    key_cam(390, (-4.0, -78.0, 24.0), (-4.0, -26.0, 15.0), lens=34.0)
    key_cam(468, (16.0, -74.0, 21.0), (14.0, -22.0, 14.0), lens=34.0)

    # ---- MOVEMENT II-B: INTO THE STORM WALL (Frames 469..600, 5.5 s) ----
    def entry_path(t_s):
        u = (t_s - 19.5) / 5.5
        return Vector((lerp(-22.0, 22.0, u), -20.0 + math.sin(u * math.pi) * 2.0, 5.0 + math.sin(u * math.pi * 2.0) * 1.4))

    for f in shot_frames(SHOT_ENTRY[0], SHOT_ENTRY[1], 3):
        t_s = (f - 1) / FPS
        pose_dragon_frame(
            kagutsu, f, entry_path, t_s,
            speed_arc=1.25, wave_amp=2.2, wave_freq=1.25,
            bank_angle=-8.0, wing_amp=34.0, wing_freq=0.72, wing_base=6.0, jaw_deg=18.0,
        )
    key_cam(469, (-16.0, -68.0, 14.0), (-4.0, -20.0, 5.0), lens=40.0)
    key_cam(540, (-10.0, -68.0, 13.5), (2.0, -20.0, 5.0), lens=40.0)
    key_cam(600, (-4.0, -68.0, 13.0), (8.0, -20.0, 5.0), lens=38.0)

    # ---- MOVEMENT III-A: INSIDE THE SQUALL (Frames 601..768, 7.0 s) ----
    # Unclamped forward diagonal battle flight -> outstretched fierce silhouette from very first frame (f601)!
    def squall_path(t_s):
        u = (t_s - 25.0) / 7.0
        return Vector((
            lerp(-18.0, 18.0, u) + math.sin(t_s * 1.2) * 2.4,
            lerp(-14.0, -30.0, u),
            lerp(2.0, 11.0, u) + math.cos(t_s * 1.3) * 1.7,
        ))

    for f in shot_frames(SHOT_SQUALL[0], SHOT_SQUALL[1], 3):
        t_s = (f - 1) / FPS
        pose_dragon_frame(
            kagutsu, f, squall_path, t_s,
            speed_arc=1.30, wave_amp=2.8, wave_freq=1.25,
            bank_angle=math.sin(t_s * 1.5) * 14.0 - 8.0,
            wing_amp=36.0, wing_freq=0.82, wing_base=6.0, jaw_deg=24.0,
        )
    key_cam(601, (-26.0, -56.0, 12.0), (-6.0, -16.0, 4.0), lens=36.0)
    key_cam(690, (-14.0, -60.0, 11.0), (2.0, -22.0, 7.0), lens=38.0)
    key_cam(768, (-4.0, -64.0, 14.0), (10.0, -26.0, 10.0), lens=36.0)

    # ---- MOVEMENT III-B: STORM BREAKTHROUGH (Frames 769..888, 5.0 s) ----
    def break_path(t_s):
        u = clamp((t_s - 32.0) / 5.0)
        e = smoothstep(u)
        return Vector((lerp(-4.0, 14.0, e), lerp(-8.0, -26.0, e), lerp(-5.0, 29.0, e ** 0.82)))

    for f in shot_frames(SHOT_BREAK[0], SHOT_BREAK[1], 3):
        t_s = (f - 1) / FPS
        u = clamp((t_s - 32.0) / 5.0)
        fold = 0.72 * (1.0 - smoothstep(u / 0.32))
        jaw = 14.0 + 30.0 * math.sin(clamp((t_s - 32.4) / 3.4) * math.pi)
        pose_dragon_frame(
            kagutsu, f, break_path, t_s,
            speed_arc=1.55, wave_amp=2.6, wave_freq=1.25,
            bank_angle=-12.0, wing_amp=36.0, wing_freq=0.78, wing_base=14.0,
            wing_fold=fold, jaw_deg=jaw, head_pitch_deg=14.0,
        )
    key_cam(769, (-24.0, -40.0, 7.0), (-2.0, -8.0, 5.0), lens=34.0)
    key_cam(828, (-28.0, -48.0, 16.0), (4.0, -16.0, 15.0), lens=35.0)
    key_cam(888, (-34.0, -56.0, 24.0), (10.0, -22.0, 22.0), lens=34.0)

    # ---- MOVEMENT IV-A: DUSK — THE CALL (Frames 889..1020, 5.5 s) ----
    def pose_dusk_perch(frame, t_s):
        u_call = smoothstep((t_s - 39.8) / 1.35)
        breath = math.sin(t_s * 1.4) * 0.18
        perch_pts = [
            Vector((lerp(-5.0, -5.2, u_call), lerp(-15.5, -14.5, u_call), lerp(3.4, 8.2, u_call) + breath)),
            Vector((-0.2, -11.8, lerp(2.8, 5.0, u_call) + breath * 0.6)),
            Vector((5.5, -8.2, 1.4)),
            Vector((11.5, -4.8, 0.2)),
            Vector((17.0, 0.5, -0.8)),
            Vector((21.5, 7.5, -1.6)),
            Vector((24.0, 15.0, -2.2)),
        ]
        kagutsu["root"].scale = Vector((1.0, 1.0, 1.0))
        kagutsu["root"].keyframe_insert("scale", frame=frame)
        for idx, (c, p) in enumerate(zip(kagutsu["ctrls"], perch_pts)):
            c.location = p
            c.keyframe_insert("location", frame=frame)
            fwd = (perch_pts[idx] - perch_pts[idx + 1]).normalized() if idx < 6 else (perch_pts[5] - perch_pts[6]).normalized()
            y_axis = -fwd
            x_axis = y_axis.cross(Vector((0, 0, 1))).normalized()
            z_axis = x_axis.cross(y_axis).normalized()
            rot_m = Matrix(((x_axis.x, y_axis.x, z_axis.x), (x_axis.y, y_axis.y, z_axis.y), (x_axis.z, y_axis.z, z_axis.z)))
            eu = rot_m.to_euler("XYZ")
            if idx == 0:
                eu.x += math.radians(lerp(-16.0, 26.0, u_call))
            c.rotation_mode = "XYZ"
            c.rotation_euler = eu
            c.keyframe_insert("rotation_euler", frame=frame)
        pb_mouth = kagutsu["arm"].pose.bones.get("mouth")
        if pb_mouth:
            jaw_ign = 18.0 * math.sin(clamp((t_s - 38.4) / 1.7) * math.pi)
            jaw_call = 24.0 * math.sin(clamp((t_s - 39.8) / 1.6) * math.pi)
            pb_mouth.rotation_mode = "XYZ"
            pb_mouth.rotation_euler = Euler((math.radians(max(4.0, jaw_ign, jaw_call)), 0, 0), "XYZ")
            pb_mouth.keyframe_insert("rotation_euler", frame=frame)
        for side, piv in kagutsu["wings"]:
            piv.rotation_euler = Euler((math.radians(-16.0), math.radians(side * 24.0), math.radians(side * 38.0)), "XYZ")
            piv.keyframe_insert("rotation_euler", frame=frame)

    for f in shot_frames(SHOT_DUSK[0], SHOT_DUSK[1], 3):
        pose_dusk_perch(f, (f - 1) / FPS)
    key_cam(889, (-30.0, -46.0, 7.6), (-4.0, -14.0, 2.8), lens=42.0)
    key_cam(984, (-28.0, -44.0, 8.2), (-4.5, -14.0, 4.2), lens=44.0)
    key_cam(1020, (-28.0, -44.0, 8.2), (-4.5, -14.0, 4.2), lens=44.0)

    # ---- MOVEMENT V: NIGHT — FLIGHT OF LANTERNS (Frames 1021..1332, 13.0 s) ----
    # Unclamped u so all 4 dragons enter stretched out cleanly from the first moonlit frame!
    def night_kagutsu(t_s):
        u = (t_s - 47.0) / 13.0
        return Vector((lerp(-18.0, 24.0, u), lerp(-22.0, -56.0, u), lerp(6.0, 18.0, u) + math.sin(t_s * 0.9) * 2.0))

    def night_gale(t_s):
        u = (t_s - 47.0) / 13.0
        rise = smoothstep((t_s - 47.1) / 3.4)
        return Vector((lerp(-40.0, 2.0, u), lerp(-6.0, -34.0, u), lerp(-22.0, 25.0, rise) + math.sin(t_s * 1.1 + 1.0) * 2.2))

    def night_bramble(t_s):
        u = (t_s - 47.0) / 13.0
        rise = smoothstep((t_s - 48.6) / 3.8)
        return Vector((lerp(4.0, 48.0, u), lerp(-8.0, -42.0, u), lerp(-26.0, 4.0, rise) + math.cos(t_s * 0.85) * 2.4))

    def night_spark(t_s):
        u = (t_s - 47.0) / 13.0
        rise = smoothstep((t_s - 50.0) / 3.2)
        return Vector((lerp(-28.0, 36.0, u), lerp(-34.0, -68.0, u), lerp(-20.0, 23.0, rise) + math.sin(t_s * 1.9) * 2.8))

    for f in shot_frames(SHOT_NIGHT[0], SHOT_NIGHT[1], 4):
        t_s = 47.0 + (f - 1021) / FPS
        jaw_k = 12.0 + 22.0 * math.sin(clamp((t_s - 52.8) / 4.2) * math.pi)
        pose_dragon_frame(kagutsu, f, night_kagutsu, t_s, speed_arc=1.25, wave_amp=2.5, wave_freq=0.95,
                          bank_angle=-12.0, wing_amp=30.0, wing_freq=0.58, wing_base=8.0, jaw_deg=jaw_k, scale=1.0)
        pose_dragon_frame(gale, f, night_gale, t_s, speed_arc=1.35, wave_amp=2.6, wave_freq=1.15,
                          bank_angle=-18.0, wing_amp=34.0, wing_freq=0.72, wing_base=10.0, jaw_deg=14.0, scale=0.84)
        pose_dragon_frame(bramble, f, night_bramble, t_s, speed_arc=1.15, wave_amp=3.2, wave_freq=0.90,
                          bank_angle=10.0, wing_amp=0.0, wing_freq=0.5, jaw_deg=16.0, scale=0.86)
        pose_dragon_frame(spark, f, night_spark, t_s, speed_arc=1.45, wave_amp=2.8, wave_freq=1.55,
                          bank_angle=-16.0, wing_amp=40.0, wing_freq=1.05, wing_base=12.0, jaw_deg=20.0, scale=0.58)

    key_cam(1021, (-8.0, -96.0, 15.0), (-6.0, -20.0, 6.0), lens=33.0)
    key_cam(1176, (4.0, -122.0, 21.0), (8.0, -36.0, 14.0), lens=31.0)
    key_cam(1332, (18.0, -142.0, 25.0), (22.0, -48.0, 18.0), lens=30.0)

    # Make ALL shot-boundary jumps (camera, lights, AND every dragon rig controller!) crisp CONSTANT interpolation!
    cut_frames = {312, 468, 600, 768, 888, 1020}
    anim_targets = [cam, tgt, sun, sun.data, cam.data]
    for dr in (kagutsu, gale, bramble, spark):
        anim_targets.extend([dr["root"], dr["arm"], *dr["ctrls"], *[p for _, p in dr["wings"]]])
    for obj in anim_targets:
        if obj.animation_data and obj.animation_data.action:
            act = obj.animation_data.action
            fcs = []
            if hasattr(act, "fcurves"):
                fcs = list(act.fcurves)
            elif hasattr(act, "layers"):
                for lay in act.layers:
                    for strip in lay.strips:
                        for bag in getattr(strip, "channelbags", []):
                            fcs.extend(bag.fcurves)
            for fc in fcs:
                for kp in fc.keyframe_points:
                    if int(round(kp.co.x)) in cut_frames:
                        kp.interpolation = "CONSTANT"

    bpy.context.view_layer.update()
    print(f"BUILT HEARTHWING SCENE: {FRAMES} frames, {len(bpy.data.objects)} objects, engine={sc.render.engine}")

    if "--" in sys.argv:
        out = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
        bpy.ops.wm.save_as_mainfile(filepath=out)
        print("saved", out)


if __name__ == "__main__":
    build()
