"""Repeatable entrypoint for M1A geographic data discovery."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent


def run_step(script_name: str, extra_args: list[str] | None = None) -> None:
    cmd = [sys.executable, str(SCRIPTS_DIR / script_name)] + (extra_args or [])
    print(f"\n=== Running {script_name} ===")
    res = subprocess.run(cmd, check=False)
    if res.returncode != 0:
        raise SystemExit(res.returncode)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run full M1A discovery pipeline.")
    parser.add_argument("--use-cache", action="store_true", help="Reuse cached raw Overpass JSON if present.")
    parser.add_argument("--update-boundary", action="store_true", help="Regenerate config/tier1_boundary.geojson.")
    args = parser.parse_args()

    osm_args = []
    if args.use_cache:
        osm_args.append("--use-cache")
    if args.update_boundary:
        osm_args.append("--update-boundary")

    run_step("discover_osm.py", osm_args)
    run_step("discover_swisstopo.py")
    run_step("compare_lifts.py")
    print("\n=== M1A discovery complete ===")


if __name__ == "__main__":
    main()
