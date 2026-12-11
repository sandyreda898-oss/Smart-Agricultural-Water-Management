"""Loads the model's exact class order and editable Arabic disease guidance."""

import json
from pathlib import Path
from typing import Any


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DISEASE_PROJECT = PROJECT_ROOT / "zar3tak_azka"
CLASSES_PATH = DISEASE_PROJECT / "class_names.json"
DISEASES_PATH = DISEASE_PROJECT / "backend" / "diseases_data.json"


def load_disease_data() -> tuple[list[str], dict[str, dict[str, Any]]]:
    with CLASSES_PATH.open(encoding="utf-8") as file:
        class_names = json.load(file)
    with DISEASES_PATH.open(encoding="utf-8") as file:
        diseases = json.load(file)

    missing = [name for name in class_names if name not in diseases]
    if missing:
        raise RuntimeError(f"Disease mapping is missing model classes: {missing}")
    extra = [name for name in diseases if name not in class_names]
    if extra:
        raise RuntimeError(f"Disease mapping contains classes not produced by the model: {extra}")
    return class_names, diseases


CLASS_NAMES, DISEASES = load_disease_data()


def get_disease(class_name: str) -> dict[str, Any] | None:
    return DISEASES.get(class_name)


def list_supported_diseases() -> list[dict[str, str]]:
    return [
        {
            "predicted_class": class_name,
            "english_label": DISEASES[class_name]["english_label"],
            "arabic_name": DISEASES[class_name]["arabic_name"],
            "crop_ar": DISEASES[class_name]["crop_ar"],
        }
        for class_name in CLASS_NAMES
    ]
