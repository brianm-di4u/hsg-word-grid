# Quartz Scramble (hsg-word-grid): 10 museum-grade 3D game pieces sculpted in Blender 5.2 LTS.
# Pure bpy/bmesh, deterministic geometry & BVH crevice AO, quantized pure-ESM export + Cycles previews.
#
# Usage (via tools/build-meshes.mjs or direct Blender 5.2 LTS):
#   npm run build:meshes
#   npm run render:meshes
#   blender -b --factory-startup --python art-src/blender/pieces.py -- export src/js/pieces-mesh.js
#   blender -b --factory-startup --python art-src/blender/pieces.py -- render <outdir> [--samples 64] [--only a,b]
#
# Coordinate convention: Blender Z-up world units matching TRAY_3D_METRICS (innerSpan=4.0, outerSpan=4.72).
# North = +Y (maps to Three.js -Z), South = -Y (Three.js +Z), East = +X, Up = +Z (Three.js +Y).
# Three.js transform: (bx, by, bz) -> (bx, bz, -by) [proper rotation, det = +1].

import base64
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# Wave 7 OD-W6-01 smooth hero triangle budgets per piece (W6-S4-02)
PIECE_BUDGETS = {
    'quartz_cube': 650,
    'vein_collar': 450,
    'sluice_tray': 1200,
    'sluice_hardware': 3200,
    'riffle_bar': 280,
    'sluice_lid': 2400,
    'quartz_cluster': 4000,
    'brass_loupe': 3800,
    'field_journal': 2600,
    'crystal_mote': 64,
}

# TRAY_3D_METRICS parity (src/js/board3d.js)
INNER_SPAN = 4.0
WALL_THICK = 0.36
OUTER_SPAN = 4.72  # INNER_SPAN + 2 * WALL_THICK
FLOOR_Z = 0.08
WALL_H = 0.56
FOOT_LIFT = 0.03

# Canonical quartz cube dimensions (1.0 x 1.0 plan, 0.62 height, z >= 0 flat seat)
CUBE_W = 1.0
CUBE_H = 0.62
CUBE_CROWN_HALF = 0.415  # flat crown spans 83% (> 72% glyph safe zone), zero bevel bleed


def srgb_to_linear(hex_str):
    h = hex_str.lstrip('#')
    rgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in rgb)


def linear_to_srgb_hex(rgba):
    def to_s(x):
        x = max(0.0, min(1.0, float(x)))
        return (1.055 * (x ** (1.0 / 2.4)) - 0.055) if x > 0.0031308 else x * 12.92
    return '#' + ''.join('%02X' % max(0, min(255, round(to_s(c) * 255.0))) for c in rgba[:3])


_MATS = {}


def make_mat(name, color_hex, metal=0.0, rough=0.5, coat=0.0, coat_rough=0.08,
             trans=0.0, ior=1.45, alpha=1.0, emit_hex=None, emit_str=0.0):
    if name in _MATS:
        try:
            _ = _MATS[name].name
            return _MATS[name]
        except ReferenceError:
            _MATS.pop(name, None)
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*srgb_to_linear(color_hex), 1.0)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    if 'Coat Weight' in bsdf.inputs and coat > 0.0:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = coat_rough
    if 'Transmission Weight' in bsdf.inputs and trans > 0.0:
        bsdf.inputs['Transmission Weight'].default_value = trans
    if 'IOR' in bsdf.inputs:
        bsdf.inputs['IOR'].default_value = ior
    if 'Alpha' in bsdf.inputs:
        bsdf.inputs['Alpha'].default_value = alpha
    if emit_hex and emit_str > 0.0:
        bsdf.inputs['Emission Color'].default_value = (*srgb_to_linear(emit_hex), 1.0)
        bsdf.inputs['Emission Strength'].default_value = emit_str
    m['_meta_name'] = name
    m['_meta_color'] = color_hex.upper()
    m['_meta_metal'] = round(metal, 3)
    m['_meta_rough'] = round(rough, 3)
    m['_meta_coat'] = round(coat, 3)
    m['_meta_coat_rough'] = round(coat_rough, 3)
    m['_meta_trans'] = round(trans, 3)
    m['_meta_ior'] = round(ior, 3)
    m['_meta_alpha'] = round(alpha, 3)
    _MATS[name] = m
    return m


# Authentic Ouachita & Mount Ida material palette (strictly 0.00% amethyst!)
def MAT_QUARTZ_TOP():
    return make_mat('quartz_top', '#EDEAE2', metal=0.0, rough=0.62, coat=0.14, coat_rough=0.44)


def MAT_QUARTZ_BEVEL():
    return make_mat('quartz_bevel', '#F4F8F7', metal=0.02, rough=0.12, coat=1.0, coat_rough=0.06, ior=1.544)


def MAT_QUARTZ_SIDES():
    return make_mat('quartz_sides', '#E7E4DC', metal=0.02, rough=0.34, coat=0.48, coat_rough=0.22, ior=1.544)


def MAT_VEIN_MINERAL():
    # ERR-02 verified dark mineral teal on quartz (#174A54)
    return make_mat('vein_mineral', '#174A54', metal=0.24, rough=0.28, coat=0.65, coat_rough=0.12)


def MAT_VEIN_PIP():
    return make_mat('vein_pip', '#F4F8F7', metal=0.04, rough=0.10, coat=1.0, coat_rough=0.05, ior=1.544)


def MAT_CEDAR_FRAME():
    return make_mat('cedar_frame', '#4B392B', metal=0.02, rough=0.76)


def MAT_CEDAR_LIP():
    return make_mat('cedar_lip', '#5A4534', metal=0.02, rough=0.68)


def MAT_CEDAR_FLOOR():
    return make_mat('cedar_floor', '#231B15', metal=0.0, rough=0.88)


def MAT_FELT_FOOT():
    return make_mat('felt_foot', '#1F1813', metal=0.0, rough=0.96)


def MAT_BRASS_ANTIQUE():
    # CD-WF3-06 low-glare brushed matte aged brass
    return make_mat('brass_antique', '#8C7652', metal=0.78, rough=0.32)


def MAT_BRASS_ESCUTCHEON():
    return make_mat('brass_escutcheon', '#8A7450', metal=0.78, rough=0.32)


def MAT_BRASS_DARK():
    return make_mat('brass_dark', '#3D3120', metal=0.58, rough=0.48)


def MAT_CEDAR_LID():
    # Dark weathered cedar slats keeping Pause Veil maxGray < 120
    return make_mat('cedar_lid', '#3B2D22', metal=0.02, rough=0.84)


def MAT_CEDAR_LID_FRAME():
    # Dedicated unlettered dark mitered outer lid stiles/rails (W6-S4-04: never inherits Daily text!)
    return make_mat('cedar_lid_frame', '#36281E', metal=0.02, rough=0.84)


def MAT_CEDAR_LID_PLATE():
    # Dedicated upright center inlaid Daily nameplate face (W6-S4-04, low-key luma < 110)
    return make_mat('cedar_lid_plate', '#2E231A', metal=0.04, rough=0.78)


def MAT_CEDAR_LID_GROOVE():
    return make_mat('cedar_lid_groove', '#201812', metal=0.0, rough=0.92)


def MAT_BRASS_VEIL():
    # Low-key burnished veil brass keeping Pause Veil maxGray < 120
    return make_mat('brass_veil', '#6B583B', metal=0.35, rough=0.60)


def MAT_BRASS_VEIL_PLATE():
    # Dedicated inlaid mitered brass rim framing the Daily nameplate (toggled with Daily mode, luma < 110)
    return make_mat('brass_veil_plate', '#665338', metal=0.35, rough=0.62)


def MAT_SHALE_MATRIX():
    return make_mat('shale_matrix', '#2F2A24', metal=0.04, rough=0.92)


def MAT_QUARTZ_CRYSTAL():
    # Strictly clear Mount Ida Arkansas quartz (0.00% purple amethyst!)
    return make_mat('quartz_crystal', '#FAFEFD', metal=0.0, rough=0.04, coat=1.0, coat_rough=0.02, trans=0.80, ior=1.544)


def MAT_QUARTZ_MILKY_BASE():
    # Translucent milky-white Mount Ida quartz root phantom core (0.00% amethyst, matching Title painting!)
    return make_mat('quartz_milky_base', '#EDF4F2', metal=0.0, rough=0.22, coat=0.85, coat_rough=0.10, trans=0.10, ior=1.544)


def MAT_COMPASS_DIAL():
    # Glazed warm-ivory enameled cardinal compass rose dial on North tray rail
    return make_mat('compass_dial', '#EAE1CE', metal=0.0, rough=0.22, coat=0.80, coat_rough=0.08)


def MAT_COMPASS_GLASS():
    # Domed optical crystal watch-glass over North compass rose
    return make_mat('compass_glass', '#EEF6F4', metal=0.0, rough=0.03, coat=1.0, coat_rough=0.02, trans=0.92, ior=1.52, alpha=0.28)


def MAT_LID_COMPASS_DIAL():
    # Low-key dark enameled slate-bronze compass dial on sluice_lid (luma < 110 for Pause Veil safety)
    return make_mat('lid_compass_dial', '#4C4234', metal=0.08, rough=0.45, coat=0.45, coat_rough=0.16)


def MAT_LID_COMPASS_GLASS():
    # Low-key smoked optical crystal dome on sluice_lid (luma < 110 for Pause Veil safety)
    return make_mat('lid_compass_glass', '#505A57', metal=0.0, rough=0.10, coat=0.75, coat_rough=0.08, trans=0.65, ior=1.52, alpha=0.36)


def MAT_LOUPE_BRASS():
    return make_mat('loupe_brass', '#9C8356', metal=0.88, rough=0.24)


def MAT_LOUPE_GLASS():
    return make_mat('loupe_glass', '#EEF7F5', metal=0.0, rough=0.03, coat=1.0, coat_rough=0.02, trans=0.94, ior=1.52, alpha=0.26)


def MAT_LEATHER_COVER():
    return make_mat('leather_cover', '#3D2D20', metal=0.03, rough=0.76)


def MAT_LEATHER_TOP():
    return make_mat('leather_top', '#3B2C20', metal=0.03, rough=0.74)


def MAT_JOURNAL_PAGES():
    return make_mat('journal_pages', '#D8D0BE', metal=0.0, rough=0.92)


def MAT_RIBBON_TEAL():
    return make_mat('ribbon_teal', '#1F5F6B', metal=0.0, rough=0.70)


def MAT_PENCIL_CEDAR():
    return make_mat('pencil_cedar', '#754F30', metal=0.02, rough=0.66)


def MAT_PENCIL_WOOD():
    return make_mat('pencil_wood', '#C8A87E', metal=0.0, rough=0.82)


def MAT_PENCIL_ERASER():
    return make_mat('pencil_eraser', '#A85848', metal=0.0, rough=0.88)


def MAT_PENCIL_GRAPHITE():
    return make_mat('pencil_graphite', '#232220', metal=0.35, rough=0.36)


def MAT_MOTE_QUARTZ():
    return make_mat('mote_quartz', '#F4F8F7', metal=0.05, rough=0.10, coat=1.0, coat_rough=0.05, ior=1.544)


# Materials whose crevice AO stays neutral-cool (never muddying clear quartz or optical glass)
CLEAR_NEUTRAL_MATS = {
    'quartz_top', 'quartz_bevel', 'quartz_sides', 'quartz_crystal', 'quartz_milky_base',
    'vein_pip', 'loupe_glass', 'compass_glass', 'lid_compass_glass', 'mote_quartz',
}

# Materials that get explicit extra darkening in recessed slots/grooves
DARK_CREVICE_MATS = {
    'brass_dark': 0.58,
    'cedar_lid_groove': 0.68,
    'felt_foot': 0.72,
}


# ------------------------------------------------------------------ scene utils
def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.worlds):
        for item in list(col):
            if item.users == 0:
                col.remove(item)
    _MATS.clear()


def link_obj(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def ensure_uv_layer(bm):
    uv = bm.loops.layers.uv.active
    if uv is None:
        uv = bm.loops.layers.uv.new('UVMap')
    return uv


def assign_box_uvs(bm, scale=None, faces=None):
    """Assign deterministic clamped triplanar box UVs in [0, 1] to faces (or all faces)."""
    uv_layer = ensure_uv_layer(bm)
    bm.normal_update()
    target = list(bm.faces) if faces is None else list(faces)
    if not target:
        return
    xs = [lp.vert.co.x for f in target for lp in f.loops]
    ys = [lp.vert.co.y for f in target for lp in f.loops]
    zs = [lp.vert.co.z for f in target for lp in f.loops]
    x0, y0, z0 = min(xs), min(ys), min(zs)
    span = scale if scale else max(max(xs) - x0, max(ys) - y0, max(zs) - z0, 1e-4)
    for f in target:
        nx, ny, nz = abs(f.normal.x), abs(f.normal.y), abs(f.normal.z)
        for lp in f.loops:
            co = lp.vert.co
            if nz >= nx and nz >= ny:
                u = (co.x - x0) / span
                v = (co.y - y0) / span
            elif nx >= ny:
                u = (co.y - y0) / span
                v = (co.z - z0) / span
            else:
                u = (co.x - x0) / span
                v = (co.z - z0) / span
            lp[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))


def assign_cyl_uvs(bm, center=(0.0, 0.0), z_min=None, z_max=None, faces=None):
    """Assign clean cylindrical UVs (u around circumference, v along height)."""
    uv_layer = ensure_uv_layer(bm)
    target = list(bm.faces) if faces is None else list(faces)
    if not target:
        return
    zs = [lp.vert.co.z for f in target for lp in f.loops]
    lo_z = min(zs) if z_min is None else z_min
    hi_z = max(zs) if z_max is None else z_max
    dz = max(hi_z - lo_z, 1e-4)
    cx, cy = center
    for f in target:
        for lp in f.loops:
            co = lp.vert.co
            ang = math.atan2(co.y - cy, co.x - cx)
            u = (ang + math.pi) / (2.0 * math.pi)
            v = (co.z - lo_z) / dz
            lp[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))


def assert_watertight(bm, label):
    """Assert closed 2-manifold topology (every edge shared by exactly 2 faces)."""
    open_edges = [e for e in bm.edges if len(e.link_faces) != 2]
    if open_edges:
        raise RuntimeError(f'Watertight check failed on {label}: {len(open_edges)} non-manifold/open edges')


def mesh_from_bm(bm, name, mats, smooth=False, auto_uv=True, check_manifold=True, sharp_angle_deg=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if check_manifold:
        assert_watertight(bm, name)
    if auto_uv and bm.loops.layers.uv.active is None:
        assign_box_uvs(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
        if sharp_angle_deg is not None:
            # Blender 5.2 split normals via EdgeSplit modifier on sharp angle creases
            ob = link_obj(bpy.data.objects.new(name, me))
            mod = ob.modifiers.new('EdgeSplit', 'EDGE_SPLIT')
            mod.use_edge_angle = True
            mod.split_angle = math.radians(sharp_angle_deg)
            return ob
    else:
        me.shade_flat()
    return link_obj(bpy.data.objects.new(name, me))


def make_beveled_box_bm(w, d, h, bevel_r=0.0, segs=1, cx=0.0, cy=0.0, z0=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((cx + v.co.x * w, cy + v.co.y * d, z0 + (v.co.z + 0.5) * h))
    if bevel_r > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel_r, segments=segs, profile=0.5, affect='EDGES')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_lathe_bm(profile, segs=20, cx=0.0, cy=0.0, z0=0.0, cap_bottom=True, cap_top=True, mat_indices=None):
    """Build a watertight solid of revolution from [(r, z), ...] bottom-to-top."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    rings = []
    arc = [0.0]
    for (r0, za), (r1, zb) in zip(profile, profile[1:]):
        arc.append(arc[-1] + math.hypot(r1 - r0, zb - za))
    tot_arc = arc[-1] or 1.0
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((cx, cy, z0 + z))])
        else:
            ring = []
            for i in range(segs):
                a = i * 2.0 * math.pi / segs
                ring.append(bm.verts.new((cx + r * math.cos(a), cy + r * math.sin(a), z0 + z)))
            rings.append(ring)

    for k, (ra, rb) in enumerate(zip(rings, rings[1:])):
        m_idx = mat_indices[k] if mat_indices else 0
        va = arc[k] / tot_arc
        vb = arc[k + 1] / tot_arc
        if len(ra) == 1 and len(rb) > 1:
            p0 = ra[0]
            for i in range(segs):
                j = (i + 1) % segs
                f = bm.faces.new((p0, rb[j], rb[i]))
                f.material_index = m_idx
                u0, u1 = i / segs, (i + 1) / segs
                uvs = [(0.5 * (u0 + u1), va), (u1, vb), (u0, vb)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv
        elif len(ra) > 1 and len(rb) == 1:
            p1 = rb[0]
            for i in range(segs):
                j = (i + 1) % segs
                f = bm.faces.new((ra[i], ra[j], p1))
                f.material_index = m_idx
                u0, u1 = i / segs, (i + 1) / segs
                uvs = [(u0, va), (u1, va), (0.5 * (u0 + u1), vb)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv
        elif len(ra) > 1 and len(rb) > 1:
            for i in range(segs):
                j = (i + 1) % segs
                f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
                f.material_index = m_idx
                u0, u1 = i / segs, (i + 1) / segs
                uvs = [(u0, va), (u1, va), (u1, vb), (u0, vb)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv

    if cap_bottom and len(rings[0]) > 1:
        f = bm.faces.new(rings[0][::-1])
        f.material_index = mat_indices[0] if mat_indices else 0
        rmax = max(profile[0][0], 1e-4)
        for lp in f.loops:
            lp[uv_layer].uv = (
                max(0.0, min(1.0, 0.5 + (lp.vert.co.x - cx) / (2.0 * rmax))),
                max(0.0, min(1.0, 0.5 + (lp.vert.co.y - cy) / (2.0 * rmax))),
            )
    if cap_top and len(rings[-1]) > 1:
        f = bm.faces.new(rings[-1])
        f.material_index = mat_indices[-1] if mat_indices else 0
        rmax = max(profile[-1][0], 1e-4)
        for lp in f.loops:
            lp[uv_layer].uv = (
                max(0.0, min(1.0, 0.5 + (lp.vert.co.x - cx) / (2.0 * rmax))),
                max(0.0, min(1.0, 0.5 + (lp.vert.co.y - cy) / (2.0 * rmax))),
            )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_slotted_screw(name, cx, cy, z0, radius=0.048, height=0.022, slot_angle=0.45,
                       axis='Z', mat_head=None, mat_slot=None):
    """Sculpted countersunk/domed slotted brass screw head with real carved dark slot."""
    mat_head = mat_head or MAT_BRASS_ANTIQUE()
    mat_slot = mat_slot or MAT_BRASS_DARK()
    bm = bmesh.new()
    # Build upright along +Z centered at origin, then orient & translate
    slot_w = radius * 0.24
    slot_d = height * 0.56
    segs_side = 4  # crisp 8-facet countersunk slotted screw head (compact triangle budget)

    # Half-lobe A (y >= +slot_w/2) and Half-lobe B (y <= -slot_w/2) over a solid base disc
    r_base = radius * 0.86
    r_rim = radius
    z_split = height - slot_d

    # Build a clean 2D slotted disc by extruding two D-shaped lobes above a shared lower collar
    def make_d_cap(sign):
        a0 = math.asin(min(0.95, (slot_w * 0.5) / r_rim))
        angles = []
        if sign > 0:
            for k in range(segs_side + 1):
                angles.append(a0 + (math.pi - 2.0 * a0) * k / segs_side)
        else:
            for k in range(segs_side + 1):
                angles.append(math.pi + a0 + (math.pi - 2.0 * a0) * k / segs_side)

        b_verts = [bm.verts.new((r_rim * math.cos(a), r_rim * math.sin(a), z_split)) for a in angles]
        t_verts = [bm.verts.new((r_rim * 0.92 * math.cos(a), r_rim * 0.92 * math.sin(a), height)) for a in angles]
        # Top cap & bottom cap (watertight per lobe!)
        f_top = bm.faces.new(t_verts)
        f_top.material_index = 0
        f_bot = bm.faces.new(b_verts[::-1])
        f_bot.material_index = 0
        n = len(angles)
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((b_verts[i], b_verts[j], t_verts[j], t_verts[i]))
            # Closing chord (i == n - 1) is the vertical inner wall of the screw slot!
            f.material_index = 1 if i == n - 1 else 0

    make_d_cap(+1)
    make_d_cap(-1)

    # Lower countersunk base collar beneath the two lobes (watertight closed frustum)
    n_base = 8
    r0 = [bm.verts.new((r_base * math.cos(i * math.tau / n_base), r_base * math.sin(i * math.tau / n_base), 0.0)) for i in range(n_base)]
    r1 = [bm.verts.new((r_rim * math.cos(i * math.tau / n_base), r_rim * math.sin(i * math.tau / n_base), z_split)) for i in range(n_base)]
    f_b = bm.faces.new(r0[::-1])
    f_b.material_index = 0
    f_t = bm.faces.new(r1)
    f_t.material_index = 1  # exposed floor of the screwdriver slot is dark patina!
    for i in range(n_base):
        j = (i + 1) % n_base
        f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
        f.material_index = 0

    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(slot_angle, 3, 'Z'))
    if axis == '-Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, 'X'))
    elif axis == '+Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi * 0.5, 3, 'X'))
    elif axis == '+X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, 'Y'))
    elif axis == '-X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi * 0.5, 3, 'Y'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((cx, cy, z0)))
    assign_box_uvs(bm)
    return mesh_from_bm(bm, name, [mat_head, mat_slot], smooth=False)


def square_lathe(profile, mats_idx, name, mats, cx=0.0, cy=0.0, smooth=False, sharp_angle_deg=38):
    """Mitred square moulding frame with along-rail wood-grain UVs (watertight closed cross-section)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    arc = [0.0]
    for (s0, z0), (s1, z1) in zip(profile, profile[1:]):
        arc.append(arc[-1] + math.hypot(s1 - s0, z1 - z0))
    total_arc = arc[-1] or 1.0
    max_s = max(s for s, _ in profile) or 1.0

    # If profile ends at same (s, z) as start, reuse ring[0] so the cross-section loop is watertight!
    closed = (abs(profile[0][0] - profile[-1][0]) < 1e-6 and abs(profile[0][1] - profile[-1][1]) < 1e-6)
    pts = profile[:-1] if closed else profile
    rings = []
    for s, z in pts:
        rings.append([
            bm.verts.new((cx + sx * s, cy + sy * s, z))
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ])

    num_bands = len(pts) if closed else len(pts) - 1
    for k in range(num_bands):
        a = rings[k]
        b = rings[(k + 1) % len(rings)]
        v0 = arc[k] / total_arc
        v1 = arc[k + 1] / total_arc
        m_idx = mats_idx[k]
        for i in range(4):
            j = (i + 1) % 4
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            f.material_index = m_idx
            for lp in f.loops:
                co = lp.vert.co
                along = (co.x - cx) if i in (0, 2) else (co.y - cy)
                u = max(0.0, min(1.0, (along + max_s) / (2.0 * max_s)))
                v = v0 if lp.vert in (a[i], a[j]) else v1
                lp[uv_layer].uv = (u, v)

    return mesh_from_bm(bm, name, mats, smooth=smooth, sharp_angle_deg=sharp_angle_deg, auto_uv=False, check_manifold=closed)


def rect_lathe(profile_xy_z, mats_idx, name, mats, cx=0.0, cy=0.0, smooth=False, sharp_angle_deg=35):
    """Mitred rectangular moulding frame with along-rail UVs (watertight closed cross-section).
    Each profile point is (half_x, half_y, z).
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    arc = [0.0]
    for (x0, y0, z0), (x1, y1, z1) in zip(profile_xy_z, profile_xy_z[1:]):
        arc.append(arc[-1] + math.hypot(max(abs(x1 - x0), abs(y1 - y0)), z1 - z0))
    total_arc = arc[-1] or 1.0
    max_x = max(p[0] for p in profile_xy_z) or 1.0
    max_y = max(p[1] for p in profile_xy_z) or 1.0

    closed = (
        abs(profile_xy_z[0][0] - profile_xy_z[-1][0]) < 1e-6
        and abs(profile_xy_z[0][1] - profile_xy_z[-1][1]) < 1e-6
        and abs(profile_xy_z[0][2] - profile_xy_z[-1][2]) < 1e-6
    )
    pts = profile_xy_z[:-1] if closed else profile_xy_z
    rings = []
    for hx, hy, z in pts:
        rings.append([
            bm.verts.new((cx + sx * hx, cy + sy * hy, z))
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ])

    num_bands = len(pts) if closed else len(pts) - 1
    for k in range(num_bands):
        a = rings[k]
        b = rings[(k + 1) % len(rings)]
        v0 = arc[k] / total_arc
        v1 = arc[k + 1] / total_arc
        m_idx = mats_idx[k]
        for i in range(4):
            j = (i + 1) % 4
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            f.material_index = m_idx
            for lp in f.loops:
                co = lp.vert.co
                if i in (0, 2):
                    u = max(0.0, min(1.0, ((co.x - cx) + max_x) / (2.0 * max_x)))
                else:
                    u = max(0.0, min(1.0, ((co.y - cy) + max_y) / (2.0 * max_y)))
                v = v0 if lp.vert in (a[i], a[j]) else v1
                lp[uv_layer].uv = (u, v)

    return mesh_from_bm(bm, name, mats, smooth=smooth, sharp_angle_deg=sharp_angle_deg, auto_uv=False, check_manifold=closed)


def octagon_ring_pts(half_s, cut):
    """8 vertices CCW in XY plane starting from SW-bottom edge."""
    a = half_s - cut
    return [
        (-a, -half_s),
        (a, -half_s),
        (half_s, -a),
        (half_s, a),
        (a, half_s),
        (-a, half_s),
        (-half_s, a),
        (-half_s, -a),
    ]


def rounded_oct_ring_pts(half_s, cut):
    """16 vertices CCW in XY plane: 4 straight cardinal walls + 4 silky 3-segment curved fillets.
    Indices 0->1 (-Y), 4->5 (+X), 8->9 (+Y), 12->13 (-X) are exact straight cardinal faces.
    """
    a = half_s - cut
    pts = []
    # 4 corner centers & start angles spanning each 90-deg corner fillet in 3 smooth 30-deg steps
    corners = [
        (a, -a, -math.pi * 0.5),   # SE: -90 -> 0 deg
        (a, a, 0.0),               # NE: 0 -> 90 deg
        (-a, a, math.pi * 0.5),    # NW: 90 -> 180 deg
        (-a, -a, math.pi),         # SW: 180 -> 270 deg
    ]
    # Start at SW-end of South straight wall (-a, -half_s) so index 0->1 is the South straight wall!
    pts.append((-a, -half_s))
    for ci, (cx, cy, ang0) in enumerate(corners):
        for s in range(4):
            if ci == 3 and s == 3:
                continue  # closes back to index 0 (-a, -half_s)
            ang = ang0 + s * (math.pi / 6.0)
            pts.append((cx + cut * math.cos(ang), cy + cut * math.sin(ang)))
    return pts


def make_compass_disc_bm(radius, cx, cy, z_lo, z_hi, segs=36):
    """Watertight circular compass dial disc with exact upright planar [0..1] top UVs (+Y North -> v=1)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    r_bot = [bm.verts.new((cx + radius * math.cos(i * math.tau / segs), cy + radius * math.sin(i * math.tau / segs), z_lo)) for i in range(segs)]
    r_top = [bm.verts.new((cx + radius * math.cos(i * math.tau / segs), cy + radius * math.sin(i * math.tau / segs), z_hi)) for i in range(segs)]
    v_top_c = bm.verts.new((cx, cy, z_hi))
    v_bot_c = bm.verts.new((cx, cy, z_lo))
    for i in range(segs):
        j = (i + 1) % segs
        ft = bm.faces.new((r_top[i], r_top[j], v_top_c))
        ft.material_index = 0
        for lp in ft.loops:
            co = lp.vert.co
            u = max(0.0, min(1.0, 0.5 + (co.x - cx) / (2.0 * radius)))
            v = max(0.0, min(1.0, 0.5 + (co.y - cy) / (2.0 * radius)))
            lp[uv_layer].uv = (u, v)
        fb = bm.faces.new((r_bot[j], r_bot[i], v_bot_c))
        fb.material_index = 0
        for lp in fb.loops:
            lp[uv_layer].uv = (0.5, 0.5)
        fs = bm.faces.new((r_bot[i], r_bot[j], r_top[j], r_top[i]))
        fs.material_index = 0
        for lp in fs.loops:
            lp[uv_layer].uv = (0.5, 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_compass_dome_bm(radius, cx, cy, z_seat, dome_h, segs=28):
    """Watertight plano-convex optical watch-crystal dome over a compass dial."""
    prof = [
        (0.0, z_seat),
        (radius * 0.98, z_seat),
        (radius, z_seat + 0.004),
        (radius * 0.90, z_seat + dome_h * 0.36),
        (radius * 0.72, z_seat + dome_h * 0.68),
        (radius * 0.44, z_seat + dome_h * 0.90),
        (radius * 0.18, z_seat + dome_h * 0.98),
        (0.0, z_seat + dome_h),
    ]
    return make_lathe_bm(prof, segs=segs, cx=cx, cy=cy, z0=0.0, cap_bottom=False, cap_top=False)


# ================================================================== PIECE 1
def build_quartz_cube():
    """Smooth multi-segment lapidary-beveled clear Mount Ida quartz cube (W6-S4-02, <= 650 tris).
    - Canonical size 1.0 x 1.0 x 0.62, flat bottom z = 0.0.
    - Micro-domed 83% planar quartz_top crown (z >= 0.620, +0.0075 center, zero bevel bleed).
    - Smooth 4-ring curved upper & 3-ring lower lapidary shoulders + rounded 3-segment vertical corners.
    - Exact 5-face planar quartz_sides UVs (+X, -X, -Y, +Y, -Z) for mid-air 3D tumble.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')

    h = CUBE_H
    ch = CUBE_CROWN_HALF  # 0.415
    c_top = 0.092

    # 9 smooth vertical contour rings (bottom flat -> 3 lower bevel -> straight walls -> 4 upper lapidary dome -> crown)
    ring_specs = [
        (0.432, 0.104, 0.000),      # 0: bottom flat seat
        (0.466, 0.112, 0.020),      # 1: lower bevel 1
        (0.491, 0.118, 0.048),      # 2: lower bevel 2
        (0.500, 0.120, 0.080),      # 3: lower girdle (vertical wall bottom)
        (0.500, 0.120, h - 0.092),  # 4: upper girdle (vertical wall top, z=0.528)
        (0.491, 0.116, h - 0.064),  # 5: upper lapidary shoulder 1
        (0.472, 0.108, h - 0.038),  # 6: upper lapidary shoulder 2
        (0.445, 0.100, h - 0.016),  # 7: upper lapidary shoulder 3
        (ch,    c_top, h),          # 8: top crown outer rim (z=0.620 exact!)
    ]
    rings = [
        [bm.verts.new((x, y, z)) for x, y in rounded_oct_ring_pts(hs, cut)]
        for hs, cut, z in ring_specs
    ]
    n_ring = len(rings[0])  # 16

    # Inner crown ring & micro-domed center vertex (+0.0075 at center, +0.0045 mid-ring -> 0.625..0.632)
    ring_in = [bm.verts.new((x * 0.56, y * 0.56, h + 0.0045)) for x, y in rounded_oct_ring_pts(ch, c_top)]
    v_ctr = bm.verts.new((0.0, 0.0, h + 0.0075))

    def map_top_uv(face):
        for lp in face.loops:
            co = lp.vert.co
            u = max(0.0, min(1.0, (co.x + ch) / (2.0 * ch)))
            v = max(0.0, min(1.0, (co.y + ch) / (2.0 * ch)))
            lp[uv_layer].uv = (u, v)

    # 1) Top crown faces (strictly material 0 = quartz_top, z >= 0.620)
    ring_top = rings[-1]
    for i in range(n_ring):
        j = (i + 1) % n_ring
        f_out = bm.faces.new((ring_top[i], ring_top[j], ring_in[j], ring_in[i]))
        f_out.material_index = 0
        map_top_uv(f_out)
        f_in = bm.faces.new((ring_in[i], ring_in[j], v_ctr))
        f_in.material_index = 0
        map_top_uv(f_in)

    # 2) Side belts connecting consecutive contour rings
    #    Band 3 (rings[3] -> rings[4]): straight cardinal walls (i % 4 == 0) are quartz_sides (mat 2),
    #    rounded vertical corner fillets are quartz_bevel (mat 1).
    #    All other bands (lower & upper curved lapidary shoulders) are quartz_bevel (mat 1).
    side_edge_to_faceidx = {0: 1, 8: 2, 4: 3, 12: 4}  # -Y, +Y, +X, -X -> board3d.js cubeFaces[1..4]
    face_id_layer = bm.faces.layers.int.new('side_face_idx')

    for band in range(len(rings) - 1):
        ra = rings[band]
        rb = rings[band + 1]
        v0 = band / (len(rings) - 1)
        v1 = (band + 1) / (len(rings) - 1)
        for i in range(n_ring):
            j = (i + 1) % n_ring
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            if band == 3 and (i % 4 == 0):
                f.material_index = 2
                f[face_id_layer] = side_edge_to_faceidx[i]
                for lp, uv in zip(f.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
                    lp[uv_layer].uv = uv
            else:
                f.material_index = 1
                f[face_id_layer] = 0
                u0, u1 = i / n_ring, (i + 1) / n_ring
                for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    lp[uv_layer].uv = uv

    # 3) Bottom flat face (material 2 = quartz_sides, faceIdx 5 = bottom)
    ring_bot = rings[0]
    s_bot = ring_specs[0][0]
    v_bot_ctr = bm.verts.new((0.0, 0.0, 0.0))
    for i in range(n_ring):
        j = (i + 1) % n_ring
        fb = bm.faces.new((ring_bot[j], ring_bot[i], v_bot_ctr))
        fb.material_index = 2
        fb[face_id_layer] = 5
        for lp in fb.loops:
            co = lp.vert.co
            u = max(0.0, min(1.0, (co.x + s_bot) / (2.0 * s_bot)))
            v = max(0.0, min(1.0, (-co.y + s_bot) / (2.0 * s_bot)))
            lp[uv_layer].uv = (u, v)

    ob = mesh_from_bm(
        bm, 'quartz_cube',
        [MAT_QUARTZ_TOP(), MAT_QUARTZ_BEVEL(), MAT_QUARTZ_SIDES()],
        smooth=True, sharp_angle_deg=34, auto_uv=False, check_manifold=True,
    )
    return [ob]


# ================================================================== PIECE 2
def build_vein_collar():
    """Smooth faceted mineral-jade inlaid bezel collar + 4 jewel-cut corner quartz diamond pips (<= 450 tris).
    Seated strictly outside the 72% glyph safe zone (inner half-span 0.388 > 0.360), z >= 0 flat seat.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')

    # Smooth 7-ring faceted mineral bezel profile matching rounded quartz_cube shoulders
    prof = [
        (0.388, 0.080, 0.000),  # inner flat seat (max(|x|,|y|) >= 0.377 > 0.360 safe zone!)
        (0.388, 0.080, 0.026),  # inner vertical step
        (0.400, 0.084, 0.044),  # inner prism bevel rise
        (0.420, 0.090, 0.052),  # raised faceted bezel crest
        (0.442, 0.096, 0.038),  # outer bevel slope
        (0.456, 0.102, 0.012),  # outer skirt
        (0.456, 0.102, 0.000),  # outer flat seat
    ]
    rings = [
        [bm.verts.new((x, y, z)) for x, y in rounded_oct_ring_pts(hs, cut)]
        for hs, cut, z in prof
    ]
    n_ring = len(rings[0])  # 16
    n_p = len(rings)
    for k in range(n_p):
        ra = rings[k]
        rb = rings[(k + 1) % n_p]
        v0 = k / n_p
        v1 = (k + 1) / n_p
        for i in range(n_ring):
            j = (i + 1) % n_ring
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            f.material_index = 0
            u0, u1 = i / n_ring, (i + 1) / n_ring
            for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                lp[uv_layer].uv = uv

    ob_ring = mesh_from_bm(bm, 'vein_collar_ring', [MAT_VEIN_MINERAL()], smooth=True, sharp_angle_deg=42, auto_uv=False)

    # 4 brilliant-cut 8-facet corner quartz diamond pips inlaid on the 4 diagonal 45-deg corners
    pips_bm = bmesh.new()
    pip_uv = pips_bm.loops.layers.uv.new('UVMap')
    for sx in (-1, 1):
        for sy in (-1, 1):
            ang = math.atan2(sy, sx)
            cx = sx * 0.386
            cy = sy * 0.386
            rad_l = 0.030
            tan_w = 0.025
            z_lo = 0.024
            z_mid = 0.048
            z_crown = 0.064
            z_hi = 0.070
            dr = Vector((math.cos(ang), math.sin(ang), 0.0))
            dt = Vector((-math.sin(ang), math.cos(ang), 0.0))
            ctr = Vector((cx, cy, 0.0))

            v_top = pips_bm.verts.new(ctr + Vector((0, 0, z_hi)))
            v_bot = pips_bm.verts.new(ctr + Vector((0, 0, z_lo)))
            eq = []
            cr = []
            for s in range(6):
                a = s * math.tau / 6.0
                off = dr * (rad_l * math.cos(a)) + dt * (tan_w * math.sin(a))
                eq.append(pips_bm.verts.new(ctr + off + Vector((0, 0, z_mid))))
                cr.append(pips_bm.verts.new(ctr + off * 0.55 + Vector((0, 0, z_crown))))
            for i in range(6):
                j = (i + 1) % 6
                f1 = pips_bm.faces.new((eq[i], eq[j], cr[j], cr[i]))
                f2 = pips_bm.faces.new((cr[i], cr[j], v_top))
                f3 = pips_bm.faces.new((eq[j], eq[i], v_bot))
                for f in (f1, f2, f3):
                    f.material_index = 0
                    for lp in f.loops:
                        lp[pip_uv].uv = (0.5, 0.5)

    ob_pips = mesh_from_bm(pips_bm, 'vein_collar_pips', [MAT_VEIN_PIP()], smooth=False, auto_uv=False)
    return [ob_ring, ob_pips]


# ================================================================== PIECE 3
def build_sluice_tray():
    """Handcrafted mitered Ouachita cedar moulding frame via smooth square_lathe(), inner pocket floor slab,
    and 4 smooth 20-seg felt-tipped turned brass corner feet lifting the tray 0.03u (<= 1,100 tris).
    """
    half_in = INNER_SPAN * 0.5   # 2.00
    half_out = OUTER_SPAN * 0.5  # 2.36

    # Smooth 19-point closed cross-section profile (half_size, z) matching TRAY_3D_METRICS exactly
    P = [
        (half_in, FLOOR_Z),         # 0: inner pocket floor edge
        (half_in, 0.502),           # 1: vertical inner pocket wall
        (half_in + 0.012, 0.526),   # 2: smooth inner lip lower curve
        (half_in + 0.028, 0.540),   # 3: chamfered inner lip crest
        (half_in + 0.072, 0.542),   # 4: recessed sliding-lid rabbet shelf
        (half_in + 0.095, 0.578),   # 5: inner rabbet cheek
        (half_in + 0.132, 0.588),   # 6: inner thumb shoulder curve
        (half_in + 0.240, 0.590),   # 7: raised thumb shoulder crest
        (half_out - 0.056, 0.580),  # 8: outer shoulder upper curve
        (half_out - 0.024, 0.556),  # 9: outer shoulder mid bevel
        (half_out, 0.515),          # 10: upper outer wall corner
        (half_out, 0.244),          # 11: main outer cedar wall
        (half_out - 0.022, 0.205),  # 12: upper cove waist curve
        (half_out - 0.038, 0.165),  # 13: sculpted cove waist depth
        (half_out - 0.024, 0.125),  # 14: lower cove flare curve
        (half_out - 0.012, 0.095),  # 15: lower plinth flare
        (half_out - 0.012, 0.050),  # 16: shadow-reveal plinth wall
        (half_out - 0.065, 0.030),  # 17: recessed underside resting on 0.03u feet
        (half_in, 0.030),           # 18: joins floor slab bottom
        (half_in, FLOOR_Z),         # 19: closes loop cleanly
    ]
    mats_idx = [0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    ob_frame = square_lathe(
        P, mats_idx, 'sluice_tray_frame', [MAT_CEDAR_FRAME(), MAT_CEDAR_LIP()],
        smooth=True, sharp_angle_deg=38,
    )

    # Inner pocket floor slab (4.00 x 4.00, z = 0.030..0.080) with exact [0..1] top UVs for pocket floor texture
    bm_fl = bmesh.new()
    uv_fl = bm_fl.loops.layers.uv.new('UVMap')
    b_pts = [bm_fl.verts.new((sx * half_in, sy * half_in, FOOT_LIFT)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    t_pts = [bm_fl.verts.new((sx * half_in, sy * half_in, FLOOR_Z)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f_top = bm_fl.faces.new(t_pts)
    f_top.material_index = 0
    for lp in f_top.loops:
        co = lp.vert.co
        lp[uv_fl].uv = (
            max(0.0, min(1.0, (co.x + half_in) / INNER_SPAN)),
            max(0.0, min(1.0, (co.y + half_in) / INNER_SPAN)),
        )
    f_bot = bm_fl.faces.new(b_pts[::-1])
    f_bot.material_index = 1
    for lp in f_bot.loops:
        lp[uv_fl].uv = (0.5, 0.5)
    for i in range(4):
        j = (i + 1) % 4
        fs = bm_fl.faces.new((b_pts[i], b_pts[j], t_pts[j], t_pts[i]))
        fs.material_index = 1
        for lp, uv in zip(fs.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lp[uv_fl].uv = uv
    ob_floor = mesh_from_bm(bm_fl, 'sluice_tray_floor', [MAT_CEDAR_FLOOR(), MAT_CEDAR_FRAME()], smooth=False, auto_uv=False)

    # 4 smooth 20-seg felt-tipped turned brass corner feet lifting tray cleanly by 0.03u (z = 0.000..0.034)
    feet_objs = []
    foot_off = half_out - 0.24
    foot_prof = [
        (0.115, 0.000),  # felt pad bottom on tabletop
        (0.118, 0.009),  # felt pad edge
        (0.132, 0.011),  # brass collar lip
        (0.144, 0.019),  # turned brass belly lower
        (0.145, 0.026),  # turned brass belly upper
        (0.138, 0.034),  # seats into tray underside
    ]
    foot_mats = [1, 0, 0, 0, 0]  # 0 = brass_antique, 1 = felt_foot
    for fi, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        bm_ft = make_lathe_bm(foot_prof, segs=20, cx=sx * foot_off, cy=sy * foot_off, z0=0.0,
                              cap_bottom=True, cap_top=True, mat_indices=foot_mats)
        feet_objs.append(mesh_from_bm(bm_ft, f'sluice_foot_{fi}', [MAT_BRASS_ANTIQUE(), MAT_FELT_FOOT()],
                                      smooth=True, sharp_angle_deg=42, auto_uv=False))

    return [ob_frame, ob_floor, *feet_objs]


# ================================================================== PIECE 4
def build_sluice_hardware():
    """All handcrafted antique-brass sluice hardware co-registered to sluice_tray (<= 1,800 tris):
    - 4 wrap-around beveled brass corner L-brackets + top corner caps
    - 8 sculpted countersunk slotted brass screw heads (darkened slots)
    - 2 machined fluted East/West lid-runner tracks with 4 stop pins
    - Sculpted inlaid 8-point faceted brass compass rose medallion on North rail (+Y)
    - Beveled South-rail brass escutcheon bezel + 4 rivets framing Pure Classic CLEAR QUARTZ plate (-Y)
    """
    objs = []
    half_in = INNER_SPAN * 0.5   # 2.00
    half_out = OUTER_SPAN * 0.5  # 2.36
    b_mat = MAT_BRASS_ANTIQUE()
    d_mat = MAT_BRASS_DARK()
    e_mat = MAT_BRASS_ESCUTCHEON()

    # 1) 4 wrap-around beveled brass corner L-brackets + 8 countersunk slotted screws
    arm_len = 0.52
    arm_t = 0.044
    z_bot = 0.048
    z_top = 0.592
    arm_h = z_top - z_bot

    for ci, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        # Outer L-arm along X (on N/S face)
        bx_cx = sx * (half_out - arm_len * 0.5 + 0.018)
        bx_cy = sy * (half_out + 0.004)
        bm_x = make_beveled_box_bm(arm_len, arm_t, arm_h, bevel_r=0.011, segs=1, cx=bx_cx, cy=bx_cy, z0=z_bot)
        assign_box_uvs(bm_x)
        objs.append(mesh_from_bm(bm_x, f'bracket_x_{ci}', [b_mat]))

        # Outer L-arm along Y (on E/W face)
        by_cx = sx * (half_out + 0.004)
        by_cy = sy * (half_out - arm_len * 0.5 + 0.018)
        bm_y = make_beveled_box_bm(arm_t, arm_len, arm_h, bevel_r=0.011, segs=1, cx=by_cx, cy=by_cy, z0=z_bot)
        assign_box_uvs(bm_y)
        objs.append(mesh_from_bm(bm_y, f'bracket_y_{ci}', [b_mat]))

        # Beveled top corner strap cap hugging thumb shoulder
        cap_w = WALL_THICK - 0.02
        cap_cx = sx * (half_in + WALL_THICK * 0.53)
        cap_cy = sy * (half_in + WALL_THICK * 0.53)
        bm_cap = make_beveled_box_bm(cap_w, cap_w, 0.028, bevel_r=0.008, segs=1, cx=cap_cx, cy=cap_cy, z0=0.580)
        assign_box_uvs(bm_cap)
        objs.append(mesh_from_bm(bm_cap, f'bracket_cap_{ci}', [b_mat]))

        # 2 sculpted countersunk slotted brass screw heads per corner (1 on top cap, 1 on N/S outer arm)
        objs.append(make_slotted_screw(
            f'screw_top_{ci}', cap_cx, cap_cy, 0.604, radius=0.052, height=0.020,
            slot_angle=0.35 + ci * 0.52, axis='Z', mat_head=b_mat, mat_slot=d_mat,
        ))
        objs.append(make_slotted_screw(
            f'screw_side_{ci}', sx * (half_out - 0.24), sy * (half_out + 0.020), 0.34,
            radius=0.046, height=0.018, slot_angle=0.22 + ci * 0.65,
            axis='-Y' if sy < 0 else '+Y', mat_head=b_mat, mat_slot=d_mat,
        ))

    # 2) 2 machined fluted East/West lid-runner tracks + 4 turned brass stop pins
    track_len = INNER_SPAN - 0.16
    track_y0 = -track_len * 0.5
    track_y1 = track_len * 0.5
    for ti, sx in enumerate((-1, 1)):
        tx = sx * (half_in + 0.115)
        # Fluted cross-section in XZ extruded along Y: outer shoulder, recessed central flute groove, inner lip
        prof_xz = [
            (-0.044, 0.542),
            (-0.044, 0.592),
            (-0.016, 0.598),
            (-0.012, 0.578),  # flute groove left wall
            (0.012, 0.578),   # flute groove bottom
            (0.016, 0.598),   # flute groove right wall
            (0.044, 0.592),
            (0.044, 0.542),
        ]
        bm_tr = bmesh.new()
        uv_tr = bm_tr.loops.layers.uv.new('UVMap')
        r_a = [bm_tr.verts.new((tx + dx, track_y0, z)) for dx, z in prof_xz]
        r_b = [bm_tr.verts.new((tx + dx, track_y1, z)) for dx, z in prof_xz]
        f0 = bm_tr.faces.new(r_a[::-1])
        f0.material_index = 0
        f1 = bm_tr.faces.new(r_b)
        f1.material_index = 0
        for lp in list(f0.loops) + list(f1.loops):
            lp[uv_tr].uv = (0.5, 0.5)
        n_p = len(prof_xz)
        for k in range(n_p):
            k2 = (k + 1) % n_p
            ff = bm_tr.faces.new((r_a[k], r_a[k2], r_b[k2], r_b[k]))
            ff.material_index = 1 if k == 3 else 0  # dark brushed patina inside flute groove!
            v0, v1 = k / n_p, (k + 1) / n_p
            for lp, uv in zip(ff.loops, ((0.0, v0), (0.0, v1), (1.0, v1), (1.0, v0))):
                lp[uv_tr].uv = uv
        objs.append(mesh_from_bm(bm_tr, f'lid_track_{ti}', [b_mat, d_mat], smooth=False, auto_uv=False))

        # 2 turned brass stop pins per track (North & South ends)
        for pi, sy in enumerate((-1, 1)):
            py = sy * (track_len * 0.5 + 0.055)
            pin_prof = [(0.028, 0.572), (0.032, 0.598), (0.024, 0.620), (0.0, 0.625)]
            bm_pin = make_lathe_bm(pin_prof, segs=16, cx=tx, cy=py, z0=0.0, cap_bottom=True, cap_top=False)
            objs.append(mesh_from_bm(bm_pin, f'track_pin_{ti}_{pi}', [b_mat], smooth=True, sharp_angle_deg=45, auto_uv=False))

    # 3) Sculpted 36-segment glazed enameled compass rose medallion on North rail (x=0, y=+2.187, z=0.582)
    cy_n = half_in + WALL_THICK * 0.52  # +2.187 (North rail!)
    z_med = 0.582
    c_dial_mat = MAT_COMPASS_DIAL()
    c_glass_mat = MAT_COMPASS_GLASS()

    # 36-segment smooth turned brass outer bezel ring with stepped inner watch-crystal gallery lip
    ring_prof = [
        (0.146, z_med),
        (0.160, z_med + 0.014),
        (0.156, z_med + 0.028),
        (0.138, z_med + 0.034),
        (0.122, z_med + 0.028),
        (0.118, z_med + 0.014),
        (0.118, z_med),
    ]
    bm_cr = make_lathe_bm(ring_prof, segs=36, cx=0.0, cy=cy_n, z0=0.0, cap_bottom=True, cap_top=True)
    objs.append(mesh_from_bm(bm_cr, 'compass_bezel', [b_mat], smooth=True, sharp_angle_deg=42, auto_uv=False))

    # Glazed warm-ivory enameled circular compass dial disc with upright [0..1] planar UVs
    bm_cd = make_compass_disc_bm(0.120, 0.0, cy_n, z_med + 0.004, z_med + 0.012, segs=36)
    objs.append(mesh_from_bm(bm_cd, 'compass_dial', [c_dial_mat], smooth=False, auto_uv=False))

    # Delicate 8-point faceted gilded brass compass needle star hovering cleanly over the enameled dial
    bm_star = bmesh.new()
    v_top = bm_star.verts.new((0.0, cy_n, z_med + 0.029))
    v_bot = bm_star.verts.new((0.0, cy_n, z_med + 0.011))
    star_ring = []
    for k in range(16):
        ang = math.pi * 0.5 - k * (math.tau / 16.0)  # k=0 points strictly North (+Y)!
        if k % 4 == 0:
            r = 0.112 if k == 0 else 0.096  # major cardinal points (N longest!)
            z_pt = z_med + 0.016
        elif k % 2 == 0:
            r = 0.068  # minor diagonal points (NE/SE/SW/NW)
            z_pt = z_med + 0.015
        else:
            r = 0.026  # crisp inner waist valleys
            z_pt = z_med + 0.019
        star_ring.append(bm_star.verts.new((r * math.cos(ang), cy_n + r * math.sin(ang), z_pt)))
    for k in range(16):
        k2 = (k + 1) % 16
        ft = bm_star.faces.new((star_ring[k2], star_ring[k], v_top))
        ft.material_index = 0
        fb = bm_star.faces.new((star_ring[k], star_ring[k2], v_bot))
        fb.material_index = 1
    assign_box_uvs(bm_star)
    objs.append(mesh_from_bm(bm_star, 'compass_star', [b_mat, d_mat], smooth=False, auto_uv=False))

    # Smooth domed optical crystal watch-glass seated cleanly inside the 36-segment brass bezel
    bm_cg = make_compass_dome_bm(0.120, 0.0, cy_n, z_med + 0.022, 0.022, segs=28)
    objs.append(mesh_from_bm(bm_cg, 'compass_glass', [c_glass_mat], smooth=True, auto_uv=False))

    # 4) Beveled South-rail brass escutcheon bezel + 4 rivets framing Pure Classic CLEAR QUARTZ plate (y = -2.36)
    esc_y = -half_out - 0.008  # South front face toward camera!
    esc_z = 0.315
    esc_w_in, esc_h_in = 1.54, 0.22
    esc_w_out, esc_h_out = 1.72, 0.32
    esc_d = 0.034

    # Closed picture-frame moulding in XZ facing -Y (front)
    bm_esc = bmesh.new()
    # 4 outer/inner rings (back face at y = esc_y + 0.012, front beveled lip at y = esc_y - esc_d)
    def rect_4(w, h, yv):
        hw, hh = w * 0.5, h * 0.5
        return [
            bm_esc.verts.new((-hw, yv, esc_z - hh)),
            bm_esc.verts.new((hw, yv, esc_z - hh)),
            bm_esc.verts.new((hw, yv, esc_z + hh)),
            bm_esc.verts.new((-hw, yv, esc_z + hh)),
        ]

    ro_b = rect_4(esc_w_out, esc_h_out, esc_y + 0.012)
    ro_f = rect_4(esc_w_out - 0.028, esc_h_out - 0.028, esc_y - esc_d)
    ri_f = rect_4(esc_w_in + 0.014, esc_h_in + 0.014, esc_y - esc_d)
    ri_b = rect_4(esc_w_in, esc_h_in, esc_y + 0.012)

    for a, b in ((ro_b, ro_f), (ro_f, ri_f), (ri_f, ri_b), (ri_b, ro_b)):
        for i in range(4):
            j = (i + 1) % 4
            f = bm_esc.faces.new((a[i], a[j], b[j], b[i]))
            f.material_index = 0
    assign_box_uvs(bm_esc)
    objs.append(mesh_from_bm(bm_esc, 'classic_escutcheon_frame', [e_mat], smooth=False, auto_uv=False))

    # 4 corner brass dome rivets on the escutcheon flange
    for ri, (sx, sz) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        rx = sx * (esc_w_out * 0.5 - 0.044)
        rz = esc_z + sz * (esc_h_out * 0.5 - 0.030)
        riv_prof = [(0.018, 0.0), (0.018, 0.010), (0.012, 0.017), (0.0, 0.020)]
        bm_riv = make_lathe_bm(riv_prof, segs=8, cx=0.0, cy=0.0, z0=0.0, cap_bottom=True, cap_top=False)
        bmesh.ops.rotate(bm_riv, verts=bm_riv.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, 'X'))
        bmesh.ops.translate(bm_riv, verts=bm_riv.verts, vec=Vector((rx, esc_y - esc_d + 0.004, rz)))
        objs.append(mesh_from_bm(bm_riv, f'escutcheon_rivet_{ri}', [e_mat], smooth=False, auto_uv=False))

    return objs


# ================================================================== PIECE 5
def build_riffle_bar():
    """Chamfered-crown Ouachita cedar pocket divider bar with angled pocket-funnel lips
    and recessed lower floor-groove relief, scalable for 4x4 & 5x5 (<= 280 tris).
    Span = INNER_SPAN (4.0) along X, width = 0.076 along Y, height = 0.36 along Z (z >= 0).
    """
    half_len = INNER_SPAN * 0.5  # 2.00
    hw_stem = 0.021   # narrowed lower base creating recessed floor-groove relief for conduits
    hw_body = 0.038   # full 4x4 divider half-width (0.076 total)
    hw_lip = 0.025    # pocket-funnel top taper
    hw_crown = 0.014  # chamfered top ridge

    # Closed 10-point cross-section in YZ plane
    prof_yz = [
        (-hw_stem, 0.000),   # 0: flat seat on pocket floor
        (hw_stem, 0.000),    # 1
        (hw_stem, 0.095),    # 2: recessed floor-groove undercut height
        (hw_body, 0.130),    # 3: flares outward into lower pocket wall
        (hw_body, 0.255),    # 4: side pocket guide wall
        (hw_lip, 0.320),     # 5: angled pocket-funnel lip (guides tumbling cubes!)
        (hw_crown, 0.360),   # 6: chamfered cedar crown
        (-hw_crown, 0.360),  # 7
        (-hw_lip, 0.320),    # 8
        (-hw_body, 0.255),   # 9
        (-hw_body, 0.130),   # 10
        (-hw_stem, 0.095),   # 11
    ]
    # Mat 0 = cedar_frame (lower stem & sides), Mat 1 = cedar_lip (funnel lips & chamfered crown)
    band_mats = [0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    n = len(prof_yz)
    arc = [0.0]
    for i in range(n):
        y0, z0 = prof_yz[i]
        y1, z1 = prof_yz[(i + 1) % n]
        arc.append(arc[-1] + math.hypot(y1 - y0, z1 - z0))
    tot = arc[-1] or 1.0

    # 3 X-stations with slight end-chamfer taper at +/-half_len so bars seat cleanly into tray walls
    r_w = [bm.verts.new((-half_len, y, z)) for y, z in prof_yz]
    r_e = [bm.verts.new((half_len, y, z)) for y, z in prof_yz]

    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((r_w[i], r_w[j], r_e[j], r_e[i]))
        f.material_index = band_mats[i]
        v0, v1 = arc[i] / tot, arc[i + 1] / tot
        for lp, uv in zip(f.loops, ((0.0, v0), (0.0, v1), (1.0, v1), (1.0, v0))):
            lp[uv_layer].uv = uv

    # End caps (closed manifold!)
    f_w = bm.faces.new(r_w[::-1])
    f_w.material_index = 0
    f_e = bm.faces.new(r_e)
    f_e.material_index = 0
    for lp in list(f_w.loops) + list(f_e.loops):
        lp[uv_layer].uv = (0.5, 0.5)

    ob = mesh_from_bm(bm, 'riffle_bar', [MAT_CEDAR_FRAME(), MAT_CEDAR_LIP()], smooth=True, sharp_angle_deg=38, auto_uv=False)
    return [ob]


# ================================================================== PIECE 6
def build_sluice_lid():
    """7-slat physical 3D tongue-and-groove beveled cedar shaker cover inside smooth mitered stiles/rails
    (cedar_lid_frame), dedicated upright inlaid Daily nameplate (cedar_lid_plate + brass_veil_plate),
    36-segment glazed low-key compass medallion, and smooth arched pull handle (<= 2,200 tris).
    100% opaque zero-gap deck, dark low-key materials preserving Pause Veil maxGray < 120.
    """
    objs = []
    lid_in = 1.98   # inner slat field half-span
    lid_out = 2.26  # outer frame half-span (4.52 total, seats cleanly inside 4.72 tray rails)
    deck_h = 0.095

    c_lid = MAT_CEDAR_LID()
    c_lid_frame = MAT_CEDAR_LID_FRAME()
    c_lid_plate = MAT_CEDAR_LID_PLATE()
    c_grv = MAT_CEDAR_LID_GROOVE()
    b_veil = MAT_BRASS_VEIL()
    b_veil_plate = MAT_BRASS_VEIL_PLATE()
    b_dark = MAT_BRASS_DARK()
    lid_dial_mat = MAT_LID_COMPASS_DIAL()
    lid_glass_mat = MAT_LID_COMPASS_GLASS()

    # 1) Mitered outer cedar stiles/rails via smooth square_lathe() on dedicated unlettered cedar_lid_frame (W6-S4-04)
    frame_prof = [
        (lid_in, 0.000),
        (lid_in, deck_h),
        (lid_in + 0.025, deck_h + 0.014),
        (lid_out - 0.035, deck_h + 0.014),
        (lid_out, deck_h - 0.012),
        (lid_out, 0.016),
        (lid_out - 0.022, 0.000),
        (lid_in, 0.000),
    ]
    objs.append(square_lathe(frame_prof, [0, 0, 0, 0, 0, 0, 0], 'sluice_lid_frame', [c_lid_frame], smooth=True, sharp_angle_deg=38))

    # 2) Solid 100%-opaque backing slab beneath slats (guarantees 0 leaked pixels across V-grooves!)
    bm_back = make_beveled_box_bm(lid_in * 2.0 + 0.02, lid_in * 2.0 + 0.02, 0.045, bevel_r=0.0, cx=0.0, cy=0.0, z0=0.0)
    assign_box_uvs(bm_back)
    objs.append(mesh_from_bm(bm_back, 'sluice_lid_backing', [c_grv]))

    # 3) 7 physical 3D tongue-and-groove beveled cedar slats running E-W inside the mitered frame
    slat_count = 7
    slat_span_y = (lid_in * 2.0) / slat_count
    slat_x = lid_in * 2.0
    for si in range(slat_count):
        y_lo = -lid_in + si * slat_span_y
        y_hi = y_lo + slat_span_y
        # Tongue-and-groove bevel profile in YZ: chamfered V-bevel on both N & S slat edges
        gv = 0.024  # groove bevel inset
        prof_yz = [
            (y_lo + 0.004, 0.042),
            (y_hi - 0.004, 0.042),
            (y_hi - 0.004, 0.068),
            (y_hi - gv, deck_h),
            (y_lo + gv, deck_h),
            (y_lo + 0.004, 0.068),
        ]
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.new('UVMap')
        rw = [bm_s.verts.new((-slat_x * 0.5, y, z)) for y, z in prof_yz]
        re = [bm_s.verts.new((slat_x * 0.5, y, z)) for y, z in prof_yz]
        n = len(prof_yz)
        # Band mats: top flat face (idx 3) = cedar_lid, V-groove bevel edges (idx 2, 4) = cedar_lid_groove
        s_mats = [1, 1, 1, 0, 1, 1]
        for k in range(n):
            k2 = (k + 1) % n
            f = bm_s.faces.new((rw[k], rw[k2], re[k2], re[k]))
            f.material_index = s_mats[k]
            for lp in f.loops:
                co = lp.vert.co
                u = max(0.0, min(1.0, (co.x + lid_in) / (2.0 * lid_in)))
                v = max(0.0, min(1.0, (co.y + lid_in) / (2.0 * lid_in)))
                lp[uv_s].uv = (u, v)
        fw = bm_s.faces.new(rw[::-1])
        fe = bm_s.faces.new(re)
        fw.material_index = 1
        fe.material_index = 1
        for lp in list(fw.loops) + list(fe.loops):
            lp[uv_s].uv = (0.5, 0.5)
        objs.append(mesh_from_bm(bm_s, f'lid_slat_{si}', [c_lid, c_grv], smooth=False, auto_uv=False))

    # 4) 2 side burnished-brass runner glides along East & West edges
    for gi, sx in enumerate((-1, 1)):
        bm_g = make_beveled_box_bm(0.056, lid_out * 1.92, 0.068, bevel_r=0.010, segs=1,
                                   cx=sx * (lid_out + 0.012), cy=0.0, z0=0.018)
        assign_box_uvs(bm_g)
        objs.append(mesh_from_bm(bm_g, f'lid_glide_{gi}', [b_veil]))

    # 5) 36-segment glazed low-key burnished-brass compass rose & quartz diamond medallion (centered slightly North)
    med_y = 0.22
    med_z = deck_h
    ring_p = [
        (0.47, med_z - 0.004),
        (0.49, med_z + 0.014),
        (0.47, med_z + 0.028),
        (0.43, med_z + 0.032),
        (0.39, med_z + 0.024),
        (0.39, med_z - 0.004),
    ]
    bm_mr = make_lathe_bm(ring_p, segs=36, cx=0.0, cy=med_y, z0=0.0, cap_bottom=True, cap_top=True)
    objs.append(mesh_from_bm(bm_mr, 'lid_medallion_ring', [b_veil], smooth=True, sharp_angle_deg=42, auto_uv=False))

    # Low-key dark enameled compass dial disc inside medallion (luma < 110)
    bm_ld = make_compass_disc_bm(0.395, 0.0, med_y, med_z + 0.002, med_z + 0.008, segs=36)
    objs.append(mesh_from_bm(bm_ld, 'lid_compass_dial', [lid_dial_mat], smooth=False, auto_uv=False))

    # Inner compass cross rays (4 cardinal tapered pointers + central faceted quartz diamond)
    bm_ms = bmesh.new()
    v_apex = bm_ms.verts.new((0.0, med_y, med_z + 0.030))
    v_base = bm_ms.verts.new((0.0, med_y, med_z + 0.004))
    pts_ms = []
    for k in range(8):
        ang = math.pi * 0.5 - k * (math.tau / 8.0)
        if k % 2 == 0:
            r = 0.37 if k == 0 else 0.33
            zp = med_z + 0.012
        else:
            r = 0.12
            zp = med_z + 0.016
        pts_ms.append(bm_ms.verts.new((r * math.cos(ang), med_y + r * math.sin(ang), zp)))
    for k in range(8):
        k2 = (k + 1) % 8
        ft = bm_ms.faces.new((pts_ms[k2], pts_ms[k], v_apex))
        ft.material_index = 0
        fb = bm_ms.faces.new((pts_ms[k], pts_ms[k2], v_base))
        fb.material_index = 1
    assign_box_uvs(bm_ms)
    objs.append(mesh_from_bm(bm_ms, 'lid_medallion_star', [b_veil, b_dark], smooth=False, auto_uv=False))

    # Central raised faceted quartz diamond lozenge over compass hub
    bm_dm = bmesh.new()
    v_dt = bm_dm.verts.new((0.0, med_y, med_z + 0.038))
    v_db = bm_dm.verts.new((0.0, med_y, med_z + 0.008))
    eq_d = [
        bm_dm.verts.new((0.0, med_y + 0.20, med_z + 0.022)),
        bm_dm.verts.new((0.11, med_y, med_z + 0.022)),
        bm_dm.verts.new((0.0, med_y - 0.20, med_z + 0.022)),
        bm_dm.verts.new((-0.11, med_y, med_z + 0.022)),
    ]
    for k in range(4):
        k2 = (k + 1) % 4
        bm_dm.faces.new((eq_d[k2], eq_d[k], v_dt)).material_index = 0
        bm_dm.faces.new((eq_d[k], eq_d[k2], v_db)).material_index = 1
    assign_box_uvs(bm_dm)
    objs.append(mesh_from_bm(bm_dm, 'lid_medallion_diamond', [b_veil, b_dark], smooth=False, auto_uv=False))

    # Low-key smoked optical crystal dome glazing the lid compass medallion (luma < 110)
    bm_lg = make_compass_dome_bm(0.395, 0.0, med_y, med_z + 0.020, 0.030, segs=32)
    objs.append(mesh_from_bm(bm_lg, 'lid_compass_glass', [lid_glass_mat], smooth=True, auto_uv=False))

    # 5B) Dedicated upright inlaid center Daily nameplate on slat #1 (W6-S4-04):
    # Centered cleanly between compass medallion (y >= -0.20) & pull handle escutcheon (y <= -1.48).
    plate_y = -1.131
    plate_hx = 0.76
    plate_hy = 0.135
    frame_hx = 0.82
    frame_hy = 0.182
    plate_frame_prof = [
        (plate_hx, plate_hy, deck_h - 0.002),
        (plate_hx, plate_hy, deck_h + 0.016),
        (plate_hx + 0.018, plate_hy + 0.014, deck_h + 0.020),
        (frame_hx - 0.016, frame_hy - 0.012, deck_h + 0.018),
        (frame_hx, frame_hy, deck_h + 0.004),
        (frame_hx, frame_hy, deck_h - 0.002),
        (plate_hx, plate_hy, deck_h - 0.002),
    ]
    objs.append(rect_lathe(
        plate_frame_prof, [0, 0, 0, 0, 0, 0], 'lid_daily_frame', [b_veil_plate],
        cx=0.0, cy=plate_y,
    ))

    # Flush upright cedar inlay plate inside the brass bezel with exact [0..1] upright planar top UVs
    bm_dp = make_beveled_box_bm(
        plate_hx * 2.0, plate_hy * 2.0, 0.015, bevel_r=0.0,
        cx=0.0, cy=plate_y, z0=deck_h - 0.002,
    )
    uv_dp = ensure_uv_layer(bm_dp)
    bm_dp.normal_update()
    for f in bm_dp.faces:
        f.material_index = 0
        if f.normal.z > 0.8:
            for lp in f.loops:
                co = lp.vert.co
                u = max(0.0, min(1.0, (co.x + plate_hx) / (2.0 * plate_hx)))
                v = max(0.0, min(1.0, (co.y - (plate_y - plate_hy)) / (2.0 * plate_hy)))
                lp[uv_dp].uv = (u, v)
        else:
            for lp in f.loops:
                lp[uv_dp].uv = (0.02, 0.02)
    objs.append(mesh_from_bm(bm_dp, 'lid_daily_plate', [c_lid_plate], smooth=False, auto_uv=False))

    # 6) Curved machined brass shaker pull handle on riveted escutcheon (South grip, y = -1.62)
    hy = -1.62
    bm_he = make_beveled_box_bm(1.16, 0.28, 0.026, bevel_r=0.012, segs=1, cx=0.0, cy=hy, z0=deck_h - 0.004)
    assign_box_uvs(bm_he)
    objs.append(mesh_from_bm(bm_he, 'lid_handle_escutcheon', [b_veil]))

    # 2 slotted rivets anchoring the escutcheon
    for ri, sx in enumerate((-1, 1)):
        objs.append(make_slotted_screw(
            f'lid_handle_rivet_{ri}', sx * 0.46, hy, deck_h + 0.020,
            radius=0.042, height=0.016, slot_angle=0.25 + ri * 0.9,
            axis='Z', mat_head=b_veil, mat_slot=b_dark,
        ))

    # Swept arched octagonal pull handle rising cleanly from the escutcheon
    bm_ha = bmesh.new()
    arch_pts = [
        (-0.34, deck_h + 0.014, 0.044),
        (-0.34, deck_h + 0.095, 0.040),
        (-0.29, deck_h + 0.145, 0.042),
        (-0.18, deck_h + 0.168, 0.048),
        (0.00,  deck_h + 0.174, 0.052),  # subtle ergonomic grip swell in center
        (0.18,  deck_h + 0.168, 0.048),
        (0.29,  deck_h + 0.145, 0.042),
        (0.34,  deck_h + 0.095, 0.040),
        (0.34,  deck_h + 0.014, 0.044),
    ]
    n_sec = 12
    rings_h = []
    for k, (px, pz, rad) in enumerate(arch_pts):
        if k == 0:
            tang = Vector((arch_pts[1][0] - px, 0.0, arch_pts[1][1] - pz)).normalized()
        elif k == len(arch_pts) - 1:
            tang = Vector((px - arch_pts[k - 1][0], 0.0, pz - arch_pts[k - 1][1])).normalized()
        else:
            tang = Vector((arch_pts[k + 1][0] - arch_pts[k - 1][0], 0.0, arch_pts[k + 1][1] - arch_pts[k - 1][1])).normalized()
        n_y = Vector((0.0, 1.0, 0.0))
        n_b = tang.cross(n_y).normalized()
        ctr = Vector((px, hy, pz))
        ring = []
        for s in range(n_sec):
            a = s * math.tau / n_sec + math.pi / n_sec
            pt = ctr + n_b * (rad * math.cos(a)) + n_y * (rad * 0.85 * math.sin(a))
            ring.append(bm_ha.verts.new(pt))
        rings_h.append(ring)

    for ra, rb in zip(rings_h, rings_h[1:]):
        for s in range(n_sec):
            s2 = (s + 1) % n_sec
            bm_ha.faces.new((ra[s], ra[s2], rb[s2], rb[s])).material_index = 0
    bm_ha.faces.new(rings_h[0][::-1]).material_index = 0
    bm_ha.faces.new(rings_h[-1]).material_index = 0
    assign_box_uvs(bm_ha)
    objs.append(mesh_from_bm(bm_ha, 'lid_handle_arch', [b_veil], smooth=True, sharp_angle_deg=48))

    return objs


# ================================================================== PIECE 7
def _make_quartz_spire(name, radius, height, tip_h, pos, rot_xyz, striation_bands=2,
                       asym_seed=1.0, mat=None):
    """Authentic Mount Ida clear hexagonal quartz spire:
    - Alternating wide/narrow natural m-prism faces
    - Horizontal growth-striation bevel bands along the prism shaft
    - Authentic asymmetric rhombohedral r/z 6-face termination (NOT a symmetric cone!)
    """
    mat = mat or MAT_QUARTZ_CRYSTAL()
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')

    # Natural asymmetric hexagonal cross-section (alternating r-bearing & z-bearing face distances)
    base_angles = [i * math.tau / 6.0 for i in range(6)]
    r_mult = [
        1.06 + 0.04 * math.sin(asym_seed * 1.7 + i * 2.1) if i % 2 == 0
        else 0.93 + 0.03 * math.cos(asym_seed * 2.3 + i * 1.9)
        for i in range(6)
    ]

    # Build z-stations along shaft with subtle stepped horizontal growth-striation bands
    z_levels = [(0.0, 1.07)]  # slightly wider flared crystal base seated into shale matrix
    if striation_bands >= 1:
        for b in range(striation_bands):
            zb = height * (0.28 + b * (0.52 / max(1, striation_bands)))
            step_r = 1.015 - b * 0.022
            z_levels.append((zb - 0.012, step_r))
            z_levels.append((zb + 0.006, step_r * 0.965))  # crisp horizontal growth striation ledge
    # Asymmetric rhombohedral shoulder heights: alternating r-faces start LOWER than z-faces!
    shoulder_z = [
        height * (0.94 if i % 2 == 0 else 1.03)
        for i in range(6)
    ]

    rings = []
    for zl, sc in z_levels:
        ring = []
        for i in range(6):
            a = base_angles[i]
            ri = radius * r_mult[i] * sc
            ring.append(bm.verts.new((ri * math.cos(a), ri * math.sin(a), zl)))
        rings.append(ring)

    # Top shoulder ring (uneven z per vertex -> authentic r/z rhombohedral shoulders!)
    top_ring = []
    for i in range(6):
        a = base_angles[i]
        ri = radius * r_mult[i] * 0.92
        z_sh = 0.5 * (shoulder_z[i] + shoulder_z[(i - 1) % 6])
        top_ring.append(bm.verts.new((ri * math.cos(a), ri * math.sin(a), z_sh)))
    rings.append(top_ring)

    # Connect prism & striation rings
    n_r = len(rings)
    for k in range(n_r - 1):
        ra, rb = rings[k], rings[k + 1]
        v0, v1 = k / n_r, (k + 1) / n_r
        for i in range(6):
            j = (i + 1) % 6
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            f.material_index = 0
            u0, u1 = i / 6.0, (i + 1) / 6.0
            for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                lp[uv_layer].uv = uv

    # Authentic asymmetric chisel-edge rhombohedral r/z termination strictly aligned to topology (60 deg / 240 deg)!
    # Keeping tip_a along 60 deg (mid of faces 0,1) and tip_b along 240 deg (mid of faces 3,4) guarantees
    # strictly convex planar r/z facets with ZERO pinched/twisted crystal tips on every spire!
    chisel_len = radius * (0.14 + 0.05 * abs(math.sin(asym_seed * 1.9)))
    apex_z = height + tip_h
    chisel_ang = math.pi / 3.0  # 60 deg: aligns cleanly with top_ring[1] vs top_ring[4]
    dx = chisel_len * math.cos(chisel_ang)
    dy = chisel_len * math.sin(chisel_ang)
    v_tip_a = bm.verts.new((dx, dy, apex_z))
    v_tip_b = bm.verts.new((-dx, -dy, apex_z - tip_h * 0.04))

    # Connect 6 shoulder edges cleanly to the 2-vertex chisel termination ridge (strictly convex, zero twist!)
    for i in range(6):
        j = (i + 1) % 6
        if i in (0, 1):
            f = bm.faces.new((top_ring[i], top_ring[j], v_tip_a))
        elif i == 2:
            # 120 deg -> 180 deg: 120 is adjacent to tip_a (60), 180 is adjacent to tip_b (240)
            f = bm.faces.new((top_ring[i], top_ring[j], v_tip_b, v_tip_a))
        elif i in (3, 4):
            f = bm.faces.new((top_ring[i], top_ring[j], v_tip_b))
        else:  # i == 5: 300 deg -> 0 deg: 300 is adjacent to tip_b (240), 0 is adjacent to tip_a (60)
            f = bm.faces.new((top_ring[i], top_ring[j], v_tip_a, v_tip_b))
        f.material_index = 0
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, 1.0 if lp.vert in (v_tip_a, v_tip_b) else 0.78)

    # Bottom flat cap
    f_bot = bm.faces.new(rings[0][::-1])
    f_bot.material_index = 0
    for lp in f_bot.loops:
        lp[uv_layer].uv = (0.5, 0.0)

    # Rotate & place spire, then clamp any lowest vertex cleanly >= 0.002 so nothing pokes below table
    rot_m = Euler(rot_xyz, 'XYZ').to_matrix()
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot_m)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(pos))
    for v in bm.verts:
        if v.co.z < 0.002:
            v.co.z = 0.002

    return mesh_from_bm(bm, name, [mat], smooth=False, auto_uv=False)


def _make_quartz_phantom_core(name, radius, height, pos, rot_xyz, asym_seed=1.0, mat=None):
    """Translucent milky-white Mount Ida quartz root phantom seated inside lower 42% of clear spires."""
    mat = mat or MAT_QUARTZ_MILKY_BASE()
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    base_angles = [i * math.tau / 6.0 for i in range(6)]
    r_mult = [
        1.04 + 0.03 * math.sin(asym_seed * 1.7 + i * 2.1) if i % 2 == 0
        else 0.94 + 0.03 * math.cos(asym_seed * 2.3 + i * 1.9)
        for i in range(6)
    ]
    z_rings = [
        (0.01, radius * 0.72),
        (height * 0.24, radius * 0.64),
        (height * 0.42, radius * 0.44),
    ]
    rings = []
    for zl, rr in z_rings:
        rings.append([
            bm.verts.new((rr * r_mult[i] * math.cos(base_angles[i]), rr * r_mult[i] * math.sin(base_angles[i]), zl))
            for i in range(6)
        ])
    v_tip = bm.verts.new((0.0, 0.0, height * 0.54))
    for k in range(len(rings) - 1):
        ra, rb = rings[k], rings[k + 1]
        for i in range(6):
            j = (i + 1) % 6
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            f.material_index = 0
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 0.5)
    for i in range(6):
        j = (i + 1) % 6
        ft = bm.faces.new((rings[-1][i], rings[-1][j], v_tip))
        ft.material_index = 0
        for lp in ft.loops:
            lp[uv_layer].uv = (0.5, 0.5)
    fb = bm.faces.new(rings[0][::-1])
    fb.material_index = 0
    for lp in fb.loops:
        lp[uv_layer].uv = (0.5, 0.5)

    rot_m = Euler(rot_xyz, 'XYZ').to_matrix()
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot_m)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(pos))
    for v in bm.verts:
        if v.co.z < 0.004:
            v.co.z = 0.004
    return mesh_from_bm(bm, name, [mat], smooth=True, sharp_angle_deg=42, auto_uv=False)


def build_quartz_cluster():
    """High-subdivision stratified mossy Ouachita shale/novaculite rock matrix hosting 14 asymmetric
    hexagonal clear Mount Ida quartz spires + inner milky-white root phantom cores (W6-S4-02,
    strictly 0.00% amethyst, <= 3,800 tris).
    """
    objs = []

    # 1) Sculpted stratified dark Ouachita Bigfork shale/novaculite outcrop (subdivisions=4 -> 1,280 crisp rock tris, flat z=0 base!)
    bm_m = bmesh.new()
    bmesh.ops.create_icosphere(bm_m, subdivisions=4, radius=0.68)
    for v in bm_m.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        ang = math.atan2(y, x)
        # Angular fractured Ouachita shale cleavage ridges & natural stratified shelf lobes
        n1 = (
            0.16 * math.sin(ang * 3.0 + 0.5)
            + 0.09 * math.cos(ang * 5.0 - 0.9)
            + 0.05 * math.sin(ang * 7.0 + 1.4)
        )
        n2 = 0.075 * math.sin(x * 8.4 + y * 6.2) + 0.045 * abs(math.cos(x * 12.6 - y * 10.4))
        nx = x * (1.16 + n1)
        ny = y * (0.96 - n1 * 0.45)
        if z < -0.14:
            nz = 0.0  # crisp flat tabletop cut base
        else:
            # Crisp tilted sedimentary shale strata shelves characteristic of Ouachita slate outcrops
            strata_bias = 0.08 * x - 0.05 * y
            raw_z = (z + 0.14) * 0.46 + 0.03 + n2 + strata_bias
            terrace = math.floor(raw_z * 9.5) / 9.5
            nz = max(0.0, raw_z * 0.36 + terrace * 0.64)
        v.co = Vector((nx, ny, nz))
    assign_box_uvs(bm_m)
    objs.append(mesh_from_bm(bm_m, 'shale_matrix', [MAT_SHALE_MATRIX()], smooth=True, sharp_angle_deg=22, auto_uv=False))

    # 2) 14 asymmetric hexagonal clear-quartz spires (1 cathedral + 5 mid + 8 drusy base) + 6 inner milky root phantoms
    q_mat = MAT_QUARTZ_CRYSTAL()
    m_mat = MAT_QUARTZ_MILKY_BASE()
    spires = [
        # (name, radius, height, tip_h, (x, y, z), (rx, ry, rz), striations, seed, has_phantom)
        # Heroic Cathedral Point (1)
        ('spire_cathedral', 0.178, 0.96, 0.35, (-0.02, 0.03, 0.15), (0.06, -0.09, 0.25), 4, 1.1, True),
        # 5 Mid Spires radiating in natural Mount Ida cluster arcs
        ('spire_mid_1', 0.135, 0.70, 0.26, (-0.24, -0.09, 0.14), (0.24, -0.34, 0.85), 3, 2.3, True),
        ('spire_mid_2', 0.140, 0.78, 0.28, (0.23, 0.10, 0.15), (-0.22, 0.30, 1.45), 3, 3.7, True),
        ('spire_mid_3', 0.120, 0.60, 0.22, (0.09, -0.24, 0.13), (0.36, 0.16, 0.55), 3, 4.9, True),
        ('spire_mid_4', 0.124, 0.66, 0.24, (-0.15, 0.23, 0.14), (-0.34, -0.20, 1.95), 3, 5.6, True),
        ('spire_mid_5', 0.108, 0.54, 0.20, (0.14, 0.24, 0.13), (-0.40, 0.24, 2.65), 2, 6.0, True),
        # 8 Drusy Base Crystals crowding lower mossy shale ledges
        ('spire_drusy_1', 0.092, 0.43, 0.16, (0.34, -0.17, 0.10), (0.38, 0.46, 0.35), 2, 6.2, False),
        ('spire_drusy_2', 0.086, 0.39, 0.15, (-0.36, 0.14, 0.10), (-0.28, -0.52, 1.15), 2, 7.4, False),
        ('spire_drusy_3', 0.084, 0.37, 0.14, (-0.17, -0.31, 0.11), (0.52, -0.22, 2.15), 2, 8.1, False),
        ('spire_drusy_4', 0.088, 0.41, 0.15, (0.25, 0.27, 0.11), (-0.48, 0.36, 0.72), 2, 9.3, False),
        ('spire_drusy_5', 0.078, 0.35, 0.14, (0.40, 0.06, 0.09), (-0.14, 0.62, 1.68), 1, 10.5, False),
        ('spire_drusy_6', 0.082, 0.37, 0.15, (-0.34, -0.22, 0.11), (0.34, -0.44, 2.55), 1, 11.7, False),
        ('spire_drusy_7', 0.072, 0.31, 0.13, (0.04, 0.34, 0.10), (-0.58, 0.05, 0.40), 1, 12.9, False),
        ('spire_drusy_8', 0.074, 0.33, 0.13, (-0.42, -0.02, 0.09), (0.12, -0.64, 1.80), 1, 14.1, False),
    ]
    for s_name, rad, h, tip, pos, rot, str_b, sd, has_ph in spires:
        objs.append(_make_quartz_spire(s_name, rad, h, tip, pos, rot, striation_bands=str_b, asym_seed=sd, mat=q_mat))
        if has_ph:
            objs.append(_make_quartz_phantom_core(f'{s_name}_phantom', rad, h, pos, rot, asym_seed=sd, mat=m_mat))

    return objs


# ================================================================== PIECE 8
def build_brass_loupe():
    """Smooth 36-point teardrop folding brass swing casing, turned hinge knuckle & slotted pivot pin,
    36-flute precision micro-knurled optical lens barrel, smooth 32-seg biconvex optical glass lens,
    and smooth turned brass lanyard bale + split ring (W6-S4-02, <= 3,200 tris, z >= 0).
    """
    objs = []
    b_mat = MAT_LOUPE_BRASS()
    d_mat = MAT_BRASS_DARK()
    g_mat = MAT_LOUPE_GLASS()

    # Smooth 36-point teardrop outline: round tail (-X, r=0.34) tapering silkily to hinge nose (+X=+0.47)
    def teardrop_pts(scale=1.0):
        pts = []
        # Broad rear semicircle (-X side, angles 78..282 deg in 24 smooth steps)
        for k in range(24):
            a = math.radians(78.0 + k * (204.0 / 23.0))
            pts.append((scale * (-0.06 + 0.34 * math.cos(a)), scale * (0.34 * math.sin(a))))
        # Narrow front hinge nose (+X side, angles -62..+62 deg in 12 smooth steps)
        for k in range(12):
            a = math.radians(-62.0 + k * (124.0 / 11.0))
            pts.append((scale * (0.36 + 0.115 * math.cos(a)), scale * (0.115 * math.sin(a))))
        return pts

    def make_chamfered_plate(name, pts_2d, z_lo, z_hi, ch=0.010):
        bm = bmesh.new()
        s_in = 0.965
        r0 = [bm.verts.new((x * s_in, y * s_in, z_lo)) for x, y in pts_2d]
        r1 = [bm.verts.new((x, y, z_lo + ch)) for x, y in pts_2d]
        r2 = [bm.verts.new((x, y, z_hi - ch)) for x, y in pts_2d]
        r3 = [bm.verts.new((x * s_in, y * s_in, z_hi)) for x, y in pts_2d]
        n = len(pts_2d)
        for ra, rb in ((r0, r1), (r1, r2), (r2, r3)):
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((ra[i], ra[j], rb[j], rb[i])).material_index = 0
        bm.faces.new(r0[::-1]).material_index = 0
        bm.faces.new(r3).material_index = 0
        assign_box_uvs(bm)
        return mesh_from_bm(bm, name, [b_mat], smooth=True, sharp_angle_deg=38, auto_uv=False)

    td_pts = teardrop_pts(1.0)
    objs.append(make_chamfered_plate('loupe_case_bottom', td_pts, 0.000, 0.042, ch=0.009))
    objs.append(make_chamfered_plate('loupe_case_top', td_pts, 0.228, 0.270, ch=0.009))

    # Smooth 22-segment curved rear shroud spine wrapping the broad back arc of the casing
    bm_sh = bmesh.new()
    sh_angles = [math.radians(95.0 + k * (165.0 / 21.0)) for k in range(22)]
    r_out_sh, r_in_sh = 0.342, 0.285
    cx_sh = -0.06
    out_b = [bm_sh.verts.new((cx_sh + r_out_sh * math.cos(a), r_out_sh * math.sin(a), 0.036)) for a in sh_angles]
    out_t = [bm_sh.verts.new((cx_sh + r_out_sh * math.cos(a), r_out_sh * math.sin(a), 0.234)) for a in sh_angles]
    in_b = [bm_sh.verts.new((cx_sh + r_in_sh * math.cos(a), r_in_sh * math.sin(a), 0.036)) for a in sh_angles]
    in_t = [bm_sh.verts.new((cx_sh + r_in_sh * math.cos(a), r_in_sh * math.sin(a), 0.234)) for a in sh_angles]
    m = len(sh_angles)
    for k in range(m - 1):
        bm_sh.faces.new((out_b[k], out_b[k + 1], out_t[k + 1], out_t[k])).material_index = 0
        bm_sh.faces.new((in_b[k + 1], in_b[k], in_t[k], in_t[k + 1])).material_index = 0
        bm_sh.faces.new((out_t[k], out_t[k + 1], in_t[k + 1], in_t[k])).material_index = 0
        bm_sh.faces.new((in_b[k], in_b[k + 1], out_b[k + 1], out_b[k])).material_index = 0
    bm_sh.faces.new((in_b[0], out_b[0], out_t[0], in_t[0])).material_index = 0
    bm_sh.faces.new((out_b[-1], in_b[-1], in_t[-1], out_t[-1])).material_index = 0
    assign_box_uvs(bm_sh)
    objs.append(mesh_from_bm(bm_sh, 'loupe_case_shroud', [b_mat], smooth=True, sharp_angle_deg=42))

    # 2) Recessed smooth 24-seg hinge knuckle + turned slotted pivot pin at nose (x = 0.36, y = 0.0)
    hx, hy = 0.36, 0.0
    knuckle_prof = [(0.088, 0.036), (0.096, 0.052), (0.096, 0.218), (0.088, 0.234)]
    bm_kn = make_lathe_bm(knuckle_prof, segs=24, cx=hx, cy=hy, z0=0.0, cap_bottom=True, cap_top=True)
    objs.append(mesh_from_bm(bm_kn, 'loupe_hinge_knuckle', [b_mat], smooth=True, sharp_angle_deg=45, auto_uv=False))
    objs.append(make_slotted_screw(
        'loupe_pivot_pin', hx, hy, 0.268, radius=0.068, height=0.026,
        slot_angle=0.62, axis='Z', mat_head=b_mat, mat_slot=d_mat,
    ))

    # 3) Swing-out 36-flute precision micro-knurled optical lens barrel swung out toward front-right (+X, -Y)
    swing_ang = math.radians(-52.0)
    arm_dist = 0.44
    lx = hx + arm_dist * math.cos(swing_ang)
    ly = hy + arm_dist * math.sin(swing_ang)

    bm_arm = make_beveled_box_bm(0.165, 0.108, 0.122, bevel_r=0.011, segs=1, cx=0.085, cy=0.0, z0=0.074)
    bmesh.ops.rotate(bm_arm, verts=bm_arm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(swing_ang, 3, 'Z'))
    bmesh.ops.translate(bm_arm, verts=bm_arm.verts, vec=Vector((hx, hy, 0.0)))
    assign_box_uvs(bm_arm)
    objs.append(mesh_from_bm(bm_arm, 'loupe_swing_arm', [b_mat], smooth=True, sharp_angle_deg=42))

    # 36-flute fine precision micro-knurled optical barrel (refined machined flutes, smooth retaining bezels!)
    n_flutes = 36
    n_ring = n_flutes * 2  # 72 alternating fine crests & valleys around circumference
    bm_bar = bmesh.new()
    bar_z = [
        (0.052, 0.286, 0.286, 0.236),  # lower smooth chamfer seat
        (0.072, 0.312, 0.304, 0.232),  # fine precision knurl band bottom
        (0.198, 0.312, 0.304, 0.232),  # fine precision knurl band top
        (0.218, 0.282, 0.282, 0.240),  # upper smooth optical bezel lip
    ]
    outer_rings = []
    inner_rings = []
    for zv, r_hi, r_lo, r_in in bar_z:
        o_r = []
        i_r = []
        for k in range(n_ring):
            a = k * math.tau / n_ring
            ro = r_hi if k % 2 == 0 else r_lo
            o_r.append(bm_bar.verts.new((lx + ro * math.cos(a), ly + ro * math.sin(a), zv)))
            i_r.append(bm_bar.verts.new((lx + r_in * math.cos(a), ly + r_in * math.sin(a), zv)))
        outer_rings.append(o_r)
        inner_rings.append(i_r)

    for ra, rb in zip(outer_rings, outer_rings[1:]):
        for k in range(n_ring):
            k2 = (k + 1) % n_ring
            bm_bar.faces.new((ra[k], ra[k2], rb[k2], rb[k])).material_index = 0
    for ra, rb in zip(inner_rings, inner_rings[1:]):
        for k in range(n_ring):
            k2 = (k + 1) % n_ring
            bm_bar.faces.new((ra[k2], ra[k], rb[k], rb[k2])).material_index = 1
    for k in range(n_ring):
        k2 = (k + 1) % n_ring
        bm_bar.faces.new((outer_rings[-1][k], outer_rings[-1][k2], inner_rings[-1][k2], inner_rings[-1][k])).material_index = 0
        bm_bar.faces.new((inner_rings[0][k], inner_rings[0][k2], outer_rings[0][k2], outer_rings[0][k])).material_index = 0
    assign_cyl_uvs(bm_bar, center=(lx, ly))
    objs.append(mesh_from_bm(bm_bar, 'loupe_knurled_barrel', [b_mat, d_mat], smooth=True, sharp_angle_deg=32, auto_uv=False))

    # 4) Smooth 28-segment optical biconvex glass lens seated cleanly inside the barrel
    lens_r = 0.240
    z_mid = 0.135
    bulge = 0.036
    lens_prof = [
        (0.0, z_mid - bulge),
        (lens_r * 0.42, z_mid - bulge * 0.82),
        (lens_r * 0.78, z_mid - bulge * 0.42),
        (lens_r, z_mid - 0.006),
        (lens_r, z_mid + 0.006),
        (lens_r * 0.78, z_mid + bulge * 0.42),
        (lens_r * 0.42, z_mid + bulge * 0.82),
        (0.0, z_mid + bulge),
    ]
    bm_gl = make_lathe_bm(lens_prof, segs=28, cx=lx, cy=ly, z0=0.0, cap_bottom=False, cap_top=False)
    objs.append(mesh_from_bm(bm_gl, 'loupe_glass_lens', [g_mat], smooth=True, auto_uv=False))

    # 5) Smooth turned brass lanyard bale + toroidal split ring at rear tail of casing (x = -0.42)
    bale_prof = [(0.048, 0.0), (0.056, 0.030), (0.046, 0.068), (0.028, 0.092)]
    bm_bale = make_lathe_bm(bale_prof, segs=16, cx=0.0, cy=0.0, z0=0.0, cap_bottom=True, cap_top=True)
    bmesh.ops.rotate(bm_bale, verts=bm_bale.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi * 0.5, 3, 'Y'))
    bmesh.ops.translate(bm_bale, verts=bm_bale.verts, vec=Vector((-0.38, 0.0, 0.135)))
    objs.append(mesh_from_bm(bm_bale, 'loupe_lanyard_bale', [b_mat], smooth=True, sharp_angle_deg=45, auto_uv=False))

    bm_ring = bmesh.new()
    maj_r, min_r = 0.125, 0.020
    n_maj, n_min = 20, 8
    t_rings = []
    for i in range(n_maj):
        u = i * math.tau / n_maj
        cu, su = math.cos(u), math.sin(u)
        r_pts = []
        for j in range(n_min):
            v = j * math.tau / n_min
            cv, sv = math.cos(v), math.sin(v)
            rr = maj_r + min_r * cv
            r_pts.append(bm_ring.verts.new((rr * cu, rr * su, min_r * sv)))
        t_rings.append(r_pts)
    for i in range(n_maj):
        i2 = (i + 1) % n_maj
        for j in range(n_min):
            j2 = (j + 1) % n_min
            bm_ring.faces.new((t_rings[i][j], t_rings[i2][j], t_rings[i2][j2], t_rings[i][j2])).material_index = 0
    bmesh.ops.rotate(bm_ring, verts=bm_ring.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-28.0), 3, 'Y'))
    bmesh.ops.translate(bm_ring, verts=bm_ring.verts, vec=Vector((-0.54, 0.0, 0.082)))
    for v in bm_ring.verts:
        if v.co.z < 0.002:
            v.co.z = 0.002
    assign_box_uvs(bm_ring)
    objs.append(mesh_from_bm(bm_ring, 'loupe_split_ring', [b_mat], smooth=True, auto_uv=False))

    return objs


# ================================================================== PIECE 9
def build_field_journal():
    """Weathered saddle-leather field journal & hexagonal cedar drafting pencil (<= 2,100 tris, z >= 0):
    - Overhanging beveled saddle-leather covers with planar UV-mapped top cover (leather_top)
    - Curved 3-ribbed bookbinder's spine along -X
    - Stepped multi-leaf fanned cream page block
    - 2 beveled brass outer corner protectors (NE & SE)
    - Wrap-around leather-and-brass clasp + rivet
    - Draped thermal-teal swallowtail ribbon bookmark
    - Hexagonal cedar drafting pencil w/ 3-ring crimped brass ferrule, terracotta eraser & sharpened wood+graphite tip
    """
    objs = []
    l_cov = MAT_LEATHER_COVER()
    l_top = MAT_LEATHER_TOP()
    p_mat = MAT_JOURNAL_PAGES()
    b_mat = MAT_BRASS_ANTIQUE()
    d_mat = MAT_BRASS_DARK()
    r_mat = MAT_RIBBON_TEAL()

    cw, cd, ch = 1.34, 1.84, 0.032
    hw, hd = cw * 0.5, cd * 0.5  # 0.67, 0.92
    z_top_base = 0.168
    z_top_hi = z_top_base + ch   # 0.200

    # 1) Back smooth-beveled leather cover (z = 0.000..0.032)
    bm_bc = make_beveled_box_bm(cw, cd, ch, bevel_r=0.010, segs=2, cx=0.0, cy=0.0, z0=0.0)
    assign_box_uvs(bm_bc)
    objs.append(mesh_from_bm(bm_bc, 'journal_back_cover', [l_cov], smooth=True, sharp_angle_deg=42))

    # 2) Front smooth-beveled leather cover with dedicated planar-UV `leather_top` material on top face!
    bm_fc = make_beveled_box_bm(cw, cd, ch, bevel_r=0.010, segs=2, cx=0.0, cy=0.0, z0=z_top_base)
    uv_fc = bm_fc.loops.layers.uv.new('UVMap')
    bm_fc.normal_update()
    assign_box_uvs(bm_fc)
    for f in bm_fc.faces:
        if f.normal.z > 0.95 and f.calc_center_median().z > z_top_hi - 0.004:
            f.material_index = 1  # leather_top!
            for lp in f.loops:
                co = lp.vert.co
                # Exact upright [0..1] planar UVs matching Three.js CanvasTexture (v=1 at North +Y)
                u = max(0.0, min(1.0, (co.x + hw) / cw))
                v = max(0.0, min(1.0, (co.y + hd) / cd))
                lp[uv_fc].uv = (u, v)
        else:
            f.material_index = 0
    objs.append(mesh_from_bm(bm_fc, 'journal_front_cover', [l_cov, l_top], smooth=True, sharp_angle_deg=42, auto_uv=False))

    # 3) Curved 3-ribbed bookbinder's spine along West edge (x = -hw)
    bm_sp = bmesh.new()
    sp_r_z = z_top_hi * 0.5
    sp_r_x = 0.068
    n_arc = 14
    # Y-stations including 3 raised bookbinder's hub bands at y = -0.50, 0.0, +0.50!
    y_stations = [(-hd, 1.0)]
    for ry in (-0.50, 0.0, 0.50):
        y_stations.extend([
            (ry - 0.062, 1.0),
            (ry - 0.044, 1.24),  # raised leather spine rib crest!
            (ry + 0.044, 1.24),
            (ry + 0.062, 1.0),
        ])
    y_stations.append((hd, 1.0))

    sp_rings = []
    for yv, rib_sc in y_stations:
        ring = []
        # Curved outer D-arc from bottom (-pi/2) through West (pi) to top (+pi/2)
        for k in range(n_arc + 1):
            a = math.pi * 0.5 + k * (math.pi / n_arc)  # +pi/2 (top) -> pi (west) -> 3pi/2 (bottom)
            px = -hw + 0.015 + sp_r_x * rib_sc * math.cos(a)
            pz = sp_r_z + sp_r_z * math.sin(a)
            if pz < 0.0:
                pz = 0.0
            ring.append(bm_sp.verts.new((px, yv, pz)))
        sp_rings.append(ring)

    n_sr = len(sp_rings[0])
    for ra, rb in zip(sp_rings, sp_rings[1:]):
        for k in range(n_sr):
            k2 = (k + 1) % n_sr
            bm_sp.faces.new((ra[k], ra[k2], rb[k2], rb[k])).material_index = 0
    bm_sp.faces.new(sp_rings[0][::-1]).material_index = 0
    bm_sp.faces.new(sp_rings[-1]).material_index = 0
    assign_box_uvs(bm_sp)
    objs.append(mesh_from_bm(bm_sp, 'journal_spine', [l_cov], smooth=True, sharp_angle_deg=52))

    # 4) Stepped multi-leaf fanned cream page block (5 subtle recessed signature layers!)
    n_sigs = 5
    z_pg_lo, z_pg_hi = ch - 0.002, z_top_base + 0.002
    dz_sig = (z_pg_hi - z_pg_lo) / n_sigs
    for si in range(n_sigs):
        z0_s = z_pg_lo + si * dz_sig
        in_x = 0.046 + (0.011 if si % 2 == 1 else 0.0)
        in_y = 0.044 + (0.009 if si % 2 == 1 else 0.0)
        pw = cw - in_x * 1.4
        pd = cd - in_y * 2.0
        px = 0.018 - in_x * 0.22
        b_s = make_beveled_box_bm(pw, pd, dz_sig, bevel_r=0.003, segs=1, cx=px, cy=0.0, z0=z0_s)
        assign_box_uvs(b_s)
        objs.append(mesh_from_bm(b_s, f'journal_pages_{si}', [p_mat]))

    # 5) 2 beveled brass outer corner protectors (NE and SE front cover corners!)
    for ci, sy in enumerate((1, -1)):
        bm_cp = bmesh.new()
        leg = 0.22
        ov = 0.010
        x_out = hw + ov
        y_out = sy * (hd + ov)
        # Triangular corner guard prism wrapping top & side edges of front cover
        pts_c = [
            (x_out, y_out),
            (x_out - leg, y_out),
            (x_out - leg + 0.03, y_out - sy * 0.04),
            (x_out - 0.04, y_out - sy * (leg - 0.03)),
            (x_out, y_out - sy * leg),
        ]
        if sy < 0:
            pts_c = pts_c[::-1]
        r_b = [bm_cp.verts.new((x, y, z_top_base - 0.006)) for x, y in pts_c]
        r_t = [bm_cp.verts.new((x, y, z_top_hi + 0.011)) for x, y in pts_c]
        n = len(pts_c)
        for i in range(n):
            j = (i + 1) % n
            bm_cp.faces.new((r_b[i], r_b[j], r_t[j], r_t[i])).material_index = 0
        bm_cp.faces.new(r_b[::-1]).material_index = 0
        bm_cp.faces.new(r_t).material_index = 0
        bmesh.ops.bevel(bm_cp, geom=list(bm_cp.edges), offset=0.005, segments=1, affect='EDGES')
        assign_box_uvs(bm_cp)
        objs.append(mesh_from_bm(bm_cp, f'journal_corner_brass_{ci}', [b_mat]))

    # 6) Wrap-around leather-and-brass clasp on East fore-edge (x = +hw, y = -0.04)
    cy_cl = -0.04
    bm_cl_l = make_beveled_box_bm(0.24, 0.22, 0.022, bevel_r=0.006, segs=1,
                                  cx=hw - 0.09, cy=cy_cl, z0=z_top_hi - 0.002)
    assign_box_uvs(bm_cl_l)
    objs.append(mesh_from_bm(bm_cl_l, 'journal_clasp_strap', [l_cov]))

    bm_cl_edge = make_beveled_box_bm(0.034, 0.22, z_top_hi + 0.016, bevel_r=0.008, segs=1,
                                     cx=hw + 0.014, cy=cy_cl, z0=0.002)
    assign_box_uvs(bm_cl_edge)
    objs.append(mesh_from_bm(bm_cl_edge, 'journal_clasp_edge', [l_cov]))

    bm_cl_b = make_beveled_box_bm(0.11, 0.17, 0.026, bevel_r=0.006, segs=1,
                                  cx=hw - 0.16, cy=cy_cl, z0=z_top_hi + 0.008)
    assign_box_uvs(bm_cl_b)
    objs.append(mesh_from_bm(bm_cl_b, 'journal_clasp_buckle', [b_mat]))

    objs.append(make_slotted_screw(
        'journal_clasp_stud', hw - 0.16, cy_cl, z_top_hi + 0.032,
        radius=0.028, height=0.012, slot_angle=0.0, axis='Z', mat_head=b_mat, mat_slot=d_mat,
    ))

    # 7) Smooth draped thermal-teal swallowtail ribbon bookmark emerging from South (-Y) page seam!
    bm_rb = bmesh.new()
    rib_w = 0.068
    rib_t = 0.008
    # Centerline path (x, y, z) flowing gracefully out of pages down onto the tabletop (strictly z >= 0.002)
    rib_path = [
        (0.14, -hd + 0.08, 0.095),
        (0.15, -hd + 0.02, 0.092),
        (0.16, -hd - 0.04, 0.082),
        (0.18, -hd - 0.10, 0.060),
        (0.20, -hd - 0.16, 0.036),
        (0.23, -hd - 0.22, 0.018),
        (0.26, -hd - 0.29, 0.009),
        (0.28, -hd - 0.36, 0.007),
        (0.30, -hd - 0.43, 0.007),
    ]
    # Build closed watertight solid ribbon strip with V-notch swallowtail tip at end!
    top_l, top_c, top_r = [], [], []
    bot_l, bot_c, bot_r = [], [], []
    for k, (rx, ry, rz) in enumerate(rib_path):
        half_w = rib_w * 0.5
        notch = 0.045 if k == len(rib_path) - 1 else 0.0
        top_l.append(bm_rb.verts.new((rx - half_w, ry, rz + rib_t * 0.5)))
        top_c.append(bm_rb.verts.new((rx, ry + notch, rz + rib_t * 0.5)))
        top_r.append(bm_rb.verts.new((rx + half_w, ry, rz + rib_t * 0.5)))
        bot_l.append(bm_rb.verts.new((rx - half_w, ry, max(0.002, rz - rib_t * 0.5))))
        bot_c.append(bm_rb.verts.new((rx, ry + notch, max(0.002, rz - rib_t * 0.5))))
        bot_r.append(bm_rb.verts.new((rx + half_w, ry, max(0.002, rz - rib_t * 0.5))))

    for k in range(len(rib_path) - 1):
        # Top 2 quads
        bm_rb.faces.new((top_l[k], top_c[k], top_c[k + 1], top_l[k + 1])).material_index = 0
        bm_rb.faces.new((top_c[k], top_r[k], top_r[k + 1], top_c[k + 1])).material_index = 0
        # Bottom 2 quads
        bm_rb.faces.new((bot_c[k], bot_l[k], bot_l[k + 1], bot_c[k + 1])).material_index = 0
        bm_rb.faces.new((bot_r[k], bot_c[k], bot_c[k + 1], bot_r[k + 1])).material_index = 0
        # Left & right thin thickness edges
        bm_rb.faces.new((bot_l[k], top_l[k], top_l[k + 1], bot_l[k + 1])).material_index = 0
        bm_rb.faces.new((top_r[k], bot_r[k], bot_r[k + 1], top_r[k + 1])).material_index = 0
    # Start & swallowtail end caps (watertight!)
    bm_rb.faces.new((bot_l[0], bot_c[0], top_c[0], top_l[0])).material_index = 0
    bm_rb.faces.new((bot_c[0], bot_r[0], top_r[0], top_c[0])).material_index = 0
    bm_rb.faces.new((top_l[-1], top_c[-1], bot_c[-1], bot_l[-1])).material_index = 0
    bm_rb.faces.new((top_c[-1], top_r[-1], bot_r[-1], bot_c[-1])).material_index = 0
    assign_box_uvs(bm_rb)
    objs.append(mesh_from_bm(bm_rb, 'journal_ribbon', [r_mat], smooth=True, sharp_angle_deg=48, auto_uv=False))

    # 8) Hexagonal cedar drafting pencil resting diagonally across the front cover!
    # Built along local +Z from graphite tip (z=0) to domed terracotta eraser (z=1.52), then laid flat on cover!
    # Mat slots: 0=pencil_cedar, 1=pencil_wood, 2=pencil_graphite, 3=brass_antique, 4=pencil_eraser
    p_rot = Matrix.Rotation(math.radians(24.0), 4, 'Z') @ Matrix.Rotation(math.pi * 0.5, 4, 'Y')
    p_pos = Vector((-0.58, -0.34, z_top_hi + 0.036))

    def place_pencil_part(bm, name, mats, smooth=False):
        bmesh.ops.transform(bm, matrix=Matrix.Translation(p_pos) @ p_rot, verts=bm.verts)
        return mesh_from_bm(bm, name, mats, smooth=smooth, auto_uv=False)

    # Graphite tip + sharpened cedar wood cone + hexagonal barrel (6-sided!)
    r_p = 0.038
    bm_ps = make_lathe_bm([
        (0.000, 0.000),   # graphite point
        (0.014, 0.055),   # graphite/wood collar
        (r_p,   0.185),   # wood cone base -> hexagonal barrel
        (r_p,   1.280),   # hexagonal cedar shaft
    ], segs=6, cap_bottom=False, cap_top=True, mat_indices=[2, 1, 0])
    objs.append(place_pencil_part(bm_ps, 'pencil_shaft',
                                  [MAT_PENCIL_CEDAR(), MAT_PENCIL_WOOD(), MAT_PENCIL_GRAPHITE()], smooth=False))

    # 3-ring crimped machined brass ferrule (12-sided turned collar)
    bm_pf = make_lathe_bm([
        (r_p * 1.02, 1.275),
        (r_p * 1.08, 1.290),
        (r_p * 1.01, 1.305),  # crimp groove 1
        (r_p * 1.09, 1.320),
        (r_p * 1.01, 1.345),  # crimp groove 2
        (r_p * 1.09, 1.365),
        (r_p * 1.01, 1.385),  # crimp groove 3
        (r_p * 1.08, 1.405),
        (r_p * 1.02, 1.420),
    ], segs=18, cap_bottom=True, cap_top=True)
    objs.append(place_pencil_part(bm_pf, 'pencil_ferrule', [b_mat], smooth=True))

    # Domed vintage terracotta eraser
    bm_pe = make_lathe_bm([
        (r_p * 0.98, 1.416),
        (r_p * 0.98, 1.495),
        (r_p * 0.80, 1.518),
        (r_p * 0.42, 1.528),
        (0.000,      1.531),
    ], segs=16, cap_bottom=True, cap_top=False)
    objs.append(place_pencil_part(bm_pe, 'pencil_eraser', [MAT_PENCIL_ERASER()], smooth=True))

    return objs


# ================================================================== PIECE 10
def build_crystal_mote():
    """Double-terminated hexagonal clear-quartz shard for pooled claim bursts (<= 64 tris, z >= 0)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    r = 0.036
    z0, z1, z2, z3 = 0.000, 0.038, 0.092, 0.130

    v_bot = bm.verts.new((0.0, 0.0, z0))
    v_top = bm.verts.new((0.0, 0.0, z3))
    r_lo = [bm.verts.new((r * math.cos(i * math.tau / 6.0), r * math.sin(i * math.tau / 6.0), z1)) for i in range(6)]
    r_hi = [bm.verts.new((r * math.cos(i * math.tau / 6.0), r * math.sin(i * math.tau / 6.0), z2)) for i in range(6)]

    for i in range(6):
        j = (i + 1) % 6
        u0, u1 = i / 6.0, (i + 1) / 6.0
        fb = bm.faces.new((r_lo[j], r_lo[i], v_bot))
        fs = bm.faces.new((r_lo[i], r_lo[j], r_hi[j], r_hi[i]))
        ft = bm.faces.new((r_hi[i], r_hi[j], v_top))
        for f in (fb, fs, ft):
            f.material_index = 0
        for lp, uv in zip(fb.loops, ((u1, 0.3), (u0, 0.3), (0.5, 0.0))):
            lp[uv_layer].uv = uv
        for lp, uv in zip(fs.loops, ((u0, 0.3), (u1, 0.3), (u1, 0.7), (u0, 0.7))):
            lp[uv_layer].uv = uv
        for lp, uv in zip(ft.loops, ((u0, 0.7), (u1, 0.7), (0.5, 1.0))):
            lp[uv_layer].uv = uv

    ob = mesh_from_bm(bm, 'crystal_mote', [MAT_MOTE_QUARTZ()], smooth=False, auto_uv=False)
    return [ob]


PIECES = (
    ('quartz_cube', build_quartz_cube),
    ('vein_collar', build_vein_collar),
    ('sluice_tray', build_sluice_tray),
    ('sluice_hardware', build_sluice_hardware),
    ('riffle_bar', build_riffle_bar),
    ('sluice_lid', build_sluice_lid),
    ('quartz_cluster', build_quartz_cluster),
    ('brass_loupe', build_brass_loupe),
    ('field_journal', build_field_journal),
    ('crystal_mote', build_crystal_mote),
)


# ================================================================== BVH CREVICE AO & EXPORT
def _fibonacci_hemisphere_dirs(count=20):
    """Deterministic golden-angle Fibonacci hemisphere directions around +Z."""
    dirs = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        # Elevation bias away from grazing tangent so flat faces don't self-hit
        z = 0.14 + 0.84 * ((i + 0.5) / count)
        r = math.sqrt(max(0.0, 1.0 - z * z))
        theta = golden * i
        dirs.append(Vector((r * math.cos(theta), r * math.sin(theta), z)))
    return dirs


HEMI_DIRS = _fibonacci_hemisphere_dirs(20)


def _compute_bvh_ao(bvh, co, normal, radius, ground_plane=True):
    """Cast deterministic Fibonacci hemisphere rays to bake smooth physical crevice AO."""
    n = normal.normalized()
    up = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    tx = up.cross(n).normalized()
    ty = n.cross(tx).normalized()
    origin = co + n * max(0.0015, radius * 0.008)

    occ = 0.0
    for d_loc in HEMI_DIRS:
        ray_dir = (tx * d_loc.x + ty * d_loc.y + n * d_loc.z).normalized()
        hit_co, _, _, hit_dist = bvh.ray_cast(origin, ray_dir, radius)
        if hit_co is not None and hit_dist is not None:
            occ += (1.0 - min(1.0, hit_dist / radius)) ** 1.35
        elif ground_plane and ray_dir.z < -0.05 and origin.z > 0.002:
            t_g = -origin.z / ray_dir.z
            if 0.0 < t_g < radius:
                occ += 0.65 * ((1.0 - t_g / radius) ** 1.5)
    return max(0.0, min(1.0, occ / len(HEMI_DIRS)))


def material_params(m):
    if m is None:
        return {'name': 'none', 'c': '#888888', 'm': 0.0, 'r': 0.5}
    canonical_name = str(m.get('_meta_name', m.name.split('.')[0]))
    out = {
        'name': canonical_name,
        'c': str(m.get('_meta_color', '#888888')),
        'm': round(float(m.get('_meta_metal', 0.0)), 2),
        'r': round(float(m.get('_meta_rough', 0.5)), 2),
    }
    coat = float(m.get('_meta_coat', 0.0))
    if coat > 0.0:
        out['k'] = round(coat, 2)
        out['kr'] = round(float(m.get('_meta_coat_rough', 0.08)), 2)
    trans = float(m.get('_meta_trans', 0.0))
    if trans > 0.0:
        out['t'] = round(trans, 2)
        out['ior'] = round(float(m.get('_meta_ior', 1.45)), 3)
    alpha = float(m.get('_meta_alpha', 1.0))
    if alpha < 0.999:
        out['op'] = round(alpha, 2)
    return out


def export_piece(piece_name):
    dg = bpy.context.evaluated_depsgraph_get()
    mesh_objs = [o for o in bpy.data.objects if o.type == 'MESH']
    if not mesh_objs:
        raise RuntimeError(f'{piece_name}: no mesh objects generated')

    # Build combined world-space BVHTree for true inter-part & self crevice AO baking
    bvh_verts = []
    bvh_polys = []
    eval_cache = []
    for o in mesh_objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        mw = o.matrix_world
        v_off = len(bvh_verts)
        for v in me.vertices:
            bvh_verts.append(mw @ v.co)
        for tri in me.loop_triangles:
            bvh_polys.append((
                v_off + me.loops[tri.loops[0]].vertex_index,
                v_off + me.loops[tri.loops[1]].vertex_index,
                v_off + me.loops[tri.loops[2]].vertex_index,
            ))
        eval_cache.append((o, ev, me))

    xs_all = [v.x for v in bvh_verts]
    ys_all = [v.y for v in bvh_verts]
    zs_all = [v.z for v in bvh_verts]
    lo = [min(xs_all), min(ys_all), min(zs_all)]
    hi = [max(xs_all), max(ys_all), max(zs_all)]
    diag = math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
    ao_radius = max(0.06, min(0.55, diag * 0.16))
    use_ground = piece_name not in ('crystal_mote', 'vein_collar', 'riffle_bar')

    bvh = BVHTree.FromPolygons(bvh_verts, bvh_polys)

    # Deduplicate vertices per material group; preserve side_face_idx grouping for quartz_cube quartz_sides!
    groups = {}
    total_tris = 0
    ao_memo = {}

    for o, ev, me in eval_cache:
        mw = o.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        mats = [ms.material for ms in o.material_slots]
        corner_n = [cn.vector.copy() for cn in me.corner_normals]
        uv_layer = me.uv_layers.active.data if me.uv_layers.active else None

        # Sort quartz_sides triangles by side face index (1..5) so fg index ranges are contiguous!
        tris = list(me.loop_triangles)
        side_face_bucket = None
        if piece_name == 'quartz_cube':
            side_face_bucket = []
            for tri in tris:
                m = mats[tri.material_index] if tri.material_index < len(mats) else None
                m_key = str(m.get('_meta_name', m.name.split('.')[0])) if m else 'none'
                if m_key == 'quartz_sides':
                    poly_n = (nm @ me.polygons[tri.polygon_index].normal).normalized()
                    if poly_n.z < -0.5:
                        fidx = 5  # bottom (-Z)
                    elif poly_n.y < -0.5:
                        fidx = 1  # South / front (-Y -> Three +Z)
                    elif poly_n.y > 0.5:
                        fidx = 2  # North / back (+Y -> Three -Z)
                    elif poly_n.x > 0.5:
                        fidx = 3  # East / right (+X)
                    else:
                        fidx = 4  # West / left (-X)
                else:
                    fidx = 0
                side_face_bucket.append((fidx, tri))
            side_face_bucket.sort(key=lambda pair: pair[0])
            tri_iter = side_face_bucket
        else:
            tri_iter = [(0, tri) for tri in tris]

        for fidx, tri in tri_iter:
            total_tris += 1
            m = mats[tri.material_index] if tri.material_index < len(mats) else None
            key = str(m.get('_meta_name', m.name.split('.')[0])) if m else 'none'
            g = groups.setdefault(key, {
                'mat': material_params(m),
                'v': {},
                'pos': [],
                'nor': [],
                'uv': [],
                'col': [],
                'idx': [],
                'face_counts': {},
            })
            if fidx > 0:
                g['face_counts'][fidx] = g['face_counts'].get(fidx, 0) + 3

            for li in tri.loops:
                vi = me.loops[li].vertex_index
                co = mw @ me.vertices[vi].co
                n = (nm @ corner_n[li]).normalized()
                if not (math.isfinite(co.x) and math.isfinite(co.y) and math.isfinite(co.z)):
                    raise RuntimeError(f'{piece_name}: NaN/Inf position detected')
                if not (math.isfinite(n.x) and math.isfinite(n.y) and math.isfinite(n.z)) or n.length < 0.5:
                    n = Vector((0.0, 0.0, 1.0))

                if uv_layer is not None:
                    uv = uv_layer[li].uv
                    ux = max(0.0, min(1.0, float(uv.x)))
                    uy = max(0.0, min(1.0, float(uv.y)))
                else:
                    ux = max(0.0, min(1.0, (co.x - lo[0]) / ((hi[0] - lo[0]) or 1.0)))
                    uy = max(0.0, min(1.0, (co.y - lo[1]) / ((hi[1] - lo[1]) or 1.0)))

                # Cached deterministic BVH crevice AO per (pos, normal, mat)
                ao_k = (round(co.x, 3), round(co.y, 3), round(co.z, 3), round(n.x, 1), round(n.y, 1), round(n.z, 1), key)
                if ao_k not in ao_memo:
                    if key == 'quartz_top':
                        # Preserve bright, glare-free top crown glyph contrast (CD-WF2-03, Ruling 21)
                        ao_val = 0.98
                    else:
                        occ = _compute_bvh_ao(bvh, co, n, ao_radius, ground_plane=use_ground)
                        strength = 0.42 if key in CLEAR_NEUTRAL_MATS else 0.72
                        min_ao = 0.68 if key in CLEAR_NEUTRAL_MATS else 0.44
                        ao_val = max(min_ao, min(1.0, 1.0 - occ * strength))
                        if key in DARK_CREVICE_MATS:
                            ao_val *= DARK_CREVICE_MATS[key]
                    if key in CLEAR_NEUTRAL_MATS:
                        # Neutral-cool clear quartz AO (never brown or muddy!)
                        cr = int(round(max(0.0, min(1.0, ao_val * 0.99)) * 255))
                        cg = int(round(max(0.0, min(1.0, ao_val)) * 255))
                        cb = int(round(max(0.0, min(1.0, min(1.0, ao_val * 1.01))) * 255))
                    else:
                        # Subtle warm antique crevice tinting on cedar, brass, shale & leather
                        cr = int(round(max(0.0, min(1.0, ao_val)) * 255))
                        cg = int(round(max(0.0, min(1.0, ao_val * (0.94 + 0.06 * ao_val))) * 255))
                        cb = int(round(max(0.0, min(1.0, ao_val * (0.87 + 0.13 * ao_val))) * 255))
                    ao_memo[ao_k] = (cr, cg, cb)
                cr, cg, cb = ao_memo[ao_k]

                # Include fidx on quartz_sides so UV remapping per sibling face never shares a vertex
                vk = (
                    round(co.x, 4), round(co.y, 4), round(co.z, 4),
                    round(n.x, 2), round(n.y, 2), round(n.z, 2),
                    round(ux, 4), round(uy, 4),
                    cr >> 2, cg >> 2, cb >> 2,
                    fidx,
                )
                if vk not in g['v']:
                    g['v'][vk] = len(g['pos']) // 3
                    g['pos'] += [co.x, co.y, co.z]
                    g['nor'] += [n.x, n.y, n.z]
                    g['uv'] += [ux, uy]
                    g['col'] += [cr, cg, cb]
                g['idx'].append(g['v'][vk])

        ev.to_mesh_clear()

    # Validate budgets & geometry contracts
    budget = PIECE_BUDGETS[piece_name]
    if total_tris > budget:
        raise RuntimeError(f'{piece_name}: triangle count {total_tris} exceeds budget {budget}')
    if lo[2] < -0.001:
        raise RuntimeError(f'{piece_name}: z min {lo[2]:.4f} < -0.001 (must seat flat z >= 0)')

    # Quartz cube strict top-crown UV non-bleed assertion
    if piece_name == 'quartz_cube':
        qt = groups.get('quartz_top')
        if not qt or not qt['pos']:
            raise RuntimeError('quartz_cube missing quartz_top group')
        for k in range(2, len(qt['pos']), 3):
            if qt['pos'][k] < CUBE_H - 0.002:
                raise RuntimeError(f'quartz_top vertex bled below crown z={qt["pos"][k]:.4f}')

    out = {
        'lo': [round(v, 4) for v in lo],
        'hi': [round(v, 4) for v in hi],
        'tris': total_tris,
        'g': [],
    }
    for g in groups.values():
        vert_count = len(g['pos']) // 3
        if vert_count > 65535:
            raise RuntimeError(f'{piece_name}/{g["mat"]["name"]}: vertex count {vert_count} exceeds Uint16')
        q_pos = []
        for i in range(0, len(g['pos']), 3):
            for a in range(3):
                span = (hi[a] - lo[a]) or 1.0
                q_pos.append(max(-32768, min(32767, int(round((g['pos'][i + a] - lo[a]) / span * 65535.0)) - 32768)))
        pb = struct.pack('<%dh' % len(q_pos), *q_pos)
        nb = struct.pack('<%db' % len(g['nor']), *[max(-127, min(127, int(round(v * 127.0)))) for v in g['nor']])
        ub = struct.pack('<%dH' % len(g['uv']), *[max(0, min(65535, int(round(v * 65535.0)))) for v in g['uv']])
        cb = struct.pack('<%dB' % len(g['col']), *g['col'])
        ib = struct.pack('<%dH' % len(g['idx']), *g['idx'])
        rec = {
            'mat': g['mat'],
            'p': base64.b64encode(pb).decode('ascii'),
            'n': base64.b64encode(nb).decode('ascii'),
            'u': base64.b64encode(ub).decode('ascii'),
            'c': base64.b64encode(cb).decode('ascii'),
            'i': base64.b64encode(ib).decode('ascii'),
        }
        if g['face_counts']:
            fg = []
            cursor = 0
            for fidx in sorted(g['face_counts'].keys()):
                cnt = g['face_counts'][fidx]
                fg.append({'f': fidx, 's': cursor, 'n': cnt})
                cursor += cnt
            rec['fg'] = fg
        out['g'].append(rec)

    return out


# ================================================================== CYCLES STUDIO PREVIEW & 2x5 SHEET
# Compact 5x7 uppercase/digit bitmap font for labeling the 2x5 contact sheet cleanly (zero PIL needed)
_FONT_5X7 = {
    'A': (0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11),
    'B': (0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E),
    'C': (0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E),
    'D': (0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C),
    'E': (0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F),
    'F': (0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10),
    'G': (0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F),
    'H': (0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11),
    'I': (0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E),
    'J': (0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C),
    'K': (0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11),
    'L': (0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F),
    'M': (0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11),
    'N': (0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11),
    'O': (0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E),
    'P': (0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10),
    'Q': (0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D),
    'R': (0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11),
    'S': (0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E),
    'T': (0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04),
    'U': (0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E),
    'V': (0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04),
    'W': (0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11),
    'X': (0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11),
    'Y': (0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04),
    'Z': (0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F),
    '0': (0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E),
    '1': (0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E),
    '2': (0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F),
    '3': (0x1E, 0x01, 0x01, 0x0E, 0x01, 0x01, 0x1E),
    '4': (0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02),
    '5': (0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E),
    '6': (0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E),
    '7': (0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08),
    '8': (0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E),
    '9': (0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C),
    '_': (0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F),
    '-': (0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00),
    '(': (0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02),
    ')': (0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08),
    ':': (0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00),
    '/': (0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10),
    ' ': (0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00),
}


def _draw_text_rgba(buf, x0, y0, text, scale=2, color=(0.93, 0.92, 0.89, 1.0)):
    """Draw crisp bitmap text onto top-down H x W x 4 float32 RGBA numpy buffer."""
    h, w, _ = buf.shape
    cx = x0
    for ch in text.upper():
        rows = _FONT_5X7.get(ch, _FONT_5X7[' '])
        for ry, bits in enumerate(rows):
            for rx in range(5):
                if bits & (1 << (4 - rx)):
                    py0 = y0 + ry * scale
                    px0 = cx + rx * scale
                    py1 = min(h, py0 + scale)
                    px1 = min(w, px0 + scale)
                    if py0 >= 0 and px0 >= 0 and py0 < h and px0 < w:
                        buf[py0:py1, px0:px1] = color
        cx += 6 * scale


def _setup_cycles(samples=48, res_x=512, res_y=384):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = os.environ.get('HS_NO_DENOISE') != '1'
    sc.cycles.device = 'CPU'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                if any(d.type == backend for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = (d.type == backend)
                    sc.cycles.device = 'GPU'
                    break
            except Exception:
                pass
    except Exception:
        pass
    sc.render.resolution_x = res_x
    sc.render.resolution_y = res_y
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    return sc


def _setup_studio_world(sc):
    world = bpy.data.worlds.new('ouachita_studio')
    sc.world = world
    if world.node_tree is None:
        world.use_nodes = True
    wn = world.node_tree.nodes
    wl = world.node_tree.links
    bg = wn['Background']
    # Soft studio gradient (warm Ouachita sky top, deep cedar-pine studio bottom)
    coord = wn.new('ShaderNodeTexCoord')
    sep = wn.new('ShaderNodeSeparateXYZ')
    ramp = wn.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*srgb_to_linear('#1A261E'), 1.0)
    e_mid = ramp.color_ramp.elements.new(0.45)
    e_mid.color = (*srgb_to_linear('#333B34'), 1.0)
    ramp.color_ramp.elements[2].position = 0.92
    ramp.color_ramp.elements[2].color = (*srgb_to_linear('#C8BFA8'), 1.0)
    wl.new(coord.outputs['Generated'], sep.inputs['Vector'])
    wl.new(sep.outputs['Z'], ramp.inputs['Fac'])
    wl.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.72


# Per-piece camera azimuth/elevation overrides (auto-fit solves exact distance so 0 corners clip!)
STUDIO_ANGLES = {
    'quartz_cube': (-0.62, 0.56, 0.14),
    'vein_collar': (-0.50, 0.72, 0.12),
    'sluice_tray': (-0.54, 0.62, 0.12),
    'sluice_hardware': (-0.42, 0.58, 0.12),
    'riffle_bar': (-0.42, 0.44, 0.12),
    'sluice_lid': (-0.36, 0.66, 0.12),
    'quartz_cluster': (-0.58, 0.40, 0.14),
    'brass_loupe': (-0.46, 0.62, 0.13),
    'field_journal': (-0.42, 0.64, 0.13),
    'crystal_mote': (-0.55, 0.22, 0.18),
}


def _fit_studio_camera(sc, cam, ctr, pts, az, el, margin=0.13):
    """Binary-search exact perspective camera distance so all 8 bounding corners fit inside margin."""
    from bpy_extras.object_utils import world_to_camera_view
    cam_dir = Vector((
        math.cos(el) * math.sin(az),
        -math.cos(el) * math.cos(az),
        math.sin(el),
    )).normalized()
    radius = max(0.05, max((p - ctr).length for p in pts))
    lo_d = radius * 0.8
    hi_d = radius * 12.0
    for _ in range(24):
        mid = 0.5 * (lo_d + hi_d)
        cam.location = ctr + cam_dir * mid
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        fits = True
        for p in pts:
            ndc = world_to_camera_view(sc, cam, p)
            if ndc.z <= 0.0 or ndc.x < margin or ndc.x > 1.0 - margin or ndc.y < margin or ndc.y > 1.0 - margin:
                fits = False
                break
        if fits:
            hi_d = mid
        else:
            lo_d = mid
    cam.location = ctr + cam_dir * hi_d
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    return hi_d


def render_previews(outdir, samples=48, only_set=None):
    os.makedirs(outdir, exist_ok=True)
    res_x, res_y = 512, 384
    sc = _setup_cycles(samples=samples, res_x=res_x, res_y=res_y)
    tri_counts = {}
    rendered_paths = []

    for name, fn in PIECES:
        if only_set and name not in only_set:
            continue
        clear_scene()
        fn()
        objs = [o for o in bpy.data.objects if o.type == 'MESH']
        # Count evaluated triangles
        dg = bpy.context.evaluated_depsgraph_get()
        tris = 0
        for o in objs:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            me.calc_loop_triangles()
            tris += len(me.loop_triangles)
            ev.to_mesh_clear()
        tri_counts[name] = tris

        pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ctr = (lo + hi) * 0.5
        radius = max(0.08, max((p - ctr).length for p in pts))

        # Matte dark cedar-slate studio pedestal plane at z = lo.z - 0.001 for real contact shadows
        ped_bm = bmesh.new()
        ped_s = max(radius * 10.0, 6.0)
        bmesh.ops.create_grid(ped_bm, x_segments=1, y_segments=1, size=ped_s)
        for v in ped_bm.verts:
            v.co.z = lo.z - 0.001
        ped_mat = make_mat('_studio_pedestal', '#242A25', metal=0.02, rough=0.86)
        ped_me = bpy.data.meshes.new('_pedestal')
        ped_bm.to_mesh(ped_me)
        ped_bm.free()
        ped_me.materials.append(ped_mat)
        link_obj(bpy.data.objects.new('_pedestal', ped_me))

        # Studio 3-point Ouachita lighting (315-deg NW warm key + cool SE fill + warm NE rim)
        _setup_studio_world(sc)
        for lname, pos_off, energy, sz, col in (
            ('_key', Vector((-1.9, 1.5, 2.8)) * radius, 42.0 * (radius ** 2), radius * 1.4, (1.0, 0.94, 0.84)),
            ('_fill', Vector((2.2, -2.0, 1.6)) * radius, 14.0 * (radius ** 2), radius * 2.4, (0.80, 0.90, 1.0)),
            ('_rim', Vector((1.6, 2.2, 1.5)) * radius, 22.0 * (radius ** 2), radius * 1.1, (1.0, 0.90, 0.74)),
        ):
            ld = bpy.data.lights.new(lname, 'AREA')
            ld.energy = max(0.8, energy)
            ld.size = max(0.2, sz)
            ld.color = col
            lo_obj = link_obj(bpy.data.objects.new(lname, ld))
            lo_obj.location = ctr + pos_off
            lo_obj.rotation_euler = (ctr - lo_obj.location).to_track_quat('-Z', 'Y').to_euler()

        # Hero 3/4 camera auto-framing (exact 8-corner fit so zero piece edges crop!)
        az, el, margin = STUDIO_ANGLES.get(name, (-0.52, 0.60, 0.13))
        cam_d = bpy.data.cameras.new('_cam')
        cam_d.lens = 42.0
        cam_d.clip_start = max(0.005, radius * 0.02)
        cam_d.clip_end = max(100.0, radius * 60.0)
        cam = link_obj(bpy.data.objects.new('_cam', cam_d))
        sc.camera = cam
        if name == 'crystal_mote':
            # Tilt double-terminated shard slightly on studio preview so BOTH pointed terminations shine
            for o in objs:
                o.rotation_euler = (math.radians(24.0), math.radians(-18.0), 0.0)
                o.location.z = 0.028
            bpy.context.view_layer.update()
            pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
            ctr = (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))) +
                   Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))) * 0.5
        _fit_studio_camera(sc, cam, ctr, pts, az, el, margin=margin)

        out_png = os.path.join(outdir, f'{name}.png')
        sc.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        rendered_paths.append((name, out_png, tris))
        print(f'rendered {name}.png ({tris} tris / budget {PIECE_BUDGETS[name]})')

    # Stitch labeled 2x5 contact sheet when all 10 pieces are available
    if len(rendered_paths) == len(PIECES):
        cols, rows = 5, 2
        pad = 12
        bar_h = 34
        tile_w, tile_h = res_x, res_y + bar_h
        sheet_w = cols * tile_w + (cols + 1) * pad
        sheet_h = rows * tile_h + (rows + 1) * pad
        sheet = np.zeros((sheet_h, sheet_w, 4), dtype=np.float32)
        sheet[:, :] = (0.09, 0.13, 0.10, 1.0)  # deep Ouachita pine-slate backdrop

        for idx, (name, png_path, tris) in enumerate(rendered_paths):
            r = idx // cols
            c = idx % cols
            img = bpy.data.images.load(png_path)
            px = np.array(img.pixels[:], dtype=np.float32).reshape((res_y, res_x, 4))
            # Blender image pixels are bottom-up -> flip vertically to top-down
            px = px[::-1, :, :]
            bpy.data.images.remove(img)

            y0 = pad + r * (tile_h + pad)
            x0 = pad + c * (tile_w + pad)
            sheet[y0:y0 + res_y, x0:x0 + res_x] = px
            sheet[y0 + res_y:y0 + tile_h, x0:x0 + res_x] = (0.14, 0.19, 0.15, 1.0)
            label = f'{name} ({tris}/{PIECE_BUDGETS[name]})'
            _draw_text_rgba(sheet, x0 + 10, y0 + res_y + 10, label, scale=2)

        # Save sheet.png via Blender image API (flip back to bottom-up!)
        out_img = bpy.data.images.new('sheet', width=sheet_w, height=sheet_h, alpha=True)
        out_img.pixels.foreach_set(sheet[::-1, :, :].ravel())
        sheet_path = os.path.join(outdir, 'sheet.png')
        out_img.filepath_raw = sheet_path
        out_img.file_format = 'PNG'
        out_img.save()
        bpy.data.images.remove(out_img)
        print(f'stitched 2x5 contact sheet: {sheet_path} ({sheet_w}x{sheet_h})')


def _bind_prop_sprite_pbr_maps(pbr_dir=None):
    """Bind Cycles-baked assets/pbr/ WebP maps onto matching prop materials for 2.5D sprite parity (W6-S4-01)."""
    if pbr_dir is None:
        pbr_dir = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'pbr'))
    if not os.path.isdir(pbr_dir):
        print(f'warning: PBR directory not found at {pbr_dir}; rendering untextured base materials')
        return

    img_cache = {}

    def load_img(fname, colorspace):
        key = (fname, colorspace)
        if key in img_cache:
            return img_cache[key]
        fpath = os.path.join(pbr_dir, fname)
        if not os.path.isfile(fpath):
            return None
        img = bpy.data.images.load(fpath, check_existing=True)
        try:
            img.colorspace_settings.name = colorspace
        except Exception:
            pass
        img_cache[key] = img
        return img

    def bind_mat(mat_name, *, albedo=None, albedo_repeat=(1.0, 1.0), albedo_clamp=False,
                 normal=None, orm=None, detail_repeat=(2.0, 2.0), normal_strength=0.75,
                 ao_intensity=0.55, rough_mult=1.0, metal_mult=None, albedo_gain=1.0):
        mat = bpy.data.materials.get(mat_name)
        if mat is None:
            return
        if mat.node_tree is None:
            mat.use_nodes = True
        nt = mat.node_tree
        nodes = nt.nodes
        links = nt.links
        bsdf = nodes.get('Principled BSDF')
        if bsdf is None:
            return

        tc = nodes.new('ShaderNodeTexCoord')
        tc.location = (-900, 0)

        def make_uv(rep):
            mp = nodes.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (rep[0], rep[1], 1.0)
            links.new(tc.outputs['UV'], mp.inputs['Vector'])
            return mp.outputs['Vector']

        uv_albedo = make_uv(albedo_repeat)
        uv_detail = uv_albedo if (detail_repeat == albedo_repeat) else make_uv(detail_repeat)

        orm_sep = None
        if orm:
            orm_img = load_img(orm, 'Non-Color')
            if orm_img is not None:
                tex_orm = nodes.new('ShaderNodeTexImage')
                tex_orm.image = orm_img
                tex_orm.extension = 'REPEAT'
                links.new(uv_detail, tex_orm.inputs['Vector'])
                orm_sep = nodes.new('ShaderNodeSeparateColor')
                links.new(tex_orm.outputs['Color'], orm_sep.inputs['Color'])

                # Roughness <- Green channel * rough_mult
                if rough_mult != 1.0:
                    m_r = nodes.new('ShaderNodeMath')
                    m_r.operation = 'MULTIPLY'
                    m_r.use_clamp = True
                    m_r.inputs[1].default_value = rough_mult
                    links.new(orm_sep.outputs['Green'], m_r.inputs[0])
                    links.new(m_r.outputs['Value'], bsdf.inputs['Roughness'])
                else:
                    links.new(orm_sep.outputs['Green'], bsdf.inputs['Roughness'])

                # Metallic <- Blue channel * metal_mult (when requested for metallic materials)
                if metal_mult is not None:
                    m_m = nodes.new('ShaderNodeMath')
                    m_m.operation = 'MULTIPLY'
                    m_m.use_clamp = True
                    m_m.inputs[1].default_value = metal_mult
                    links.new(orm_sep.outputs['Blue'], m_m.inputs[0])
                    links.new(m_m.outputs['Value'], bsdf.inputs['Metallic'])

        if albedo:
            alb_img = load_img(albedo, 'sRGB')
            if alb_img is not None:
                tex_alb = nodes.new('ShaderNodeTexImage')
                tex_alb.image = alb_img
                tex_alb.extension = 'EXTEND' if albedo_clamp else 'REPEAT'
                links.new(uv_albedo, tex_alb.inputs['Vector'])
                col_out = tex_alb.outputs['Color']

                if albedo_gain != 1.0:
                    hsv = nodes.new('ShaderNodeHueSaturation')
                    hsv.inputs['Value'].default_value = albedo_gain
                    links.new(col_out, hsv.inputs['Color'])
                    col_out = hsv.outputs['Color']

                if orm_sep is not None and ao_intensity > 0.0:
                    ao_mix = nodes.new('ShaderNodeMix')
                    ao_mix.data_type = 'RGBA'
                    ao_mix.blend_type = 'MULTIPLY'
                    ao_mix.clamp_result = True
                    ao_mix.inputs['Factor'].default_value = ao_intensity
                    links.new(col_out, ao_mix.inputs['A'])
                    links.new(orm_sep.outputs['Red'], ao_mix.inputs['B'])
                    col_out = ao_mix.outputs['Result']

                links.new(col_out, bsdf.inputs['Base Color'])

        if normal:
            nrm_img = load_img(normal, 'Non-Color')
            if nrm_img is not None:
                tex_nrm = nodes.new('ShaderNodeTexImage')
                tex_nrm.image = nrm_img
                tex_nrm.extension = 'REPEAT'
                links.new(uv_detail, tex_nrm.inputs['Vector'])
                nrm_node = nodes.new('ShaderNodeNormalMap')
                nrm_node.inputs['Strength'].default_value = normal_strength
                links.new(tex_nrm.outputs['Color'], nrm_node.inputs['Color'])
                links.new(nrm_node.outputs['Normal'], bsdf.inputs['Normal'])

    # Match board3d.js runtime PBR bindings across all 3 workbench prop pieces
    bind_mat(
        'leather_top',
        albedo='journal-cover-albedo.webp', albedo_repeat=(1.0, 1.0), albedo_clamp=True,
        normal='leather-normal.webp', orm='leather-orm.webp', detail_repeat=(2.0, 2.0),
        normal_strength=0.75, ao_intensity=0.45, rough_mult=0.92, albedo_gain=1.18,
    )
    bind_mat(
        'leather_cover',
        albedo='leather-albedo.webp', albedo_repeat=(2.0, 2.0),
        normal='leather-normal.webp', orm='leather-orm.webp', detail_repeat=(2.0, 2.0),
        normal_strength=0.75, ao_intensity=0.55, rough_mult=0.95, albedo_gain=1.12,
    )
    bind_mat(
        'brass_antique',
        albedo='brass-albedo.webp', albedo_repeat=(2.0, 2.0),
        normal='brass-normal.webp', orm='brass-orm.webp', detail_repeat=(2.0, 2.0),
        normal_strength=0.65, ao_intensity=0.45, rough_mult=0.68, metal_mult=0.86,
    )
    bind_mat(
        'loupe_brass',
        albedo='brass-albedo.webp', albedo_repeat=(2.0, 2.0),
        normal='brass-normal.webp', orm='brass-orm.webp', detail_repeat=(2.0, 2.0),
        normal_strength=0.60, ao_intensity=0.40, rough_mult=0.52, metal_mult=0.92,
    )
    bind_mat(
        'shale_matrix',
        albedo='shale-albedo.webp', albedo_repeat=(2.0, 2.0),
        normal='shale-normal.webp', orm='shale-orm.webp', detail_repeat=(2.0, 2.0),
        normal_strength=1.15, ao_intensity=0.55, rough_mult=0.95, albedo_gain=1.55,
    )
    bind_mat(
        'quartz_crystal',
        normal='quartz-normal.webp', detail_repeat=(1.0, 2.0),
        normal_strength=0.28,
    )
    # Tune clear Mount Ida quartz & optical loupe glass for clean transparent-film Cycles sprites (0% amethyst, zero caustic noise)
    q_mat = bpy.data.materials.get('quartz_crystal')
    if q_mat and q_mat.node_tree:
        bsdf = q_mat.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*srgb_to_linear('#F5FAF9'), 1.0)
            bsdf.inputs['Roughness'].default_value = 0.06
            if 'Transmission Weight' in bsdf.inputs:
                bsdf.inputs['Transmission Weight'].default_value = 0.36
            if 'Coat Weight' in bsdf.inputs:
                bsdf.inputs['Coat Weight'].default_value = 1.0
                bsdf.inputs['Coat Roughness'].default_value = 0.02
            if 'Specular IOR Level' in bsdf.inputs:
                bsdf.inputs['Specular IOR Level'].default_value = 0.85
    m_mat = bpy.data.materials.get('quartz_milky_base')
    if m_mat and m_mat.node_tree:
        bsdf = m_mat.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*srgb_to_linear('#F2F7F6'), 1.0)
            bsdf.inputs['Roughness'].default_value = 0.28
            if 'Transmission Weight' in bsdf.inputs:
                bsdf.inputs['Transmission Weight'].default_value = 0.0
            if 'Emission Color' in bsdf.inputs:
                bsdf.inputs['Emission Color'].default_value = (*srgb_to_linear('#EAF3F1'), 1.0)
                bsdf.inputs['Emission Strength'].default_value = 0.22
    g_mat = bpy.data.materials.get('loupe_glass')
    if g_mat and g_mat.node_tree:
        bsdf = g_mat.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*srgb_to_linear('#EAF5F3'), 1.0)
            bsdf.inputs['Roughness'].default_value = 0.04
            if 'Transmission Weight' in bsdf.inputs:
                bsdf.inputs['Transmission Weight'].default_value = 0.14
            if 'Alpha' in bsdf.inputs:
                bsdf.inputs['Alpha'].default_value = 0.30


def render_prop_sprites(outdir, samples=96, size_px=384):
    """Render transparent-alpha 2.5D tabletop prop sprites matching the 58-deg bench camera (W6-S4-06 / W6-S4-01)."""
    os.makedirs(outdir, exist_ok=True)
    sc = _setup_cycles(samples=samples, res_x=size_px, res_y=size_px)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = 'RGBA'
    # Suppress refractive caustic fireflies so transparent shadow-catcher & crystal facets stay crisp
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_direct = 8.0
    sc.cycles.sample_clamp_indirect = 2.5
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.015

    prop_specs = [
        # (piece_name, az_rad, el_rad, margin, key_mult) — tightened 0.06-0.07 margins for crisp desktop texel density
        ('quartz_cluster', -0.28, math.radians(52.0), 0.07, 1.55),
        ('brass_loupe',    -0.38, math.radians(58.0), 0.07, 1.22),
        ('field_journal',  -0.16, math.radians(58.0), 0.06, 1.28),
    ]
    piece_map = dict(PIECES)

    for name, az, el, margin, key_mult in prop_specs:
        clear_scene()
        piece_map[name]()
        _bind_prop_sprite_pbr_maps()
        objs = [o for o in bpy.data.objects if o.type == 'MESH']
        pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ctr = (lo + hi) * 0.5
        radius = max(0.08, max((p - ctr).length for p in pts))

        # Transparent Cycles shadow-catcher plane so genuine soft tabletop shadows bake into alpha
        ped_bm = bmesh.new()
        ped_s = max(radius * 10.0, 6.0)
        bmesh.ops.create_grid(ped_bm, x_segments=1, y_segments=1, size=ped_s)
        for v in ped_bm.verts:
            v.co.z = lo.z - 0.001
        ped_mat = make_mat('_shadow_catcher_mat', '#242A25', metal=0.0, rough=0.90)
        ped_me = bpy.data.meshes.new('_shadow_catcher')
        ped_bm.to_mesh(ped_me)
        ped_bm.free()
        ped_me.materials.append(ped_mat)
        ped_obj = link_obj(bpy.data.objects.new('_shadow_catcher', ped_me))
        ped_obj.is_shadow_catcher = True

        _setup_studio_world(sc)
        if name == 'quartz_cluster' and sc.world and sc.world.node_tree:
            bg = sc.world.node_tree.nodes.get('Background')
            if bg:
                bg.inputs['Strength'].default_value = 1.28
        # Tighter area light size on quartz_cluster yields crisp hexagonal crystal facet contrast
        key_sz = radius * (0.72 if name == 'quartz_cluster' else 1.25)
        rim_sz = radius * (0.58 if name == 'quartz_cluster' else 0.95)
        rim_mult = 42.0 if name == 'quartz_cluster' else 26.0
        fill_mult = 20.0 if name == 'quartz_cluster' else 20.0
        for lname, pos_off, energy, sz, col in (
            ('_key', Vector((-1.9, 1.6, 2.9)) * radius, 44.0 * key_mult * (radius ** 2), key_sz, (1.0, 0.95, 0.87)),
            ('_fill', Vector((2.2, -1.8, 1.8)) * radius, fill_mult * key_mult * (radius ** 2), radius * 2.2, (0.86, 0.94, 1.0)),
            ('_rim', Vector((1.5, 2.2, 1.6)) * radius, rim_mult * key_mult * (radius ** 2), rim_sz, (1.0, 0.95, 0.86)),
        ):
            ld = bpy.data.lights.new(lname, 'AREA')
            ld.energy = max(0.8, energy)
            ld.size = max(0.18, sz)
            ld.color = col
            lo_obj = link_obj(bpy.data.objects.new(lname, ld))
            lo_obj.location = ctr + pos_off
            lo_obj.rotation_euler = (ctr - lo_obj.location).to_track_quat('-Z', 'Y').to_euler()

        cam_d = bpy.data.cameras.new('_cam')
        cam_d.lens = 46.0
        cam_d.clip_start = max(0.005, radius * 0.02)
        cam_d.clip_end = max(100.0, radius * 60.0)
        cam = link_obj(bpy.data.objects.new('_cam', cam_d))
        sc.camera = cam
        _fit_studio_camera(sc, cam, ctr, pts, az, el, margin=margin)

        out_png = os.path.join(outdir, f'{name}.png')
        sc.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        print(f'rendered transparent sprite {out_png} ({size_px}x{size_px})')



# ================================================================== CLI ENTRY
def main():
    if not ARGS:
        print('usage: pieces.py -- export <out.js> | render <outdir> | render-sprites <outdir> [--samples N]')
        sys.exit(2)

    cmd = ARGS[0]
    if cmd == 'export':
        out_path = os.path.abspath(ARGS[1] if len(ARGS) > 1 else 'src/js/pieces-mesh.js')
        data = {}
        summary = {}
        total_tris = 0
        for name, fn in PIECES:
            clear_scene()
            fn()
            piece_data = export_piece(name)
            data[name] = piece_data
            total_tris += piece_data['tris']
            summary[name] = {
                'tris': piece_data['tris'],
                'budget': PIECE_BUDGETS[name],
                'groups': [g['mat']['name'] for g in piece_data['g']],
                'lo': piece_data['lo'],
                'hi': piece_data['hi'],
            }
            print(f'exported {name:16s}: {piece_data["tris"]:4d} / {PIECE_BUDGETS[name]:4d} tris  groups={summary[name]["groups"]}')

        js = (
            '// GENERATED by art-src/blender/pieces.py (Blender 5.2 LTS export mode). Do not edit by hand.\n'
            '// Quantized Int16 pos / Int8 norm / Uint16 uv / Uint8 rgb crevice-AO / Uint16 idx in Blender Z-up units.\n'
            '// Three.js Y-up mapping: (bx, by, bz) -> (bx, bz, -by). Pure offline ESM, 100% file://-safe.\n'
            'export const MESH_PIECE_NAMES = ' + json.dumps(list(data.keys()), separators=(',', ':')) + ';\n'
            'export const MESHES = ' + json.dumps(data, separators=(',', ':')) + ';\n'
            "if (typeof globalThis !== 'undefined' && !globalThis.__HSG_MESHES_DATA) { globalThis.__HSG_MESHES_DATA = MESHES; globalThis.__HSG_MESH_PIECE_NAMES = MESH_PIECE_NAMES; }\n"
        )
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(js)
        print(f'wrote {out_path}: {len(data)} pieces, {total_tris} total tris, {len(js) / 1024.0:.1f} KB raw')

    elif cmd == 'render':
        outdir = os.path.abspath(ARGS[1] if len(ARGS) > 1 else os.path.join(os.path.dirname(__file__), 'renders'))
        samples = 48
        only_set = None
        if '--samples' in ARGS:
            samples = int(ARGS[ARGS.index('--samples') + 1])
        if '--only' in ARGS:
            only_set = set(ARGS[ARGS.index('--only') + 1].split(',')) - {''}
        render_previews(outdir, samples=samples, only_set=only_set)

    elif cmd == 'render-sprites':
        outdir = os.path.abspath(ARGS[1] if len(ARGS) > 1 else os.path.join(os.path.dirname(__file__), 'renders'))
        samples = 48
        size_px = 384
        if '--samples' in ARGS:
            samples = int(ARGS[ARGS.index('--samples') + 1])
        if '--size' in ARGS:
            size_px = int(ARGS[ARGS.index('--size') + 1])
        render_prop_sprites(outdir, samples=samples, size_px=size_px)

    else:
        print(f'unknown command: {cmd}')
        sys.exit(2)


if __name__ == '__main__':
    main()
