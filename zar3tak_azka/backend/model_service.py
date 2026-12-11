import json
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List

import keras
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_PATH = BASE_DIR / "plant_disease_efficientnetb0.keras"
CLASSES_PATH = BASE_DIR / "class_names.json"

IMG_SIZE = (224, 224)
CONFIDENCE_THRESHOLD = 0.55


class PlantDiseasePredictor:
    def __init__(self, model_path: Path = MODEL_PATH, classes_path: Path = CLASSES_PATH):
        with open(classes_path, "r", encoding="utf-8") as f:
            self.class_names: List[str] = json.load(f)
        self.model = keras.models.load_model(str(model_path), compile=False)

    def preprocess_image(self, image_bytes: bytes) -> np.ndarray:
        try:
            img = Image.open(BytesIO(image_bytes))
        except (UnidentifiedImageError, OSError) as exc:
            raise ValueError("الملف المرفوع ليس صورة صالحة أو تالف.") from exc

        img = ImageOps.exif_transpose(img).convert("RGB")
        img = img.resize(IMG_SIZE, Image.Resampling.BILINEAR)
        arr = np.asarray(img, dtype=np.float32)
        return np.expand_dims(arr, axis=0)

    def predict(self, image_bytes: bytes) -> Dict[str, Any]:
        batch = self.preprocess_image(image_bytes)
        probs = self.model.predict(batch, verbose=0)[0]
        top_indices = np.argsort(probs)[::-1]

        top_idx = int(top_indices[0])
        predicted_class = self.class_names[top_idx]
        confidence = float(probs[top_idx])
        is_healthy = "healthy" in predicted_class.lower()

        top_3 = [
            {
                "class_name": self.class_names[int(i)],
                "confidence": round(float(probs[int(i)]) * 100, 2),
            }
            for i in top_indices[:3]
        ]

        return {
            "predicted_class": predicted_class,
            "confidence": round(confidence * 100, 2),
            "low_confidence": confidence < CONFIDENCE_THRESHOLD,
            "health_status": "Healthy" if is_healthy else "Infected",
            "top_3": top_3,
        }