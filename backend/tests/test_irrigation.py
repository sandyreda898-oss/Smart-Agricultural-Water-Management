from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from irrigation.agronomy import (
    effective_rainfall_fao, eto_fao56, percolation_for_soil, rice_stage, seasonal_projection,
)
from irrigation.ml import status as ml_status
from irrigation.optimizer import compare_schedules
from irrigation.routes import FarmInput, ModelPredictionInput, create_irrigation_router


def test_fao56_penman_monteith_returns_bounded_daily_et0():
    value = eto_fao56(12, 25, 55, 2.1, 18, 101.0, 30.0, 170)
    assert 0 < value < 15


def test_rice_stage_coefficients_and_interpolation():
    assert rice_stage(0, 150)["kc"] == 1.05
    assert rice_stage(75, 150)["kc"] == 1.2
    assert rice_stage(149, 150)["kc"] < 0.91
    assert rice_stage(-1, 150)["key"] == "before_planting"


@pytest.mark.parametrize("soil,expected", [("clay", 4.0), ("loam", 6.0), ("sand", 8.0), ("unknown", 6.0)])
def test_soil_percolation_assumptions_are_exposed(soil, expected):
    assert percolation_for_soil(soil, None)[0] == expected
    assert percolation_for_soil(soil, 5.25)[0] == 5.25


def test_effective_rainfall_follows_piecewise_fao_rice_approximation():
    assert effective_rainfall_fao(50) == 20
    assert effective_rainfall_fao(100) == 55
    assert effective_rainfall_fao(5) == 0


def test_seasonal_projection_includes_rice_specific_water_and_feddan_conversion():
    monthly = {
        month: {"tmin_c": 12, "tmax_c": 25, "rh_pct": 55, "wind_2m_m_s": 2,
                "solar_mj_m2_day": 18, "rain_mm_day": 0.1, "pressure_kpa": 101}
        for month in ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
    }
    result = seasonal_projection(date(2026, 1, 1), 120, 30, monthly, 101.3, 4, 200, 100, 60, 2)
    assert result is not None
    assert result["percolation_total_mm"] == 480
    assert result["land_preparation_mm"] == 200
    assert result["establishment_layer_mm"] == 100
    assert result["gross_irrigation_m3"] == pytest.approx(result["gross_irrigation_mm"] * 2 * 4.2)


def _forecast(rain):
    return [
        {"date": f"2026-07-{day:02d}", "etc_mm": 5.0, "percolation_mm_day": 4.0,
         "et0_mm": 4.0, "kc": 1.2, "stage_ar": "مرحلة اختبار", "rain_mm": precipitation}
        for day, precipitation in enumerate(rain, 1)
    ]


def test_rain_aware_optimizer_accounts_for_terminal_storage_before_reporting_savings():
    dry = compare_schedules(_forecast([0, 0, 0]), 2, 60, 50, 50, 20)
    rainy = compare_schedules(_forecast([0, 35, 0]), 2, 60, 50, 50, 20)
    assert dry["feasible"] and rainy["feasible"]
    assert dry["water_saved_m3"] == 0
    assert rainy["water_saved_m3"] >= 0
    assert "سيناريو" in rainy["warning_ar"]


def test_pump_capacity_shortfall_withholds_savings_claim():
    result = compare_schedules(_forecast([0, 0, 0]), 3, 60, 20, 50, 20, capacity_m3_day=1)
    assert result["feasible"] is False
    assert result["water_saved_m3"] is None
    assert result["optimized"]["capacity_limited"]


def test_farmer_input_rejects_unsafe_water_level_order():
    with pytest.raises(ValueError):
        FarmInput(latitude=30, longitude=31, area_feddan=1, planting_date=date.today(),
                  target_water_depth_mm=30, minimum_water_depth_mm=40)


def test_model_endpoint_is_transparent_when_only_incompatible_water_artifacts_exist():
    assert ml_status()["status"] == "collecting_field_data"

    def auth():
        return type("User", (), {"id": 7})()

    def unused():
        return None

    app = FastAPI()
    app.include_router(create_irrigation_router(unused, auth, object, object, object))
    body = ModelPredictionInput(
        et0_mm=4, precipitation_mm=0, tmean_c=22, rh_pct=50,
        solar_mj_m2_day=18, wind_ms=2, growth_day=40, kc=1.1,
        percolation_mm_day=6, soil_texture="loam", irrigation_system="flood",
        standing_water_mm=50, area_feddan=2,
    ).model_dump()
    response = TestClient(app).post("/api/irrigation/predict", json=body)
    assert response.status_code == 200
    assert response.json()["status"] == "collecting_field_data"
    assert response.json()["prediction_mm"] is None
