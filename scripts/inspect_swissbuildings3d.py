"""Inspect swissBUILDINGS3D 3.0 FileGDB via the standard GDAL C API bundled with pyogrio.

Reads OGR wkbTINZ (1016) / PolyhedralSurfaceZ geometries that pyogrio's Python wrapper skips,
without installing QGIS, OSGeo4W, or extra system binaries.
"""

from __future__ import annotations

import ctypes
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
GDB_PATH = (
    ROOT
    / "data"
    / "raw"
    / "swisstopo"
    / "buildings3d"
    / "swissbuildings3d_3_0_2020_1287-13_2056_5728.gdb"
    / "swissBUILDINGS3D_3-0_1287-13.gdb"
)


def load_gdal():
    libs_dir = ROOT / ".venv" / "Lib" / "site-packages" / "pyogrio.libs"
    os.add_dll_directory(str(libs_dir))
    # Import pyogrio first so dependent DLLs are initialized
    import pyogrio  # noqa: F401

    dlls = list(libs_dir.glob("gdal*.dll"))
    if not dlls:
        raise FileNotFoundError(f"No gdal*.dll found in {libs_dir}")
    gdal = ctypes.CDLL(str(dlls[0]))

    gdal.GDALAllRegister()

    gdal.GDALOpenEx.argtypes = [ctypes.c_char_p, ctypes.c_uint, ctypes.POINTER(ctypes.c_char_p), ctypes.POINTER(ctypes.c_char_p), ctypes.POINTER(ctypes.c_char_p)]
    gdal.GDALOpenEx.restype = ctypes.c_void_p
    gdal.GDALClose.argtypes = [ctypes.c_void_p]

    gdal.GDALDatasetGetLayerCount.argtypes = [ctypes.c_void_p]
    gdal.GDALDatasetGetLayerCount.restype = ctypes.c_int
    gdal.GDALDatasetGetLayer.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.GDALDatasetGetLayer.restype = ctypes.c_void_p
    gdal.GDALDatasetGetLayerByName.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    gdal.GDALDatasetGetLayerByName.restype = ctypes.c_void_p

    gdal.OGR_L_GetName.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetName.restype = ctypes.c_char_p
    gdal.OGR_L_GetFeatureCount.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_L_GetFeatureCount.restype = ctypes.c_longlong
    gdal.OGR_L_GetLayerDefn.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetLayerDefn.restype = ctypes.c_void_p
    gdal.OGR_FD_GetFieldCount.argtypes = [ctypes.c_void_p]
    gdal.OGR_FD_GetFieldCount.restype = ctypes.c_int
    gdal.OGR_FD_GetFieldDefn.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_FD_GetFieldDefn.restype = ctypes.c_void_p
    gdal.OGR_Fld_GetNameRef.argtypes = [ctypes.c_void_p]
    gdal.OGR_Fld_GetNameRef.restype = ctypes.c_char_p

    gdal.OGR_L_ResetReading.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetNextFeature.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetNextFeature.restype = ctypes.c_void_p
    gdal.OGR_F_Destroy.argtypes = [ctypes.c_void_p]
    gdal.OGR_F_GetFieldAsString.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_F_GetFieldAsString.restype = ctypes.c_char_p
    gdal.OGR_F_GetFieldAsDouble.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_F_GetFieldAsDouble.restype = ctypes.c_double
    gdal.OGR_F_GetGeometryRef.argtypes = [ctypes.c_void_p]
    gdal.OGR_F_GetGeometryRef.restype = ctypes.c_void_p
    gdal.OGR_G_GetGeometryType.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_GetGeometryType.restype = ctypes.c_int
    gdal.OGR_G_GetGeometryName.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_GetGeometryName.restype = ctypes.c_char_p
    gdal.OGR_G_GetGeometryCount.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_GetGeometryCount.restype = ctypes.c_int
    gdal.OGR_G_GetGeometryRef.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_G_GetGeometryRef.restype = ctypes.c_void_p
    gdal.OGR_G_ExportToJson.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_ExportToJson.restype = ctypes.c_void_p
    return gdal


def main() -> None:
    gdal = load_gdal()
    # GDAL_OF_VECTOR = 0x04
    ds = gdal.GDALOpenEx(str(GDB_PATH).encode("utf-8"), 0x04, None, None, None)
    if not ds:
        raise RuntimeError(f"Failed to open {GDB_PATH}")
    try:
        n_layers = gdal.GDALDatasetGetLayerCount(ds)
        print(f"Opened {GDB_PATH.name} -> {n_layers} layer(s)")
        for i in range(n_layers):
            lyr = gdal.GDALDatasetGetLayer(ds, i)
            name = gdal.OGR_L_GetName(lyr).decode("utf-8")
            count = gdal.OGR_L_GetFeatureCount(lyr, 0)
            defn = gdal.OGR_L_GetLayerDefn(lyr)
            fcount = gdal.OGR_FD_GetFieldCount(defn)
            fields = [
                gdal.OGR_Fld_GetNameRef(gdal.OGR_FD_GetFieldDefn(defn, fi)).decode("utf-8")
                for fi in range(fcount)
            ]
            print(f"\nLayer [{i}]: {name} ({count} features)")
            print(f"  Fields: {fields}")
            gdal.OGR_L_ResetReading(lyr)
            feat = gdal.OGR_L_GetNextFeature(lyr)
            if feat:
                geom = gdal.OGR_F_GetGeometryRef(feat)
                gtype = gdal.OGR_G_GetGeometryType(geom) if geom else None
                gname = gdal.OGR_G_GetGeometryName(geom).decode("utf-8") if geom else None
                sub_cnt = gdal.OGR_G_GetGeometryCount(geom) if geom else 0
                sample_vals = {}
                for fi, fn in enumerate(fields):
                    v = gdal.OGR_F_GetFieldAsString(feat, fi)
                    if v:
                        sample_vals[fn] = v.decode("utf-8", errors="replace")
                print(f"  Sample geom: type={gtype} name={gname} sub_geoms={sub_cnt}")
                print(f"  Sample attrs: {sample_vals}")
                gdal.OGR_F_Destroy(feat)
    finally:
        gdal.GDALClose(ds)


if __name__ == "__main__":
    main()
