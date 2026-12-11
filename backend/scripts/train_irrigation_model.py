"""Train/evaluate an irrigation model from farm-measured records only.

Expected input: Water/field_irrigation_records.csv. The script intentionally
does not generate rows or treat simulated targets as observed irrigation.
"""

from __future__ import annotations

import hashlib
import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WATER = ROOT / "Water"
DATA = WATER / "field_irrigation_records.csv"
MODEL_PATH = WATER / "irrigation_observed_model.joblib"
METADATA_PATH = WATER / "irrigation_observed_model_metadata.json"
METRICS_PATH = WATER / "irrigation_observed_model_metrics.json"
TARGET = "observed_irrigation_mm"
GROUP = "farm_id"
AUDIT_COLUMNS = ["date", "crop_type", "rice_variety", "growth_stage_ar", "observed_irrigation_m3"]
NUMERIC = [
    "et0_mm", "precipitation_mm", "tmean_c", "rh_pct", "solar_mj_m2_day", "wind_ms",
    "growth_day", "kc", "percolation_mm_day", "standing_water_mm", "area_feddan",
]
CATEGORICAL = ["crop_type", "rice_variety", "growth_stage_ar", "soil_texture", "irrigation_system"]
FEATURES = NUMERIC + CATEGORICAL


def main() -> int:
    if not DATA.is_file():
        print(f"Missing real, field-measured dataset: {DATA}", file=sys.stderr)
        print("No synthetic samples were created. Add farm_id/date/weather/observed_irrigation_mm records first.", file=sys.stderr)
        return 2
    required = {GROUP, TARGET, *FEATURES, *AUDIT_COLUMNS}
    with DATA.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        columns = set(reader.fieldnames or [])
        missing = sorted(required - columns)
        if missing:
            print("Dataset is missing columns: " + ", ".join(missing), file=sys.stderr)
            return 2
        raw_rows = list(reader)
    valid_rows = []
    for row in raw_rows:
        if any(not (row.get(column) or "").strip() for column in required):
            continue
        try:
            target_value = float(row[TARGET])
            volume_value = float(row["observed_irrigation_m3"])
        except (TypeError, ValueError):
            continue
        if 0 <= target_value <= 1000 and volume_value >= 0:
            valid_rows.append(row)
    if len(valid_rows) < 30 or len({row[GROUP] for row in valid_rows}) < 5:
        print("Need at least 30 valid observations across 5 independent farms; no model was trained.", file=sys.stderr)
        return 2

    try:
        import numpy as np
        import pandas as pd
        frame = pd.read_csv(DATA)
    except ImportError as exc:
        print("Install backend/requirements.txt before training: " + str(exc), file=sys.stderr)
        return 2
    frame = frame.replace([np.inf, -np.inf], np.nan).dropna(subset=[GROUP, TARGET]).copy()
    frame[TARGET] = pd.to_numeric(frame[TARGET], errors="coerce")
    frame["observed_irrigation_m3"] = pd.to_numeric(frame["observed_irrigation_m3"], errors="coerce")
    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=[TARGET])
    frame = frame.dropna(subset=AUDIT_COLUMNS)
    frame = frame[frame["observed_irrigation_m3"].ge(0)]
    frame = frame[frame[TARGET].between(0, 1000)]
    if len(frame) < 30 or frame[GROUP].nunique() < 5:
        print("Need at least 30 valid observations across 5 independent farms; no model was trained.", file=sys.stderr)
        return 2

    try:
        import joblib
        from sklearn.compose import ColumnTransformer
        from sklearn.ensemble import ExtraTreesRegressor, GradientBoostingRegressor, RandomForestRegressor
        from sklearn.impute import SimpleImputer
        from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
        from sklearn.model_selection import GroupKFold, GroupShuffleSplit, cross_val_score
        from sklearn.pipeline import Pipeline
        from sklearn.preprocessing import OneHotEncoder
    except ImportError as exc:
        print("Install backend/requirements.txt before training: " + str(exc), file=sys.stderr)
        return 2

    splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_indices, test_indices = next(splitter.split(frame[FEATURES], frame[TARGET], groups=frame[GROUP]))
    train, test = frame.iloc[train_indices], frame.iloc[test_indices]
    train_groups = train[GROUP].nunique()
    if train_groups < 3 or test[GROUP].nunique() < 1:
        print("Grouped split did not leave enough independent farms for validation.", file=sys.stderr)
        return 2

    preprocessor = ColumnTransformer([
        ("numeric", Pipeline([("imputer", SimpleImputer(strategy="median"))]), NUMERIC),
        ("categorical", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]), CATEGORICAL),
    ])
    candidates = {
        "RandomForest": RandomForestRegressor(n_estimators=400, min_samples_leaf=2, random_state=42, n_jobs=-1),
        "ExtraTrees": ExtraTreesRegressor(n_estimators=400, min_samples_leaf=2, random_state=42, n_jobs=-1),
        "GradientBoosting": GradientBoostingRegressor(random_state=42),
    }
    try:
        from xgboost import XGBRegressor
        candidates["XGBoost"] = XGBRegressor(n_estimators=350, max_depth=4, learning_rate=0.04,
                                             subsample=0.85, colsample_bytree=0.85, objective="reg:squarederror",
                                             random_state=42, n_jobs=-1)
    except ImportError:
        pass
    try:
        from lightgbm import LGBMRegressor
        candidates["LightGBM"] = LGBMRegressor(n_estimators=350, learning_rate=0.04,
                                                random_state=42, verbosity=-1)
    except ImportError:
        pass

    folds = min(5, train_groups)
    cv = GroupKFold(n_splits=folds)
    comparisons = []
    fitted_candidates = {}
    for name, estimator in candidates.items():
        pipeline = Pipeline([("preprocess", preprocessor), ("model", estimator)])
        mae_scores = -cross_val_score(
            pipeline, train[FEATURES], train[TARGET], groups=train[GROUP], cv=cv,
            scoring="neg_mean_absolute_error", n_jobs=1,
        )
        rmse_scores = np.sqrt(-cross_val_score(
            pipeline, train[FEATURES], train[TARGET], groups=train[GROUP], cv=cv,
            scoring="neg_mean_squared_error", n_jobs=1,
        ))
        r2_scores = cross_val_score(
            pipeline, train[FEATURES], train[TARGET], groups=train[GROUP], cv=cv,
            scoring="r2", n_jobs=1,
        )
        comparisons.append({
            "model": name,
            "group_cv_mae_mm_mean": round(float(np.mean(mae_scores)), 4),
            "group_cv_rmse_mm_mean": round(float(np.mean(rmse_scores)), 4),
            "group_cv_r2_mean": round(float(np.mean(r2_scores)), 4),
            "folds": folds,
        })
        fitted_candidates[name] = pipeline

    best_name = min(comparisons, key=lambda item: item["group_cv_mae_mm_mean"])["model"]
    model = fitted_candidates[best_name]
    model.fit(train[FEATURES], train[TARGET])
    test_prediction = np.clip(model.predict(test[FEATURES]), 0.0, None)
    test_metrics = {
        "mae_mm": round(float(mean_absolute_error(test[TARGET], test_prediction)), 4),
        "rmse_mm": round(float(np.sqrt(mean_squared_error(test[TARGET], test_prediction))), 4),
        "r2": round(float(r2_score(test[TARGET], test_prediction)), 4) if len(test) > 1 else None,
        "rows": int(len(test)), "farms": int(test[GROUP].nunique()),
    }
    feature_importance = []
    fitted_estimator = model.named_steps["model"]
    if hasattr(fitted_estimator, "feature_importances_"):
        names = model.named_steps["preprocess"].get_feature_names_out()
        feature_importance = [
            {"feature": str(names[index]), "importance": round(float(fitted_estimator.feature_importances_[index]), 5)}
            for index in np.argsort(fitted_estimator.feature_importances_)[::-1][:10]
        ]
    WATER.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, MODEL_PATH)
    metadata = {
        "model_name": best_name, "target": TARGET, "target_unit": "mm/event",
        "group_column": GROUP, "features": FEATURES,
        "training_rows": int(len(train)), "training_farms": int(train[GROUP].nunique()),
        "test_rows": test_metrics["rows"], "test_farms": test_metrics["farms"],
        "dataset_sha256": hashlib.sha256(DATA.read_bytes()).hexdigest(),
        "split": "GroupShuffleSplit by farm_id, 20% held-out farms, random_state=42",
        "selection": "lowest group-aware CV MAE on training farms only",
        "training_data": "field-measured irrigation records; no simulated target values",
        "test_metrics": test_metrics,
        "feature_importance": feature_importance,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    METADATA_PATH.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    METRICS_PATH.write_text(json.dumps({"models": comparisons, "selected_model": best_name,
                                      "independent_test": test_metrics}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(metadata, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

