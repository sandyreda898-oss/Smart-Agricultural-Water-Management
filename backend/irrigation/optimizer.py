"""Daily ponded-water balance and look-ahead schedule comparison for rice."""

from __future__ import annotations

from typing import Any

M3_PER_MM_FEDDAN = 4.2  # 1 mm × 4,200 m²


def format_duration_ar(minutes: int | None) -> str | None:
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


def _run_scenario(
    days: list[dict[str, Any]], area_feddan: float, efficiency_pct: float,
    start_depth_mm: float, target_depth_mm: float, min_depth_mm: float,
    capacity_m3_day: float | None, allocation_m3: float | None,
    pump_flow_m3_h: float | None, optimized: bool,
) -> dict[str, Any]:
    storage = max(0.0, min(target_depth_mm, start_depth_mm))
    efficiency = efficiency_pct / 100.0
    volume_per_net_mm = M3_PER_MM_FEDDAN * area_feddan / efficiency
    daily: list[dict[str, Any]] = []
    total_m3 = total_overflow_mm = 0.0
    max_deficit_mm = 0.0
    remaining_allocation = allocation_m3
    allocation_limited = False

    for item in days:
        before = storage
        rain = max(0.0, float(item.get("rain_mm") or 0.0))
        losses = max(0.0, float(item["etc_mm"]) + float(item["percolation_mm_day"]))
        net_applied = 0.0
        event_gross_m3 = 0.0

        def irrigate_to(target: float) -> tuple[float, float, bool]:
            nonlocal storage, remaining_allocation, allocation_limited
            need = max(0.0, target - storage)
            desired_gross = need * volume_per_net_mm
            limits = [limit for limit in (capacity_m3_day, remaining_allocation) if limit is not None]
            gross = min([desired_gross, *limits])
            delivered_net = gross / volume_per_net_mm if volume_per_net_mm > 0 else 0.0
            storage += delivered_net
            if remaining_allocation is not None:
                remaining_allocation = max(0.0, remaining_allocation - gross)
                if gross + 1e-7 < desired_gross and remaining_allocation <= 1e-7:
                    allocation_limited = True
            return delivered_net, gross, delivered_net + 1e-7 < need

        shortfall = False
        if not optimized:
            added, gross, limited = irrigate_to(target_depth_mm)
            net_applied += added
            event_gross_m3 += gross
            shortfall = shortfall or limited

        uncapped = storage + rain
        overflow = max(0.0, uncapped - target_depth_mm)
        storage = min(target_depth_mm, uncapped)
        storage = max(0.0, storage - losses)

        if optimized and storage < min_depth_mm:
            added, gross, limited = irrigate_to(target_depth_mm)
            net_applied += added
            event_gross_m3 += gross
            shortfall = shortfall or limited

        if event_gross_m3 > 0:
            total_m3 += event_gross_m3
        total_overflow_mm += overflow
        max_deficit_mm = max(max_deficit_mm, max(0.0, min_depth_mm - storage))
        why = (
            "استفد من المطر المتوقع؛ لا رية اليوم." if optimized and event_gross_m3 <= 0 and rain > 0
            else "احتياطي الماء ما زال فوق الحد الأدنى الآمن المختار." if optimized and event_gross_m3 <= 0
            else "الماء وصل للحد الأدنى؛ الرية تعيد الغمر للمستوى المستهدف." if optimized
            else "سيناريو المقارنة يملأ الحوض إلى المستوى المستهدف قبل مطر اليوم." if event_gross_m3 > 0
            else "سيناريو المقارنة يحافظ على مستوى الماء المحدد."
        )
        daily.append({
            "date": item["date"], "stage_ar": item["stage_ar"],
            "eto_mm": item.get("eto_mm", item.get("et0_mm")), "kc": item["kc"], "etc_mm": item["etc_mm"],
            "rain_mm": round(rain, 2), "percolation_mm": round(float(item["percolation_mm_day"]), 2),
            "irrigation_net_mm": round(net_applied, 2), "irrigation_m3": round(event_gross_m3, 2),
            "duration_hours": round(event_gross_m3 / pump_flow_m3_h, 2) if pump_flow_m3_h else None,
            "duration_minutes": round((event_gross_m3 / pump_flow_m3_h) * 60) if (pump_flow_m3_h and event_gross_m3 > 0) else (0 if pump_flow_m3_h else None),
            "duration_text_ar": format_duration_ar(round((event_gross_m3 / pump_flow_m3_h) * 60)) if (pump_flow_m3_h and event_gross_m3 > 0) else ("لا تشغيل" if pump_flow_m3_h else None),
            "water_depth_start_mm": round(before, 2), "water_depth_end_mm": round(storage, 2),
            "overflow_mm": round(overflow, 2), "capacity_limited": shortfall, "reason_ar": why,
        })

    return {
        "total_gross_m3": round(total_m3, 2),
        "total_net_mm": round(total_m3 / volume_per_net_mm, 2) if volume_per_net_mm else 0.0,
        "overflow_mm": round(total_overflow_mm, 2),
        "ending_water_depth_mm": round(storage, 2),
        "max_water_layer_deficit_mm": round(max_deficit_mm, 2),
        "capacity_limited": any(row["capacity_limited"] for row in daily),
        "allocation_limited": allocation_limited,
        "remaining_allocation_m3": round(remaining_allocation, 2) if remaining_allocation is not None else None,
        "daily": daily,
    }


def compare_schedules(
    days: list[dict[str, Any]], area_feddan: float, efficiency_pct: float,
    start_depth_mm: float, target_depth_mm: float, min_depth_mm: float,
    capacity_m3_day: float | None = None, allocation_m3: float | None = None,
    pump_flow_m3_h: float | None = None,
) -> dict[str, Any]:
    """Compare a fixed-target baseline with a rain-aware, threshold-triggered plan."""
    baseline = _run_scenario(days, area_feddan, efficiency_pct, start_depth_mm, target_depth_mm,
                            min_depth_mm, capacity_m3_day, allocation_m3, pump_flow_m3_h, optimized=False)
    optimized = _run_scenario(days, area_feddan, efficiency_pct, start_depth_mm, target_depth_mm,
                              min_depth_mm, capacity_m3_day, allocation_m3, pump_flow_m3_h, optimized=True)
    raw_saved = baseline["total_gross_m3"] - optimized["total_gross_m3"]
    storage_difference = (
        baseline["ending_water_depth_mm"] - optimized["ending_water_depth_mm"]
    ) * area_feddan * M3_PER_MM_FEDDAN / (efficiency_pct / 100.0)
    adjusted = raw_saved - storage_difference
    feasible = not baseline["capacity_limited"] and not optimized["capacity_limited"]
    if not feasible:
        saved = None
        pct = None
    else:
        saved = round(max(0.0, adjusted), 2)
        pct = round(100.0 * saved / baseline["total_gross_m3"], 1) if baseline["total_gross_m3"] > 0 else 0.0
    constraints = [
        f"لا ينخفض عمق الماء عن {min_depth_mm:g} مم وفق الحد الذي أدخله المستخدم.",
        f"إعادة الملء لا تتجاوز {target_depth_mm:g} مم.",
        "المطر المتوقع يدخل ميزانية الماء؛ الفائض فوق مستوى الحوض يحسب جريانًا خارجًا.",
        "إذا لم تكف قدرة التوريد، تُظهر الخطة العجز بدل الادعاء بإمكان تنفيذها.",
    ]
    if allocation_m3 is not None:
        constraints.append(f"إجمالي الري في الأيام السبعة لا يتجاوز الحصة المدخلة ({allocation_m3:g} م³).")
    if capacity_m3_day is not None:
        constraints.append(f"الري اليومي لا يتجاوز قدرة التوريد المدخلة ({capacity_m3_day:g} م³/يوم).")
    return {
        "baseline": baseline,
        "optimized": optimized,
        "feasible": feasible,
        "water_saved_m3": saved,
        "water_saved_pct": pct,
        "unadjusted_difference_m3": round(raw_saved, 2),
        "terminal_storage_adjustment_m3": round(storage_difference, 2),
        "comparison_basis": "7-day forecast scenario; fixed target versus rain-aware threshold trigger",
        "warning_ar": (
            "مقارنة افتراضية على توقع 7 أيام، وليست وفراً مقاساً. تمت تسوية فرق الماء المتبقي بالحوض."
            if feasible else "القدرة اليومية المدخلة لا تكفي للحفاظ على الحد الأدنى المختار؛ لا يُعرض وفر في هذه الحالة."
        ),
        "constraints_ar": constraints,
    }

