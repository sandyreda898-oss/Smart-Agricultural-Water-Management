"""Inference adapter for the existing Keras EfficientNetB0 model."""

import os
from io import BytesIO
from pathlib import Path
import warnings

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .data import CLASS_NAMES, DISEASE_PROJECT


MODEL_PATH = DISEASE_PROJECT / "plant_disease_efficientnetb0.keras"
IMAGE_SIZE = (224, 224)
MAX_IMAGE_PIXELS = 25_000_000
CONFIDENCE_THRESHOLD = 0.55
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


class PlantDiseasePredictor:
    def __init__(self, model_path: Path = MODEL_PATH):
        if not model_path.is_file():
            raise RuntimeError(f"Trained plant disease model not found: {model_path}")

        os.environ.setdefault("KERAS_BACKEND", "tensorflow")
        try:
            import keras
        except ImportError as exc:
            raise RuntimeError(
                "Model dependencies are missing. Install backend/requirements.txt."
            ) from exc

        self.model = keras.models.load_model(str(model_path), compile=False)
        input_shape = self.model.input_shape
        output_shape = self.model.output_shape
        if isinstance(input_shape, list):
            input_shape = input_shape[0]
        if tuple(input_shape[-3:]) != (224, 224, 3):
            raise RuntimeError(f"Unexpected model input shape: {input_shape}")
        if int(output_shape[-1]) != len(CLASS_NAMES):
            raise RuntimeError(
                f"Model outputs {output_shape[-1]} classes, but class_names.json has "
                f"{len(CLASS_NAMES)} labels."
            )

    @staticmethod
    def image_format(image_bytes: bytes) -> str:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(BytesIO(image_bytes)) as image:
                    image_format = (image.format or "").upper()
                    if image_format not in ALLOWED_FORMATS:
                        raise ValueError("ارفع صورة بصيغة JPG أو PNG أو WEBP.")
                    if image.width * image.height > MAX_IMAGE_PIXELS:
                        raise ValueError("أبعاد الصورة أكبر من الحد المسموح.")
                    image.verify()
                    return image_format
        except ValueError:
            raise
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError,
                Image.DecompressionBombWarning) as exc:
            raise ValueError("الملف المرفوع ليس صورة صالحة أو تالف.") from exc

    def preprocess_image(self, image_bytes: bytes) -> np.ndarray:
        self.image_format(image_bytes)
        try:
            with Image.open(BytesIO(image_bytes)) as source:
                image = ImageOps.exif_transpose(source).convert("RGB")
                image = image.resize(IMAGE_SIZE, Image.Resampling.BILINEAR)
                # The saved EfficientNetB0 contains its own Rescaling and
                # Normalization layers. Keep decoded pixels in the 0..255 range.
                array = np.asarray(image, dtype=np.float32)
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
            raise ValueError("تعذر قراءة الصورة. جرب صورة JPG أو PNG أو WEBP أوضح.") from exc
        return np.expand_dims(array, axis=0)

    def predict(self, image_bytes: bytes) -> dict:
        batch = self.preprocess_image(image_bytes)
        probabilities = np.asarray(self.model.predict(batch, verbose=0))
        if probabilities.ndim == 2:
            probabilities = probabilities[0]
        if probabilities.ndim != 1 or len(probabilities) != len(CLASS_NAMES):
            raise RuntimeError("The model returned an unexpected prediction shape.")
        if not np.all(np.isfinite(probabilities)):
            raise RuntimeError("The model returned invalid confidence values.")

        top_indices = np.argsort(probabilities)[::-1][:3]
        top_index = int(top_indices[0])
        predicted_class = CLASS_NAMES[top_index]
        confidence = float(probabilities[top_index])
        is_healthy = "healthy" in predicted_class.lower()

        return {
            "predicted_class": predicted_class,
            "confidence": round(confidence * 100, 2),
            "low_confidence": confidence < CONFIDENCE_THRESHOLD,
            "health_status": "Healthy" if is_healthy else "Infected",
            "disease_status": "Healthy" if is_healthy else "Infected",
            "top_3": [
                {
                    "class_name": CLASS_NAMES[int(index)],
                    "confidence": round(float(probabilities[int(index)]) * 100, 2),
                }
                for index in top_indices
            ],
        }
