# Quartz Scramble (hsg-word-grid): Blender 5.2 LTS Cycles Seamless PBR Texture Suite Baker (W6-S4-01 / OD-W6-01).
# Bakes 100% seamless 4D-torus-mapped Cycles PBR maps (Albedo, Tangent Normal, Packed ORM [R=AO, G=Roughness, B=Metalness])
# into a gitignored scratch directory (default: art-src/blender/renders/pbr), which tools/build-art.mjs packs into assets/pbr/*.webp.
#
# Usage:
#   blender -b --factory-startup --python art-src/blender/bake_pbr.py -- <outdir>
#   node tools/build-art.mjs

import math
import os
import sys

import bpy
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# Canonical PBR texture manifest (19 WebP maps across 7 physical materials, OD-W6-01)
PBR_SPECS = [
    ('desk-albedo',          1024, 512, 'sRGB',   'desk'),
    ('desk-normal',           512, 256, 'Non-Color', 'desk'),
    ('desk-orm',              512, 256, 'Non-Color', 'desk'),
    ('cedar-albedo',          512, 256, 'sRGB',   'cedar'),
    ('cedar-normal',          512, 256, 'Non-Color', 'cedar'),
    ('cedar-orm',             256, 128, 'Non-Color', 'cedar'),
    ('brass-albedo',          512, 256, 'sRGB',   'brass'),
    ('brass-normal',          256, 128, 'Non-Color', 'brass'),
    ('brass-orm',             256, 128, 'Non-Color', 'brass'),
    ('compass-dial-albedo',   512, 512, 'sRGB',   'compass_dial'),
    ('leather-albedo',        256, 256, 'sRGB',   'leather'),
    ('leather-normal',        256, 256, 'Non-Color', 'leather'),
    ('leather-orm',           256, 256, 'Non-Color', 'leather'),
    ('journal-cover-albedo',  512, 512, 'sRGB',   'journal_cover'),
    ('shale-albedo',          512, 512, 'sRGB',   'shale'),
    ('shale-normal',          256, 256, 'Non-Color', 'shale'),
    ('shale-orm',             256, 256, 'Non-Color', 'shale'),
    ('quartz-normal',         256, 256, 'Non-Color', 'quartz'),
]


def _setup_cycles_bake():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 16
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 0
    sc.render.bake.use_clear = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    return sc


def _clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def _make_bake_plane(mat):
    bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0, 0.0, 0.0))
    ob = bpy.context.active_object
    ob.name = 'bake_plane'
    ob.data.materials.append(mat)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    return ob


def _add_torus_4d_coords(nodes, links, scale_u=1.0, scale_v=1.0):
    """Map UV [0..1]x[0..1] onto a seamless 4D torus so Cycles 4D Noise/Voronoi wraps 100% periodically!"""
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['UV'], sep.inputs['Vector'])

    tau = math.tau

    def trig(src, scale, op):
        mul = nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = tau * scale
        links.new(src, mul.inputs[0])
        fn = nodes.new('ShaderNodeMath')
        fn.operation = op
        links.new(mul.outputs['Value'], fn.inputs[0])
        return fn.outputs['Value']

    cu = trig(sep.outputs['X'], 1.0, 'COSINE')
    su = trig(sep.outputs['X'], 1.0, 'SINE')
    cv = trig(sep.outputs['Y'], 1.0, 'COSINE')
    sv = trig(sep.outputs['Y'], 1.0, 'SINE')

    # Scale torus radii by scale_u / scale_v (inv tau so feature scale matches standard UV units)
    ru = scale_u / tau
    rv = scale_v / tau

    def sc(out_sock, factor):
        m = nodes.new('ShaderNodeMath')
        m.operation = 'MULTIPLY'
        m.inputs[1].default_value = factor
        links.new(out_sock, m.inputs[0])
        return m.outputs['Value']

    vec = nodes.new('ShaderNodeCombineXYZ')
    links.new(sc(cu, ru), vec.inputs['X'])
    links.new(sc(su, ru), vec.inputs['Y'])
    links.new(sc(cv, rv), vec.inputs['Z'])
    w_sock = sc(sv, rv)
    return vec.outputs['Vector'], w_sock, sep.outputs['X'], sep.outputs['Y']


def _bake_emission_array(mat, width, height, color_space='Non-Color'):
    """Bake a Cycles material's Emission output cleanly into a float32 (H, W, 4) top-down NumPy array."""
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    ob = _make_bake_plane(mat)
    nodes = mat.node_tree.nodes

    img = bpy.data.images.new('_bake_tmp', width=width, height=height, alpha=False, float_buffer=True)
    img.colorspace_settings.name = color_space
    tex_node = nodes.new('ShaderNodeTexImage')
    tex_node.image = img
    nodes.active = tex_node

    bpy.ops.object.bake(type='EMIT', use_clear=True, margin=0)
    px = np.array(img.pixels[:], dtype=np.float32).reshape((height, width, 4))
    # Flip from Blender bottom-up to standard top-down (row 0 = top)
    arr = px[::-1, :, :].copy()
    bpy.data.images.remove(img)
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.materials.remove(mat, do_unlink=True)
    return arr


def _bake_cycles_4d_noise(width, height, scale_u, scale_v, detail=8.0, roughness=0.58, distortion=0.0,
                          voronoi=False, voronoi_feature='F1', seed_offset=0.0):
    """Bake a seamless periodic 4D Cycles Noise or Voronoi scalar field into float32 (H, W)."""
    mat = bpy.data.materials.new('_tmp_noise')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    vec, w_sock, _, _ = _add_torus_4d_coords(nt.nodes, nt.links, scale_u=scale_u, scale_v=scale_v)
    if seed_offset != 0.0:
        w_add = nt.nodes.new('ShaderNodeMath')
        w_add.operation = 'ADD'
        w_add.inputs[1].default_value = seed_offset
        nt.links.new(w_sock, w_add.inputs[0])
        w_sock = w_add.outputs['Value']

    if voronoi:
        tex = nt.nodes.new('ShaderNodeTexVoronoi')
        tex.voronoi_dimensions = '4D'
        tex.feature = voronoi_feature
        tex.inputs['Scale'].default_value = 1.0
        tex.inputs['Randomness'].default_value = 0.88
        nt.links.new(vec, tex.inputs['Vector'])
        nt.links.new(w_sock, tex.inputs['W'])
        val_sock = tex.outputs['Distance']
    else:
        tex = nt.nodes.new('ShaderNodeTexNoise')
        tex.noise_dimensions = '4D'
        tex.inputs['Scale'].default_value = 1.0
        tex.inputs['Detail'].default_value = detail
        tex.inputs['Roughness'].default_value = roughness
        tex.inputs['Distortion'].default_value = distortion
        nt.links.new(vec, tex.inputs['Vector'])
        nt.links.new(w_sock, tex.inputs['W'])
        val_sock = tex.outputs['Fac']

    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(val_sock, em.inputs['Color'])
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])

    arr = _bake_emission_array(mat, width, height, color_space='Non-Color')
    return np.clip(arr[:, :, 0], 0.0, 1.0)


def _downsample_2d(arr, target_h, target_w):
    """Exact box-filter downsampling for clean anti-aliased maps."""
    h, w = arr.shape[:2]
    if h == target_h and w == target_w:
        return arr
    fh = h // target_h
    fw = w // target_w
    if fh * target_h == h and fw * target_w == w:
        if arr.ndim == 3:
            return arr.reshape(target_h, fh, target_w, fw, arr.shape[2]).mean(axis=(1, 3))
        return arr.reshape(target_h, fh, target_w, fw).mean(axis=(1, 3))
    ys = np.linspace(0, h - 1, target_h).astype(np.int32)
    xs = np.linspace(0, w - 1, target_w).astype(np.int32)
    return arr[np.ix_(ys, xs)]


def _height_to_normal(height_map, strength=2.2, wrap_x=True, wrap_y=True):
    """Convert a seamless scalar height field [0..1] into an OpenGL tangent-space RGB normal map [0..1]."""
    h = height_map.astype(np.float32)
    if wrap_x:
        dx = 0.5 * (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1))
    else:
        dx = np.gradient(h, axis=1)
    if wrap_y:
        dy = 0.5 * (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0))
    else:
        dy = np.gradient(h, axis=0)

    # OpenGL tangent space (+X right, +Y up -> negate top-down dy, +Z out)
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([
        0.5 + 0.5 * nx * inv,
        0.5 + 0.5 * ny * inv,
        0.5 + 0.5 * nz * inv,
    ], axis=-1)
    return np.clip(rgb, 0.0, 1.0)


def _save_png(path, rgb_float, is_srgb=True):
    """Save top-down float32 (H, W, 3) in [0..1] as lossless 8-bit PNG via Blender image API."""
    h, w = rgb_float.shape[:2]
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb_float, 0.0, 1.0)
    # Flip top-down back to Blender bottom-up
    img = bpy.data.images.new('_save_tmp', width=w, height=h, alpha=False)
    img.colorspace_settings.name = 'sRGB' if is_srgb else 'Non-Color'
    # Blender save() writes pixels directly in raw display space when ViewTransform is Standard
    img.pixels.foreach_set(rgba[::-1, :, :].ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    print(f'baked {os.path.basename(path)} ({w}x{h})')


def _rgb(hex_str):
    h = hex_str.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def _lerp_rgb(c0, c1, t):
    tt = np.clip(t, 0.0, 1.0)[..., None]
    return c0 * (1.0 - tt) + c1 * tt


# ================================================================== 1. DARK OUACHITA WORKBENCH PLANKS
def bake_desk(outdir):
    """Deep hand-planed Ouachita aged walnut / dark-cedar workbench planks (L 14-22%, zero khaki mud!)."""
    w, h = 1024, 512
    # Bake Cycles 4D seamless wood grain octaves stretched horizontally along planks!
    n_macro = _bake_cycles_4d_noise(w, h, scale_u=2.6, scale_v=14.0, detail=7.0, roughness=0.58, distortion=1.4, seed_offset=1.1)
    n_fine = _bake_cycles_4d_noise(w, h, scale_u=6.0, scale_v=46.0, detail=10.0, roughness=0.66, distortion=0.55, seed_offset=3.7)
    n_pores = _bake_cycles_4d_noise(w, h, scale_u=28.0, scale_v=140.0, detail=6.0, roughness=0.70, distortion=0.15, seed_offset=7.3)
    n_stain = _bake_cycles_4d_noise(w, h, scale_u=3.2, scale_v=3.2, detail=4.0, roughness=0.55, distortion=0.25, seed_offset=11.4)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # 5 horizontal hand-planed planks across V with staggered butt joints & recessed bevel seams
    n_planks = 5
    plank_f = v * n_planks
    plank_idx = np.floor(plank_f).astype(np.int32)
    local_v = plank_f - plank_idx

    # Per-plank offset & warm espresso-umber shade variation (harmonized with Title bench + #18271C HUD!)
    plank_shifts = np.array([0.0, 0.37, 0.71, 0.19, 0.53], dtype=np.float32)
    plank_tones = np.array([0.94, 1.04, 0.90, 1.02, 0.96], dtype=np.float32)
    tone_map = plank_tones[plank_idx]

    # Shift grain smoothly per plank so adjacent boards never share identical grain rings
    grain_ring = np.zeros((h, w), dtype=np.float32)
    for pi in range(n_planks):
        mask = plank_idx == pi
        shift_px = int(plank_shifts[pi] * w)
        nm = np.roll(n_macro, shift_px, axis=1)
        nf = np.roll(n_fine, shift_px, axis=1)
        wave = np.sin((local_v * 11.0 + nm * 5.2 + pi * 1.9) * math.pi)
        ring = 0.5 + 0.5 * wave
        ring = np.power(ring, 1.35) * 0.62 + nf * 0.38
        grain_ring[mask] = ring[mask]

    # Chamfered horizontal plank grooves (narrow recessed dark seams between planks)
    seam_dist = np.minimum(local_v, 1.0 - local_v)
    seam_mask = np.clip((seam_dist - 0.012) / 0.032, 0.0, 1.0)
    seam_groove = np.clip((seam_dist - 0.006) / 0.018, 0.0, 1.0)

    # Subtle hand-planed wood pores & shallow chatter marks
    pore_dip = np.clip((n_pores - 0.58) / 0.42, 0.0, 1.0)

    # Rich dark espresso-walnut Ouachita bench palette (L 14-23%, strictly warm umber — ZERO khaki-olive!)
    c_deep = _rgb('#1A120C')    # deep grain valley & oiled shadow
    c_mid  = _rgb('#281C14')    # primary hand-planed walnut-cedar body
    c_warm = _rgb('#38271C')    # warm earlywood satin highlight
    c_seam = _rgb('#0D0906')    # deep dark plank bevel seam

    albedo = _lerp_rgb(c_deep, c_mid, np.clip(grain_ring * 1.2, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_warm, np.clip((grain_ring - 0.52) * 1.45, 0.0, 1.0))
    # Subtle workshop age variation & dark pores
    albedo *= (0.88 + 0.20 * n_stain)[..., None] * tone_map[..., None]
    albedo *= (1.0 - 0.24 * pore_dip)[..., None]
    # Darken plank seams smoothly
    albedo = _lerp_rgb(c_seam, albedo, seam_mask)

    # Height field for Cycles tangent-space normal & crevice AO
    height = (
        0.55 * seam_groove
        + 0.24 * grain_ring
        + 0.14 * n_fine
        - 0.18 * pore_dip
    )
    height = np.clip(height, 0.0, 1.0)

    # Downsample normal & ORM to 512x256 for crisp detail within 48/32 MiB GPU VRAM
    h_small = _downsample_2d(height, 256, 512)
    seam_small = _downsample_2d(seam_mask, 256, 512)
    grain_small = _downsample_2d(grain_ring, 256, 512)
    pore_small = _downsample_2d(pore_dip, 256, 512)
    stain_small = _downsample_2d(n_stain, 256, 512)

    normal = _height_to_normal(h_small, strength=3.4, wrap_x=True, wrap_y=True)

    # ORM: R=AO (dark in seams & pores), G=Roughness (hand-oiled wood 0.56..0.88), B=Metalness (0.02)
    ao = np.clip(0.32 + 0.68 * seam_small - 0.16 * pore_small, 0.18, 1.0)
    rough = np.clip(0.62 + 0.18 * (1.0 - grain_small) + 0.14 * pore_small + 0.12 * (1.0 - seam_small) + 0.06 * (stain_small - 0.5), 0.52, 0.94)
    metal = np.full_like(ao, 0.02)
    orm = np.stack([ao, rough, metal], axis=-1)

    _save_png(os.path.join(outdir, 'desk-albedo.png'), albedo, is_srgb=True)
    _save_png(os.path.join(outdir, 'desk-normal.png'), normal, is_srgb=False)
    _save_png(os.path.join(outdir, 'desk-orm.png'), orm, is_srgb=False)


# ================================================================== 2. AROMATIC RED CEDAR (SLUICE TRAY / RIFFLES / LID)
def bake_cedar(outdir):
    """Warm oiled Ouachita aromatic red-cedar wood with open-pore grain & hand-rubbed satin oil sheen."""
    w, h = 512, 256
    n_ring = _bake_cycles_4d_noise(w, h, scale_u=2.2, scale_v=12.0, detail=7.0, roughness=0.56, distortion=1.6, seed_offset=2.4)
    n_fiber = _bake_cycles_4d_noise(w, h, scale_u=5.5, scale_v=42.0, detail=9.0, roughness=0.65, distortion=0.45, seed_offset=5.2)
    n_pore = _bake_cycles_4d_noise(w, h, scale_u=24.0, scale_v=110.0, detail=5.0, roughness=0.72, distortion=0.1, seed_offset=9.1)

    yy, _ = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h
    bands = 0.5 + 0.5 * np.sin((v * 8.0 + n_ring * 4.4) * math.pi)
    grain = np.clip(0.58 * np.power(bands, 1.25) + 0.42 * n_fiber, 0.0, 1.0)
    pores = np.clip((n_pore - 0.62) / 0.38, 0.0, 1.0)

    # Warm rich red-cedar tones (ensuring 5x5 divider R >= 55 & warm heirloom glow!)
    c_dark = _rgb('#38261A')
    c_mid  = _rgb('#523927')
    c_hi   = _rgb('#6D4D35')
    albedo = _lerp_rgb(c_dark, c_mid, np.clip(grain * 1.15, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_hi, np.clip((grain - 0.55) * 1.6, 0.0, 1.0))
    albedo *= (1.0 - 0.22 * pores)[..., None]

    height = np.clip(0.55 * grain + 0.30 * n_fiber - 0.25 * pores, 0.0, 1.0)
    normal = _height_to_normal(height, strength=2.6, wrap_x=True, wrap_y=True)

    g_s = _downsample_2d(grain, 128, 256)
    p_s = _downsample_2d(pores, 128, 256)
    ao = np.clip(0.84 + 0.16 * g_s - 0.22 * p_s, 0.45, 1.0)
    rough = np.clip(0.52 + 0.22 * (1.0 - g_s) + 0.16 * p_s, 0.44, 0.88)
    metal = np.full_like(ao, 0.02)
    orm = np.stack([ao, rough, metal], axis=-1)

    _save_png(os.path.join(outdir, 'cedar-albedo.png'), albedo, is_srgb=True)
    _save_png(os.path.join(outdir, 'cedar-normal.png'), normal, is_srgb=False)
    _save_png(os.path.join(outdir, 'cedar-orm.png'), orm, is_srgb=False)


# ================================================================== 3. ANTIQUE BRUSHED BRASS
def bake_brass(outdir):
    """Directional lathe-brushed antique brass with warm burnished crowns & dark crevice patina."""
    w, h = 512, 256
    n_brush = _bake_cycles_4d_noise(w, h, scale_u=2.0, scale_v=96.0, detail=9.0, roughness=0.62, distortion=0.05, seed_offset=4.2)
    n_fine  = _bake_cycles_4d_noise(w, h, scale_u=4.0, scale_v=180.0, detail=6.0, roughness=0.70, distortion=0.0, seed_offset=8.6)
    n_pat   = _bake_cycles_4d_noise(w, h, scale_u=7.0, scale_v=7.0, detail=6.0, roughness=0.60, distortion=0.4, seed_offset=13.5)

    patina = np.clip((n_pat - 0.56) / 0.44, 0.0, 1.0)
    brush = np.clip(0.65 * n_brush + 0.35 * n_fine, 0.0, 1.0)

    c_pat  = _rgb('#5D4927')
    c_base = _rgb('#9E8452')
    c_hi   = _rgb('#C5AB74')
    albedo = _lerp_rgb(c_base, c_hi, np.clip((brush - 0.35) * 1.4, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_pat, patina * 0.65)

    h_small = _downsample_2d(0.70 * brush - 0.30 * patina, 128, 256)
    p_small = _downsample_2d(patina, 128, 256)
    b_small = _downsample_2d(brush, 128, 256)

    normal = _height_to_normal(h_small, strength=1.5, wrap_x=True, wrap_y=True)
    ao = np.clip(1.0 - 0.28 * p_small, 0.65, 1.0)
    rough = np.clip(0.24 + 0.14 * (1.0 - b_small) + 0.24 * p_small, 0.18, 0.62)
    metal = np.clip(0.90 - 0.24 * p_small, 0.60, 0.94)
    orm = np.stack([ao, rough, metal], axis=-1)

    _save_png(os.path.join(outdir, 'brass-albedo.png'), albedo, is_srgb=True)
    _save_png(os.path.join(outdir, 'brass-normal.png'), normal, is_srgb=False)
    _save_png(os.path.join(outdir, 'brass-orm.png'), orm, is_srgb=False)


# ================================================================== 4. GLAZED ENAMEL COMPASS DIAL
def _draw_segment_sdf(xx, yy, x0, y0, x1, y1, half_w):
    dx, dy = x1 - x0, y1 - y0
    l2 = dx * dx + dy * dy + 1e-8
    t = np.clip(((xx - x0) * dx + (yy - y0) * dy) / l2, 0.0, 1.0)
    dist = np.hypot(xx - (x0 + t * dx), yy - (y0 + t * dy))
    return np.clip(1.0 - (dist - half_w) / 1.4, 0.0, 1.0)


def _draw_poly_letter(mask, xx, yy, strokes, cx, cy, sc, stroke_w):
    for (x0, y0, x1, y1) in strokes:
        seg = _draw_segment_sdf(xx, yy, cx + x0 * sc, cy + y0 * sc, cx + x1 * sc, cy + y1 * sc, stroke_w)
        np.maximum(mask, seg, out=mask)


def bake_compass_dial(outdir):
    """Supersampled glazed warm-ivory antique surveyor's compass dial (512x512) with 360-deg ticks,
    ornate 16-pt inked compass rose, and crisp cardinal N/E/S/W serifs (+Y North -> top of image)."""
    s = 1024  # render at 2x then exact box-downsample to 512x512 for razor-crisp AA!
    cx = cy = s * 0.5
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    dx = xx - cx
    dy = yy - cy  # top-down: -dy is North (+Y in Blender -> v=1!)
    r = np.hypot(dx, dy) / (s * 0.5)
    ang = np.arctan2(dx, -dy)  # 0 at North (top), +clockwise!

    # Aged porcelain enamel radial ivory patina
    c_ctr = _rgb('#F4EDE0')
    c_mid = _rgb('#E9DEC7')
    c_rim = _rgb('#B5A282')
    img = _lerp_rgb(c_ctr, c_mid, np.clip(r * 1.1, 0.0, 1.0))
    img = _lerp_rgb(img, c_rim, np.clip((r - 0.72) / 0.28, 0.0, 1.0))

    # Subtle radial porcelain glaze tint & fine age grain
    rng = np.random.default_rng(1967)
    patina = rng.normal(0.0, 0.012, (s, s)).astype(np.float32)
    img = np.clip(img + patina[..., None], 0.0, 1.0)

    c_ink  = _rgb('#261F17')
    c_gold = _rgb('#8D6F3D')
    c_red  = _rgb('#8C2418')

    # Concentric engraved chapter rings
    for rr, hw, col in (
        (0.92, 0.008, c_ink),
        (0.89, 0.003, c_gold),
        (0.74, 0.006, c_ink),
        (0.71, 0.003, c_gold),
        (0.32, 0.004, c_gold),
    ):
        ring_m = np.clip(1.0 - (np.abs(r - rr) - hw) / 0.004, 0.0, 1.0)
        img = _lerp_rgb(img, col, ring_m)

    # 72 fine 5-degree surveyor graduation ticks (every 45 deg bold, every 15 deg medium)
    for k in range(72):
        a = k * math.tau / 72.0
        sa, ca = math.sin(a), -math.cos(a)
        is_card = (k % 18 == 0)
        is_inter = (k % 9 == 0)
        is_mid = (k % 3 == 0)
        r0 = 0.74 if is_card else (0.77 if is_inter else (0.81 if is_mid else 0.85))
        r1 = 0.915
        hw = 4.2 if is_card else (3.0 if is_inter else (2.0 if is_mid else 1.2))
        m = _draw_segment_sdf(xx, yy, cx + sa * r0 * cx, cy + ca * r0 * cy, cx + sa * r1 * cx, cy + ca * r1 * cy, hw)
        img = _lerp_rgb(img, c_red if k == 0 else c_ink, m)

    # Ornate shaded 8-point & 16-point inked compass rose star in the center (clear of N/E/S/W!)
    for n_pts, r_tip, r_waist, col_a, col_b in (
        (8, 0.36, 0.095, c_gold, c_ink),
        (4, 0.50, 0.125, c_ink, c_gold),
    ):
        sector = math.tau / n_pts
        rel = ((ang + sector * 0.5) % sector) - sector * 0.5
        abs_rel = np.abs(rel)
        # Star triangle boundary radius as function of angular offset
        edge_r = (r_tip * r_waist) / (r_waist + (r_tip - r_waist) * (abs_rel / (sector * 0.5)) + 1e-6)
        star_m = np.clip((edge_r - r) / 0.006, 0.0, 1.0)
        half_side = (rel >= 0.0).astype(np.float32)
        star_col = _lerp_rgb(col_a, col_b, half_side)
        # Crimson highlight on North main spear!
        if n_pts == 4:
            north_m = (np.abs(ang) < math.pi * 0.25).astype(np.float32) * (rel >= 0.0)
            star_col = _lerp_rgb(star_col, c_red, north_m)
        img = _lerp_rgb(img, star_col, star_m * 0.92)

    # Crisp vector cardinal letters N / E / S / W seated cleanly between rose (r<=0.50) & chapter ring (r>=0.71)!
    glyphs = {
        'N': [(-0.42, 0.5, -0.42, -0.5), (-0.42, -0.5, 0.42, 0.5), (0.42, 0.5, 0.42, -0.5),
              (-0.56, -0.5, -0.28, -0.5), (-0.56, 0.5, -0.28, 0.5), (0.28, -0.5, 0.56, -0.5)],
        'E': [(-0.38, -0.5, -0.38, 0.5), (-0.38, -0.5, 0.42, -0.5), (-0.38, 0.0, 0.30, 0.0), (-0.38, 0.5, 0.42, 0.5)],
        'S': [(0.38, -0.42, 0.18, -0.5), (0.18, -0.5, -0.22, -0.5), (-0.22, -0.5, -0.38, -0.32),
              (-0.38, -0.32, -0.36, -0.10), (-0.36, -0.10, 0.36, 0.12), (0.36, 0.12, 0.38, 0.34),
              (0.38, 0.34, 0.20, 0.5), (0.20, 0.5, -0.22, 0.5), (-0.22, 0.5, -0.40, 0.38)],
        'W': [(-0.50, -0.5, -0.26, 0.5), (-0.26, 0.5, 0.0, -0.15), (0.0, -0.15, 0.26, 0.5), (0.26, 0.5, 0.50, -0.5)],
    }
    for lbl, ox, oy, col, sc in (
        ('N', 0.0, -0.61, c_red, 48.0),
        ('E', 0.61, 0.0, c_ink, 42.0),
        ('S', 0.0, 0.61, c_ink, 42.0),
        ('W', -0.61, 0.0, c_ink, 42.0),
    ):
        lm = np.zeros((s, s), dtype=np.float32)
        _draw_poly_letter(lm, xx, yy, glyphs[lbl], cx + ox * cx, cy + oy * cy, sc, 4.6)
        img = _lerp_rgb(img, col, lm)

    # Outer bezel ambient shadow vignette
    vig = np.clip(1.0 - np.clip((r - 0.88) / 0.14, 0.0, 1.0) * 0.42, 0.5, 1.0)
    img *= vig[..., None]

    out = _downsample_2d(img, 512, 512)
    _save_png(os.path.join(outdir, 'compass-dial-albedo.png'), out, is_srgb=True)


# ================================================================== 5. PEBBLED SADDLE LEATHER & FIELD JOURNAL COVER
def bake_leather_and_journal(outdir):
    """Organic Cycles 4D Voronoi pebbled dark espresso saddle-leather + stitched gold-foil field journal cover."""
    w, h = 256, 256
    # Organic leather pebble grain via Cycles 4D Voronoi F1 + Distance-to-Edge + hide creases!
    v_f1 = _bake_cycles_4d_noise(w, h, scale_u=26.0, scale_v=26.0, voronoi=True, voronoi_feature='F1', seed_offset=2.1)
    v_edge = _bake_cycles_4d_noise(w, h, scale_u=26.0, scale_v=26.0, voronoi=True, voronoi_feature='DISTANCE_TO_EDGE', seed_offset=2.1)
    n_hide = _bake_cycles_4d_noise(w, h, scale_u=4.5, scale_v=4.5, detail=6.0, roughness=0.58, distortion=0.7, seed_offset=6.3)

    # Rounded leather pebble domes (smooth top, crisp narrow valleys between cells)
    pebble = np.clip(np.power(np.clip(v_edge * 2.4, 0.0, 1.0), 0.55) * (1.0 - 0.25 * v_f1), 0.0, 1.0)
    height = np.clip(0.72 * pebble + 0.28 * n_hide, 0.0, 1.0)

    c_val = _rgb('#221710')
    c_mid = _rgb('#37261A')
    c_top = _rgb('#4A3424')
    albedo = _lerp_rgb(c_val, c_mid, np.clip(pebble * 1.25, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_top, np.clip((pebble - 0.55) * 1.6, 0.0, 1.0))
    albedo *= (0.86 + 0.26 * n_hide)[..., None]

    normal = _height_to_normal(height, strength=2.8, wrap_x=True, wrap_y=True)
    ao = np.clip(0.55 + 0.45 * pebble, 0.45, 1.0)
    rough = np.clip(0.56 + 0.28 * (1.0 - pebble) + 0.08 * (1.0 - n_hide), 0.48, 0.90)
    metal = np.full_like(ao, 0.02)
    orm = np.stack([ao, rough, metal], axis=-1)

    _save_png(os.path.join(outdir, 'leather-albedo.png'), albedo, is_srgb=True)
    _save_png(os.path.join(outdir, 'leather-normal.png'), normal, is_srgb=False)
    _save_png(os.path.join(outdir, 'leather-orm.png'), orm, is_srgb=False)

    # Hero Field Journal Front Cover (512x512 upright UV): tiled pebbled leather + edge burnishing +
    # cream-linen saddle stitching + blind-tooled frame + antique-gold foil 'OUACHITA · FIELD ASSAY' emblem!
    cw, ch = 512, 512
    cover = np.tile(albedo, (2, 2, 1))
    yy, xx = np.mgrid[0:ch, 0:cw].astype(np.float32)
    u = xx / cw
    v = yy / ch

    # Warm saddle-worn edge burnishing vignette
    edge_d = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    burnish = np.clip(0.68 + 0.34 * np.clip(edge_d / 0.14, 0.0, 1.0), 0.65, 1.02)
    cover *= burnish[..., None]

    # Blind-tooled dark perimeter crease groove
    c_blind = _rgb('#1A110B')
    for inset in (0.045, 0.088):
        in_x = (u >= inset) & (u <= 1.0 - inset)
        in_y = (v >= inset) & (v <= 1.0 - inset)
        d_box = np.minimum(
            np.where(in_y, np.minimum(np.abs(u - inset), np.abs(u - (1.0 - inset))), 1.0),
            np.where(in_x, np.minimum(np.abs(v - inset), np.abs(v - (1.0 - inset))), 1.0),
        )
        bm = np.clip(1.0 - d_box / 0.0045, 0.0, 1.0)
        cover = _lerp_rgb(cover, c_blind, bm * 0.72)

    # Stitched waxed-linen perimeter saddle stitches (dashed along inset=0.065)
    c_stitch = _rgb('#CBB58A')
    st_in = 0.064
    stitch_m = np.zeros((ch, cw), dtype=np.float32)
    for k in range(28):
        t0 = st_in + (k / 28.0) * (1.0 - 2.0 * st_in)
        t1 = t0 + 0.017
        for (x0, y0, x1, y1) in (
            (t0 * cw, st_in * ch, t1 * cw, st_in * ch),
            (t0 * cw, (1.0 - st_in) * ch, t1 * cw, (1.0 - st_in) * ch),
            (st_in * cw, t0 * ch, st_in * cw, t1 * ch),
            ((1.0 - st_in) * cw, t0 * ch, (1.0 - st_in) * cw, t1 * ch),
        ):
            np.maximum(stitch_m, _draw_segment_sdf(xx, yy, x0, y0, x1, y1, 1.7), out=stitch_m)
    cover = _lerp_rgb(cover, c_stitch, stitch_m * 0.85)

    # Gold-foil debossed cover emblem seated cleanly in upper half (v = 0.18..0.44, clear of diagonal pencil!)
    c_foil = _rgb('#CFB072')
    foil_m = np.zeros((ch, cw), dtype=np.float32)
    # Ornate gold foil cartouche rules + miniature 4-pt quartz diamond flourish
    for (x0, y0, x1, y1, hw) in (
        (110, 96, 402, 96, 1.6),
        (134, 214, 378, 214, 1.6),
        (256, 62, 266, 76, 1.5), (266, 76, 256, 90, 1.5),
        (256, 90, 246, 76, 1.5), (246, 76, 256, 62, 1.5),
        (140, 76, 232, 76, 1.1), (280, 76, 372, 76, 1.1),
    ):
        np.maximum(foil_m, _draw_segment_sdf(xx, yy, x0, y0, x1, y1, hw), out=foil_m)

    # Crisp vector letter strokes for 'OUACHITA' & 'FIELD ASSAY'
    font = {
        'O': [(-0.35,-0.5,0.35,-0.5),(0.35,-0.5,0.42,0),(0.42,0,0.35,0.5),(0.35,0.5,-0.35,0.5),(-0.35,0.5,-0.42,0),(-0.42,0,-0.35,-0.5)],
        'U': [(-0.38,-0.5,-0.38,0.35),(-0.38,0.35,-0.22,0.5),(-0.22,0.5,0.22,0.5),(0.22,0.5,0.38,0.35),(0.38,0.35,0.38,-0.5)],
        'A': [(-0.42,0.5,0,-0.5),(0,-0.5,0.42,0.5),(-0.26,0.12,0.26,0.12)],
        'C': [(0.38,-0.36,0.18,-0.5),(0.18,-0.5,-0.22,-0.5),(-0.22,-0.5,-0.40,-0.28),(-0.40,-0.28,-0.40,0.28),(-0.40,0.28,-0.22,0.5),(-0.22,0.5,0.18,0.5),(0.18,0.5,0.38,0.36)],
        'H': [(-0.38,-0.5,-0.38,0.5),(0.38,-0.5,0.38,0.5),(-0.38,0,0.38,0)],
        'I': [(0,-0.5,0,0.5),(-0.24,-0.5,0.24,-0.5),(-0.24,0.5,0.24,0.5)],
        'T': [(-0.42,-0.5,0.42,-0.5),(0,-0.5,0,0.5)],
        'F': [(-0.36,-0.5,-0.36,0.5),(-0.36,-0.5,0.40,-0.5),(-0.36,0,0.28,0)],
        'E': [(-0.36,-0.5,-0.36,0.5),(-0.36,-0.5,0.38,-0.5),(-0.36,0,0.28,0),(-0.36,0.5,0.38,0.5)],
        'L': [(-0.36,-0.5,-0.36,0.5),(-0.36,0.5,0.38,0.5)],
        'D': [(-0.36,-0.5,-0.36,0.5),(-0.36,-0.5,0.18,-0.5),(0.18,-0.5,0.40,-0.22),(0.40,-0.22,0.40,0.22),(0.40,0.22,0.18,0.5),(0.18,0.5,-0.36,0.5)],
        'S': [(0.36,-0.38,0.18,-0.5),(0.18,-0.5,-0.20,-0.5),(-0.20,-0.5,-0.36,-0.32),(-0.36,-0.32,-0.34,-0.08),(-0.34,-0.08,0.34,0.10),(0.34,0.10,0.36,0.34),(0.36,0.34,0.18,0.5),(0.18,0.5,-0.20,0.5),(-0.20,0.5,-0.38,0.36)],
        'Y': [(-0.40,-0.5,0,0),(0.40,-0.5,0,0),(0,0,0,0.5)],
    }

    def draw_word(word, y_pos, sc, step, sw):
        x_start = 256.0 - (len(word) - 1) * step * 0.5
        for idx, ch_c in enumerate(word):
            if ch_c in font:
                _draw_poly_letter(foil_m, xx, yy, font[ch_c], x_start + idx * step, y_pos, sc, sw)

    draw_word('OUACHITA', 136.0, 26.0, 34.0, 2.2)
    draw_word('FIELD ASSAY', 184.0, 17.0, 22.0, 1.6)
    cover = _lerp_rgb(cover, c_foil, foil_m * 0.88)

    _save_png(os.path.join(outdir, 'journal-cover-albedo.png'), cover, is_srgb=True)


# ================================================================== 6. MOSSY STRATIFIED OUACHITA SHALE MATRIX
def bake_shale(outdir):
    """Layered dark Ouachita Bigfork Chert / shale rock with fractured horizontal cleavage strata & forest moss."""
    w, h = 512, 512
    n_strata = _bake_cycles_4d_noise(w, h, scale_u=3.2, scale_v=20.0, detail=11.0, roughness=0.70, distortion=1.15, seed_offset=3.3)
    n_crag   = _bake_cycles_4d_noise(w, h, scale_u=9.0, scale_v=26.0, detail=10.0, roughness=0.74, distortion=0.45, seed_offset=7.7)
    n_rock   = _bake_cycles_4d_noise(w, h, scale_u=18.0, scale_v=18.0, detail=9.0, roughness=0.76, distortion=0.22, seed_offset=12.1)
    n_moss   = _bake_cycles_4d_noise(w, h, scale_u=5.5, scale_v=5.5, detail=8.0, roughness=0.68, distortion=0.55, seed_offset=19.4)

    yy, _ = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h
    # Sharp stepped sedimentary shale laminations + ridged horizontal fracture seams (zero cobblestone cells!)
    bed_wave = np.sin((v * 16.0 + n_strata * 4.2) * math.pi)
    bed = np.clip(0.5 + 0.5 * bed_wave, 0.0, 1.0)
    # Narrow horizontal cleavage fissures along bedding planes
    seam_ridge = 1.0 - np.abs(n_crag * 2.0 - 1.0)
    fissure = np.clip((seam_ridge - 0.84) / 0.16, 0.0, 1.0) * 0.75 + np.clip((0.12 - bed) / 0.12, 0.0, 1.0) * 0.45
    fissure = np.clip(fissure, 0.0, 1.0)
    quartz_fleck = np.clip((n_rock - 0.76) / 0.24, 0.0, 1.0)
    # Lush damp Ouachita forest moss nestled organically in rock crevices (strictly 0% amethyst!)
    moss_mask = np.clip((n_moss - 0.50) * 2.6, 0.0, 1.0) * np.clip(0.55 + 0.45 * (1.0 - bed), 0.0, 1.0)

    c_slate_dk = _rgb('#1B1D1C')
    c_slate_md = _rgb('#2F312E')
    c_slate_hi = _rgb('#4A4842')
    c_moss_dk  = _rgb('#1D3219')
    c_moss_hi  = _rgb('#3B5C2E')
    c_fleck    = _rgb('#89948E')

    albedo = _lerp_rgb(c_slate_dk, c_slate_md, np.clip(bed * 0.65 + n_rock * 0.45, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_slate_hi, np.clip((n_strata - 0.52) * 1.5, 0.0, 1.0))
    albedo = _lerp_rgb(albedo, c_fleck, quartz_fleck * 0.38)
    albedo *= (1.0 - 0.52 * fissure)[..., None]
    moss_col = _lerp_rgb(c_moss_dk, c_moss_hi, n_rock)
    albedo = _lerp_rgb(albedo, moss_col, moss_mask * 0.82)

    height = np.clip(0.42 * bed + 0.36 * n_rock + 0.18 * n_crag - 0.40 * fissure + 0.14 * moss_mask, 0.0, 1.0)
    h_s = _downsample_2d(height, 256, 256)
    f_s = _downsample_2d(fissure, 256, 256)
    m_s = _downsample_2d(moss_mask, 256, 256)

    normal = _height_to_normal(h_s, strength=4.6, wrap_x=True, wrap_y=True)
    ao = np.clip(0.94 - 0.52 * f_s - 0.16 * m_s, 0.28, 1.0)
    rough = np.clip(0.84 + 0.11 * m_s + 0.05 * f_s, 0.72, 0.98)
    metal = np.full_like(ao, 0.03)
    orm = np.stack([ao, rough, metal], axis=-1)

    _save_png(os.path.join(outdir, 'shale-albedo.png'), albedo, is_srgb=True)
    _save_png(os.path.join(outdir, 'shale-normal.png'), normal, is_srgb=False)
    _save_png(os.path.join(outdir, 'shale-orm.png'), orm, is_srgb=False)


# ================================================================== 7. STRIATED CLEAR MOUNT IDA QUARTZ NORMAL
def bake_quartz_normal(outdir):
    """Authentic horizontal Mount Ida crystal growth-striation tangent-space normal map (256x256)."""
    w, h = 256, 256
    n_str = _bake_cycles_4d_noise(w, h, scale_u=1.5, scale_v=36.0, detail=7.0, roughness=0.55, distortion=0.04, seed_offset=5.5)
    n_micro = _bake_cycles_4d_noise(w, h, scale_u=3.0, scale_v=90.0, detail=5.0, roughness=0.60, distortion=0.0, seed_offset=8.8)

    yy, _ = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h
    # Sharp horizontal crystalline growth steps perpendicular to the hexagonal c-axis!
    striation = (
        0.45 * np.sin(v * math.tau * 18.0 + n_str * 1.4)
        + 0.30 * np.sin(v * math.tau * 42.0 + n_micro * 0.9)
        + 0.25 * (n_str * 2.0 - 1.0)
    )
    height = np.clip(0.5 + 0.35 * striation, 0.0, 1.0)
    normal = _height_to_normal(height, strength=1.35, wrap_x=True, wrap_y=True)
    _save_png(os.path.join(outdir, 'quartz-normal.png'), normal, is_srgb=False)


def main():
    outdir = os.path.abspath(ARGS[0] if ARGS else os.path.join(os.path.dirname(__file__), 'renders', 'pbr'))
    os.makedirs(outdir, exist_ok=True)
    _setup_cycles_bake()
    bake_desk(outdir)
    bake_cedar(outdir)
    bake_brass(outdir)
    bake_compass_dial(outdir)
    bake_leather_and_journal(outdir)
    bake_shale(outdir)
    bake_quartz_normal(outdir)
    print(f'done: baked {len(PBR_SPECS)} Cycles PBR textures into {outdir}')


if __name__ == '__main__':
    main()
