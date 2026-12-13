"""ISRIC SoilGrids v2.0 (250m/1km global soil properties) integration with caching and fallback."""

from __future__ import annotations

import json
import math
import threading
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

SOILGRIDS_URL = "https://rest.isric.org/soilgrids/v2.0/properties/query"
_soil_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_soil_lock = threading.Lock()


def _query_soilgrids(latitude: float, longitude: float) -> dict[str, float] | None:
    params = [
        ("lon", f"{longitude:.5f}"),
        ("lat", f"{latitude:.5f}"),
        ("property", "clay"),
        ("property", "sand"),
        ("property", "silt"),
        ("property", "phh2o"),
        ("property", "soc"),
        ("depth", "0-5cm"),
        ("depth", "15-30cm"),
        ("value", "mean"),
    ]
    url = f"{SOILGRIDS_URL}?{urlencode(params)}"
    req = Request(url, headers={"User-Agent": "ZeraatakAzka/1.0 (agricultural decision support)"})
    with urlopen(req, timeout=8) as resp:
        if resp.status != 200:
            return None
        payload = json.loads(resp.read().decode("utf-8"))

    layers = payload.get("properties", {}).get("layers", [])
    extracted: dict[str, float] = {}
    for layer in layers:
        name = layer.get("name")
        vals = []
        for d in layer.get("depths", []):
            m = (d.get("values") or {}).get("mean")
            if m is not None and math.isfinite(float(m)):
                vals.append(float(m))
        if vals and name:
            extracted[name] = sum(vals) / len(vals)

    if not all(k in extracted for k in ("clay", "sand", "silt")):
        return None
    return extracted


def _classify_texture(clay_pct: float, sand_pct: float, silt_pct: float) -> tuple[str, str, float]:
    if clay_pct >= 38.0:
        return "clay", "طينية ثقيلة", 1.8
    if clay_pct >= 27.0 and sand_pct <= 45.0:
        return "clay", "طينية متوازنة", 2.2
    if sand_pct >= 70.0:
        return "sand", "رملية", 6.5
    if sand_pct >= 52.0 and clay_pct < 20.0:
        return "sand", "رملية طميية", 5.5
    return "loam", "طميية / صفراء", 3.5


def fetch_soil_profile(latitude: float, longitude: float) -> dict[str, Any]:
    """Fetch real satellite-derived soil properties from ISRIC SoilGrids (250m) with urban-offset probe."""
    key = f"{latitude:.3f},{longitude:.3f}"
    now = time.monotonic()
    with _soil_lock:
        cached = _soil_cache.get(key)
        if cached and cached[0] > now:
            return cached[1]

    raw: dict[str, float] | None = None
    probed_offset = False
    try:
        raw = _query_soilgrids(latitude, longitude)
        # If pin landed on an urban/water masked pixel, probe ~2km agricultural offset
        if raw is None:
            for dlat, dlng in ((0.02, 0.02), (-0.02, 0.02), (0.02, -0.02), (-0.02, -0.02)):
                raw = _query_soilgrids(latitude + dlat, longitude + dlng)
                if raw is not None:
                    probed_offset = True
                    break
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, OSError, ValueError):
        raw = None

    if raw is not None:
        clay_pct = round(raw["clay"] / 10.0, 1)
        sand_pct = round(raw["sand"] / 10.0, 1)
        silt_pct = round(raw["silt"] / 10.0, 1)
        ph = round(raw["phh2o"] / 10.0, 1) if "phh2o" in raw else None
        soc_g_kg = round(raw["soc"] / 10.0, 1) if "soc" in raw else None
        texture_key, texture_ar, percolation = _classify_texture(clay_pct, sand_pct, silt_pct)
        result = {
            "source": "ISRIC SoilGrids v2.0 (دقة 250م – 1كم عبر الأقمار الصناعية)",
            "is_live": True,
            "probed_nearby_field": probed_offset,
            "texture_key": texture_key,
            "texture_ar": texture_ar,
            "clay_pct": clay_pct,
            "sand_pct": sand_pct,
            "silt_pct": silt_pct,
            "ph": ph,
            "soc_g_kg": soc_g_kg,
            "estimated_percolation_mm_day": percolation,
        }
    else:
        # Regional fallback if SoilGrids service is temporarily unreachable
        is_middle_egypt = latitude < 30.15
        result = {
            "source": "تقدير إقليمي للتربة المصرية (تعذر الاتصال المؤقت بـ SoilGrids)",
            "is_live": False,
            "probed_nearby_field": False,
            "texture_key": "loam" if is_middle_egypt else "clay",
            "texture_ar": "طميية / صفراء" if is_middle_egypt else "طينية (تربة الدلتا)",
            "clay_pct": 24.0 if is_middle_egypt else 38.0,
            "sand_pct": 42.0 if is_middle_egypt else 26.0,
            "silt_pct": 34.0 if is_middle_egypt else 36.0,
            "ph": 7.7,
            "soc_g_kg": 12.0,
            "estimated_percolation_mm_day": 3.5 if is_middle_egypt else 2.2,
        }

    with _soil_lock:
        _soil_cache[key] = (now + 24 * 3600, result)
    return result
