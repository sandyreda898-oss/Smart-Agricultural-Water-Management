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



def recommend_egypt_rice_plan(
    latitude: float,
    longitude: float,
    previous_crop: str = "wheat",
    soil_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Recommend Egyptian rice variety, soil profile, and exact planting window from coordinates, satellite soil, and crop rotation."""
    today = date.today()
    target_year = today.year + 1 if today.month >= 10 else today.year

    soil_tex = (soil_profile or {}).get("texture_key") or ("loam" if latitude < 30.15 else "clay")
    soil_ph = (soil_profile or {}).get("ph")
    high_alkaline_or_saline = (soil_ph is not None and soil_ph >= 7.9) or latitude >= 31.15
    rotation_notes = {
        "wheat": "الأرض خارجة من قمح/شعير (إجهاد نيتروجيني): يُنصح بحرث بقايا القش جيداً وزيادة الجرعة الآزوتية 15%.",
        "clover": "الأرض خارجة من برسيم (غنية بالنيتروجين ومرتاحة): قلّل السماد الآزوتي بنسبة 25% لتفادي الرقاد ومرض اللفحة.",
        "faba_bean": "الأرض خارجة من فول/بقوليات (مخصّبة طبيعياً): قلّل السماد الآزوتي بنسبة 20% مع تسميد فوسفاتي متوازن.",
        "sugar_beet": "الأرض خارجة من بنجر سكر/خضار (إجهاد تربة وملوحة متبقية): يلزم رية شراقة وغسيل جيد قبل الشتل واختيار صنف متحمل.",
        "fallow": "الأرض كانت في راحة/بور: يُنصح بالتسوية بالليزر والغمر المتدرج قبل الشتل بـ 3–4 أيام.",
    }
    rotation_tip = rotation_notes.get(previous_crop, rotation_notes["wheat"])

    if latitude >= 31.15:
        best_month, best_day = 5, 25
        variety = "جيزة 178 أو سخا 108" if (previous_crop == "sugar_beet" or high_alkaline_or_saline) else "سخا 108 أو جيزة 178"
        reason = (
            f"بناءً على موقعك في شمال الدلتا وقوام التربة ({(soil_profile or {}).get('texture_ar', 'طينية')})، "
            "يُوصى بـ جيزة 178 لتحمّله الملوحة والإجهاد، أو سخا 108 عالي الإنتاجية والمقاوم لللفحة."
        )
        plan = {
            "zone_key": "north_delta",
            "region_ar": "شمال الدلتا والساحل (أراضي طينية / قد تتأثر بالملوحة)",
            "default_soil_texture": soil_tex,
            "recommended_variety": variety,
            "variety_reason_ar": reason,
            "recommended_season_days": 135,
            "nursery_window_ar": "20 أبريل – 10 مايو",
            "transplant_window_ar": "20 مايو – 10 يونيو",
            "recommended_planting_date": date(target_year, best_month, best_day),
            "agronomic_tip_ar": f"{rotation_tip} يُنصح بتسوية الأرض بالليزر وغسل التربة قبل الشتل.",
        }
    elif latitude >= 30.15:
        best_month, best_day = 5, 20
        if soil_tex == "sand":
            variety = "سخا سوبر 300 أو جيزة 177"
            reason = "التربة تميل للخفة/الرملية حسب بيانات الأقمار الصناعية؛ الأصناف قصيرة العمر والموفرة للمياه مثل سخا سوبر 300 هي الأنسب."
            s_days = 130
        elif previous_crop in ("clover", "faba_bean"):
            variety = "سخا 101 أو سخا سوبر 300"
            reason = "التربة مرتاحة وغنية بالنيتروجين بعد البقوليات؛ سخا 101 وسخا سوبر 300 يعطيان أعلى إنتاجية في تربة الدلتا الخصبة."
            s_days = 135
        else:
            variety = "سخا سوبر 300 أو سخا 108"
            reason = "بعد محصول مجهد مثل القمح أو البنجر، يُنصح بـ سخا سوبر 300 الموفر للمياه أو سخا 108 القوي المقاوم للرقاد واللفحة."
            s_days = 135
        plan = {
            "zone_key": "central_delta",
            "region_ar": "وسط وجنوب الدلتا (أراضي طينية خصبة)",
            "default_soil_texture": soil_tex,
            "recommended_variety": variety,
            "variety_reason_ar": reason,
            "recommended_season_days": s_days,
            "nursery_window_ar": "15 أبريل – 5 مايو",
            "transplant_window_ar": "15 مايو – 5 يونيو",
            "recommended_planting_date": date(target_year, best_month, best_day),
            "agronomic_tip_ar": f"{rotation_tip} طبّق الري بالتناوب (AWD) بعد التأسيس لتوفير 15–20% من المياه.",
        }
    else:
        best_month, best_day = 5, 15
        plan = {
            "zone_key": "middle_egypt",
            "region_ar": "مصر الوسطى والفيوم (مناخ أكثر حرارة)",
            "default_soil_texture": soil_tex,
            "recommended_variety": "جيزة 177 أو سخا سوبر 300",
            "variety_reason_ar": "أصناف قصيرة العمر (125–130 يوماً) تتحمل الحرارة المرتفعة وتقلل الفقد بالبخر في الأجواء الجافة.",
            "recommended_season_days": 128,
            "nursery_window_ar": "10 أبريل – 30 أبريل",
            "transplant_window_ar": "10 مايو – 1 يونيو",
            "recommended_planting_date": date(target_year, best_month, best_day),
            "agronomic_tip_ar": f"{rotation_tip} يُنصح بالري في الصباح الباكر أو المساء لتقليل البخر.",
        }

    plan["previous_crop"] = previous_crop
    plan["rotation_advice_ar"] = rotation_tip
    return plan


def _format_duration_ar(minutes: int | None) -> str | None:
    if minutes is None:
        return None
    if minutes <= 0:
        return "0 دقيقة"
    hours, mins = divmod(int(minutes), 60)
    if hours == 0:
        return f"{mins} دقيقة"
    if mins == 0:
        return f"{hours} ساعة"
    return f"{hours} ساعة و{mins} دقيقة"


def seasonal_stage_plan(
    planting_date: date,
    season_days: int,
    latitude: float,
    monthly_climate: dict[str, dict[str, float | None]] | None,
    pressure_default_kpa: float,
    percolation_mm_day: float,
    efficiency_pct: float,
    area_feddan: float,
    refill_depth_mm: float,
    pump_flow_m3_h: float | None,
) -> list[dict[str, Any]]:
    """Build a stage-by-stage irrigation & pump runtime plan using summer rice-season climate."""
    bounds = [
        (0.0, 0.20, "الشتل والتأسيس", 1.05, 5.5, 24.0, 5),
        (0.20, 0.40, "النمو والتفريع", 1.13, 6.4, 30.0, 5),
        (0.40, 0.80, "تكوين السنابل والإزهار (الذروة)", 1.20, 6.8, 36.0, 4),
        (0.80, 1.0, "امتلاء الحبوب والنضج", 0.90, 5.6, 22.0, 6),
    ]
    efficiency = max(0.3, max(efficiency_pct, 65.0) / 100.0)

    stages_out: list[dict[str, Any]] = []
    for start_f, end_f, name_ar, kc, fallback_et0, stage_refill_mm, min_interval in bounds:
        start_day = round(start_f * season_days)
        end_day = max(start_day + 1, round(end_f * season_days))
        mid_date = planting_date + timedelta(days=(start_day + end_day) // 2)

        et0_val = fallback_et0
        if monthly_climate:
            climate = monthly_climate.get(calendar.month_abbr[mid_date.month].upper())
            if climate and all(
                climate.get(k) is not None
                for k in ("tmin_c", "tmax_c", "rh_pct", "wind_2m_m_s", "solar_mj_m2_day")
            ):
                try:
                    pressure = float(climate.get("pressure_kpa") or pressure_default_kpa)
                    et0_val = eto_fao56(
                        float(climate["tmin_c"]), float(climate["tmax_c"]),
                        float(climate["rh_pct"]), float(climate["wind_2m_m_s"]),
                        float(climate["solar_mj_m2_day"]), pressure,
                        latitude, mid_date.timetuple().tm_yday,
                    )
                except (ValueError, OverflowError):
                    pass

        etc_mm_day = round(et0_val * kc, 2)
        daily_net_mm = etc_mm_day + percolation_mm_day
        daily_gross_m3 = round((daily_net_mm * 4.2 * area_feddan) / efficiency, 1)
        interval_days = max(min_interval, min(9, round(stage_refill_mm / max(1.0, daily_net_mm)) + 1))
        irrigation_m3 = round((stage_refill_mm * 4.2 * area_feddan) / efficiency, 1)
        duration_minutes = round((irrigation_m3 / pump_flow_m3_h) * 60) if pump_flow_m3_h else None

        stages_out.append({
            "stage_ar": name_ar,
            "start_date": (planting_date + timedelta(days=start_day)).isoformat(),
            "end_date": (planting_date + timedelta(days=end_day)).isoformat(),
            "duration_days": end_day - start_day,
            "et0_mm_day": round(et0_val, 2),
            "kc": kc,
            "etc_mm_day": etc_mm_day,
            "daily_gross_m3": daily_gross_m3,
            "interval_days": interval_days,
            "irrigation_m3": irrigation_m3,
            "duration_minutes": duration_minutes,
            "duration_text_ar": _format_duration_ar(duration_minutes),
        })

    return stages_out


def build_full_season_calendar(
    planting_date: date,
    season_days: int,
    stage_plan: list[dict[str, Any]],
    land_preparation_mm: float,
    establishment_water_mm: float,
    efficiency_pct: float,
    area_feddan: float,
    pump_flow_m3_h: float | None,
) -> list[dict[str, Any]]:
    """Generate a concrete full-season irrigation & agronomic calendar with exact dates, times, and pump runtimes."""
    efficiency = max(0.3, efficiency_pct / 100.0)
    calendar_events: list[dict[str, Any]] = []

    def make_event(
        ev_date: date,
        time_ar: str,
        title_ar: str,
        stage_ar: str,
        water_m3: float,
        advice_ar: str,
    ) -> dict[str, Any]:
        mins = round((water_m3 / pump_flow_m3_h) * 60) if pump_flow_m3_h and water_m3 > 0 else None
        return {
            "date": ev_date.isoformat(),
            "time_ar": time_ar,
            "title_ar": title_ar,
            "stage_ar": stage_ar,
            "water_m3": round(water_m3, 1),
            "duration_minutes": mins,
            "duration_text_ar": _format_duration_ar(mins),
            "advice_ar": advice_ar,
        }

    # 1. Nursery (1 qirat per feddan = 1/24 of total area)
    nursery_date = planting_date - timedelta(days=25)
    nursery_area = max(0.04, area_feddan / 24.0)
    nursery_m3 = (90.0 * 4.2 * nursery_area) / efficiency
    calendar_events.append(make_event(
        nursery_date,
        "6:00 صباحاً",
        "بداية المشتل (قيراط لكل فدان)",
        "تجهيز المشتل",
        round(nursery_m3, 1),
        "زراعة بذور المشتل (مساحة قيراط لكل فدان فقط) مع تسوية التربة بالليزر وتوفير رية خفيفة.",
    ))

    # 2. Land flooding / puddling before transplanting (~80-100mm net)
    prep_field_date = planting_date - timedelta(days=3)
    prep_mm = min(80.0, max(50.0, float(land_preparation_mm or 65.0)))
    prep_field_m3 = (prep_mm * 4.2 * area_feddan) / efficiency
    calendar_events.append(make_event(
        prep_field_date,
        "6:00 صباحاً",
        "رية الشراقة وتلويط الأرض المستديمة",
        "تجهيز الأرض",
        round(prep_field_m3, 1),
        "غمر الأرض المستديمة وتسويتها قبل نقل الشتلات بـ 3 أيام مع إضافة السوبر فوسفات.",
    ))

    # 3. Transplanting day
    calendar_events.append(make_event(
        planting_date,
        "7:00 صباحاً",
        "يوم الشتل في الأرض المستديمة",
        "الشتل والتأسيس",
        0.0,
        "نقل الشتلات بعمر 25–30 يوماً بمسافة 20×20 سم على عمق ماء ضحل (2–3 سم).",
    ))

    # 4. Recurring irrigations across the season (until 15 days before harvest = drying/weaning)
    cutoff_date = planting_date + timedelta(days=max(30, season_days - 15))
    irr_num = 1
    current_date = planting_date + timedelta(days=5)

    while current_date <= cutoff_date:
        # Find matching stage from stage_plan
        matched_stage = stage_plan[-1]
        for st in stage_plan:
            st_start = date.fromisoformat(st["start_date"])
            st_end = date.fromisoformat(st["end_date"])
            if st_start <= current_date <= st_end:
                matched_stage = st
                break

        days_since_transplant = (current_date - planting_date).days
        frac = days_since_transplant / max(1, season_days)

        if frac < 0.20:
            advice = "حافظ على منسوب ماء هادئ (3–5 سم) لتثبيت الجذور؛ رش مبيد الحشائش بعد الشتل بـ 4–7 أيام."
            time_ar = "6:00 صباحاً"
        elif frac < 0.40:
            advice = "مرحلة التفريع النشط: أضف الدفعة الأولى/الثانية من سماد اليوريا أو سلفات النشادر قبل الري مباشرة."
            time_ar = "6:00 صباحاً"
        elif frac < 0.80:
            advice = "مرحلة حرجة (طرد السنابل والإزهار): ممنوع تعطيش الأرض نهائياً وراقب أي إصابات باللفحة."
            time_ar = "5:30 مساءً"
        else:
            advice = "امتلاء الحبوب: ري خفيف متباعد تمهيداً لتجفيف الأرض قبل الحصاد."
            time_ar = "5:30 مساءً"

        calendar_events.append(make_event(
            current_date,
            time_ar,
            f"رية رقم {irr_num}",
            matched_stage["stage_ar"],
            matched_stage["irrigation_m3"],
            advice,
        ))
        irr_num += 1
        current_date += timedelta(days=max(3, int(matched_stage["interval_days"])))

    # 5. Pre-harvest weaning & harvest
    calendar_events.append(make_event(
        cutoff_date + timedelta(days=1),
        "صباحاً",
        "بدء الفطام (منع الري قبل الحصاد)",
        "تجفيف قبل الحصاد",
        0.0,
        "صرف المياه الزائدة ووقف الري قبل الحصاد بـ 15 يوماً لتسهيل الحصاد وتقليل الرطوبة بالحبوب.",
    ))
    calendar_events.append(make_event(
        planting_date + timedelta(days=season_days),
        "صباحاً",
        "موعد الحصاد المتوقع",
        "الحصاد",
        0.0,
        "الحصاد عند اصفرار 85–90% من الحبوب بالسنابل.",
    ))

    return calendar_events
