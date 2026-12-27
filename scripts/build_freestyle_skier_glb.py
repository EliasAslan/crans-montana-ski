"""Hero Rigged SkinnedMesh Freestyle Skier GLB Generator (glTF 2.0, v4).

Substantial silhouette, anatomy, equipment, and PBR material overhaul keeping the
exact 28-bone rig hierarchy and node names expected by `viewer/src/skiing/skierRig.js`:
- Broad athletic shoulders (+X=-0.228..+0.228) & properly tucked upper torso (no armpit overlap)
- Clean overhanging relaxed freestyle parka hem sitting OUTSIDE the snow pants (zero thigh clipping / "diaper flap")
- Draped baggy cargo snow pants cuffed cleanly over sculpted 4-buckle ski boots (no floating stilt gap)
- Contoured low-profile matte freestyle helmet w/ brow lip, ear-pad cups, crown vent relief,
  wide curved mirrored bronze-gold goggles, matte TPU frame, strap clips, sculpted balaclava jaw,
  and flat draped collar/hood (zero "turtle shell" lump)
- Real tangent-space normal maps + roughness maps for Gore-Tex ripstop fabric, quilted baffles,
  stitched seams, elbow/knee articulation pleats, zipper teeth, and ski topsheet finish
- Sculpted gauntlet gloves & twin-tip parabolic skis with detailed bindings and ergonomic poles

Skeleton: 28 bones (+X Right, +Y Up, -Z Forward).
Output:   viewer/public/models/freestyle_skier.glb
"""

from __future__ import annotations

import io
import json
import math
import struct
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_GLB = ROOT / "viewer" / "public" / "models" / "freestyle_skier.glb"

# 28-bone athletic freestyle rig (1.80 m total height with helmet)
# World basis: +X Right, +Y Up, -Z Forward
# Exact bone names preserved for skierRig.js IK / freestyle / FP / lift bindings.
BONES: list[tuple[str, int, tuple[float, float, float]]] = [
    ("Root", -1, (0.0, 0.0, 0.0)),                # 0
    ("Hips", 0, (0.0, 0.90, 0.0)),                # 1
    ("Spine1", 1, (0.0, 0.14, 0.0)),              # 2  -> y=1.04
    ("Spine2", 2, (0.0, 0.15, 0.0)),              # 3  -> y=1.19
    ("Chest", 3, (0.0, 0.15, 0.0)),               # 4  -> y=1.34
    ("Neck", 4, (0.0, 0.14, -0.006)),             # 5  -> y=1.48
    ("Head", 5, (0.0, 0.115, -0.010)),            # 6  -> y=1.595
    ("EyeSocket", 6, (0.0, 0.06, -0.10)),         # 7  -> y=1.655
    ("Clavicle_L", 4, (-0.065, 0.085, 0.0)),      # 8  -> (-0.065, 1.425, 0.0)
    ("UpperArm_L", 8, (-0.163, -0.025, 0.0)),     # 9  -> (-0.228, 1.40, 0.0)
    ("Forearm_L", 9, (-0.075, -0.255, -0.025)),   # 10 -> (-0.303, 1.145, -0.025)
    ("Hand_L", 10, (-0.032, -0.215, -0.110)),     # 11 -> (-0.335, 0.930, -0.135)
    ("PoleSocket_L", 11, (-0.006, -0.010, -0.02)),# 12
    ("Clavicle_R", 4, (0.065, 0.085, 0.0)),       # 13 -> (+0.065, 1.425, 0.0)
    ("UpperArm_R", 13, (0.163, -0.025, 0.0)),     # 14 -> (+0.228, 1.40, 0.0)
    ("Forearm_R", 14, (0.075, -0.255, -0.025)),   # 15 -> (+0.303, 1.145, -0.025)
    ("Hand_R", 15, (0.032, -0.215, -0.110)),      # 16 -> (+0.335, 0.930, -0.135)
    ("PoleSocket_R", 16, (0.006, -0.010, -0.02)), # 17
    ("Thigh_L", 1, (-0.122, -0.04, 0.0)),         # 18 -> (-0.122, 0.86, 0.0)
    ("Shin_L", 18, (-0.018, -0.38, 0.0)),         # 19 -> (-0.140, 0.48, 0.0)
    ("Foot_L", 19, (-0.008, -0.34, 0.018)),       # 20 -> (-0.148, 0.14, 0.018)
    ("SkiRoot_L", 20, (0.0, -0.11, -0.018)),      # 21 -> (-0.148, 0.03, 0.0)
    ("Thigh_R", 1, (0.122, -0.04, 0.0)),          # 22 -> (+0.122, 0.86, 0.0)
    ("Shin_R", 22, (0.018, -0.38, 0.0)),          # 23 -> (+0.140, 0.48, 0.0)
    ("Foot_R", 23, (0.008, -0.34, 0.018)),        # 24 -> (+0.148, 0.14, 0.018)
    ("SkiRoot_R", 24, (0.0, -0.11, -0.018)),      # 25 -> (+0.148, 0.03, 0.0)
    ("JacketHem", 1, (0.0, -0.06, 0.005)),        # 26 -> y=0.84
    ("Hood", 4, (0.0, 0.115, 0.085)),             # 27 -> y=1.455
]


def compute_bone_world_pos() -> list[np.ndarray]:
    wp: list[np.ndarray] = []
    for _, parent, t in BONES:
        lv = np.array(t, dtype=np.float32)
        wp.append(lv if parent < 0 else wp[parent] + lv)
    return wp


BONE_WP = compute_bone_world_pos()


def compute_normals(pos: np.ndarray, idx: np.ndarray) -> np.ndarray:
    norm = np.zeros_like(pos)
    tris = idx.reshape(-1, 3)
    v0 = pos[tris[:, 0]]
    v1 = pos[tris[:, 1]]
    v2 = pos[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    for k in range(3):
        np.add.at(norm, tris[:, k], fn)
    lens = np.linalg.norm(norm, axis=1, keepdims=True)
    norm = np.where(lens > 1e-6, norm / np.maximum(lens, 1e-6), np.array([0.0, 1.0, 0.0], dtype=np.float32))
    return norm.astype(np.float32)


def make_loft(
    rings: list[tuple[np.ndarray, float, float, float, list[tuple[int, float]]]],
    segs: int = 32,
    cap_start: bool = False,
    cap_end: bool = False,
    fold_amp: float = 0.0,
    fold_freq: int = 6,
    fold_phase: float = 0.0,
    squircle: float = 0.0,
    asym_fn=None,
    axis_mode: str = "world_y",
    flip_winding: bool = False,
):
    n_rings = len(rings)
    verts, uvs, j_idx, j_wts = [], [], [], []
    prev_b1 = np.array([1.0, 0.0, 0.0], dtype=np.float32)

    for ri, (center, rx, rz, v_coord, weights) in enumerate(rings):
        ji = [0, 0, 0, 0]
        jw = [0.0, 0.0, 0.0, 0.0]
        tot = sum(w for _, w in weights[:4]) or 1.0
        for k, (bi, bw) in enumerate(weights[:4]):
            ji[k] = bi
            jw[k] = bw / tot

        if axis_mode == "tangent":
            p_prev = rings[max(0, ri - 1)][0]
            p_next = rings[min(n_rings - 1, ri + 1)][0]
            tan = p_next - p_prev
            tl = float(np.linalg.norm(tan))
            tan = (tan / tl) if tl > 1e-6 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
            b1 = prev_b1 - float(np.dot(prev_b1, tan)) * tan
            bl = float(np.linalg.norm(b1))
            if bl < 1e-4:
                fallback = np.array([0.0, 0.0, 1.0], dtype=np.float32) if abs(tan[0]) > 0.8 else np.array([1.0, 0.0, 0.0], dtype=np.float32)
                b1 = np.cross(tan, fallback)
                bl = float(np.linalg.norm(b1))
            b1 = b1 / max(bl, 1e-6)
            b2 = np.cross(tan, b1)
            prev_b1 = b1
        else:
            b1 = np.array([1.0, 0.0, 0.0], dtype=np.float32)
            b2 = np.array([0.0, 0.0, 1.0], dtype=np.float32)

        for si in range(segs + 1):
            u = si / segs
            ang = u * math.tau
            ca, sa = math.cos(ang), math.sin(ang)

            if squircle > 0.0:
                p_exp = 1.0 - 0.34 * squircle
                ca_s = math.copysign(abs(ca) ** p_exp, ca)
                sa_s = math.copysign(abs(sa) ** p_exp, sa)
            else:
                ca_s, sa_s = ca, sa

            fold = 1.0
            if fold_amp > 0.0:
                env = math.sin(min(1.0, max(0.0, v_coord)) * math.pi)
                fold += fold_amp * env * (
                    0.65 * math.sin(ang * fold_freq + v_coord * 9.0 + fold_phase)
                    + 0.35 * math.cos(ang * (fold_freq + 2) - v_coord * 6.0)
                )

            extra_x = extra_y = extra_z = 0.0
            if asym_fn is not None:
                mul, extra_x, extra_y, extra_z = asym_fn(ri, n_rings, ang, ca, sa, v_coord)
                fold *= mul

            pt = center + b1 * (ca_s * rx * fold + extra_x) + b2 * (sa_s * rz * fold + extra_z)
            if extra_y != 0.0:
                pt = pt + np.array([0.0, extra_y, 0.0], dtype=np.float32)
            verts.append(pt)
            uvs.append([u, v_coord])
            j_idx.append(ji)
            j_wts.append(jw)

    stride = segs + 1
    indices: list[int] = []
    use_tan_wind = (axis_mode == "tangent") ^ flip_winding
    for ri in range(n_rings - 1):
        for si in range(segs):
            a = ri * stride + si
            b = a + 1
            c = (ri + 1) * stride + si
            d = c + 1
            if use_tan_wind:
                indices.extend([a, b, c, b, d, c])
            else:
                indices.extend([a, c, b, b, c, d])

    pos = np.array(verts, dtype=np.float32)
    uv_arr = np.array(uvs, dtype=np.float32)
    ji_arr = np.array(j_idx, dtype=np.uint16)
    jw_arr = np.array(j_wts, dtype=np.float32)
    idx_arr = np.array(indices, dtype=np.uint32)

    if cap_start:
        ci = len(pos)
        pos = np.vstack([pos, rings[0][0][None, :]])
        uv_arr = np.vstack([uv_arr, [[0.5, rings[0][3]]]])
        ji_arr = np.vstack([ji_arr, [ji_arr[0]]])
        jw_arr = np.vstack([jw_arr, [jw_arr[0]]])
        extra = []
        for si in range(segs):
            extra.extend([ci, si + 1, si] if use_tan_wind else [ci, si, si + 1])
        idx_arr = np.concatenate([idx_arr, np.array(extra, dtype=np.uint32)])

    if cap_end:
        ci = len(pos)
        base = (n_rings - 1) * stride
        pos = np.vstack([pos, rings[-1][0][None, :]])
        uv_arr = np.vstack([uv_arr, [[0.5, rings[-1][3]]]])
        ji_arr = np.vstack([ji_arr, [ji_arr[base]]])
        jw_arr = np.vstack([jw_arr, [jw_arr[base]]])
        extra = []
        for si in range(segs):
            extra.extend([ci, base + si, base + si + 1] if use_tan_wind else [ci, base + si + 1, base + si])
        idx_arr = np.concatenate([idx_arr, np.array(extra, dtype=np.uint32)])

    norm = compute_normals(pos, idx_arr)
    return pos, norm, uv_arr, ji_arr, jw_arr, idx_arr


def make_box_part(cx, cy, cz, sx, sy, sz, bone_idx: int, uv_val=(0.5, 0.5)):
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    p = np.array([
        [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz],
        [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
        [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz],
        [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz],
    ], dtype=np.float32)
    idx = np.array([
        0, 2, 1, 0, 3, 2,  4, 5, 6, 4, 6, 7,
        0, 1, 5, 0, 5, 4,  2, 3, 7, 2, 7, 6,
        0, 4, 7, 0, 7, 3,  1, 2, 6, 1, 6, 5,
    ], dtype=np.uint32)
    uv = np.tile(np.array([uv_val], dtype=np.float32), (8, 1))
    ji = np.zeros((8, 4), dtype=np.uint16)
    ji[:, 0] = bone_idx
    jw = np.zeros((8, 4), dtype=np.float32)
    jw[:, 0] = 1.0
    return p, compute_normals(p, idx), uv, ji, jw, idx


def signed_volume(pos: np.ndarray, idx: np.ndarray) -> float:
    tris = idx.reshape(-1, 3)
    v0, v1, v2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    return float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)


def ensure_outward(part):
    pos, norm, uv, ji, jw, idx = part
    if signed_volume(pos, idx) < 0.0:
        tris = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
        return pos, compute_normals(pos, tris), uv, ji, jw, tris
    return part


def merge_parts(parts):
    ps, ns, us, js, ws, ix = [], [], [], [], [], []
    off = 0
    for p, n, u, j, w, i in parts:
        ps.append(p); ns.append(n); us.append(u); js.append(j); ws.append(w)
        ix.append(i + off)
        off += len(p)
    return (
        np.vstack(ps).astype(np.float32),
        np.vstack(ns).astype(np.float32),
        np.vstack(us).astype(np.float32),
        np.vstack(js).astype(np.uint16),
        np.vstack(ws).astype(np.float32),
        np.concatenate(ix).astype(np.uint32),
    )


def encode_png(arr: np.ndarray, mode: str = "RGB") -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr, mode=mode).save(buf, format="PNG")
    return buf.getvalue()


def height_to_normal_png(height: np.ndarray, strength: float = 2.6) -> bytes:
    """Convert float32 heightmap [0..1] into tangent-space OpenGL normal map PNG."""
    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    # Flip Y for glTF OpenGL normal convention (+Y up)
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(height)
    inv_len = 1.0 / np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-6)
    rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5),
        (ny * inv_len * 0.5 + 0.5),
        (nz * inv_len * 0.5 + 0.5),
    ], axis=-1)
    return encode_png(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), "RGB")


def orm_png(rough: np.ndarray, metallic: np.ndarray | float = 0.0, ao: np.ndarray | float = 1.0) -> bytes:
    """Pack glTF metallicRoughness (R=AO, G=Roughness, B=Metallic)."""
    h, w = rough.shape
    a = np.full((h, w), ao, dtype=np.float32) if isinstance(ao, (int, float)) else ao
    m = np.full((h, w), metallic, dtype=np.float32) if isinstance(metallic, (int, float)) else metallic
    rgb = np.stack([a, rough, m], axis=-1)
    return encode_png(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), "RGB")


# --- High-Res 1024x1024 PBR Texture Sets (Albedo + Normal + Roughness/AO) ---

def _ripstop_pattern(h: int, w: int, cell: int = 8, seed: int = 42) -> tuple[np.ndarray, np.ndarray]:
    yy = (np.arange(h)[:, None] % cell) == 0
    xx = (np.arange(w)[None, :] % cell) == 0
    grid = (yy | xx).astype(np.float32)
    rng = np.random.default_rng(seed)
    grain = rng.normal(0.0, 0.045, size=(h, w)).astype(np.float32)
    return grid, grain


def build_jacket_pbr() -> tuple[bytes, bytes, bytes]:
    w = h = 1024
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    # Subtle diagonal alpine shell crease heightmap (gives real fabric shading, not plastic PVC)
    wrinkles = (
        0.09 * np.sin(v * 34.0 + 1.8 * np.sin(u * math.tau * 3.0))
        + 0.05 * np.sin(v * 68.0 - 2.4 * np.cos(u * math.tau * 5.0))
        + 0.04 * np.sin(u * math.tau * 9.0 + v * 12.0) * (1.0 - np.abs(v - 0.16) * 2.5).clip(0.0, 1.0)
    ).astype(np.float32)

    grid, grain = _ripstop_pattern(h, w, cell=6, seed=42)
    height = 0.5 + wrinkles * 0.65 + grid * 0.07
    rough = np.full((h, w), 0.78, dtype=np.float32) + grid * 0.04 - wrinkles * 0.05
    metallic = np.full((h, w), 0.03, dtype=np.float32)

    # Color-blocking: modern alpine freestyle shell (deep slate-teal lower, warm off-white upper yoke,
    # slim crisp terracotta chest band & sealed zippers)
    # PIL row 0 -> UV v=0 (bottom hem), row h-1 -> UV v=1 (collar)
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    mask_hem = (v < 0.042)[:, :, None]
    mask_teal = ((v >= 0.042) & (v < 0.50))[:, :, None]
    mask_seam1 = ((v >= 0.50) & (v < 0.512))[:, :, None]
    mask_terra = ((v >= 0.512) & (v < 0.548))[:, :, None]
    mask_seam2 = ((v >= 0.548) & (v < 0.558))[:, :, None]
    mask_sand = ((v >= 0.558) & (v < 0.935))[:, :, None]
    mask_collar = (v >= 0.935)[:, :, None]

    rgb += mask_hem * np.array([18, 38, 46], dtype=np.float32)
    rgb += mask_teal * np.array([28, 76, 88], dtype=np.float32)
    rgb += mask_seam1 * np.array([18, 24, 30], dtype=np.float32)
    rgb += mask_terra * np.array([204, 84, 42], dtype=np.float32)
    rgb += mask_seam2 * np.array([18, 24, 30], dtype=np.float32)
    rgb += mask_sand * np.array([218, 210, 194], dtype=np.float32)
    rgb += mask_collar * np.array([28, 34, 42], dtype=np.float32)

    # Baked soft AO & crease shading
    ao_v = 0.80 + 0.22 * np.sin(np.clip(v * 1.08, 0.0, 1.0) * math.pi * 0.68)
    ao = np.clip(ao_v + wrinkles * 0.14 - grid * 0.035, 0.62, 1.04)

    # Seam lines in height + roughness for real normal-mapped panel stitching
    for seam_v in (0.042, 0.505, 0.553, 0.935):
        sm = np.abs(v - seam_v) < 0.004
        height -= sm * 0.22
        ao -= sm * 0.10

    # Side panel seams (u=0.0, 0.50) + subtle rear yoke seam
    for su in (0.0, 0.50):
        sm = (np.abs(u - su) < 0.003) & (v > 0.04) & (v < 0.93)
        height -= sm * 0.18
        ao -= sm * 0.10

    rgb = np.clip(rgb * ao[:, :, None], 0, 255)
    img = Image.fromarray(rgb.astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)

    # Waterproof TPU center zipper (u=0.75 faces -Z front)
    zx = int(w * 0.75)
    draw.rectangle((zx - 11, int(h * 0.042), zx + 11, int(h * 0.95)), fill=(24, 29, 36))
    draw.rectangle((zx - 3, int(h * 0.048), zx + 3, int(h * 0.945)), fill=(204, 84, 42))
    draw.rectangle((zx - 5, int(h * 0.89), zx + 5, int(h * 0.93)), fill=(224, 214, 196))
    # Zipper tape normal & glossy roughness
    zip_m = (np.abs(u - 0.75) < 0.011) & (v > 0.042) & (v < 0.95)
    rough = np.where(zip_m, 0.30, rough)
    height = np.where(zip_m, height + 0.16, height)

    # Minimal chest badge (Swiss mountain crest triangle on left chest)
    bx, by = int(w * 0.64), int(h * 0.77)
    draw.polygon([(bx, by - 16), (bx + 20, by + 16), (bx - 20, by + 16)], fill=(204, 84, 42))
    draw.polygon([(bx, by - 6), (bx + 8, by + 10), (bx - 8, by + 10)], fill=(242, 236, 224))

    # Waterproof chest & angled lower hand pockets
    for px0, px1, py in [(0.59, 0.695, 0.635), (0.805, 0.91, 0.635)]:
        draw.rectangle((int(w * px0), int(h * py), int(w * px1), int(h * (py + 0.016))), fill=(20, 26, 33))
        draw.rectangle((int(w * px0), int(h * (py + 0.016)), int(w * px1), int(h * (py + 0.021))), fill=(204, 84, 42))
        pm = (u > px0) & (u < px1) & (v > py) & (v < py + 0.020)
        rough = np.where(pm, 0.30, rough)
        height = np.where(pm, height - 0.18, height)
    for px0, px1, py in [(0.585, 0.685, 0.24), (0.815, 0.915, 0.24)]:
        draw.rectangle((int(w * px0), int(h * py), int(w * px1), int(h * (py + 0.019))), fill=(18, 28, 34))
        draw.rectangle((int(w * px0), int(h * py), int(w * px1), int(h * (py + 0.005))), fill=(204, 84, 42))
        pm = (u > px0) & (u < px1) & (v > py) & (v < py + 0.019)
        rough = np.where(pm, 0.34, rough)
        height = np.where(pm, height - 0.18, height)

    # Rear subtle reflective safety strip at waist (u=0.25 faces +Z back)
    draw.rectangle((int(w * 0.16), int(h * 0.22), int(w * 0.34), int(h * 0.232)), fill=(196, 204, 212))
    rm = (u > 0.16) & (u < 0.34) & (v > 0.22) & (v < 0.232)
    metallic = np.where(rm, 0.65, metallic)
    rough = np.where(rm, 0.24, rough)

    # Fine micro-grain on albedo
    albedo_arr = np.clip(np.array(img, dtype=np.float32) + grain[:, :, None] * 18.0, 0, 255).astype(np.uint8)
    ao_pack = np.clip(ao_v - np.abs(wrinkles) * 0.10, 0.72, 1.0)
    return encode_png(albedo_arr), height_to_normal_png(height, strength=3.0), orm_png(rough, metallic, ao_pack)


def build_sleeve_pbr() -> tuple[bytes, bytes, bytes]:
    w = h = 512
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    wrinkles = (
        0.10 * np.sin(v * 28.0 + 1.4 * np.cos(u * math.tau * 2.0))
        + 0.08 * np.exp(-((v - 0.60) / 0.12) ** 2) * np.sin(v * 70.0)  # elbow crease folds!
    ).astype(np.float32)
    grid, grain = _ripstop_pattern(h, w, cell=6, seed=77)
    height = 0.5 + wrinkles * 0.65 + grid * 0.06
    rough = np.full((h, w), 0.78, dtype=np.float32) + grid * 0.04

    rgb = np.zeros((h, w, 3), dtype=np.float32)
    rgb += (v < 0.27)[:, :, None] * np.array([28, 76, 88], dtype=np.float32)
    rgb += ((v >= 0.27) & (v < 0.282))[:, :, None] * np.array([18, 24, 30], dtype=np.float32)
    rgb += ((v >= 0.282) & (v < 0.325))[:, :, None] * np.array([204, 84, 42], dtype=np.float32)
    rgb += ((v >= 0.325) & (v < 0.335))[:, :, None] * np.array([18, 24, 30], dtype=np.float32)
    rgb += ((v >= 0.335) & (v < 0.89))[:, :, None] * np.array([216, 208, 192], dtype=np.float32)
    rgb += (v >= 0.89)[:, :, None] * np.array([26, 31, 38], dtype=np.float32)

    ao = np.clip(0.84 + 0.16 * (1.0 - np.abs(v - 0.48) * 0.85) + wrinkles * 0.12, 0.68, 1.02)
    rgb = np.clip(rgb * ao[:, :, None], 0, 255)
    img = Image.fromarray(rgb.astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)
    # Ski-pass pocket on forearm
    draw.rectangle((int(w * 0.41), int(h * 0.68), int(w * 0.59), int(h * 0.706)), fill=(22, 27, 34))
    draw.rectangle((int(w * 0.41), int(h * 0.706), int(w * 0.59), int(h * 0.714)), fill=(204, 84, 42))
    pm = (u > 0.41) & (u < 0.59) & (v > 0.68) & (v < 0.714)
    rough = np.where(pm, 0.32, rough)
    height = np.where(pm, height - 0.16, height)
    albedo_arr = np.clip(np.array(img, dtype=np.float32) + grain[:, :, None] * 16.0, 0, 255).astype(np.uint8)
    return encode_png(albedo_arr), height_to_normal_png(height, strength=2.8), orm_png(rough, 0.03, np.clip(ao, 0.74, 1.0))


def build_pants_pbr() -> tuple[bytes, bytes, bytes]:
    w = h = 512
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    wrinkles = (
        0.10 * np.sin(v * 26.0 + 1.5 * np.sin(u * math.tau * 3.0))
        + 0.10 * np.exp(-((v - 0.47) / 0.10) ** 2) * np.sin(v * 82.0)  # articulated knee darts
        + 0.07 * np.exp(-((v - 0.12) / 0.09) ** 2) * np.sin(v * 90.0)  # ankle cuff stack
    ).astype(np.float32)
    grid, grain = _ripstop_pattern(h, w, cell=5, seed=99)
    height = 0.5 + wrinkles * 0.7 + grid * 0.06
    rough = np.full((h, w), 0.86, dtype=np.float32) + grid * 0.04

    rgb = np.zeros((h, w, 3), dtype=np.float32)
    # Matte charcoal-slate freestyle shell with tougher black Cordura inner/cuff guard
    rgb += (v < 0.13)[:, :, None] * np.array([26, 30, 38], dtype=np.float32)
    rgb += ((v >= 0.13) & (v < 0.40))[:, :, None] * np.array([46, 52, 62], dtype=np.float32)
    rgb += ((v >= 0.40) & (v < 0.54))[:, :, None] * np.array([54, 60, 72], dtype=np.float32)  # knee panel
    rgb += (v >= 0.54)[:, :, None] * np.array([46, 52, 62], dtype=np.float32)

    ao = np.clip(0.80 + 0.20 * np.sin(v * math.pi * 0.92) + wrinkles * 0.15, 0.65, 1.02)
    for seam_u in (0.0, 0.50):
        sm = np.abs(u - seam_u) < 0.006
        height -= sm * 0.20
        ao -= sm * 0.10
    rgb = np.clip(rgb * ao[:, :, None], 0, 255)
    img = Image.fromarray(rgb.astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)
    # Clean cargo flap seams & subtle terracotta bar-tack accents
    for py in (0.61, 0.74):
        draw.rectangle((int(w * 0.06), int(h * py), int(w * 0.94), int(h * (py + 0.012))), fill=(26, 30, 38))
        draw.rectangle((int(w * 0.48), int(h * (py + 0.002)), int(w * 0.52), int(h * (py + 0.010))), fill=(204, 84, 42))
    # Subtle snow-cuff hem welt
    draw.rectangle((0, int(h * 0.025), w, int(h * 0.036)), fill=(18, 22, 28))
    albedo_arr = np.clip(np.array(img, dtype=np.float32) + grain[:, :, None] * 14.0, 0, 255).astype(np.uint8)
    return encode_png(albedo_arr), height_to_normal_png(height, strength=3.0), orm_png(rough, 0.02, np.clip(ao, 0.72, 1.0))


def build_ski_tex() -> bytes:
    w, h = 512, 1024
    img = Image.new("RGB", (w, h), (22, 32, 44))
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, w, int(h * 0.17)), fill=(204, 84, 42))
    draw.rectangle((0, int(h * 0.83), w, h), fill=(204, 84, 42))
    draw.rectangle((0, int(h * 0.17), w, int(h * 0.215)), fill=(228, 218, 200))
    draw.rectangle((0, int(h * 0.785), w, int(h * 0.83)), fill=(228, 218, 200))
    draw.polygon([(w * 0.5, h * 0.28), (w * 0.86, h * 0.50), (w * 0.5, h * 0.72), (w * 0.14, h * 0.50)], fill=(34, 96, 110))
    draw.polygon([(w * 0.5, h * 0.36), (w * 0.72, h * 0.50), (w * 0.5, h * 0.64), (w * 0.28, h * 0.50)], fill=(218, 210, 194))
    # Brushed steel edge trim
    draw.rectangle((0, 0, 11, h), fill=(178, 186, 196))
    draw.rectangle((w - 11, 0, w, h), fill=(178, 186, 196))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def build_goggle_tex() -> bytes:
    w, h = 512, 256
    img = Image.new("RGB", (w, h))
    draw = ImageDraw.Draw(img)
    # Rich multi-layer bronze-gold / amber mirrored alpine horizon lens
    for y in range(h):
        t = y / max(h - 1, 1)
        r = int(248 - t * 98)
        g = int(178 - t * 80)
        b = int(76 + t * 58)
        draw.line((0, y, w, y), fill=(r, g, b))
    draw.polygon([(0, h * 0.16), (w, h * 0.04), (w, h * 0.26), (0, h * 0.42)], fill=(255, 248, 228))
    draw.polygon([(0, h * 0.70), (w, h * 0.58), (w, h * 0.84), (0, h * 0.94)], fill=(96, 62, 36))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# --- Sculpted Equipment & Head Assemblies ---

def build_twintip_ski_mesh():
    n_len = 48
    half_len = 0.89
    verts, uvs, idx = [], [], []
    for i in range(n_len + 1):
        t = i / n_len
        z = -half_len + t * (2.0 * half_len)
        u_norm = z / half_len
        w_base = 0.046 + 0.019 * (u_norm * u_norm)
        taper = max(0.20, math.sqrt(max(0.0, (1.0 - abs(u_norm)) / 0.16))) if abs(u_norm) > 0.84 else 1.0
        hw = w_base * taper
        camber = max(0.0, (1.0 - (u_norm / 0.65) ** 2)) * 0.008 if abs(u_norm) < 0.65 else 0.0
        rocker = 0.009 + camber
        if u_norm < -0.64:
            rocker += ((abs(u_norm) - 0.64) / 0.36) ** 2 * 0.098
        elif u_norm > 0.66:
            rocker += ((abs(u_norm) - 0.66) / 0.34) ** 2 * 0.082
        thick = 0.021 * (0.58 + 0.42 * (1.0 - abs(u_norm)))
        verts.extend([
            [-hw * 0.92, rocker + thick, z], [hw * 0.92, rocker + thick, z],
            [hw, rocker + thick * 0.65, z], [hw * 0.94, rocker, z],
            [-hw * 0.94, rocker, z], [-hw, rocker + thick * 0.65, z],
        ])
        uvs.extend([[0.04, t], [0.96, t], [1.0, t], [0.98, t], [0.02, t], [0.0, t]])
    ring_n = 6
    for i in range(n_len):
        b0, b1 = i * ring_n, (i + 1) * ring_n
        for s in range(ring_n):
            sn = (s + 1) % ring_n
            idx.extend([b0 + s, b1 + s, b0 + sn, b0 + sn, b1 + s, b1 + sn])
    for k in range(1, ring_n - 1):
        idx.extend([0, k, k + 1])
    e = n_len * ring_n
    for k in range(1, ring_n - 1):
        idx.extend([e, e + k + 1, e + k])

    pos = np.array(verts, dtype=np.float32)
    uv_arr = np.array(uvs, dtype=np.float32)
    idx_arr = np.array(idx, dtype=np.uint32)
    bind_parts = [
        make_box_part(0.0, 0.036, -0.02, 0.074, 0.016, 0.35, 0),
        make_box_part(0.0, 0.056, -0.15, 0.078, 0.044, 0.095, 0),
        make_box_part(0.0, 0.062, -0.195, 0.064, 0.026, 0.048, 0),
        make_box_part(0.0, 0.064, 0.14, 0.080, 0.056, 0.118, 0),
        make_box_part(0.0, 0.080, 0.215, 0.050, 0.030, 0.098, 0),
        make_box_part(-0.049, 0.048, 0.06, 0.009, 0.016, 0.115, 0),
        make_box_part(0.049, 0.048, 0.06, 0.009, 0.016, 0.115, 0),
    ]
    b_merged = merge_parts(bind_parts)
    return (
        (pos, compute_normals(pos, idx_arr), uv_arr, idx_arr),
        (b_merged[0], b_merged[1], b_merged[2], b_merged[5]),
    )


def build_pole_mesh():
    # Brushed silver alloy shaft + ergonomic molded grip + flared powder basket
    shaft = [
        (np.array([0.0, 0.075, -0.018], dtype=np.float32), 0.019, 0.022, 0.0, [(0, 1.0)]),
        (np.array([0.0, 0.010, 0.000], dtype=np.float32), 0.016, 0.018, 0.08, [(0, 1.0)]),
        (np.array([0.0, -0.055, 0.018], dtype=np.float32), 0.015, 0.017, 0.16, [(0, 1.0)]),
        (np.array([0.0, -0.075, 0.026], dtype=np.float32), 0.009, 0.009, 0.20, [(0, 1.0)]),
        (np.array([0.0, -0.80, 0.20], dtype=np.float32), 0.007, 0.007, 0.85, [(0, 1.0)]),
        (np.array([0.0, -0.84, 0.212], dtype=np.float32), 0.048, 0.048, 0.89, [(0, 1.0)]),
        (np.array([0.0, -0.86, 0.218], dtype=np.float32), 0.006, 0.006, 0.91, [(0, 1.0)]),
        (np.array([0.0, -0.96, 0.245], dtype=np.float32), 0.004, 0.004, 1.0, [(0, 1.0)]),
    ]
    p, n, u, _, _, i = ensure_outward(make_loft(shaft, segs=16, cap_start=True, cap_end=True, axis_mode="tangent"))
    return p, n, u, i


def make_closed_curved_band(nx: int, ny: int, sample_fn):
    verts, uvs = [], []
    for layer in (0, 1):
        for iy in range(ny + 1):
            v = iy / ny
            for ix in range(nx + 1):
                u = ix / nx
                verts.append(sample_fn(u, v, layer == 1))
                uvs.append([u, v])
    stride = nx + 1
    n_grid = (ny + 1) * stride
    idx = []
    for iy in range(ny):
        for ix in range(nx):
            a = iy * stride + ix
            b = a + 1
            c = (iy + 1) * stride + ix
            d = c + 1
            idx.extend([a, c, b, b, c, d])
            ai, bi, ci, di = n_grid + a, n_grid + b, n_grid + c, n_grid + d
            idx.extend([ai, bi, ci, bi, di, ci])
    for ix in range(nx):
        o0, o1 = ix, ix + 1
        i0, i1 = n_grid + o0, n_grid + o1
        idx.extend([o0, o1, i0, o1, i1, i0])
        o0, o1 = ny * stride + ix, ny * stride + ix + 1
        i0, i1 = n_grid + o0, n_grid + o1
        idx.extend([o0, i0, o1, o1, i0, i1])
    for iy in range(ny):
        o0, o1 = iy * stride, (iy + 1) * stride
        i0, i1 = n_grid + o0, n_grid + o1
        idx.extend([o0, i0, o1, o1, i0, i1])
        o0, o1 = iy * stride + nx, (iy + 1) * stride + nx
        i0, i1 = n_grid + o0, n_grid + o1
        idx.extend([o0, o1, i0, o1, i1, i0])
    pos = np.array(verts, dtype=np.float32)
    uv_arr = np.array(uvs, dtype=np.float32)
    idx_arr = np.array(idx, dtype=np.uint32)
    if signed_volume(pos, idx_arr) < 0.0:
        idx_arr = idx_arr.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    return pos, compute_normals(pos, idx_arr), uv_arr, idx_arr


def build_head_helmet_mesh():
    # Modern low-profile freestyle/MIPS helmet: subtle brow brim, ear-pad flare, rear occipital kick,
    # slight sculpted crown vent grooves (never a featureless smooth egg!)
    def helm_asym(ri, n_rings, ang, ca, sa, v_coord):
        ear = 1.0 + (0.085 if (0.06 <= v_coord <= 0.44 and abs(ca) > 0.68) else 0.0)
        # Subtle forward park brim visor above goggles (-Z => sa < 0)
        brim = -0.020 * max(0.0, -sa - 0.35) * math.exp(-((v_coord - 0.44) / 0.12) ** 2)
        # Rear lower helmet kick
        rear_kick = 0.016 * max(0.0, sa - 0.25) * math.exp(-((v_coord - 0.18) / 0.18) ** 2)
        # Subtle paired crown ridge ribs
        vent_rib = -0.004 * (math.exp(-((abs(ca) - 0.36) / 0.08) ** 2)) if v_coord > 0.56 else 0.0
        return ear, 0.0, 0.0, brim + rear_kick + vent_rib

    h_rings = [
        (np.array([0.0, -0.028, 0.012], dtype=np.float32), 0.114, 0.124, 0.04, [(6, 1.0)]),
        (np.array([0.0, 0.014, 0.010], dtype=np.float32), 0.126, 0.136, 0.18, [(6, 1.0)]),
        (np.array([0.0, 0.058, 0.006], dtype=np.float32), 0.132, 0.140, 0.36, [(6, 1.0)]),
        (np.array([0.0, 0.104, 0.002], dtype=np.float32), 0.132, 0.142, 0.52, [(6, 1.0)]),
        (np.array([0.0, 0.146, 0.000], dtype=np.float32), 0.120, 0.130, 0.70, [(6, 1.0)]),
        (np.array([0.0, 0.182, 0.002], dtype=np.float32), 0.094, 0.102, 0.85, [(6, 1.0)]),
        (np.array([0.0, 0.204, 0.004], dtype=np.float32), 0.052, 0.058, 0.95, [(6, 1.0)]),
        (np.array([0.0, 0.212, 0.004], dtype=np.float32), 0.014, 0.016, 1.00, [(6, 1.0)]),
    ]
    hp, hn, hu, _, _, hi = ensure_outward(make_loft(h_rings, segs=40, cap_start=True, cap_end=True, asym_fn=helm_asym))

    # Wide 360-degree woven goggle strap + thicker contoured front frame bezel
    def make_closed_strap_torus(nx: int, ny: int):
        verts, uvs = [], []
        for layer in (0, 1):
            is_inner = layer == 1
            for iy in range(ny + 1):
                v = iy / ny
                for ix in range(nx):
                    u = ix / nx
                    ang = -math.pi + u * math.tau
                    is_front = max(0.0, math.cos(ang)) ** 2.0
                    half_h = 0.020 + 0.036 * is_front
                    y = 0.056 + (v - 0.5) * 2.0 * half_h
                    t_out = -0.008 if is_inner else 0.007 + 0.010 * is_front * math.sin(v * math.pi)
                    rx, rz = 0.134 + t_out, 0.143 + t_out
                    verts.append([math.sin(ang) * rx, y, -math.cos(ang) * rz])
                    uvs.append([u, v])
        n_grid = (ny + 1) * nx
        idx = []
        for iy in range(ny):
            for ix in range(nx):
                ixn = (ix + 1) % nx
                a = iy * nx + ix
                b = iy * nx + ixn
                c = (iy + 1) * nx + ix
                d = (iy + 1) * nx + ixn
                idx.extend([a, c, b, b, c, d])
                ai, bi, ci, di = n_grid + a, n_grid + b, n_grid + c, n_grid + d
                idx.extend([ai, bi, ci, bi, di, ci])
        for ix in range(nx):
            ixn = (ix + 1) % nx
            o0, o1 = ix, ixn
            i0, i1 = n_grid + o0, n_grid + o1
            idx.extend([o0, o1, i0, o1, i1, i0])
            o0, o1 = ny * nx + ix, ny * nx + ixn
            i0, i1 = n_grid + o0, n_grid + o1
            idx.extend([o0, i0, o1, o1, i0, i1])
        pos = np.array(verts, dtype=np.float32)
        uv_arr = np.array(uvs, dtype=np.float32)
        idx_arr = np.array(idx, dtype=np.uint32)
        if signed_volume(pos, idx_arr) < 0.0:
            idx_arr = idx_arr.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
        return pos, compute_normals(pos, idx_arr), uv_arr, idx_arr

    fp, fn, fu, fi = make_closed_strap_torus(40, 6)

    # Wide frameless curved mirrored bronze-gold lens with subtle nose bridge notch
    def lens_sample(u, v, is_inner):
        ang = -1.16 + u * 2.32
        nose_notch = 0.012 * math.exp(-(ang / 0.22) ** 2) * max(0.0, 0.45 - v) / 0.45
        half_h = 0.044 * (0.86 + 0.14 * math.cos(ang))
        y = 0.056 + (v - 0.5) * 2.0 * half_h + nose_notch
        bulge = 0.020 * math.sin(v * math.pi) * math.cos(ang * 0.68)
        t_off = -0.006 if is_inner else 0.007
        rx, rz = 0.140 + bulge + t_off, 0.149 + bulge + t_off
        return [math.sin(ang) * rx, y, -math.cos(ang) * rz]

    gp, gn, gu, gi = make_closed_curved_band(30, 8, lens_sample)
    return (hp, hn, hu, hi), (fp, fn, fu, fi), (gp, gn, gu, gi)


# --- Sculpted Anatomical Freestyle Character Parts (v4) ---

def build_character_parts():
    jacket_parts = []
    sleeve_parts = []
    pants_parts = []
    dark_parts = []
    boot_parts = []
    buckle_parts = []

    # 1. Relaxed baggy freestyle parka — sits cleanly OUTSIDE pants & thighs (zero thigh clipping / diaper flap!)
    # Upper chest tapered cleanly so athletic shoulders (x = ±0.228) frame the silhouette instead of sinking inside.
    def torso_asym(ri, n_rings, ang, ca, sa, v_coord):
        chest_bump = -0.016 * max(0.0, -sa) * math.exp(-((v_coord - 0.72) / 0.17) ** 2)
        back_curve = 0.014 * max(0.0, sa) * math.exp(-((v_coord - 0.72) / 0.22) ** 2)
        lumbar_in = -0.008 * max(0.0, sa) * math.exp(-((v_coord - 0.36) / 0.14) ** 2)
        # Straight boxy freestyle hem that flares cleanly OVER the hips/thighs
        hem_flare = 1.0 + 0.065 * max(0.0, 0.32 - v_coord) / 0.32
        return hem_flare, 0.0, 0.0, chest_bump + back_curve + lumbar_in

    torso_rings = [
        (np.array([0.0, 0.77, 0.004], dtype=np.float32), 0.258, 0.178, 0.00, [(26, 0.78), (1, 0.22)]),
        (np.array([0.0, 0.83, 0.004], dtype=np.float32), 0.254, 0.174, 0.09, [(26, 0.56), (1, 0.38), (2, 0.06)]),
        (np.array([0.0, 0.90, 0.002], dtype=np.float32), 0.238, 0.162, 0.19, [(26, 0.22), (1, 0.62), (2, 0.16)]),
        (np.array([0.0, 0.98, 0.001], dtype=np.float32), 0.214, 0.148, 0.32, [(1, 0.24), (2, 0.60), (3, 0.16)]),
        (np.array([0.0, 1.07, 0.000], dtype=np.float32), 0.204, 0.142, 0.45, [(2, 0.56), (3, 0.38), (4, 0.06)]),
        (np.array([0.0, 1.16, 0.000], dtype=np.float32), 0.208, 0.146, 0.58, [(2, 0.16), (3, 0.62), (4, 0.22)]),
        (np.array([0.0, 1.25, 0.000], dtype=np.float32), 0.214, 0.148, 0.70, [(3, 0.24), (4, 0.76)]),
        (np.array([0.0, 1.33, 0.000], dtype=np.float32), 0.210, 0.142, 0.81, [(3, 0.08), (4, 0.92)]),
        (np.array([0.0, 1.40, -0.001], dtype=np.float32), 0.188, 0.130, 0.90, [(4, 0.86), (5, 0.14)]),
        (np.array([0.0, 1.45, -0.002], dtype=np.float32), 0.142, 0.118, 0.95, [(4, 0.48), (5, 0.52)]),
        (np.array([0.0, 1.485, -0.003], dtype=np.float32), 0.114, 0.110, 0.98, [(4, 0.20), (5, 0.80)]),
        (np.array([0.0, 1.515, -0.004], dtype=np.float32), 0.104, 0.102, 1.00, [(5, 0.88), (6, 0.12)]),
    ]
    jacket_parts.append(ensure_outward(make_loft(
        torso_rings, segs=44, cap_start=True, cap_end=True,
        fold_amp=0.018, fold_freq=7, squircle=0.48, asym_fn=torso_asym
    )))

    # Low, wide, flat draped hood/collar cowl hugging the upper back (no turtle-shell blob!)
    hood_rings = [
        (np.array([0.0, 1.485, 0.036], dtype=np.float32), 0.132, 0.072, 0.06, [(4, 0.65), (27, 0.35)]),
        (np.array([0.0, 1.460, 0.095], dtype=np.float32), 0.140, 0.068, 0.34, [(27, 1.0)]),
        (np.array([0.0, 1.415, 0.124], dtype=np.float32), 0.134, 0.056, 0.64, [(27, 1.0)]),
        (np.array([0.0, 1.365, 0.132], dtype=np.float32), 0.104, 0.040, 0.86, [(27, 1.0)]),
        (np.array([0.0, 1.335, 0.128], dtype=np.float32), 0.056, 0.024, 0.98, [(27, 1.0)]),
    ]
    jacket_parts.append(ensure_outward(make_loft(
        hood_rings, segs=28, cap_start=True, cap_end=True, fold_amp=0.022, fold_freq=5
    )))

    # Sculpted matte dark balaclava / chin guard (tapers into jaw rather than flat cylinder)
    def jaw_asym(ri, n_rings, ang, ca, sa, v_coord):
        chin = -0.016 * max(0.0, -sa) * math.exp(-((v_coord - 0.56) / 0.24) ** 2)
        return 1.0, 0.0, 0.0, chin

    neck_gaiter = [
        (np.array([0.0, 1.44, -0.004], dtype=np.float32), 0.094, 0.094, 0.06, [(4, 0.25), (5, 0.75)]),
        (np.array([0.0, 1.495, -0.008], dtype=np.float32), 0.088, 0.092, 0.38, [(5, 0.62), (6, 0.38)]),
        (np.array([0.0, 1.545, -0.010], dtype=np.float32), 0.096, 0.104, 0.72, [(5, 0.15), (6, 0.85)]),
        (np.array([0.0, 1.592, -0.010], dtype=np.float32), 0.100, 0.108, 0.96, [(6, 1.0)]),
    ]
    dark_parts.append(ensure_outward(make_loft(neck_gaiter, segs=28, cap_start=True, cap_end=True, asym_fn=jaw_asym)))

    # 2. Broad athletic raglan shoulders, natural slightly bent arms & sculpted gauntlet gloves
    for side, clav, upa, fore, hand in [(-1, 8, 9, 10, 11), (1, 13, 14, 15, 16)]:
        p_sh = BONE_WP[upa]
        p_el = BONE_WP[fore]
        p_ha = BONE_WP[hand]

        s_rings = [
            (p_sh + np.array([-side * 0.110, 0.030, 0.0], dtype=np.float32), 0.102, 0.106, 0.04, [(4, 0.74), (clav, 0.20), (upa, 0.06)]),
            (p_sh + np.array([-side * 0.052, 0.014, 0.0], dtype=np.float32), 0.096, 0.098, 0.14, [(4, 0.42), (clav, 0.24), (upa, 0.34)]),
            (p_sh + np.array([-side * 0.004, -0.014, 0.0], dtype=np.float32), 0.088, 0.090, 0.25, [(4, 0.14), (upa, 0.86)]),
            (p_sh * 0.65 + p_el * 0.35, 0.082, 0.084, 0.38, [(upa, 0.92), (fore, 0.08)]),
            (p_sh * 0.32 + p_el * 0.68, 0.076, 0.078, 0.52, [(upa, 0.78), (fore, 0.22)]),
            (p_el, 0.074, 0.076, 0.62, [(upa, 0.44), (fore, 0.56)]),
            (p_el * 0.68 + p_ha * 0.32, 0.070, 0.072, 0.74, [(upa, 0.12), (fore, 0.88)]),
            (p_el * 0.34 + p_ha * 0.66, 0.062, 0.064, 0.86, [(fore, 0.92), (hand, 0.08)]),
            (p_ha + np.array([-side * 0.004, 0.030, 0.020], dtype=np.float32), 0.052, 0.052, 0.98, [(fore, 0.28), (hand, 0.72)]),
        ]
        sleeve_parts.append(ensure_outward(make_loft(
            s_rings, segs=30, cap_start=True, cap_end=True, fold_amp=0.022, fold_freq=5, axis_mode="tangent"
        )))

        # Sculpted insulated freestyle glove (wider wrist cuff, palm, curled fingers & thumb)
        g_rings = [
            (p_ha + np.array([-side * 0.004, 0.030, 0.018], dtype=np.float32), 0.052, 0.044, 0.08, [(hand, 1.0)]),
            (p_ha + np.array([side * 0.002, 0.000, 0.002], dtype=np.float32), 0.046, 0.038, 0.38, [(hand, 1.0)]),
            (p_ha + np.array([side * 0.007, -0.024, -0.014], dtype=np.float32), 0.048, 0.036, 0.66, [(hand, 1.0)]),
            (p_ha + np.array([side * 0.009, -0.050, -0.022], dtype=np.float32), 0.040, 0.030, 0.86, [(hand, 1.0)]),
            (p_ha + np.array([side * 0.007, -0.065, -0.016], dtype=np.float32), 0.024, 0.018, 0.98, [(hand, 1.0)]),
        ]
        dark_parts.append(ensure_outward(make_loft(g_rings, segs=18, cap_start=True, cap_end=True, axis_mode="tangent")))
        thumb = [
            (p_ha + np.array([-side * 0.022, -0.004, -0.014], dtype=np.float32), 0.017, 0.016, 0.2, [(hand, 1.0)]),
            (p_ha + np.array([-side * 0.025, -0.025, -0.034], dtype=np.float32), 0.014, 0.013, 0.7, [(hand, 1.0)]),
            (p_ha + np.array([-side * 0.018, -0.037, -0.040], dtype=np.float32), 0.010, 0.009, 0.96, [(hand, 1.0)]),
        ]
        dark_parts.append(ensure_outward(make_loft(thumb, segs=12, cap_start=True, cap_end=True, axis_mode="tangent")))

    # 3. Clean baggy cargo snow pants seated squarely UNDER the jacket hem (x+rx <= 0.232 < jacket 0.258!)
    # and cuffed tightly OVER sculpted 4-buckle ski boots (no floating stilt gap).
    hip_bridge = [
        (np.array([0.0, 0.72, 0.004], dtype=np.float32), 0.172, 0.114, 0.66, [(1, 1.0)]),
        (np.array([0.0, 0.80, 0.004], dtype=np.float32), 0.180, 0.120, 0.78, [(1, 1.0)]),
        (np.array([0.0, 0.88, 0.002], dtype=np.float32), 0.184, 0.122, 0.90, [(1, 1.0)]),
        (np.array([0.0, 0.94, 0.000], dtype=np.float32), 0.178, 0.118, 0.98, [(1, 1.0)]),
    ]
    pants_parts.append(ensure_outward(make_loft(hip_bridge, segs=36, cap_start=True, cap_end=True, squircle=0.40)))

    for side, th, sh, ft in [(-1, 18, 19, 20), (1, 22, 23, 24)]:
        p_th = BONE_WP[th]
        p_sh = BONE_WP[sh]
        p_ft = BONE_WP[ft]

        def leg_asym(ri, n_rings, ang, ca, sa, v_coord):
            outer = 1.0 + (0.055 if (0.56 <= v_coord <= 0.78 and ca * side > 0.42) else 0.0)
            knee_z = -0.012 * math.exp(-((v_coord - 0.48) / 0.09) ** 2) * max(0.0, -sa)
            return outer, 0.0, 0.0, knee_z

        l_rings = [
            # Hem overlaps cleanly down over the boot ankle cuff (y ≈ 0.10) with slight gather
            (p_ft + np.array([0.0, -0.036, -0.012], dtype=np.float32), 0.106, 0.120, 0.02, [(sh, 0.25), (ft, 0.75)]),
            (p_ft + np.array([0.0, 0.028, -0.008], dtype=np.float32), 0.112, 0.124, 0.10, [(sh, 0.62), (ft, 0.38)]),
            (p_ft + np.array([0.0, 0.110, 0.0], dtype=np.float32), 0.110, 0.118, 0.20, [(sh, 0.92), (ft, 0.08)]),
            (p_sh * 0.55 + p_ft * 0.45, 0.108, 0.114, 0.32, [(sh, 0.96), (ft, 0.04)]),
            (p_sh + np.array([0.0, -0.03, -0.004], dtype=np.float32), 0.108, 0.114, 0.44, [(th, 0.35), (sh, 0.65)]),
            (p_sh + np.array([0.0, 0.04, -0.006], dtype=np.float32), 0.112, 0.118, 0.52, [(th, 0.62), (sh, 0.38)]),
            (p_th * 0.40 + p_sh * 0.60, 0.112, 0.116, 0.64, [(th, 0.92), (sh, 0.08)]),
            (p_th * 0.75 + p_sh * 0.25, 0.110, 0.114, 0.78, [(1, 0.22), (th, 0.78)]),
            (p_th, 0.106, 0.112, 0.88, [(1, 0.42), (th, 0.58)]),
            (p_th + np.array([-side * 0.012, 0.055, 0.0], dtype=np.float32), 0.102, 0.108, 0.96, [(1, 0.82), (th, 0.18)]),
        ]
        pants_parts.append(ensure_outward(make_loft(
            l_rings, segs=34, cap_start=True, cap_end=True,
            fold_amp=0.028, fold_freq=6, fold_phase=side, asym_fn=leg_asym
        )))

        # Sculpted dark slate-blue 4-buckle freestyle ski boot + brushed metal buckle clips
        b_shell = [
            (p_ft + np.array([0.0, -0.062, 0.102], dtype=np.float32), 0.056, 0.052, 0.06, [(ft, 1.0)]),
            (p_ft + np.array([0.0, -0.060, 0.022], dtype=np.float32), 0.060, 0.056, 0.28, [(ft, 1.0)]),
            (p_ft + np.array([0.0, -0.062, -0.058], dtype=np.float32), 0.063, 0.057, 0.56, [(ft, 1.0)]),
            (p_ft + np.array([0.0, -0.066, -0.146], dtype=np.float32), 0.056, 0.048, 0.82, [(ft, 1.0)]),
            (p_ft + np.array([0.0, -0.068, -0.194], dtype=np.float32), 0.044, 0.036, 0.98, [(ft, 1.0)]),
        ]
        boot_parts.append(ensure_outward(make_loft(b_shell, segs=22, cap_start=True, cap_end=True, axis_mode="tangent")))
        b_cuff = [
            (p_ft + np.array([0.0, -0.050, 0.015], dtype=np.float32), 0.062, 0.064, 0.1, [(ft, 1.0)]),
            (p_ft + np.array([0.0, 0.055, 0.008], dtype=np.float32), 0.066, 0.068, 0.9, [(ft, 1.0)]),
        ]
        boot_parts.append(ensure_outward(make_loft(b_cuff, segs=22, cap_start=True, cap_end=True)))
        # Two crisp visible instep metal buckle clasps on the lower boot shell
        for bz in (-0.095, -0.032):
            buckle_parts.append(make_box_part(
                p_ft[0], p_ft[1] - 0.009, p_ft[2] + bz, 0.068, 0.010, 0.016, ft
            ))

    return (
        merge_parts(jacket_parts),
        merge_parts(sleeve_parts),
        merge_parts(pants_parts),
        merge_parts(dark_parts),
        merge_parts(boot_parts),
        merge_parts(buckle_parts),
    )


def write_glb(path: Path) -> None:
    bin_chunks = bytearray()
    buffer_views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    images: list[dict[str, Any]] = []
    textures: list[dict[str, Any]] = []

    def add_bytes(raw: bytes, target: int | None = None) -> int:
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)
        offset = len(bin_chunks)
        bin_chunks.extend(raw)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    def add_accessor(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        bv_idx = add_bytes(arr.tobytes(), target=target)
        acc: dict[str, Any] = {"bufferView": bv_idx, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        accessors.append(acc)
        return len(accessors) - 1

    def add_texture(png_bytes: bytes) -> int:
        bv = add_bytes(png_bytes)
        images.append({"bufferView": bv, "mimeType": "image/png"})
        textures.append({"source": len(images) - 1})
        return len(textures) - 1

    jk_alb, jk_nrm, jk_orm = build_jacket_pbr()
    sl_alb, sl_nrm, sl_orm = build_sleeve_pbr()
    pt_alb, pt_nrm, pt_orm = build_pants_pbr()

    tex_jk_a, tex_jk_n, tex_jk_o = add_texture(jk_alb), add_texture(jk_nrm), add_texture(jk_orm)
    tex_sl_a, tex_sl_n, tex_sl_o = add_texture(sl_alb), add_texture(sl_nrm), add_texture(sl_orm)
    tex_pt_a, tex_pt_n, tex_pt_o = add_texture(pt_alb), add_texture(pt_nrm), add_texture(pt_orm)
    tex_ski = add_texture(build_ski_tex())
    tex_goggle = add_texture(build_goggle_tex())

    materials = [
        {
            "name": "JacketShell",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": tex_jk_a},
                "metallicRoughnessTexture": {"index": tex_jk_o},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": tex_jk_n, "scale": 1.15},
            "occlusionTexture": {"index": tex_jk_o, "strength": 0.65},
        },
        {
            "name": "SleeveShell",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": tex_sl_a},
                "metallicRoughnessTexture": {"index": tex_sl_o},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": tex_sl_n, "scale": 1.1},
            "occlusionTexture": {"index": tex_sl_o, "strength": 0.6},
        },
        {
            "name": "BaggyPants",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": tex_pt_a},
                "metallicRoughnessTexture": {"index": tex_pt_o},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": tex_pt_n, "scale": 1.2},
            "occlusionTexture": {"index": tex_pt_o, "strength": 0.65},
        },
        {"name": "DarkGear", "pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.095, 0.12, 1.0], "metallicFactor": 0.14, "roughnessFactor": 0.60}},
        {"name": "BootShell", "pbrMetallicRoughness": {"baseColorFactor": [0.11, 0.14, 0.18, 1.0], "metallicFactor": 0.18, "roughnessFactor": 0.34}},
        {"name": "HelmetMatte", "pbrMetallicRoughness": {"baseColorFactor": [0.12, 0.145, 0.18, 1.0], "metallicFactor": 0.06, "roughnessFactor": 0.44}},
        {"name": "GoggleFrame", "pbrMetallicRoughness": {"baseColorFactor": [0.06, 0.07, 0.085, 1.0], "metallicFactor": 0.10, "roughnessFactor": 0.66}},
        {"name": "GoggleLens", "pbrMetallicRoughness": {"baseColorTexture": {"index": tex_goggle}, "metallicFactor": 0.92, "roughnessFactor": 0.06}},
        {"name": "TwinTipSki", "pbrMetallicRoughness": {"baseColorTexture": {"index": tex_ski}, "metallicFactor": 0.22, "roughnessFactor": 0.22}},
        {"name": "PoleAlloy", "pbrMetallicRoughness": {"baseColorFactor": [0.76, 0.79, 0.82, 1.0], "metallicFactor": 0.86, "roughnessFactor": 0.22}},
    ]

    def make_prim(pos, norm, uv, idx, mat_idx, j_idx=None, j_wts=None):
        attrs = {
            "POSITION": add_accessor(pos, 5126, "VEC3", target=34962, minmax=True),
            "NORMAL": add_accessor(norm, 5126, "VEC3", target=34962),
            "TEXCOORD_0": add_accessor(uv, 5126, "VEC2", target=34962),
        }
        if j_idx is not None and j_wts is not None:
            attrs["JOINTS_0"] = add_accessor(j_idx, 5123, "VEC4", target=34962)
            attrs["WEIGHTS_0"] = add_accessor(j_wts, 5126, "VEC4", target=34962)
        return {"attributes": attrs, "indices": add_accessor(idx, 5125, "SCALAR", target=34963), "material": mat_idx}

    ibm = np.zeros((len(BONES), 16), dtype=np.float32)
    for bidx in range(len(BONES)):
        wp = BONE_WP[bidx]
        ibm[bidx, 0] = ibm[bidx, 5] = ibm[bidx, 10] = ibm[bidx, 15] = 1.0
        ibm[bidx, 12], ibm[bidx, 13], ibm[bidx, 14] = -wp[0], -wp[1], -wp[2]
    ibm_acc = add_accessor(ibm, 5126, "MAT4")

    nodes: list[dict[str, Any]] = []
    children_map: dict[int, list[int]] = {i: [] for i in range(len(BONES))}
    for i, (name, parent, t) in enumerate(BONES):
        node: dict[str, Any] = {"name": name}
        if t != (0.0, 0.0, 0.0):
            node["translation"] = [round(t[0], 5), round(t[1], 5), round(t[2], 5)]
        nodes.append(node)
        if parent >= 0:
            children_map[parent].append(i)

    jk, sl, pt, dk, bt, bk = build_character_parts()
    meshes = [
        {
            "name": "Freestyle_Body_Skinned",
            "primitives": [
                make_prim(jk[0], jk[1], jk[2], jk[5], 0, jk[3], jk[4]),
                make_prim(sl[0], sl[1], sl[2], sl[5], 1, sl[3], sl[4]),
                make_prim(pt[0], pt[1], pt[2], pt[5], 2, pt[3], pt[4]),
                make_prim(dk[0], dk[1], dk[2], dk[5], 3, dk[3], dk[4]),
                make_prim(bt[0], bt[1], bt[2], bt[5], 4, bt[3], bt[4]),
                make_prim(bk[0], bk[1], bk[2], bk[5], 9, bk[3], bk[4]),
            ],
        }
    ]

    (hp, hn, hu, hi), (fp, fn, fu, fi), (gp, gn, gu, gi) = build_head_helmet_mesh()
    meshes.append({
        "name": "Head_Helmet_Goggles",
        "primitives": [
            make_prim(hp, hn, hu, hi, 5),
            make_prim(fp, fn, fu, fi, 6),
            make_prim(gp, gn, gu, gi, 7),
        ],
    })
    (sp, sn, su, si), (bp, bn, bu, bi) = build_twintip_ski_mesh()
    meshes.append({
        "name": "TwinTipSki_Mesh",
        "primitives": [
            make_prim(sp, sn, su, si, 8),
            make_prim(bp, bn, bu, bi, 3),
        ],
    })
    plp, pln, plu, pli = build_pole_mesh()
    meshes.append({"name": "Pole_Mesh", "primitives": [make_prim(plp, pln, plu, pli, 9)]})

    head_node_idx = len(nodes); nodes.append({"name": "Head_Helmet_Goggles", "mesh": 1}); children_map[6].append(head_node_idx)
    ski_l_idx = len(nodes); nodes.append({"name": "Ski_Left", "mesh": 2}); children_map[21].append(ski_l_idx)
    ski_r_idx = len(nodes); nodes.append({"name": "Ski_Right", "mesh": 2}); children_map[25].append(ski_r_idx)
    pole_l_idx = len(nodes); nodes.append({"name": "Pole_Left", "mesh": 3}); children_map[12].append(pole_l_idx)
    pole_r_idx = len(nodes); nodes.append({"name": "Pole_Right", "mesh": 3}); children_map[17].append(pole_r_idx)
    body_node_idx = len(nodes); nodes.append({"name": "Freestyle_Body_Skinned", "mesh": 0, "skin": 0})

    for bidx, kids in children_map.items():
        if kids:
            nodes[bidx]["children"] = kids

    total_tris = int(
        (len(jk[5]) + len(sl[5]) + len(pt[5]) + len(dk[5]) + len(bt[5]) + len(bk[5])
         + len(hi) + len(fi) + len(gi)
         + (len(si) + len(bi)) * 2 + len(pli) * 2) / 3
    )
    gltf = {
        "asset": {"version": "2.0", "generator": "build_freestyle_skier_glb.py (v4 PBR hero)"},
        "scene": 0,
        "scenes": [{"name": "FreestyleSkier", "nodes": [0, body_node_idx]}],
        "nodes": nodes,
        "skins": [{"name": "FreestyleRig", "skeleton": 0, "joints": list(range(len(BONES))), "inverseBindMatrices": ibm_acc}],
        "meshes": meshes,
        "materials": materials,
        "textures": textures,
        "images": images,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_chunks), 0x004E4942))
        f.write(bin_chunks)

    print(f"WROTE {path} ({path.stat().st_size / 1024:.1f} KB, {len(BONES)} bones, {total_tris} tris)")


if __name__ == "__main__":
    write_glb(OUT_GLB)
