"""Shared LV95 (EPSG:2056 / LN02) <-> Three.js local Y-up coordinate helpers.

Reads the single frozen configuration in config/world_coords.json so all terrain,
piste, lift, and runtime export scripts share identical math.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
COORDS_CONFIG_PATH = ROOT / "config" / "world_coords.json"


def load_world_coords(path: Path = COORDS_CONFIG_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def lv95_to_local(e: float, n: float, z: float, cfg: dict[str, Any] | None = None) -> tuple[float, float, float]:
    c = cfg or load_world_coords()
    o = c["originLV95"]
    vs = float(c["localWorldSpace"]["verticalScale"])
    x = float(e) - float(o["E0"])
    y = (float(z) - float(o["Z0"])) * vs
    z_local = -(float(n) - float(o["N0"]))
    return x, y, z_local


def local_to_lv95(x: float, y: float, z_local: float, cfg: dict[str, Any] | None = None) -> tuple[float, float, float]:
    c = cfg or load_world_coords()
    o = c["originLV95"]
    vs = float(c["localWorldSpace"]["verticalScale"])
    e = float(o["E0"]) + float(x)
    n = float(o["N0"]) - float(z_local)
    z = float(o["Z0"]) + float(y) / vs
    return e, n, z
