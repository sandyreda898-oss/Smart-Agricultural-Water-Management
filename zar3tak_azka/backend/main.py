import json
import sys
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BACKEND_DIR = Path(__file__).resolve().parent
BASE_DIR = BACKEND_DIR.parent

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from model_service import PlantDiseasePredictor

DATA_PATH = BACKEND_DIR / "diseases_data.json"
FRONTEND_DIR = BASE_DIR / "frontend"

app = FastAPI(title="زرعتك أذكى - API تشخيص أمراض النبات")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

predictor = PlantDiseasePredictor()

with open(DATA_PATH, "r", encoding="utf-8") as f:
    DISEASES_DB: dict = json.load(f)


class AssistantRequest(BaseModel):
    predicted_class: str
    question: str


@app.get("/")
def serve_home():
    if FRONTEND_DIR.exists():
        html_files = sorted(FRONTEND_DIR.glob("*.html"))
        index_file = FRONTEND_DIR / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        if html_files:
            return FileResponse(html_files[0])
    return {"detail": f"لم يتم العثور على ملف HTML داخل {FRONTEND_DIR}"}


@app.get("/api/disease/list")
def list_diseases():
    return {"count": len(DISEASES_DB), "diseases": DISEASES_DB}


@app.get("/api/disease/{disease_id}/treatment")
def get_treatment(disease_id: str):
    info = DISEASES_DB.get(disease_id)
    if not info:
        raise HTTPException(status_code=404, detail="الفئة المطلوبة غير موجودة في الموديل.")
    return {"predicted_class": disease_id, **info}


@app.post("/api/disease/predict")
async def predict_disease(file: UploadFile = File(...)):
    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="من فضلك ارفع صورة بصيغة JPG أو PNG.")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="الصورة فارغة.")

    try:
        result = predictor.predict(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    info = DISEASES_DB.get(result["predicted_class"], {})
    return {
        **result,
        "disease_info": info,
    }


@app.post("/api/assistant/ask")
def ask_assistant(req: AssistantRequest):
    info = DISEASES_DB.get(req.predicted_class)
    if not info:
        return {
            "reply": "أهلاً بك! ارفع صورة ورقة النبات الأول أو اختر مثالاً توضيحياً عشان أجاوبك بدقة بناءً على التشخيص."
        }

    q = req.question.strip()
    if any(k in q for k in ["رش", "علاج", "مبيد", "دوا"]):
        ans = (
            f"بالنسبة لـ ({info['arabic_name']}) على {info['crop_ar']}: "
            f"{info['treatment_summary']} و{info['application_method']}، "
            f"وراجع مهندس زراعي مختص لتحديد المبيد والجرعة المناسبة حسب وضع الغيط."
        )
    elif any(k in q for k in ["وقاية", "امنع", "تجنب"]):
        ans = f"للوقاية من ({info['arabic_name']}): {' - '.join(info['prevention_tips'])}."
    elif any(k in q for k in ["أعراض", "شكل", "علامات"]):
        ans = f"أهم الأعراض الظاهرة في ({info['arabic_name']}): {'، '.join(info['short_symptoms'])}."
    else:
        ans = (
            f"التشخيص الحالي هو ({info['arabic_name']}) في {info['crop_ar']}. "
            f"{info['egyptian_explanation']} اسألني عن الأعراض أو الوقاية أو متى تراجع مهندس زراعي."
        )

    return {"reply": ans}


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")