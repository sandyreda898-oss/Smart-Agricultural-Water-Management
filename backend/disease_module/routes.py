"""API routes for diagnosis, treatment guidance, history, and grounded Q&A."""

import json
import logging
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.datastructures import UploadFile

from .data import DISEASES, list_supported_diseases


logger = logging.getLogger(__name__)
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
IMAGE_EXTENSIONS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


class AssistantQuestion(BaseModel):
    predicted_class: str
    question: str = Field(min_length=1, max_length=500)


def create_router(db_dependency, current_user_dependency, diagnosis_model, predictor_provider,
                  upload_dir: Path) -> APIRouter:
    router = APIRouter(prefix="/api/disease", tags=["Plant disease"])
    uploads = Path(upload_dir)

    @router.get("/list")
    def disease_list(user=Depends(current_user_dependency)):
        return {"count": len(DISEASES), "diseases": list_supported_diseases()}

    @router.get("/history")
    def diagnosis_history(user=Depends(current_user_dependency), session=Depends(db_dependency)):
        rows = (
            session.query(diagnosis_model)
            .filter(diagnosis_model.user_id == user.id)
            .order_by(diagnosis_model.diagnosis_date.desc())
            .limit(50)
            .all()
        )
        return {
            "diagnoses": [
                {
                    "diagnosis_id": row.diagnosis_id,
                    "crop_name": row.crop_name,
                    "image_path": row.image_path,
                    "predicted_class": row.predicted_class,
                    "arabic_disease_name": row.arabic_disease_name,
                    "confidence_score": row.confidence_score,
                    "diagnosis_status": row.diagnosis_status,
                    "diagnosis_date": row.diagnosis_date.isoformat() if row.diagnosis_date else None,
                }
                for row in rows
            ]
        }

    @router.get("/history/{diagnosis_id}/image")
    def diagnosis_image(diagnosis_id: int, user=Depends(current_user_dependency),
                        session=Depends(db_dependency)):
        row = (
            session.query(diagnosis_model)
            .filter_by(diagnosis_id=diagnosis_id, user_id=user.id)
            .first()
        )
        if row is None:
            raise HTTPException(status_code=404, detail="الصورة مش موجودة في سجل حسابك.")
        relative_path = Path(row.image_path)
        if relative_path.is_absolute() or ".." in relative_path.parts:
            raise HTTPException(status_code=404, detail="مسار الصورة غير صالح.")
        image_path = uploads / relative_path
        if not image_path.is_file():
            raise HTTPException(status_code=404, detail="ملف الصورة مش موجود.")
        return FileResponse(image_path)

    @router.get("/{disease_id}/treatment")
    def treatment(disease_id: str, user=Depends(current_user_dependency)):
        info = DISEASES.get(disease_id)
        if info is None:
            raise HTTPException(status_code=404, detail="الفئة دي مش موجودة ضمن فئات الموديل.")
        return {"predicted_class": disease_id, **info}

    @router.post(
        "/predict",
        summary="تشخيص صورة ورقة نبات",
        description="ارفع صورة JPG أو PNG أو WEBP في multipart field باسم file. crop_name اختياري.",
        openapi_extra={
            "requestBody": {
                "required": True,
                "content": {
                    "multipart/form-data": {
                        "schema": {
                            "type": "object",
                            "required": ["file"],
                            "properties": {
                                "file": {"type": "string", "format": "binary"},
                                "crop_name": {"type": "string"},
                            },
                        }
                    }
                },
            }
        },
    )
    async def predict_disease(
        request: Request,
        user=Depends(current_user_dependency),
        session=Depends(db_dependency),
    ):
        try:
            form = await request.form()
        except Exception as exc:
            logger.exception("Could not parse uploaded plant image")
            raise HTTPException(
                status_code=503,
                detail="ميزة رفع الصور محتاجة python-multipart. ثبتي متطلبات backend/requirements.txt.",
            ) from exc
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise HTTPException(status_code=422, detail="اختاري صورة في حقل file.")
        crop_name = form.get("crop_name")
        if crop_name is not None and not isinstance(crop_name, str):
            raise HTTPException(status_code=422, detail="اسم المحصول غير صالح.")
        raw_bytes = await file.read(MAX_UPLOAD_BYTES + 1)
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="الصورة فاضية.")
        if len(raw_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="حجم الصورة لازم يكون أقل من 10 ميجابايت.")

        try:
            predictor = predictor_provider()
            image_format = predictor.image_format(raw_bytes)
            result = await run_in_threadpool(predictor.predict, raw_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Plant disease prediction failed")
            raise HTTPException(
                status_code=503,
                detail="تعذر تحليل الصورة حاليًا. تأكد من تثبيت متطلبات الموديل وحاول تاني.",
            ) from exc

        info = DISEASES.get(result["predicted_class"])
        if info is None:
            raise HTTPException(status_code=503, detail="فئة الموديل غير موجودة في ملف الأمراض.")

        suffix = IMAGE_EXTENSIONS[image_format]
        relative_path = Path("disease") / f"{uuid4().hex}{suffix}"
        absolute_path = uploads / relative_path
        absolute_path.parent.mkdir(parents=True, exist_ok=True)
        absolute_path.write_bytes(raw_bytes)

        record = diagnosis_model(
            user_id=user.id,
            crop_name=(crop_name or info["crop_ar"]).strip()[:120],
            image_path=relative_path.as_posix(),
            predicted_class=result["predicted_class"],
            arabic_disease_name=info["arabic_name"],
            confidence_score=result["confidence"],
            diagnosis_status=result["disease_status"],
            treatment_reference=json.dumps(info.get("references", []), ensure_ascii=False),
        )
        try:
            session.add(record)
            session.commit()
            session.refresh(record)
        except Exception as exc:
            session.rollback()
            absolute_path.unlink(missing_ok=True)
            logger.exception("Could not save plant disease diagnosis")
            raise HTTPException(status_code=503, detail="تم التحليل لكن تعذر حفظ النتيجة. حاول تاني.") from exc

        return {
            **result,
            "arabic_name": info["arabic_name"],
            "disease_info": info,
            "diagnosis_id": record.diagnosis_id,
            "image_path": f"/api/disease/history/{record.diagnosis_id}/image",
            "saved": True,
        }

    @router.post("/assistant/ask")
    def ask_assistant(request: AssistantQuestion):
        info = DISEASES.get(request.predicted_class)
        if info is None:
            raise HTTPException(status_code=404, detail="اختار تشخيصًا من نتائج الموديل الأول.")

        question = request.question.strip()
        if not question:
            raise HTTPException(status_code=422, detail="اكتب سؤالك الأول.")
        if any(word in question for word in ("دواء", "مبيد", "رش", "علاج")):
            reply = (
                f"الإرشاد المبدئي لـ{info['arabic_name']}: {info['treatment_summary']} "
                "ماقدرش أحدد مبيد أو جرعة من صورة التشخيص. راجع مهندس زراعي، واستخدم فقط منتجًا مسجلًا "
                "للمحصول والمرض في مصر واتبع الملصق وفترة ما قبل الحصاد."
            )
        elif any(word in question for word in ("وقاية", "أحمي", "انتشار", "ينتشر")):
            reply = "للوقاية: " + "؛ ".join(info.get("prevention_tips", []))
        elif any(word in question for word in ("أعراض", "علامات", "شكل")):
            reply = "الأعراض المسجلة للفئة دي: " + "؛ ".join(info.get("short_symptoms", []))
        else:
            reply = (
                f"نتيجة الصورة الأقرب هي {info['arabic_name']} على {info['crop_ar']}. "
                f"{info['egyptian_explanation']} التشخيص آلي ومبدئي؛ لو الثقة منخفضة أو الأعراض مختلفة، "
                "اعرض عينة على مهندس زراعي."
            )
        return {"reply": reply}

    return router
