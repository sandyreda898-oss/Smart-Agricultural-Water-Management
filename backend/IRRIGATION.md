# Smart irrigation module

## What it does

The platform currently supports rice and asks for a field location, area, planting date, variety, irrigation method, soil texture, and optional measured field settings. `POST /api/irrigation/calculate` saves the farm and an auditable calculation snapshot. `POST /api/irrigation/optimize` returns the seven-day schedule comparison. `POST /api/irrigation/records` stores actual applied-water measurements separately from plans. `GET /api/irrigation/weather`, `/farms`, `/schedule/{farm_id}`, and `/history/{farm_id}` provide weather and saved records. Every endpoint is authenticated and farm/history lookups are scoped to the signed-in user.

Weather values are never fabricated. NASA POWER supplies recent daily observations and a five-complete-year monthly normal aggregated from its daily records. This avoids treating the monthly record extremes `T2M_MIN`/`T2M_MAX` as typical daily minima/maxima. Open-Meteo supplies the dated seven-day forecast. Responses retain source names and missing-data warnings; if a usable forecast is unavailable the calculation returns HTTP 502 rather than inventing data. NASA calls are cached in memory for six hours (recent daily) and one day (five-year aggregation); forecast results are cached for one hour.

## Agronomic method and assumptions

* Daily reference ET is calculated with FAO-56 Penman-Monteith from temperature extrema, mean relative humidity, daily solar radiation, pressure, and wind converted from 10 m to 2 m. Mean humidity is an approximation to actual vapour pressure. Missing forecast pressure uses the standard 101.3 kPa and is explicitly reported.
* Rice crop ET is `ETc = ET0 × Kc`. Kc is 1.05 initially, rises to 1.20 during development, stays 1.20 mid-season, then falls to 0.90. Stage proportions and season duration are editable estimates, not cultivar observations.
* Seasonal rice water includes ETc, soil percolation/seepage, land preparation, establishment of a ponded layer, and effective rainfall. Defaults are 200 mm land preparation and 100 mm establishment water; default percolation is 4 mm/day for clay, 6 for loam/unknown, and 8 for sand. The farmer can replace them with field measurements. Seasonal rainfall is estimated using monthly means from five completed years of NASA POWER daily records and the FAO paddy-rice monthly effective-rainfall approximation. This is a climate-normal scenario, not a forecast or measured seasonal use.
* Gross diversion is net field need divided by user-entered application efficiency (or a clearly exposed system-based default). Volume uses 1 feddan = 4,200 m², so 1 mm over 1 feddan = 4.2 m³.
* The seven-day schedule simulates the ponded layer with forecast rainfall and ETc. It compares a fixed-target refill before each day's weather to a rain-aware refill only when the user-selected minimum layer is reached. It includes overflow, optional daily pump capacity, and an optional total water allocation for the seven days. Savings are a scenario comparison, adjusted for the difference in end-of-window stored water. It is labelled as potential, not measured savings. If a water limit prevents the schedule meeting the selected minimum, savings are withheld and the shortfall is shown.
* Duration is shown only if the user supplies measured pump flow in m³/hour. No fixed irrigation interval is used; the crop-water balance and selected minimum layer determine the next event.
* Actual applied water can be entered at `POST /api/irrigation/records`. These measurements are separate from calculated plans and appear in per-farm water-use history.

## Machine learning and the supplied `Water` artifacts

`Water/model_metadata.json` identifies the supplied random forest target as `estimated_etc_minus_rain_mm`, a seasonal ETc-minus-rain indicator—not observed Egyptian rice irrigation. Its metadata also warns that model selection used the test set; the reported near-perfect score is exploratory and not an independent field-accuracy claim. The module does not load or use those joblib files to recommend irrigation.

`backend/scripts/train_irrigation_model.py` provides a real-data training/evaluation path. It requires `Water/field_irrigation_records.csv` with farm IDs, weather/crop/soil features, and actual `observed_irrigation_mm` records. It refuses to synthesize records, requires multiple farms, holds out farms using GroupShuffleSplit, compares Random Forest / Extra Trees / Gradient Boosting by group-aware cross-validation on training farms, and evaluates the chosen model once on held-out farms. XGBoost and LightGBM are compared only if separately installed. It writes a new compatible model and metrics without overwriting the supplied artifacts. Until such compatible field data exists, the API and dashboard explain that ML is not ready; the FAO calculation remains independent.

Run from `backend/` after installing requirements:

```powershell
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe scripts\train_irrigation_model.py
```

The second command reports that the dataset is missing until genuine farm records are provided. Do not treat the old artifact metrics as field-validation results.

## API request example

```json
{
  "farm_name": "أرض العائلة",
  "latitude": 31.04,
  "longitude": 31.38,
  "area_feddan": 4,
  "crop_type": "rice",
  "rice_variety": "غير محدد",
  "planting_date": "2026-06-01",
  "season_days": 150,
  "irrigation_system": "flood",
  "soil_texture": "clay"
}
```

Send it to `POST /api/irrigation/calculate` with the platform's bearer token. The response includes sources, assumptions, growth timeline, seasonal climate-normal estimate, forecast daily water balance, optimized schedule, feasibility, and ML readiness.

## Data sources

* [NASA POWER Daily API](https://power.larc.nasa.gov/docs/services/api/temporal/daily/)
* [NASA POWER daily API](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) (recent observations and five-year monthly aggregation)
* [Open-Meteo Forecast API](https://open-meteo.com/en/docs)
* [FAO-56 Crop Evapotranspiration](https://www.fao.org/4/x0490e/x0490e00.htm)
* [FAO paddy-rice irrigation water needs](https://www.fao.org/4/s2022e/s2022e08.htm)
