"""Transparent status and inference for a future field-measured irrigation model."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]
WATER_DIR = PROJECT_ROOT / "Water"
ACTIVE_MODEL = WATER_DIR / "irrigation_observed_model.joblib"
ACTIVE_METADATA = WATER_DIR / "irrigation_observed_model_metadata.json"
LEGACY_METADATA = WATER_DIR / "model_metadata.json"
LEGACY_METRICS = WATER_DIR / "model_metrics.json"


def status() -> dict[str, Any]:
    if ACTIVE_MODEL.is_file() and ACTIVE_METADATA.is_file():
        try:
            metadata = json.loads(ACTIVE_METADATA.read_text(encoding="utf-8"))
            if metadata.get("target") == "observed_irrigation_mm" and metadata.get("group_column") == "farm_id":
                return {
                    "status": "ready",
                    "name": metadata.get("model_name", "نموذج ميداني"),
                    "target": "عمق الري المسجل فعليًا بالملليمتر",
                    "rows": metadata.get("training_rows"),
                    "farms": metadata.get("training_farms"),
                    "metrics": metadata.get("test_metrics"),
                    "feature_importance": metadata.get("feature_importance", []),
                    "warning_ar": "مؤشر مساعد مدرّب على سجلات ميدانية؛ يظل تقدير FAO-56 والميزانية المائية مرجع القرار.",
                }
        except (OSError, json.JSONDecodeError):
            pass

    legacy = {}
    metrics = {}
    try:
        legacy = json.loads(LEGACY_METADATA.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        pass
    try:
        metrics = json.loads(LEGACY_METRICS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        pass
    artifact_exists = any(WATER_DIR.glob("best_model*.joblib"))
    legacy_incompatibility = None
    if legacy:
        legacy_incompatibility = (
            "النموذج القديم للتجربة فقط، ويتوقع عجزًا موسميًا تقريبيًا لا كمية الري الفعلية؛ لذلك لا نستخدمه في التوصية. "
            "حساب احتياج المياه وجدول الري يعملان بمعادلات الري وبيانات الطقس بشكل مستقل عن النموذج."
        )
    return {
        "status": "collecting_field_data",
        "name": legacy.get("model_name", "لا يوجد نموذج ري ميداني جاهز"),
        "target": legacy.get("target_description", "كمية الري الميدانية المسجلة"),
        "existing_artifact_present": artifact_exists,
        "legacy_metrics": metrics or None,
        "warning_ar": legacy_incompatibility or "لا توجد سجلات ري فعلية كافية لتدريب نموذج موثوق؛ لن نعرض تنبؤًا مصنوعًا.",
        "next_step_ar": "سجل كمية الري الفعلية، والمحصول، والطقس، ومرحلة النمو ورقم الحقل في CSV؛ بعدها شغّل سكربت التدريب والتقييم.",
    }


def predict(features: dict[str, Any]) -> dict[str, Any]:
    info = status()
    if info["status"] != "ready":
        return {"status": info["status"], "prediction_mm": None, "explanation_ar": info["warning_ar"],
                "next_step_ar": info.get("next_step_ar")}
    try:
        import joblib
        import pandas as pd
        model = joblib.load(ACTIVE_MODEL)
        value = float(model.predict(pd.DataFrame([features]))[0])
        if not (value >= 0 and value < 1000):
            raise ValueError("out-of-range model value")
        return {"status": "ready", "prediction_mm": round(value, 2), "explanation_ar": info["warning_ar"]}
    except Exception:
        return {"status": "unavailable", "prediction_mm": None,
                "explanation_ar": "تعذر تحميل النموذج الميداني؛ تظل التوصية العلمية المعتمدة على الميزانية المائية ظاهرة."}

