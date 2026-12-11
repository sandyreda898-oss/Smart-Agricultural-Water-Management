import io
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
import pytest

from disease_module.data import CLASS_NAMES, DISEASES
from disease_module.predictor import PlantDiseasePredictor
from disease_module.routes import create_router


PROJECT_ROOT = Path(__file__).resolve().parents[2]


def make_test_app():
    def unused_dependency():
        return None

    app = FastAPI()
    app.include_router(
        create_router(
            db_dependency=unused_dependency,
            current_user_dependency=unused_dependency,
            diagnosis_model=object,
            predictor_provider=unused_dependency,
            upload_dir=PROJECT_ROOT / "uploads",
        )
    )
    return app


@pytest.fixture(scope="module")
def predictor():
    return PlantDiseasePredictor()


def test_mapping_matches_all_model_classes():
    assert len(CLASS_NAMES) == 15
    assert list(DISEASES) == CLASS_NAMES
    assert all(DISEASES[name]["arabic_name"] for name in CLASS_NAMES)
    assert all(DISEASES[name]["references"] for name in CLASS_NAMES)
    assert all(DISEASES[name]["recommended_active_ingredients"] == [] for name in CLASS_NAMES)


def test_treatment_endpoint_returns_structured_safe_guidance():
    client = TestClient(make_test_app())
    response = client.get("/api/disease/Tomato_Early_blight/treatment")
    assert response.status_code == 200
    payload = response.json()
    assert payload["predicted_class"] == "Tomato_Early_blight"
    assert payload["arabic_name"] == DISEASES["Tomato_Early_blight"]["arabic_name"]
    assert payload["treatment_steps"]
    assert payload["recommended_active_ingredients"] == []
    assert payload["references"]


def test_unknown_treatment_class_returns_404():
    client = TestClient(make_test_app())
    assert client.get("/api/disease/Not_A_Model_Class/treatment").status_code == 404


def test_supported_class_list_preserves_model_labels_and_order():
    client = TestClient(make_test_app())
    response = client.get("/api/disease/list")
    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] == len(CLASS_NAMES)
    assert [entry["predicted_class"] for entry in payload["diseases"]] == CLASS_NAMES


def test_real_model_predicts_a_valid_class_from_a_leaf_sized_image(predictor):
    stream = io.BytesIO()
    Image.new("RGB", (300, 220), color=(55, 120, 40)).save(stream, format="PNG")
    result = predictor.predict(stream.getvalue())
    assert result["predicted_class"] in CLASS_NAMES
    assert 0 <= result["confidence"] <= 100
    assert result["disease_status"] in {"Healthy", "Infected"}
    assert result["top_3"]


def test_model_rejects_non_image_input(predictor):
    try:
        predictor.predict(b"this is not an image")
    except ValueError as exc:
        assert "صورة" in str(exc)
    else:
        raise AssertionError("Invalid image bytes were accepted")
