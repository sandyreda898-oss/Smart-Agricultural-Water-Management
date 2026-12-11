"""FAO-56 reference ET and rice water-balance calculations.

All depths are millimetres. Seasonal rain uses the FAO paddy-rice monthly
effective-rainfall approximation; the daily schedule instead tracks ponded
water and overflow explicitly.
"""

from __future__ import annotations

import calendar
import math
from datetime import date, timedelta
from typing import Any

SOIL_PERCOLATION_MM_DAY = {"clay": 4.0, "loam": 6.0, "sand": 8.0, "unknown": 6.0}
STAGES = [
    (0.0, 0.20, "الشتل والتأسيس", 1.05),
    (0.20, 0.40, "النمو والتفريع", None),
    (0.40, 0.80, "تكوين السنابل والإزهار", 1.20),
    (0.80, 1.0, "امتلاء الحبوب والنضج", None),
]


def percolation_for_soil(soil_texture: str, supplied_mm_day: float | None) -> tuple[float, str]:
    if supplied_mm_day is not None:
        return float(supplied_mm_day), "قيمة أدخلها المستخدم"
    key = soil_texture if soil_texture in SOIL_PERCOLATION_MM_DAY else "unknown"
    return SOIL_PERCOLATION_MM_DAY[key], "افتراض إرشادي حسب قوام التربة؛ يلزم استبداله بقياس الحقل"


def eto_fao56(
    tmin_c: float,
    tmax_c: float,
    rh_mean_pct: float,
    wind_2m_m_s: float,
    solar_mj_m2_day: float,
    pressure_kpa: float,
    latitude: float,
    day_of_year: int,
    elevation_m: float = 0.0,
) -> float:
    """Daily FAO-56 Penman-Monteith ET0 (mm/day), with mean RH humidity estimate."""
    values = (tmin_c, tmax_c, rh_mean_pct, wind_2m_m_s, solar_mj_m2_day, pressure_kpa)
    if any(not math.isfinite(float(value)) for value in values):
        raise ValueError("البيانات الجوية لا تكفي لحساب ET0")
    if tmax_c < tmin_c or not 0 <= rh_mean_pct <= 100 or pressure_kpa <= 0:
        raise ValueError("قيم الطقس غير صالحة لحساب ET0")

    tmean = (tmax_c + tmin_c) / 2.0
    es_tmax = 0.6108 * math.exp(17.27 * tmax_c / (tmax_c + 237.3))
    es_tmin = 0.6108 * math.exp(17.27 * tmin_c / (tmin_c + 237.3))
    es = (es_tmax + es_tmin) / 2.0
    ea = max(0.0, min(es, es * rh_mean_pct / 100.0))
    delta = 4098.0 * (0.6108 * math.exp(17.27 * tmean / (tmean + 237.3))) / ((tmean + 237.3) ** 2)
    gamma = 0.000665 * pressure_kpa

    phi = math.radians(latitude)
    dr = 1.0 + 0.033 * math.cos(2.0 * math.pi * day_of_year / 365.0)
    solar_declination = 0.409 * math.sin(2.0 * math.pi * day_of_year / 365.0 - 1.39)
    sunset_angle = math.acos(max(-1.0, min(1.0, -math.tan(phi) * math.tan(solar_declination))))
    ra = (24.0 * 60.0 / math.pi) * 0.0820 * dr * (
        sunset_angle * math.sin(phi) * math.sin(solar_declination)
        + math.cos(phi) * math.cos(solar_declination) * math.sin(sunset_angle)
    )
    rso = (0.75 + 2e-5 * elevation_m) * ra
    rs = max(0.0, solar_mj_m2_day)
    rns = 0.77 * rs
    ratio = max(0.0, min(1.0, rs / rso)) if rso > 0 else 0.0
    sigma = 4.903e-9
    rnl = sigma * (((tmax_c + 273.16) ** 4 + (tmin_c + 273.16) ** 4) / 2.0) * (
        0.34 - 0.14 * math.sqrt(ea)
    ) * (1.35 * ratio - 0.35)
    rn = rns - rnl
    eto = (
        0.408 * delta * rn
        + gamma * (900.0 / (tmean + 273.0)) * max(0.0, wind_2m_m_s) * (es - ea)
    ) / (delta + gamma * (1.0 + 0.34 * max(0.0, wind_2m_m_s)))
    return round(max(0.0, eto), 3)


def rice_stage(day_after_planting: int, season_days: int) -> dict[str, Any]:
    if day_after_planting < 0:
        return {"key": "before_planting", "name_ar": "قبل الزراعة", "kc": 0.0}
    if day_after_planting >= season_days:
        return {"key": "completed", "name_ar": "اكتمل الموسم المتوقع", "kc": 0.0}
    fraction = (day_after_planting + 0.5) / season_days
    if fraction < 0.20:
        return {"key": "initial", "name_ar": STAGES[0][2], "kc": 1.05}
    if fraction < 0.40:
        local = (fraction - 0.20) / 0.20
        return {"key": "development", "name_ar": STAGES[1][2], "kc": round(1.05 + 0.15 * local, 3)}
    if fraction < 0.80:
        return {"key": "mid", "name_ar": STAGES[2][2], "kc": 1.20}
    local = (fraction - 0.80) / 0.20
    return {"key": "late", "name_ar": STAGES[3][2], "kc": round(1.20 - 0.30 * local, 3)}


def effective_rainfall_fao(month_rain_mm: float) -> float:
    """FAO rice manual's monthly effective-rainfall approximation."""
    p = max(0.0, float(month_rain_mm))
    return max(0.0, 0.8 * p - 25.0) if p > 75.0 else max(0.0, 0.6 * p - 10.0)


def seasonal_projection(
    planting_date: date,
    season_days: int,
    latitude: float,
    monthly_climate: dict[str, dict[str, float | None]],
    pressure_default_kpa: float,
    percolation_mm_day: float,
    land_preparation_mm: float,
    establishment_water_mm: float,
    efficiency_pct: float,
    area_feddan: float,
) -> dict[str, Any] | None:
    """Project a full season from NASA monthly climatology, never as a forecast."""
    active_days_by_month: dict[int, int] = {}
    daily_etc = daily_perc = eto_total = 0.0
    for offset in range(season_days):
        day = planting_date + timedelta(days=offset)
        climate = monthly_climate.get(calendar.month_abbr[day.month].upper())
        if not climate:
            return None
        required = ("tmin_c", "tmax_c", "rh_pct", "wind_2m_m_s", "solar_mj_m2_day", "rain_mm_day")
        if any(climate.get(key) is None for key in required):
            return None
        pressure = climate.get("pressure_kpa") or pressure_default_kpa
        eto = eto_fao56(
            float(climate["tmin_c"]), float(climate["tmax_c"]), float(climate["rh_pct"]),
            float(climate["wind_2m_m_s"]), float(climate["solar_mj_m2_day"]), float(pressure),
            latitude, day.timetuple().tm_yday,
        )
        daily_etc += eto * rice_stage(offset, season_days)["kc"]
        daily_perc += percolation_mm_day
        eto_total += eto
        active_days_by_month[day.month] = active_days_by_month.get(day.month, 0) + 1

    effective_rain = 0.0
    for month, active_days in active_days_by_month.items():
        climate = monthly_climate[calendar.month_abbr[month].upper()]
        period_rain = float(climate["rain_mm_day"]) * active_days
        effective_rain += effective_rainfall_fao(period_rain)

    prep = land_preparation_mm + establishment_water_mm
    net_mm = max(0.0, daily_etc + daily_perc + prep - effective_rain)
    gross_mm = net_mm / (efficiency_pct / 100.0)
    return {
        "season_days": season_days,
        "et0_total_mm": round(eto_total, 1),
        "etc_total_mm": round(daily_etc, 1),
        "percolation_total_mm": round(daily_perc, 1),
        "land_preparation_mm": round(land_preparation_mm, 1),
        "establishment_layer_mm": round(establishment_water_mm, 1),
        "effective_rainfall_mm": round(effective_rain, 1),
        "net_irrigation_mm": round(net_mm, 1),
        "gross_irrigation_mm": round(gross_mm, 1),
        "gross_irrigation_m3": round(gross_mm * area_feddan * 4.2, 1),
        "source": "NASA POWER five-year monthly daily means + FAO-56 + FAO paddy-rice water balance",
        "period": "تقدير موسمي من المتوسطات المناخية الشهرية؛ ليس توقعًا للطقس أو قياسًا لحقل",
    }


def crop_timeline(planting_date: date, season_days: int) -> list[dict[str, Any]]:
    bounds = [(0, 0.20, "الشتل والتأسيس"), (0.20, 0.40, "النمو والتفريع"),
              (0.40, 0.80, "تكوين السنابل والإزهار"), (0.80, 1.0, "امتلاء الحبوب والنضج")]
    items = [{
        "date": (planting_date - timedelta(days=7)).isoformat(),
        "title": "تحضير الأرض",
        "detail": "تسوية الأرض وتشبيع التربة قبل الزراعة؛ كمية المياه محسوبة كبند مستقل في التقدير الموسمي.",
        "water_mm": None,
    }]
    for start_fraction, end_fraction, name in bounds:
        start = round(start_fraction * season_days)
        end = max(start + 1, round(end_fraction * season_days))
        items.append({
            "date": (planting_date + timedelta(days=start)).isoformat(),
            "title": name,
            "detail": f"مرحلة تقديرية من اليوم {start + 1} إلى {min(end, season_days)}؛ تتغير باختلاف الصنف والجو.",
            "water_mm": None,
        })
    items.append({
        "date": (planting_date + timedelta(days=season_days)).isoformat(),
        "title": "نهاية الدورة المتوقعة",
        "detail": "موعد تقديري حسب طول الدورة المدخل، وليس موعد حصاد مؤكدًا.",
        "water_mm": None,
    })
    return items

