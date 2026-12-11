"""Validated, cached access to observed NASA POWER data and Open-Meteo forecasts."""

from __future__ import annotations

import calendar
import json
import math
import threading
import time
from datetime import date, timedelta
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

NASA_BASE = "https://power.larc.nasa.gov/api/temporal"
OPEN_METEO_BASE = "https://api.open-meteo.com/v1/forecast"
NASA_PARAMETERS = ("T2M", "T2M_MAX", "T2M_MIN", "RH2M", "PRECTOTCORR", "ALLSKY_SFC_SW_DWN", "WS2M", "PS")
_cache: dict[str, tuple[float, float, dict[str, Any]]] = {}
_cache_lock = threading.Lock()


class WeatherUnavailable(RuntimeError):
    pass


def _fetch_json(url: str) -> dict[str, Any]:
    request = Request(url, headers={"User-Agent": "ZeraatakAzka/1.0 (agricultural decision support)"})
    data = None
    for attempt in range(3):
        try:
            with urlopen(request, timeout=12) as response:
                if response.status != 200:
                    raise WeatherUnavailable(f"مزود الطقس رد بالحالة {response.status}")
                data = json.loads(response.read().decode("utf-8"))
            break
        except HTTPError as exc:
            if exc.code in (408, 429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(0.35 * (2 ** attempt))
                continue
            raise WeatherUnavailable(f"تعذر جلب بيانات الطقس (HTTP {exc.code})") from exc
        except (URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            if attempt < 2:
                time.sleep(0.35 * (2 ** attempt))
                continue
            raise WeatherUnavailable("تعذر الوصول لمصدر الطقس الخارجي بعد 3 محاولات") from exc
    if not isinstance(data, dict):
        raise WeatherUnavailable("استجابة الطقس غير صالحة")
    return data


def _cached_json(key: str, url: str, ttl_seconds: int, stale_seconds: int = 0) -> dict[str, Any]:
    now = time.monotonic()
    cached = None
    with _cache_lock:
        cached = _cache.get(key)
        if cached and cached[0] > now:
            return cached[2]
    try:
        data = _fetch_json(url)
    except WeatherUnavailable:
        if cached and cached[1] > now:
            return {**cached[2], "_cache_stale": True}
        raise
    with _cache_lock:
        _cache[key] = (now + ttl_seconds, now + ttl_seconds + stale_seconds, data)
    return data


def _finite_or_none(value: Any, fill: float | None = None) -> float | None:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(result) or (fill is not None and result == fill) or result <= -900:
        return None
    return result


def _coordinate_key(latitude: float, longitude: float) -> str:
    return f"{latitude:.3f},{longitude:.3f}"


def current_conditions(latitude: float, longitude: float) -> dict[str, Any]:
    """Return current modelled weather for the requested coordinates."""
    params = {
        "latitude": latitude, "longitude": longitude,
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m",
        "timezone": "Africa/Cairo", "temperature_unit": "celsius", "wind_speed_unit": "kmh",
    }
    url = f"{OPEN_METEO_BASE}?{urlencode(params)}"
    data = _cached_json(f"open-meteo-current:{_coordinate_key(latitude, longitude)}", url,
                        30 * 60, stale_seconds=3 * 60 * 60)
    current = data.get("current") or {}
    temp = _finite_or_none(current.get("temperature_2m"))
    if temp is None:
        raise WeatherUnavailable("قراءة درجة الحرارة الحالية غير متاحة للموقع ده")
    code_value = _finite_or_none(current.get("weather_code"))
    code = int(code_value) if code_value is not None else None
    return {
        "temperature_c": round(temp, 1),
        "apparent_temperature_c": _finite_or_none(current.get("apparent_temperature")),
        "humidity_pct": _finite_or_none(current.get("relative_humidity_2m")),
        "wind_kmh": _finite_or_none(current.get("wind_speed_10m")),
        "weather_code": code,
        "weather_ar": _weather_code_ar(code),
        "is_day": bool(current.get("is_day", 1)),
        "observed_at": current.get("time"),
        "source": "Open-Meteo current conditions (modelled estimate)",
        "cache_stale": bool(data.get("_cache_stale")),
    }


def _weather_code_ar(code: int | None) -> str:
    if code is None:
        return "الحالة غير محددة"
    if code == 0:
        return "سماء صافية"
    if code == 1:
        return "غالبًا صافٍ"
    if code == 2:
        return "غائم جزئيًا"
    if code == 3:
        return "غائم"
    if code in (45, 48):
        return "شبورة أو ضباب"
    if code in (51, 53, 55, 56, 57):
        return "رذاذ خفيف"
    if code in (61, 63, 65, 66, 67, 80, 81, 82):
        return "أمطار"
    if code in (71, 73, 75, 77, 85, 86):
        return "ثلوج"
    if code in (95, 96, 99):
        return "عواصف رعدية"
    return "حالة جوية متغيرة"


def nasa_observations(latitude: float, longitude: float, days: int = 30) -> dict[str, Any]:
    end = date.today() - timedelta(days=3)  # POWER daily products may be delayed.
    start = end - timedelta(days=max(6, min(days, 90) - 1))
    params = {
        "parameters": ",".join(NASA_PARAMETERS), "community": "AG", "longitude": longitude,
        "latitude": latitude, "start": start.strftime("%Y%m%d"), "end": end.strftime("%Y%m%d"), "format": "JSON",
    }
    url = f"{NASA_BASE}/daily/point?{urlencode(params)}"
    data = _cached_json(f"nasa-daily:{_coordinate_key(latitude, longitude)}:{start}:{end}", url,
                        6 * 3600, stale_seconds=7 * 24 * 3600)
    header = data.get("header", {})
    fill = _finite_or_none(header.get("fill_value"))
    params_data = data.get("properties", {}).get("parameter", {})
    if not isinstance(params_data, dict):
        raise WeatherUnavailable("بيانات NASA POWER اليومية غير مكتملة")
    dates = sorted(set.intersection(*(set(params_data.get(name, {}).keys()) for name in NASA_PARAMETERS)))
    rows = []
    for key in dates:
        row = {"date": f"{key[:4]}-{key[4:6]}-{key[6:8]}"}
        for source, target in (("T2M", "tmean_c"), ("T2M_MAX", "tmax_c"), ("T2M_MIN", "tmin_c"),
                               ("RH2M", "rh_pct"), ("PRECTOTCORR", "rain_mm"),
                               ("ALLSKY_SFC_SW_DWN", "solar_mj_m2_day"), ("WS2M", "wind_2m_m_s"),
                               ("PS", "pressure_kpa")):
            row[target] = _finite_or_none(params_data.get(source, {}).get(key), fill)
        rows.append(row)
    valid_rows = sum(all(row.get(field) is not None for field in ("tmin_c", "tmax_c", "rh_pct", "rain_mm", "solar_mj_m2_day", "wind_2m_m_s")) for row in rows)
    return {
        "source": "NASA POWER Daily API (community AG)",
        "url": "https://power.larc.nasa.gov/api/temporal/daily/point",
        "period_start": start.isoformat(), "period_end": end.isoformat(),
        "valid_days": valid_rows, "requested_days": len(rows), "days": rows,
        "cache_stale": bool(data.get("_cache_stale")),
    }


def nasa_climatology(latitude: float, longitude: float) -> dict[str, Any]:
    # NASA's monthly climatology T2M_MIN/MAX values are monthly extremes,
    # not means of daily extrema. Average daily values from completed years
    # instead so FAO-56 does not mistake a monthly record extreme for a normal day.
    end = date.today() - timedelta(days=date.today().timetuple().tm_yday)
    start = date(end.year - 4, 1, 1)
    params = {
        "parameters": ",".join(NASA_PARAMETERS), "community": "AG", "longitude": longitude,
        "latitude": latitude, "start": start.strftime("%Y%m%d"), "end": end.strftime("%Y%m%d"),
        "format": "JSON",
    }
    url = f"{NASA_BASE}/daily/point?{urlencode(params)}"
    data = _cached_json(f"nasa-climate:{_coordinate_key(latitude, longitude)}:{start}:{end}", url,
                        24 * 3600, stale_seconds=7 * 24 * 3600)
    raw = data.get("properties", {}).get("parameter", {})
    if not isinstance(raw, dict):
        raise WeatherUnavailable("سجلات المناخ التاريخية من NASA POWER غير مكتملة")
    fill = _finite_or_none(data.get("header", {}).get("fill_value"))
    field_map = {
        "T2M": "tmean_c", "T2M_MIN": "tmin_c", "T2M_MAX": "tmax_c", "RH2M": "rh_pct",
        "PRECTOTCORR": "rain_mm_day", "ALLSKY_SFC_SW_DWN": "solar_mj_m2_day",
        "WS2M": "wind_2m_m_s", "PS": "pressure_kpa",
    }
    totals: dict[int, dict[str, list[float]]] = {month: {target: [] for target in field_map.values()} for month in range(1, 13)}
    daily_totals: dict[str, dict[str, list[float]]] = {}
    date_keys = set.intersection(*(set(raw.get(name, {}).keys()) for name in NASA_PARAMETERS))
    for key in date_keys:
        try:
            month = int(key[4:6])
        except (TypeError, ValueError):
            continue
        day_key = f"{key[4:6]}-{key[6:8]}"
        daily_totals.setdefault(day_key, {target: [] for target in field_map.values()})
        for source, target in field_map.items():
            value = _finite_or_none(raw.get(source, {}).get(key), fill)
            if value is not None:
                totals[month][target].append(value)
                daily_totals[day_key][target].append(value)
    monthly: dict[str, dict[str, float | None]] = {}
    for month in range(1, 13):
        monthly[calendar.month_abbr[month].upper()] = {
            field: round(sum(values) / len(values), 3) if values else None
            for field, values in totals[month].items()
        }
    daily_normals = {
        day_key: {
            field: round(sum(values) / len(values), 3) if values else None
            for field, values in values_by_field.items()
        }
        for day_key, values_by_field in daily_totals.items()
    }
    return {
        "source": "NASA POWER daily observations aggregated by month",
        "url": "https://power.larc.nasa.gov/api/temporal/daily/point",
        "period_start": start.isoformat(), "period_end": end.isoformat(),
        "monthly": monthly, "daily_normals": daily_normals,
        "cache_stale": bool(data.get("_cache_stale")),
    }


def open_meteo_forecast(latitude: float, longitude: float, days: int = 7) -> dict[str, Any]:
    params = {
        "latitude": latitude, "longitude": longitude,
        "daily": ",".join(("temperature_2m_max", "temperature_2m_min", "relative_humidity_2m_mean",
                            "precipitation_sum", "precipitation_probability_max", "shortwave_radiation_sum",
                            "et0_fao_evapotranspiration")),
        "hourly": "relative_humidity_2m,wind_speed_10m",
        "forecast_days": max(1, min(days, 16)), "timezone": "Africa/Cairo", "wind_speed_unit": "ms",
    }
    url = f"{OPEN_METEO_BASE}?{urlencode(params)}"
    key = f"open-meteo:{_coordinate_key(latitude, longitude)}:{days}"
    data = _cached_json(key, url, 3600, stale_seconds=24 * 3600)
    daily = data.get("daily", {})
    hourly = data.get("hourly", {})
    times = daily.get("time", [])
    if not times:
        raise WeatherUnavailable("توقعات الأيام القادمة غير متاحة من Open-Meteo")
    wind_by_day: dict[str, list[float]] = {}
    for stamp, value in zip(hourly.get("time", []), hourly.get("wind_speed_10m", [])):
        parsed = _finite_or_none(value)
        if parsed is not None:
            wind_by_day.setdefault(stamp[:10], []).append(parsed)
    humidity_by_day: dict[str, list[float]] = {}
    for stamp, value in zip(hourly.get("time", []), hourly.get("relative_humidity_2m", [])):
        parsed = _finite_or_none(value)
        if parsed is not None:
            humidity_by_day.setdefault(stamp[:10], []).append(parsed)

    def array(key: str, index: int) -> float | None:
        values = daily.get(key, [])
        return _finite_or_none(values[index]) if index < len(values) else None

    rows = []
    for i, day in enumerate(times):
        wind = wind_by_day.get(day, [])
        humidity = humidity_by_day.get(day, [])
        rows.append({
            "date": day,
            "tmax_c": array("temperature_2m_max", i), "tmin_c": array("temperature_2m_min", i),
            "rh_pct": round(sum(humidity) / len(humidity), 1) if humidity else array("relative_humidity_2m_mean", i),
            "rain_mm": array("precipitation_sum", i),
            "rain_probability_pct": array("precipitation_probability_max", i),
            "solar_mj_m2_day": array("shortwave_radiation_sum", i),
            "wind_10m_m_s": round(sum(wind) / len(wind), 2) if wind else None,
            "et0_open_meteo_mm": array("et0_fao_evapotranspiration", i),
        })
    return {
        "source": "Open-Meteo Weather Forecast API",
        "url": "https://api.open-meteo.com/v1/forecast",
        "timezone": data.get("timezone", "Africa/Cairo"),
        "daily_units": data.get("daily_units", {}),
        "cache_stale": bool(data.get("_cache_stale")),
        "days": rows,
    }


def _climatology_forecast(climatology: dict[str, Any], days: int = 7) -> dict[str, Any]:
    """Build an explicitly labelled climate-normal scenario when live forecast is down."""
    monthly = climatology.get("monthly", {})
    daily_normals = climatology.get("daily_normals", {})
    wind_factor = 4.87 / math.log(67.8 * 10.0 - 5.42)
    rows = []
    for offset in range(max(1, min(days, 16))):
        target_day = date.today() + timedelta(days=offset)
        normal = daily_normals.get(target_day.strftime("%m-%d"), {})
        month = monthly.get(calendar.month_abbr[target_day.month].upper(), {})

        def value(name: str, monthly_name: str | None = None) -> float | None:
            result = _finite_or_none(normal.get(name))
            return result if result is not None else _finite_or_none(month.get(monthly_name or name))

        tmin = value("tmin_c")
        tmax = value("tmax_c")
        rh = value("rh_pct")
        rain = value("rain_mm_day")
        solar = value("solar_mj_m2_day")
        wind2m = value("wind_2m_m_s")
        if any(item is None for item in (tmin, tmax, rh, rain, solar, wind2m)):
            raise WeatherUnavailable("متوسطات NASA POWER اليومية غير كافية لبناء سيناريو الطقس البديل")
        rows.append({
            "date": target_day.isoformat(), "tmin_c": tmin, "tmax_c": tmax,
            "rh_pct": rh, "rain_mm": rain, "rain_probability_pct": None,
            "solar_mj_m2_day": solar, "wind_10m_m_s": round(wind2m / wind_factor, 2),
            "et0_open_meteo_mm": None,
        })
    return {
        "source": "NASA POWER five-year date-matched daily climate normals (fallback; not a live forecast)",
        "url": "https://power.larc.nasa.gov/api/temporal/daily/point",
        "timezone": "Africa/Cairo", "daily_units": {}, "days": rows,
        "is_climatology": True,
    }


def weather_bundle(latitude: float, longitude: float, pressure_default_kpa: float = 101.3) -> dict[str, Any]:
    observed = climatology = None
    warnings: list[str] = []
    try:
        observed = nasa_observations(latitude, longitude)
        if observed.get("valid_days", 0) == 0:
            warnings.append("لا توجد أيام قياس حديثة مكتملة من NASA POWER؛ الحساب سيعتمد على التوقع المتاح.")
        if observed.get("cache_stale"):
            warnings.append("الاتصال بـNASA POWER متعذر مؤقتًا؛ استُخدمت آخر قياسات محفوظة لديك.")
    except WeatherUnavailable:
        warnings.append("تعذر جلب آخر قياسات NASA POWER؛ لم يتم استبدالها ببيانات مصطنعة.")
    try:
        climatology = nasa_climatology(latitude, longitude)
        if not any(any(value is not None for value in month.values()) for month in climatology.get("monthly", {}).values()):
            climatology = None
            warnings.append("لا توجد متوسطات شهرية صالحة من NASA POWER؛ لن يظهر تقدير موسمي.")
        elif climatology.get("cache_stale"):
            warnings.append("الاتصال بـNASA POWER متعذر مؤقتًا؛ استُخدمت المتوسطات المناخية المحفوظة.")
    except WeatherUnavailable:
        warnings.append("تعذر جلب المتوسطات المناخية من NASA POWER؛ لن يظهر تقدير موسمي.")
    try:
        forecast = open_meteo_forecast(latitude, longitude)
        if forecast.get("cache_stale"):
            warnings.append("تعذر تحديث توقع Open-Meteo؛ استُخدم آخر توقع محفوظ لمدة لا تتجاوز 24 ساعة.")
    except WeatherUnavailable as exc:
        if not climatology:
            raise WeatherUnavailable(
                "تعذر جلب الطقس الحالي. تأكدي من الإنترنت، أو أعيدي المحاولة لاحقًا؛ "
                "لم تتوفر توقعات ولا متوسطات NASA POWER بديلة."
            ) from exc
        forecast = _climatology_forecast(climatology)
        warnings.append(
            "تعذر الاتصال بتوقع Open-Meteo؛ جدول الأيام السبعة مبني على متوسطات NASA POWER لنفس أيام السنة، "
            "وهو سيناريو مناخي وليس توقعًا فعليًا."
        )
    pressure_values = [
        row.get("pressure_kpa") for row in (observed or {}).get("days", []) if row.get("pressure_kpa") is not None
    ]
    pressure = round(sum(pressure_values) / len(pressure_values), 2) if pressure_values else pressure_default_kpa
    if not pressure_values:
        warnings.append("ضغط الهواء غير متاح من NASA POWER؛ استخدم الحساب الضغط القياسي 101.3 kPa.")
    return {"observed": observed, "climatology": climatology, "forecast": forecast,
            "pressure_kpa_for_forecast": pressure, "warnings": warnings}

