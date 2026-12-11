CREATE TABLE user_roles (id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, name_ar TEXT NOT NULL);
CREATE TABLE services (id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, name_ar TEXT NOT NULL);
CREATE TABLE users (
  id SERIAL PRIMARY KEY, full_name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL,
  governorate TEXT NOT NULL, role_id INT REFERENCES user_roles(id) NOT NULL,
  voice TEXT NOT NULL CHECK (voice IN ('male','female')),
  password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE user_services (
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  service_id INT REFERENCES services(id), subscribed_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, service_id));
CREATE TABLE disease_diagnoses (
  diagnosis_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  crop_name VARCHAR(120),
  image_path TEXT NOT NULL,
  predicted_class VARCHAR(120) NOT NULL,
  arabic_disease_name VARCHAR(200) NOT NULL,
  confidence_score DOUBLE PRECISION NOT NULL,
  diagnosis_status VARCHAR(20) NOT NULL,
  diagnosis_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  treatment_reference TEXT NOT NULL DEFAULT '[]');
CREATE INDEX ix_disease_diagnoses_user_id ON disease_diagnoses(user_id);
CREATE TABLE irrigation_farms (
  farm_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_name VARCHAR(100) NOT NULL DEFAULT 'أرضي',
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  area_feddan DOUBLE PRECISION NOT NULL CHECK (area_feddan > 0),
  crop_type VARCHAR(30) NOT NULL DEFAULT 'rice',
  rice_variety VARCHAR(100) NOT NULL DEFAULT 'غير محدد',
  planting_date DATE NOT NULL,
  season_days INT NOT NULL DEFAULT 150,
  irrigation_system VARCHAR(40) NOT NULL DEFAULT 'flood',
  soil_texture VARCHAR(20) NOT NULL DEFAULT 'unknown',
  efficiency_pct DOUBLE PRECISION NOT NULL DEFAULT 60,
  percolation_mm_day DOUBLE PRECISION,
  land_preparation_mm DOUBLE PRECISION NOT NULL DEFAULT 200,
  establishment_water_mm DOUBLE PRECISION NOT NULL DEFAULT 100,
  current_water_depth_mm DOUBLE PRECISION NOT NULL DEFAULT 50,
  target_water_depth_mm DOUBLE PRECISION NOT NULL DEFAULT 50,
  minimum_water_depth_mm DOUBLE PRECISION NOT NULL DEFAULT 20,
  pump_flow_m3_h DOUBLE PRECISION,
  max_daily_delivery_m3 DOUBLE PRECISION,
  available_water_m3_week DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_irrigation_farms_user_id ON irrigation_farms(user_id);
CREATE TABLE irrigation_runs (
  run_id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES irrigation_farms(farm_id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  input_json TEXT NOT NULL,
  result_json TEXT NOT NULL
);
CREATE INDEX ix_irrigation_runs_farm_id ON irrigation_runs(farm_id);
CREATE INDEX ix_irrigation_runs_user_id ON irrigation_runs(user_id);
CREATE INDEX ix_irrigation_runs_computed_at ON irrigation_runs(computed_at);
CREATE TABLE irrigation_records (
  record_id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES irrigation_farms(farm_id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  applied_at DATE NOT NULL,
  water_m3 DOUBLE PRECISION NOT NULL CHECK (water_m3 >= 0),
  depth_mm DOUBLE PRECISION NOT NULL CHECK (depth_mm >= 0),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_irrigation_records_farm_id ON irrigation_records(farm_id);
CREATE INDEX ix_irrigation_records_user_id ON irrigation_records(user_id);
CREATE INDEX ix_irrigation_records_applied_at ON irrigation_records(applied_at);
