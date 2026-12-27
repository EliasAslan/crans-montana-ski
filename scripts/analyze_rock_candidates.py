"""Analyze real SWISSIMAGE 2m bare-rock spectral signatures vs old slope/convexity rock rules.
Saves visual QA overlay: reports/prototype_qa/05_rock_placement_qa.png
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PROTO_IN = ROOT / "data" / "processed" / "prototype_corridor"
TIER1 = ROOT / "data" / "processed" / "tier1"
OUT_QA = ROOT / "reports" / "prototype_qa" / "05_rock_placement_qa.png"

MIN_E, MAX_E = 2602000.0, 2605000.0
MIN_N, MAX_N = 1129000.0, 1133000.0
WIDTH_PX, HEIGHT_PX, CELL_M = 1500, 2000, 2.0


def main() -> None:
    coords = json.loads((ROOT / "config" / "world_coords.json").read_text(encoding="utf-8"))
    e0, n0, z0 = float(coords["originLV95"]["E0"]), float(coords["originLV95"]["N0"]), float(coords["originLV95"]["Z0"])
    min_x, min_z = MIN_E - e0, -(MAX_N - n0)

    with rasterio.open(PROTO_IN / "dtm_2m.tif") as s:
        dtm = s.read(1).astype(np.float32)
    with rasterio.open(PROTO_IN / "swissimage_2m.tif") as s:
        ortho = np.transpose(s.read([1, 2, 3]), (1, 2, 0)).astype(np.uint8)
    tlm_rgb = np.asarray(Image.open(PROTO_IN / "forest_mask_tlm_2m.png").convert("RGB"))
    tlm_dense = tlm_rgb[:, :, 0] > 127

    gy, gx = np.gradient(dtm, CELL_M)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)

    # OSM bare_rock / scree polygons inside corridor
    fp = json.loads((TIER1 / "forest_polygons_local.json").read_text(encoding="utf-8"))
    rock_poly_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    rd = ImageDraw.Draw(rock_poly_img)
    for poly in fp.get("rocks", []):
        outer = [((pt[0] - min_x) / CELL_M, (pt[1] - min_z) / CELL_M) for pt in poly["outer"]]
        if len(outer) >= 3:
            rd.polygon(outer, fill=255)
    osm_rock = np.asarray(rock_poly_img) > 127

    # SWISSIMAGE bare-rock spectral detector (summer aerial: low greenness, low saturation, neutral mineral)
    f_rgb = ortho.astype(np.float32) / 255.0
    r, g, b = f_rgb[:, :, 0], f_rgb[:, :, 1], f_rgb[:, :, 2]
    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    chroma = maxc - minc
    green_excess = g - 0.5 * (r + b)
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    bare_rock_img = (chroma < 0.10) & (green_excess < 0.015) & (luma > 0.28) & (luma < 0.90) & (~tlm_dense)

    # Old vs New rock candidate masks
    old_rule = slope_deg >= 31.0
    new_rule = ((bare_rock_img & (slope_deg >= 31.5)) | (osm_rock & (slope_deg >= 29.0)) | (slope_deg >= 42.0)) & (~tlm_dense) & (dtm >= 1750.0)

    print(f"Old cliff mask (slope>=31): {old_rule.mean()*100:.2f}%")
    print(f"SWISSIMAGE bare rock (non-forest): {bare_rock_img.mean()*100:.2f}%")
    print(f"OSM scree/bare_rock polys: {osm_rock.mean()*100:.2f}%")
    print(f"New selective rock mask: {new_rule.mean()*100:.2f}% (reduction: {(1 - new_rule.sum()/max(old_rule.sum(),1))*100:.1f}%)")

    # Save 3-panel visual QA
    def half(arr):
        return Image.fromarray(arr).resize((750, 1000), Image.Resampling.BILINEAR)

    p1 = half(ortho)
    cand = ortho.copy()
    cand[old_rule] = np.clip(cand[old_rule] * 0.4 + np.array([60, 120, 240]) * 0.6, 0, 255).astype(np.uint8)
    cand[bare_rock_img] = np.clip(cand[bare_rock_img] * 0.4 + np.array([250, 190, 50]) * 0.6, 0, 255).astype(np.uint8)
    p2 = half(cand)

    final_vis = ortho.copy()
    final_vis[new_rule] = np.clip(final_vis[new_rule] * 0.35 + np.array([0, 225, 225]) * 0.65, 0, 255).astype(np.uint8)
    p3 = half(final_vis)

    out = Image.new("RGB", (750 * 3, 1000))
    out.paste(p1, (0, 0))
    out.paste(p2, (750, 0))
    out.paste(p3, (1500, 0))
    out.save(OUT_QA, optimize=True)
    print(f"Saved {OUT_QA.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
