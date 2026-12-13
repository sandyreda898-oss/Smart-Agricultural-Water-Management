"""Authenticated irrigation API and persistence for farm scenarios."""

from __future__ import annotations

import json
import math
from datetime import date, datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func

from .agronomy import (
    build_full_season_calendar, crop_timeline, eto_fao56, percolation_for_soil,
    recommend_egypt_rice_plan, rice_stage, seasonal_projection, seasonal_stage_plan,
)
from .ml import predict as predict_ml, status as ml_status
from .optimizer import compare_schedules
from .soil import fetch_soil_profile
from .weather import WeatherUnavailable, current_conditions, weather_bundle

FEDDAN_M2 = 4200.0
EFFICIENCY_DEFAULTS = {
    "flood": 60.0, "laser_levelled": 65.0, "alternate_wetting_drying": 65.0,
    "drip": 85.0, "sprinkler": 75.0, "other": 60.0,
}


class FarmInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farm_id: int | None = Field(default=None, ge=1)
    farm_name: str = Field(default="أرضي", min_length=1, max_length=100)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    area_feddan: float = Field(gt=0, le=100000)
    crop_type: Literal["rice"] = "rice"
    rice_variety: str = Field(default="غير محدد", min_length=1, max_length=100)
    planting_date: date | None = None
    season_days: int = Field(default=135, ge=90, le=210)
    irrigation_system: Literal["flood", "laser_levelled", "alternate_wetting_drying", "drip", "sprinkler", "other"] = "flood"
    soil_texture: Literal["clay", "loam", "sand", "unknown"] = "unknown"
    efficiency_pct: float | None = Field(default=None, ge=30, le=100)
    percolation_mm_day: float | None = Field(default=None, ge=1, le=12)
    land_preparation_mm: float = Field(default=80, ge=0, le=400)
    establishment_water_mm: float = Field(default=40, ge=0, le=200)
    current_water_depth_mm: float = Field(default=25, ge=0, le=150)
    target_water_depth_mm: float = Field(default=50, ge=20, le=150)
    minimum_water_depth_mm: float = Field(default=15, ge=0, le=100)
    pump_type: str | None = Field(default=None, max_length=60)
    pipe_diameter_inch: int | None = Field(default=None, ge=1, le=24)
    previous_crop: Literal["wheat", "clover", "faba_bean", "sugar_beet", "fallow"] = "wheat"
    pump_flow_m3_h: float | None = Field(default=None, gt=0, le=100000)
    preview_stage: Literal["auto", "initial", "development", "mid", "late"] = "auto"
    max_daily_delivery_m3: float | None = Field(default=None, gt=0, le=100000000)
    available_water_m3_week: float | None = Field(default=None, ge=0, le=100000000)

    @model_validator(mode="after")
    def water_levels_are_ordered(self):
        if self.minimum_water_depth_mm > self.target_water_depth_mm:
            raise ValueError("الحد الأدنى لعمق الماء لا يمكن أن يكون أكبر من مستوى إعادة الملء")
        if self.current_water_depth_mm > self.target_water_depth_mm:
            raise ValueError("عمق الماء الحالي لا يمكن أن يتجاوز مستوى إعادة الملء")
        return self


class ModelPredictionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    et0_mm: float = Field(ge=0, le=30)
    precipitation_mm: float = Field(ge=0, le=500)
    tmean_c: float = Field(ge=-10, le=60)
    rh_pct: float = Field(ge=0, le=100)
    solar_mj_m2_day: float = Field(ge=0, le=60)
    wind_ms: float = Field(ge=0, le=100)
    growth_day: int = Field(ge=0, le=210)
    growth_stage_ar: str = Field(default="", max_length=80)
    crop_type: Literal["rice"] = "rice"
    rice_variety: str = Field(default="غير محدد", max_length=100)
    kc: float = Field(ge=0, le=3)
    percolation_mm_day: float = Field(ge=0, le=20)
    soil_texture: str = Field(default="unknown", max_length=40)
    irrigation_system: str = Field(default="flood", max_length=40)
    standing_water_mm: float = Field(ge=0, le=150)
    area_feddan: float = Field(gt=0, le=100000)
    farm_id: int | None = Field(default=None, ge=1)


class WaterRecordInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farm_id: int = Field(ge=1)
    applied_at: date
    water_m3: float = Field(ge=0, le=100000000)
    depth_mm: float | None = Field(default=None, ge=0, le=10000)
    note: str = Field(default="", max_length=500)


def _weather_error(exc: WeatherUnavailable) -> HTTPException:
    return HTTPException(status_code=502, detail=str(exc))


def _farm_dict(farm: Any) -> dict[str, Any]:
    return {
        "farm_id": farm.farm_id, "farm_name": farm.farm_name,
        "latitude": farm.latitude, "longitude": farm.longitude,
        "area_feddan": farm.area_feddan, "crop_type": farm.crop_type,
        "rice_variety": farm.rice_variety,
        "planting_date": farm.planting_date.isoformat(), "season_days": farm.season_days,
        "irrigation_system": farm.irrigation_system, "soil_texture": farm.soil_texture,
        "efficiency_pct": farm.efficiency_pct, "percolation_mm_day": farm.percolation_mm_day,
        "land_preparation_mm": farm.land_preparation_mm,
        "establishment_water_mm": farm.establishment_water_mm,
        "current_water_depth_mm": farm.current_water_depth_mm,
        "target_water_depth_mm": farm.target_water_depth_mm,
        "minimum_water_depth_mm": farm.minimum_water_depth_mm,
        "pump_flow_m3_h": farm.pump_flow_m3_h,
        "max_daily_delivery_m3": farm.max_daily_delivery_m3,
        "available_water_m3_week": farm.available_water_m3_week,
    }


def _upsert_farm(data: FarmInput, user: Any, session: Any, farm_model: Any) -> Any:
    farm = None
    if data.farm_id is not None:
        farm = session.query(farm_model).filter_by(farm_id=data.farm_id, user_id=user.id).first()
        if farm is None:
            raise HTTPException(status_code=404, detail="الأرض دي مش موجودة في حسابك.")
    else:
        farm = farm_model(user_id=user.id)
        session.add(farm)
    efficiency = data.efficiency_pct or EFFICIENCY_DEFAULTS[data.irrigation_system]
    rec = recommend_egypt_rice_plan(data.latitude, data.longitude)
    values = data.model_dump(exclude={"farm_id", "pump_type", "pipe_diameter_inch", "preview_stage", "previous_crop"})
    if not values.get("planting_date"):
        values["planting_date"] = rec["recommended_planting_date"]
    if values.get("soil_texture") == "unknown":
        values["soil_texture"] = rec["default_soil_texture"]
    if not values.get("rice_variety") or values["rice_variety"] == "غير محدد":
        values["rice_variety"] = rec["recommended_variety"]
    values["efficiency_pct"] = efficiency
    for key, value in values.items():
        setattr(farm, key, value)
    session.flush()
    return farm


def _recent_nasa_et0(weather: dict[str, Any], latitude: float) -> dict[str, Any]:
    observed = weather.get("observed")
    if not observed:
        return {"source": None, "valid_days": 0, "average_et0_mm_day": None}
    from .agronomy import eto_fao56
    values = []
    for row in observed.get("days", []):
        required = ("tmin_c", "tmax_c", "rh_pct", "wind_2m_m_s", "solar_mj_m2_day")
        if any(row.get(key) is None for key in required):
            continue
        try:
            values.append(eto_fao56(
                row["tmin_c"], row["tmax_c"], row["rh_pct"], row["wind_2m_m_s"],
                row["solar_mj_m2_day"], row.get("pressure_kpa") or 101.3,
                latitude, date.fromisoformat(row["date"]).timetuple().tm_yday,
            ))
        except (ValueError, OverflowError):
            continue
    return {
        "source": observed.get("source"), "period_start": observed.get("period_start"),
        "period_end": observed.get("period_end"), "valid_days": len(values),
        "average_et0_mm_day": round(sum(values) / len(values), 2) if values else None,
    }


def _calculate(data: FarmInput, weather: dict[str, Any], farm_id: int) -> dict[str, Any]:
    soil_profile = fetch_soil_profile(data.latitude, data.longitude)
    recommendation = recommend_egypt_rice_plan(
        data.latitude, data.longitude, previous_crop=data.previous_crop, soil_profile=soil_profile
    )
    planting_date = data.planting_date or recommendation["recommended_planting_date"]
    effective_soil = soil_profile["texture_key"] if data.soil_texture == "unknown" else data.soil_texture
    effective_variety = recommendation["recommended_variety"] if (not data.rice_variety or data.rice_variety == "غير محدد") else data.rice_variety
    if data.percolation_mm_day is not None:
        percolation, percolation_source = float(data.percolation_mm_day), "قيمة أدخلها المستخدم"
    elif data.soil_texture == "unknown":
        percolation = float(soil_profile["estimated_percolation_mm_day"])
        percolation_source = soil_profile["source"]
    else:
        percolation, percolation_source = percolation_for_soil(effective_soil, None)
    efficiency = data.efficiency_pct or EFFICIENCY_DEFAULTS[data.irrigation_system]
    pressure = float(weather["pressure_kpa_for_forecast"])
    forecast_rows = weather["forecast"]["days"]
    daily: list[dict[str, Any]] = []
    for row in forecast_rows:
        required = ("date", "tmin_c", "tmax_c", "rh_pct", "solar_mj_m2_day", "wind_10m_m_s", "rain_mm")
        if any(row.get(key) is None for key in required):
            continue
        wind2m = float(row["wind_10m_m_s"]) * 4.87 / math.log(67.8 * 10.0 - 5.42)
        day = date.fromisoformat(row["date"])
        try:
            eto = eto_fao56(
                float(row["tmin_c"]), float(row["tmax_c"]), float(row["rh_pct"]), wind2m,
                float(row["solar_mj_m2_day"]), pressure, data.latitude, day.timetuple().tm_yday,
            )
        except (ValueError, OverflowError):
            continue
        if data.preview_stage != "auto":
            stage_day_map = {"initial": 10, "development": round(data.season_days * 0.30), "mid": round(data.season_days * 0.60), "late": round(data.season_days * 0.90)}
            crop_day = stage_day_map[data.preview_stage]
        else:
            crop_day = (day - planting_date).days
        stage = rice_stage(crop_day, data.season_days)
        etc = eto * stage["kc"]
        daily_percolation = percolation if stage["kc"] > 0 else 0.0
        daily.append({
            "date": row["date"], "tmin_c": row["tmin_c"], "tmax_c": row["tmax_c"],
            "rh_pct": row["rh_pct"], "wind10_m_s": row["wind_10m_m_s"], "wind2m_m_s": round(wind2m, 3),
            "solar_mj_m2_day": row["solar_mj_m2_day"], "rain_mm": row["rain_mm"],
            "rain_probability_pct": row.get("rain_probability_pct"),
            "et0_mm": eto, "et0_open_meteo_mm": row.get("et0_open_meteo_mm"),
            "kc": stage["kc"], "etc_mm": round(etc, 3),
            "percolation_mm_day": daily_percolation,
            "stage_ar": stage["name_ar"], "growth_day": max(0, crop_day),
            "field_net_demand_mm": round(max(0.0, etc + daily_percolation - float(row["rain_mm"])), 2),
        })
    if not daily:
        raise HTTPException(status_code=502, detail="بيانات توقعات الطقس غير كافية لحساب احتياج الري بأمان.")

    comparison = compare_schedules(
        daily, data.area_feddan, efficiency, data.current_water_depth_mm,
        data.target_water_depth_mm, data.minimum_water_depth_mm,
        data.max_daily_delivery_m3, data.available_water_m3_week, data.pump_flow_m3_h,
    )
    if weather["forecast"].get("is_climatology"):
        comparison["comparison_basis"] = "7-day NASA POWER climate-normal scenario; fixed target versus rain-aware threshold trigger"
        comparison["warning_ar"] = (
            "الخطة مبنية على متوسطات NASA POWER لنفس أيام السنة وليست توقعًا فعليًا؛ "
            "الوفر سيناريو تقديري، وتمت تسوية فرق الماء المتبقي بالحوض."
        )
    projection = None
    monthly = (weather.get("climatology") or {}).get("monthly")
    if monthly:
        projection = seasonal_projection(
            planting_date, data.season_days, data.latitude, monthly,
            pressure, percolation, data.land_preparation_mm, data.establishment_water_mm,
            efficiency, data.area_feddan,
        )

    crop_day_now = (date.today() - planting_date).days
    stage_now = rice_stage(crop_day_now, data.season_days)
    is_off_season = (date.today().month not in (4, 5, 6, 7, 8, 9)) or (crop_day_now < 0) or (crop_day_now >= data.season_days)
    refill_mm = max(35.0, float(data.target_water_depth_mm - data.minimum_water_depth_mm))
    stage_plan = seasonal_stage_plan(
        planting_date, data.season_days, data.latitude, monthly, pressure,
        percolation, efficiency, data.area_feddan, refill_mm, data.pump_flow_m3_h,
    )
    peak_stage = stage_plan[2] if len(stage_plan) > 2 else stage_plan[0]
    irrigation_calendar = build_full_season_calendar(
        planting_date, data.season_days, stage_plan,
        data.land_preparation_mm, data.establishment_water_mm,
        efficiency, data.area_feddan, data.pump_flow_m3_h,
    )
    opt_days = comparison["optimized"]["daily"]
    next_event = next((item for item in opt_days if item["irrigation_m3"] > 0), None)
    first_day = daily[0]
    daily_net_m3 = first_day["field_net_demand_mm"] * data.area_feddan * 4.2
    daily_gross_m3 = daily_net_m3 / (efficiency / 100.0)
    ml_features = {
        "et0_mm": first_day["et0_mm"], "precipitation_mm": float(first_day["rain_mm"]),
        "tmean_c": (float(first_day["tmin_c"]) + float(first_day["tmax_c"])) / 2.0,
        "rh_pct": float(first_day["rh_pct"]), "solar_mj_m2_day": float(first_day["solar_mj_m2_day"]),
        "wind_ms": float(first_day["wind2m_m_s"]), "growth_day": first_day["growth_day"],
        "growth_stage_ar": first_day["stage_ar"], "crop_type": data.crop_type,
        "rice_variety": effective_variety,
        "kc": first_day["kc"], "percolation_mm_day": first_day["percolation_mm_day"],
        "soil_texture": data.soil_texture, "irrigation_system": data.irrigation_system,
        "standing_water_mm": data.current_water_depth_mm, "area_feddan": data.area_feddan,
    }
    ml = predict_ml(ml_features)
    season_warning_ar = None
    if planting_date.month not in (4, 5, 6, 7):
        season_warning_ar = (
            f"تنبيه زراعي: تاريخ الزراعة ({planting_date.isoformat()}) خارج موسم الأرز المعتاد في مصر "
            "(منتصف أبريل حتى نهاية يونيو). يُنصح بضبط تاريخ الزراعة على مايو أو يونيو للحصول على نتائج موسمية واقعية."
        )
    pump_flow_m3_min = round(data.pump_flow_m3_h / 60.0, 3) if data.pump_flow_m3_h else None
    return {
        "farm_id": farm_id,
        "is_off_season": is_off_season,
        "season_warning_ar": season_warning_ar,
        "recommendation": {
            **recommendation,
            "recommended_planting_date": recommendation["recommended_planting_date"].isoformat(),
            "effective_soil_texture": effective_soil,
            "effective_variety": effective_variety,
        },
        "soil_profile": soil_profile,
        "stage_plan": stage_plan,
        "irrigation_calendar": irrigation_calendar,
        "calculated_at": datetime.now(timezone.utc).isoformat(),
        "farm": {**data.model_dump(mode="json"), "farm_id": farm_id, "efficiency_pct": efficiency,
                 "percolation_mm_day": percolation},
        "crop": {
            "name_ar": "الأرز", "variety": effective_variety, "planting_date": planting_date.isoformat(),
            "season_days": data.season_days, "day_after_planting": crop_day_now,
            "growth_stage": stage_now, "timeline": crop_timeline(planting_date, data.season_days),
        },
        "weather": {
            "nasa_power_observations": weather.get("observed"),
            "nasa_power_climatology": (weather.get("climatology") or {}).get("source"),
            "forecast": weather["forecast"],
            "recent_et0": _recent_nasa_et0(weather, data.latitude),
            "warnings": weather.get("warnings", []),
        },
        "agronomy": {
            "method": "FAO-56 Penman-Monteith ET0; ETc = ET0 × Kc; flooded-rice field water balance",
            "pressure_kpa": pressure, "mean_forecast_et0_mm_day": round(sum(x["et0_mm"] for x in daily) / len(daily), 2),
            "today_etc_mm": first_day["etc_mm"], "today_net_field_demand_mm": first_day["field_net_demand_mm"],
            "today_gross_water_m3": round(daily_gross_m3, 1),
            "percolation_mm_day": percolation, "percolation_assumption": percolation_source,
            "efficiency_pct": efficiency,
            "seasonal_projection": projection,
            "available_water_m3_week": data.available_water_m3_week,
            "assumptions_ar": [
                "الأرز المغمور يحتاج ETc والتسرب/الترشيح وتجهيز الأرض وطبقة التأسيس؛ ETc وحده ليس إجمالي الري.",
                "قيم FAO الافتراضية القابلة للتعديل: تجهيز 200 مم، وتأسيس طبقة 100 مم.",
                "التسرب الافتراضي: طين 4، طمي 6، رمل 8 مم/يوم؛ القياس الحقلي أدق.",
                "كفاءة النظام الافتراضية تقدير أولي حسب نوعه؛ أدخل الكفاءة المقاسة عند توفرها.",
                "الموسم الكامل إسقاط من المتوسطات المناخية الشهرية وليس توقعًا موسميًا؛ وجدول الري القادم يستخدم توقع 7 أيام.",
            ],
            "sources": [
                {"name": "FAO Irrigation and Drainage Paper 56", "url": "https://www.fao.org/4/x0490e/x0490e00.htm"},
                {"name": "FAO paddy-rice irrigation water needs", "url": "https://www.fao.org/4/s2022e/s2022e08.htm"},
            ],
        },
        "forecast_days": daily,
        "schedule": {
            "next_irrigation_date": next_event["date"] if next_event else None,
            "next_irrigation_m3": next_event["irrigation_m3"] if next_event else 0,
            "next_duration_hours": next_event["duration_hours"] if next_event else None,
            "next_duration_minutes": next_event["duration_minutes"] if next_event else None,
            "next_duration_text_ar": next_event["duration_text_ar"] if next_event else None,
            "pump_flow_m3_h": data.pump_flow_m3_h,
            "pump_flow_m3_min": pump_flow_m3_min,
            "typical_irrigation_m3": peak_stage["irrigation_m3"],
            "typical_duration_text_ar": peak_stage["duration_text_ar"],
            "typical_interval_days": peak_stage["interval_days"],
            "typical_daily_gross_m3": peak_stage["daily_gross_m3"],
            "days": opt_days,
            "notice_ar": ("لا توجد رية متوقعة ضمن الأيام المتاحة؛ راجعي التوقعات أو فعّلي معاينة مرحلة النمو."
                          if next_event is None else next_event["reason_ar"]),
        },
        "optimization": comparison,
        "ml": {
            **ml,
            "role_ar": "تقدير FAO-56 وميزانية الماء هما التوصية الحالية؛ النموذج التجريبي غير ملائم لكمية ري فعلية للأرز.",
        },
        "data_quality": {
            "forecast_days_used": len(daily), "forecast_days_requested": len(forecast_rows),
            "weather_sources": [weather["forecast"].get("source"),
                                (weather.get("observed") or {}).get("source"),
                                (weather.get("climatology") or {}).get("source")],
        },
    }


def create_irrigation_router(db_dependency, current_user_dependency, farm_model, run_model, record_model):
    router = APIRouter(prefix="/api/irrigation", tags=["Smart irrigation"])

    def owned_farm(farm_id: int, user: Any, session: Any):
        farm = session.query(farm_model).filter_by(farm_id=farm_id, user_id=user.id).first()
        if farm is None:
            raise HTTPException(status_code=404, detail="الأرض دي مش موجودة في حسابك.")
        return farm

    def compute_and_save(data: FarmInput, user: Any, session: Any) -> dict[str, Any]:
        farm = _upsert_farm(data, user, session, farm_model)
        try:
            weather = weather_bundle(data.latitude, data.longitude)
        except WeatherUnavailable as exc:
            session.rollback()
            raise _weather_error(exc) from exc
        result = _calculate(data, weather, farm.farm_id)
        run = run_model(
            farm_id=farm.farm_id, user_id=user.id,
            input_json=data.model_dump_json(), result_json=json.dumps(result, ensure_ascii=False),
        )
        session.add(run)
        session.commit()
        return result

    @router.get("/weather")
    def get_weather(
        latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
        user=Depends(current_user_dependency),
    ):
        try:
            bundle = weather_bundle(latitude, longitude)
        except WeatherUnavailable as exc:
            raise _weather_error(exc) from exc
        return bundle

    @router.get("/current-weather")
    def get_current_weather(
        latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
        user=Depends(current_user_dependency),
    ):
        try:
            return current_conditions(latitude, longitude)
        except WeatherUnavailable as exc:
            raise _weather_error(exc) from exc

    @router.get("/model-status")
    def get_model_status(user=Depends(current_user_dependency)):
        return ml_status()

    @router.post("/calculate")
    def calculate(data: FarmInput, user=Depends(current_user_dependency), session=Depends(db_dependency)):
        return compute_and_save(data, user, session)

    @router.post("/optimize")
    def optimize(data: FarmInput, user=Depends(current_user_dependency), session=Depends(db_dependency)):
        result = compute_and_save(data, user, session)
        return {"farm_id": result["farm_id"], "optimization": result["optimization"],
                "schedule": result["schedule"], "calculated_at": result["calculated_at"]}

    @router.post("/predict")
    def predict(data: ModelPredictionInput, user=Depends(current_user_dependency)):
        features = data.model_dump(exclude={"farm_id"})
        return predict_ml(features)

    @router.post("/records")
    def add_water_record(data: WaterRecordInput, user=Depends(current_user_dependency), session=Depends(db_dependency)):
        farm = owned_farm(data.farm_id, user, session)
        depth = data.depth_mm
        if depth is None:
            area_m2 = float(farm.area_feddan) * FEDDAN_M2
            depth = data.water_m3 * 1000.0 / area_m2 if area_m2 else 0.0
        record = record_model(
            farm_id=farm.farm_id, user_id=user.id, applied_at=data.applied_at,
            water_m3=data.water_m3, depth_mm=depth, note=data.note.strip(),
        )
        session.add(record)
        session.commit()
        session.refresh(record)
        return {"record_id": record.record_id, "farm_id": farm.farm_id,
                "applied_at": record.applied_at.isoformat(), "water_m3": record.water_m3,
                "depth_mm": record.depth_mm, "note": record.note}

    @router.get("/farms")
    def list_farms(user=Depends(current_user_dependency), session=Depends(db_dependency)):
        farms = session.query(farm_model).filter_by(user_id=user.id).order_by(farm_model.updated_at.desc()).all()
        return {"farms": [_farm_dict(farm) for farm in farms]}

    @router.get("/schedule/{farm_id}")
    def get_schedule(farm_id: int, user=Depends(current_user_dependency), session=Depends(db_dependency)):
        farm = owned_farm(farm_id, user, session)
        run = (session.query(run_model).filter_by(farm_id=farm.farm_id, user_id=user.id)
               .order_by(run_model.computed_at.desc()).first())
        if run is None:
            raise HTTPException(status_code=404, detail="لسه مفيش خطة ري محفوظة للأرض دي.")
        result = json.loads(run.result_json)
        return {**result, "farm_id": farm.farm_id, "calculated_at": run.computed_at.isoformat()}

    @router.get("/history/{farm_id}")
    def get_history(farm_id: int, user=Depends(current_user_dependency), session=Depends(db_dependency)):
        farm = owned_farm(farm_id, user, session)
        runs = (session.query(run_model).filter_by(farm_id=farm.farm_id, user_id=user.id)
                .order_by(run_model.computed_at.desc()).limit(30).all())
        history = []
        for run in runs:
            result = json.loads(run.result_json)
            projection = result.get("agronomy", {}).get("seasonal_projection") or {}
            history.append({
                "run_id": run.run_id, "computed_at": run.computed_at.isoformat(),
                "next_irrigation_date": result.get("schedule", {}).get("next_irrigation_date"),
                "seasonal_gross_m3": projection.get("gross_irrigation_m3"),
                "saved_m3_scenario": result.get("optimization", {}).get("water_saved_m3"),
            })
        record_query = session.query(record_model).filter_by(farm_id=farm.farm_id, user_id=user.id)
        records = (record_query
                   .order_by(record_model.applied_at.desc()).limit(100).all())
        measured_total = (session.query(func.coalesce(func.sum(record_model.water_m3), 0.0))
                          .filter_by(farm_id=farm.farm_id, user_id=user.id).scalar())
        measurements = [{
            "record_id": row.record_id, "applied_at": row.applied_at.isoformat(),
            "water_m3": row.water_m3, "depth_mm": row.depth_mm, "note": row.note,
        } for row in records]
        return {"farm_id": farm.farm_id, "history": history, "measurements": measurements,
                "measured_total_m3": round(float(measured_total or 0.0), 2),
                "measured_records": record_query.count()}

    return router

