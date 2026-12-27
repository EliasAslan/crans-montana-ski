"""Bake real geographic forest, scrub, and scree/bare-rock mask for Crans-Montana.

Inputs:
- data/processed/tier1/terrain/manifest.json (exact world bounds matching terrain_macro.png)
- data/processed/tier1/forest_polygons_local.json (747 real OSM forest, 31 scrub, 192 rock/scree polygons)
- data/processed/tier1/features_local.json (pistes & lifts for clearing corridors)
- data/processed/tier1/piste_widths.json (variable per-vertex piste widths when available)
- data/processed/tier1/buildings_local.json (building footprints for forest clearings)

Outputs:
- data/processed/tier1/terrain/terrain_forest_mask.png (1024x1024 RGB, flipY=false):
    R = real forest density (0..255), softly feathered at boundaries and cleared along variable-width pistes & buildings
    G = real scrub / krummholz density (0..255)
    B = real scree / bare rock exposure (0..255)
- data/processed/tier1/terrain/forest_mask_grid.bin (256x256 Uint8 R channel for fast O(1) JS tree placement)
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
TIER1 = ROOT / "data" / "processed" / "tier1"
MANIFEST_PATH = TIER1 / "terrain" / "manifest.json"
FOREST_JSON = TIER1 / "forest_polygons_local.json"
FEATURES_JSON = TIER1 / "features_local.json"
WIDTHS_JSON = TIER1 / "piste_widths.json"
BUILDINGS_JSON = TIER1 / "buildings_local.json"

OUT_PNG = TIER1 / "terrain" / "terrain_forest_mask.png"
OUT_GRID = TIER1 / "terrain" / "forest_mask_grid.bin"

TEX_SIZE = 1024
GRID_SIZE = 256

FALLBACK_HALF_WIDTH = {
    "blue": 15.0,
    "red": 14.0,
    "black": 12.0,
    "yellow_itinerary": 6.0,
    "unknown": 10.0,
}


def get_world_bounds(manifest: dict) -> tuple[float, float, float, float]:
    b0 = manifest["chunks"][0]["boundsLocal"]
    b1 = manifest["chunks"][-1]["boundsLocal"]
    min_x = min(b0["minX"], b1["minX"])
    max_x = max(b0["maxX"], b1["maxX"])
    min_z = min(b0["minZ"], b1["minZ"])
    max_z = max(b0["maxZ"], b1["maxZ"])
    return min_x, max_x, min_z, max_z


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    forest_data = json.loads(FOREST_JSON.read_text(encoding="utf-8"))
    features = json.loads(FEATURES_JSON.read_text(encoding="utf-8"))
    widths_data = json.loads(WIDTHS_JSON.read_text(encoding="utf-8")) if WIDTHS_JSON.exists() else {}
    buildings_data = json.loads(BUILDINGS_JSON.read_text(encoding="utf-8")) if BUILDINGS_JSON.exists() else {}

    min_x, max_x, min_z, max_z = get_world_bounds(manifest)
    span_x = max_x - min_x
    span_z = max_z - min_z
    px_per_m_x = TEX_SIZE / span_x
    px_per_m_z = TEX_SIZE / span_z

    def to_px(x: float, z: float) -> tuple[float, float]:
        # Matches terrain.js macroUv with flipY=false (row 0 = minZ = North)
        u = (x - min_x) / span_x * TEX_SIZE
        v = (z - min_z) / span_z * TEX_SIZE
        return u, v

    def draw_polys(polys: list[dict], value: int = 255) -> Image.Image:
        img = Image.new("L", (TEX_SIZE, TEX_SIZE), 0)
        draw = ImageDraw.Draw(img)
        for p in polys:
            outer = [to_px(pt[0], pt[1]) for pt in p["outer"]]
            if len(outer) >= 3:
                draw.polygon(outer, fill=value)
            for inner in p.get("inners", []):
                hole = [to_px(pt[0], pt[1]) for pt in inner]
                if len(hole) >= 3:
                    draw.polygon(hole, fill=0)
        return img

    print(f"Rasterizing {len(forest_data['forests'])} forest, {len(forest_data['scrubs'])} scrub, {len(forest_data['rocks'])} rock polygons...")
    forest_img = draw_polys(forest_data["forests"], 255)
    scrub_img = draw_polys(forest_data["scrubs"], 255)
    rock_img = draw_polys(forest_data["rocks"], 255)

    # Clear variable-width piste corridors, lift corridors, and buildings from the forest mask
    # (keeps the forest floor from bleeding into groomed ski runs!)
    clear_img = Image.new("L", (TEX_SIZE, TEX_SIZE), 0)
    clear_draw = ImageDraw.Draw(clear_img)
    per_piste = widths_data.get("perPiste", {})

    for p in features.get("pistes", []):
        if p.get("pisteType") != "downhill":
            continue
        pts = p.get("pointsLocal") or []
        if len(pts) < 2:
            continue
        w_info = per_piste.get(p["id"], {})
        v_widths = w_info.get("vertexWidthsM")
        has_vw = isinstance(v_widths, list) and len(v_widths) == len(pts)
        fallback_hw = FALLBACK_HALF_WIDTH.get(p.get("difficulty", "unknown"), 11.0)
        for i in range(len(pts) - 1):
            x0, z0 = pts[i][0], pts[i][2]
            x1, z1 = pts[i + 1][0], pts[i + 1][2]
            if has_vw:
                hw = 0.5 * (v_widths[i] + v_widths[i + 1]) * 0.5 + 3.0
            else:
                hw = fallback_hw + 3.0
            px_w = max(2, int(round(hw * 2.0 * px_per_m_x)))
            clear_draw.line([to_px(x0, z0), to_px(x1, z1)], fill=255, width=px_w)

    for l in features.get("lifts", []):
        pts = l.get("groundPointsLocal") or []
        for i in range(len(pts) - 1):
            px_w = max(2, int(round(16.0 * px_per_m_x)))
            clear_draw.line([to_px(pts[i][0], pts[i][2]), to_px(pts[i + 1][0], pts[i + 1][2])], fill=255, width=px_w)

    for b in buildings_data.get("buildings", []):
        r_m = max(b["w"], b["l"]) * 0.55 + 3.0
        ux, uz = to_px(b["x"], b["z"])
        rx = max(1.0, r_m * px_per_m_x)
        rz = max(1.0, r_m * px_per_m_z)
        clear_draw.ellipse([ux - rx, uz - rz, ux + rx, uz + rz], fill=255)

    # Soften forest & clearing edges organically
    forest_soft = np.asarray(forest_img.filter(ImageFilter.GaussianBlur(radius=1.8)), dtype=np.float32) / 255.0
    clear_soft = np.asarray(clear_img.filter(ImageFilter.GaussianBlur(radius=1.2)), dtype=np.float32) / 255.0
    forest_final = np.clip(forest_soft * (1.0 - clear_soft), 0.0, 1.0)

    scrub_final = np.asarray(scrub_img.filter(ImageFilter.GaussianBlur(radius=1.6)), dtype=np.float32) / 255.0
    rock_final = np.asarray(rock_img.filter(ImageFilter.GaussianBlur(radius=1.4)), dtype=np.float32) / 255.0

    rgb = np.stack(
        [
            np.round(forest_final * 255).astype(np.uint8),
            np.round(scrub_final * 255).astype(np.uint8),
            np.round(rock_final * 255).astype(np.uint8),
        ],
        axis=-1,
    )
    Image.fromarray(rgb, mode="RGB").save(OUT_PNG, optimize=True)

    # Export compact 256x256 Uint8 R-channel grid for O(1) JS forest placement
    grid_img = Image.fromarray(np.round(forest_final * 255).astype(np.uint8), mode="L").resize(
        (GRID_SIZE, GRID_SIZE), Image.Resampling.BILINEAR
    )
    OUT_GRID.write_bytes(np.asarray(grid_img, dtype=np.uint8).tobytes())

    forest_pct = float((forest_final > 0.25).mean() * 100.0)
    rock_pct = float((rock_final > 0.25).mean() * 100.0)
    print(f"Saved {OUT_PNG.name} ({OUT_PNG.stat().st_size / 1024:.1f} KB) | forest={forest_pct:.1f}% | rock/scree={rock_pct:.1f}%")
    print(f"Saved {OUT_GRID.name} ({OUT_GRID.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
