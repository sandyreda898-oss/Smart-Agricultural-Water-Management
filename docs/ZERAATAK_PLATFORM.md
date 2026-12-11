# Zeraatak Azka — Precision Agriculture Decision Support System

## Run the platform

1. Create `backend/.env` from `backend/.env.example` and set `DATABASE_URL` and a private `JWT_SECRET`.
2. Create the PostgreSQL database named in `DATABASE_URL`.
3. From `backend/`, install the runtime packages with `pip install -r requirements.txt`, then start the API with `uvicorn main:app --reload`.
4. From `frontend/`, install the JavaScript packages with `npm install`, then start Vite with `npm run dev`.
5. Open `http://localhost:5173`, sign in, and choose **أمراض النباتات** or **الري الذكي**.

The API creates the account and disease-diagnosis tables on startup. `backend/schema.sql` includes the corresponding SQL for manual database setup. The existing trained model is kept at `zar3tak_azka/plant_disease_efficientnetb0.keras`; it is loaded on the first prediction request.

## Plant disease module

The module reuses the existing Keras 3 EfficientNetB0 model and the exact class order in `zar3tak_azka/class_names.json`. The model input is `224×224×3`. The saved model includes EfficientNet rescaling and normalization layers, so the API decodes the uploaded leaf image to RGB, applies EXIF orientation, resizes it to 224×224 with bilinear interpolation, and passes raw 0–255 pixel values to the model. No model retraining or class-label renaming is performed.

Arabic names, crop labels, symptoms, safe first steps, prevention, and references are editable in `zar3tak_azka/backend/diseases_data.json`. The data includes all 15 model classes. The API intentionally returns no pesticide active ingredient or dose unless that advice is separately verified for the crop and current Egyptian registration. Any pesticide use must follow the Egyptian Agricultural Pesticides Committee registration and the product label, including PPE and pre-harvest interval.

Supported endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/disease/predict` | Authenticated image prediction; accepts multipart `file` and optional `crop_name`, stores the diagnosis and image. |
| `GET` | `/api/disease/list` | Lists the model's exact supported labels and Arabic names. |
| `GET` | `/api/disease/{disease_id}/treatment` | Returns structured information and references for one exact model class. |
| `GET` | `/api/disease/history` | Lists the signed-in user's latest 50 saved diagnoses. |
| `GET` | `/api/disease/history/{diagnosis_id}/image` | Serves a saved image only to its owning signed-in user. |
| `POST` | `/api/disease/assistant/ask` | Answers from the selected diagnosis and curated guidance; does not invent pesticide advice. |

The web interface supports image upload, phone camera capture, preview, confidence and health status, symptoms, treatment steps, safety notes, references, grounded follow-up questions, and diagnosis history. Images are limited to 10 MB and stored under `backend/uploads/disease/`; the API does not expose this folder publicly.

## Smart irrigation module

See [`backend/IRRIGATION.md`](../backend/IRRIGATION.md) for the rice irrigation system, live data sources, math, assumptions, APIs, model audit, and setup. The module uses NASA POWER observations and climatology, Open-Meteo dated forecasts, FAO-56 ET0/ETc, rice-specific water-balance terms, a seven-day rain-aware schedule, and per-user farm/history storage. Seasonal figures and baseline comparisons are explicitly scenarios, not measured use or proven savings.

The supplied `Water` random forest estimates seasonal ETc minus rainfall, not observed irrigation. The app discloses this and does not use its exploratory metrics as model accuracy. A training/evaluation script is ready for genuine field-measured farm records; it will not create synthetic labels or overwrite the supplied model files.

Example requests (replace `<TOKEN>` with a token returned by `/api/auth/login`):

```bash
curl http://localhost:8000/api/disease/list

curl -X POST http://localhost:8000/api/disease/predict \
  -H "Authorization: Bearer <TOKEN>" \
  -F "file=@leaf.jpg" \
  -F "crop_name=طماطم"

curl http://localhost:8000/api/disease/Tomato_Early_blight/treatment

curl http://localhost:8000/api/disease/history \
  -H "Authorization: Bearer <TOKEN>"
```

Prediction responses include `predicted_class` (the untouched model label), `arabic_name`, `confidence`, `disease_status`, `top_3`, `disease_info`, `diagnosis_id`, and `saved`. A low-confidence prediction is flagged and recommends an agricultural specialist.

## Tests

From `backend/`, install development dependencies using `pip install -r requirements-dev.txt`, then run `pytest -q`. The tests check exact label/mapping coverage, treatment and class-list API responses, invalid image handling, and prediction using the real saved model.

## Existing services

Account routes: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`, `POST /api/me/services`, `DELETE /api/me/services/{code}`, and `GET /api/services`.

## Subscription requests and admin activation

New accounts include a required email address and start a seven-day trial. The dashboard displays a live remaining-time counter. Paid monthly and yearly plans are submitted as pending activation requests; an administrator reviews and activates them from `http://localhost:5173/?admin=subscriptions` using `ADMIN_API_KEY` from `backend/.env`. Activation starts a 30-day or 365-day entitlement. The admin API is `GET /api/admin/subscription/requests` and `POST /api/admin/subscription/requests/{request_id}/activate`.

Set `ADMIN_EMAIL` to the destination inbox. To deliver email notifications, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in `backend/.env` (for Gmail, use a Google App Password). Requests remain stored and visible in the admin page when SMTP is not configured; the user sees that email delivery is unavailable. Restart the backend after changing `.env`.
