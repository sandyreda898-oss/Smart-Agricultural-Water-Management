import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock3, CloudRain,
  Droplet, Gauge, Info, LocateFixed, LoaderCircle, MapPin, RefreshCw, Sprout, Waves,
} from 'lucide-react';
import api, { errMsg } from './api';

const todayLocal = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const EGYPT_GOVERNORATES = [
  { name: 'دمياط', lat: 31.3550, lng: 31.7650 },
  { name: 'كفر الشيخ', lat: 31.1500, lng: 30.8500 },
  { name: 'الدقهلية', lat: 31.0800, lng: 31.3000 },
  { name: 'الشرقية', lat: 30.6300, lng: 31.5500 },
  { name: 'البحيرة', lat: 31.0600, lng: 30.4200 },
  { name: 'الغربية', lat: 30.8200, lng: 31.0400 },
  { name: 'سهل الطينة / بورسعيد', lat: 31.0100, lng: 32.3500 },
  { name: 'الفيوم', lat: 29.3400, lng: 30.8100 },
];

const PREVIOUS_CROPS = [
  { id: 'wheat', label: 'قمح / شعير' },
  { id: 'clover', label: 'برسيم' },
  { id: 'sugar_beet', label: 'بنجر سكر / خضار' },
  { id: 'faba_bean', label: 'فول / بقوليات' },
  { id: 'fallow', label: 'أرض راحة / بور' },
];

const PUMP_TYPES = [
  { id: 'diesel', label: 'ماكينة ديزل (جاز)', desc: 'الأكثر انتشاراً في الحقول' },
  { id: 'electric', label: 'طلمبة كهرباء', desc: 'أداء ثابت وهادئ' },
  { id: 'solar', label: 'طاقة شمسية', desc: 'تعتمد على سطوع الشمس' },
];

const PIPE_DIAMETERS = [
  { inch: 3, label: '3 بوصة' },
  { inch: 4, label: '4 بوصة' },
  { inch: 6, label: '6 بوصة' },
  { inch: 8, label: '8 بوصة' },
];

const PUMP_FLOW_MATRIX = {
  diesel: { 3: 45, 4: 75, 6: 140, 8: 220 },
  electric: { 3: 40, 4: 65, 6: 120, 8: 190 },
  solar: { 3: 32, 4: 55, 6: 100, 8: 160 },
};

const PREVIEW_STAGES = [
  ['auto', 'تلقائي حسب الموسم'],
  ['initial', 'بداية الموسم والشتل (Kc 1.05)'],
  ['development', 'النمو الخضري والتفريع (Kc 1.15)'],
  ['mid', 'الإزهار وامتلاء الحبوب (أعلى احتياج — Kc 1.20)'],
  ['late', 'النضج والتجفيف قبل الحصاد (Kc 0.70)'],
];

const DEFAULTS = {
  farm_name: 'أرضي',
  latitude: '31.3550',
  longitude: '31.7650',
  previous_crop: 'wheat',
  area_feddan: '1',
  crop_type: 'rice',
  rice_variety: '',
  planting_date: '',
  season_days: '135',
  irrigation_system: 'flood',
  soil_texture: 'unknown',
  efficiency_pct: '',
  percolation_mm_day: '',
  land_preparation_mm: '80',
  establishment_water_mm: '40',
  current_water_depth_mm: '25',
  target_water_depth_mm: '50',
  minimum_water_depth_mm: '15',
  pump_type: 'diesel',
  pipe_diameter_inch: '6',
  pump_flow_m3_h: '140',
  preview_stage: 'auto',
  max_daily_delivery_m3: '',
  available_water_m3_week: '',
};

const fmt = (value, digits = 1) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('ar-EG', { maximumFractionDigits: digits }) : '—';
const dateFmt = (value) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }) : 'غير محدد';

const setNumberOrNull = (payload, form, key) => {
  payload[key] = form[key] === '' ? null : Number(form[key]);
};

let leafletLoadPromise = null;
function loadLeaflet() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.L) return Promise.resolve(window.L);
  if (leafletLoadPromise) return leafletLoadPromise;

  leafletLoadPromise = new Promise((resolve, reject) => {
    if (!document.getElementById('leaflet-cdn-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-cdn-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    const existingScript = document.getElementById('leaflet-cdn-js');
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(window.L));
      existingScript.addEventListener('error', reject);
      return;
    }
    const script = document.createElement('script');
    script.id = 'leaflet-cdn-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => (window.L ? resolve(window.L) : reject(new Error('Leaflet failed')));
    script.onerror = () => reject(new Error('Leaflet CDN unavailable'));
    document.head.appendChild(script);
  });

  return leafletLoadPromise;
}

function MapPicker({ latitude, longitude, onSelect, onLocate }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  const latNum = Number.isFinite(Number(latitude)) && latitude !== '' ? Number(latitude) : 31.4175;
  const lngNum = Number.isFinite(Number(longitude)) && longitude !== '' ? Number(longitude) : 31.8144;

  useEffect(() => {
    let active = true;
    loadLeaflet()
      .then((L) => {
        if (!active || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, { zoomControl: true }).setView([latNum, lngNum], 10);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap',
          maxZoom: 18,
        }).addTo(map);

        const pinIcon = L.divIcon({
          className: 'irr-map-pin',
          html: '<div class="irr-pin-dot"></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 26],
        });

        const marker = L.marker([latNum, lngNum], { draggable: true, icon: pinIcon }).addTo(map);
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          onSelect(pos.lat.toFixed(5), pos.lng.toFixed(5));
        });
        map.on('click', (e) => {
          marker.setLatLng(e.latlng);
          onSelect(e.latlng.lat.toFixed(5), e.latlng.lng.toFixed(5));
        });

        mapRef.current = map;
        markerRef.current = marker;
        setMapReady(true);
        setTimeout(() => map.invalidateSize(), 150);
      })
      .catch(() => {
        if (active) setMapError(true);
      });

    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    const pos = markerRef.current.getLatLng();
    if (Math.abs(pos.lat - latNum) > 0.0001 || Math.abs(pos.lng - lngNum) > 0.0001) {
      markerRef.current.setLatLng([latNum, lngNum]);
      mapRef.current.panTo([latNum, lngNum], { animate: true });
    }
  }, [latNum, lngNum]);

  const jumpTo = (gov) => {
    onSelect(gov.lat.toFixed(5), gov.lng.toFixed(5));
    if (mapRef.current) {
      mapRef.current.setView([gov.lat, gov.lng], 11, { animate: true });
    }
  };

  return (
    <div className="irr-map-block">
      <div className="irr-gov-pills" role="group" aria-label="اختيار سريع لمحافظة الأرض">
        <span className="irr-gov-label">اختر المحافظة أو حرّك الدبوس:</span>
        {EGYPT_GOVERNORATES.map((gov) => {
          const isNear = Math.abs(latNum - gov.lat) < 0.08 && Math.abs(lngNum - gov.lng) < 0.08;
          return (
            <button
              key={gov.name}
              type="button"
              className={`irr-gov-pill ${isNear ? 'active' : ''}`}
              onClick={() => jumpTo(gov)}
            >
              {gov.name}
            </button>
          );
        })}
      </div>

      {!mapError ? (
        <div className="irr-map-wrap">
          <div ref={containerRef} className="irr-map-canvas" />
          {!mapReady && <div className="irr-map-loading"><LoaderCircle className="irr-spin" size={18} /> جاري تحميل خريطة مصر...</div>}
          <div className="irr-map-hint">اضغط على مكان أرضك على الخريطة أو اسحب الدبوس لتحديد الموقع بدقة</div>
        </div>
      ) : (
        <div className="irr-info">
          <Info size={16} />
          <span>تعذر تحميل الخريطة التفاعلية حالياً؛ اختر المحافظة من الأزرار أعلاه أو استخدم تحديد موقعي.</span>
        </div>
      )}

      <div className="irrigation-inline-actions">
        <button type="button" className="btn out" onClick={onLocate}><LocateFixed size={16} /> تحديد موقعي تلقائياً (GPS)</button>
        <span className="irr-coord-badge">
          موقع الدبوس: <b>{latNum.toFixed(4)}° شمالاً</b>، <b>{lngNum.toFixed(4)}° شرقاً</b>
        </span>
      </div>
    </div>
  );
}

export default function IrrigationDashboard({ back }) {
  const [form, setForm] = useState(DEFAULTS);
  const [farms, setFarms] = useState([]);
  const [selectedFarm, setSelectedFarm] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [measurements, setMeasurements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('plan');

  useEffect(() => {
    api.get('/api/irrigation/farms')
      .then(({ data }) => setFarms(data.farms || []))
      .catch(() => {});
  }, []);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const chooseFarm = (id) => {
    setSelectedFarm(id);
    setError('');
    setResult(null);
    const farm = farms.find((x) => String(x.farm_id) === id);
    if (!farm) return;
    setForm({
      ...DEFAULTS,
      ...Object.fromEntries(Object.entries(farm).map(([k, v]) => [k, v == null ? '' : String(v)])),
    });
    api.get(`/api/irrigation/history/${id}`)
      .then(({ data }) => { setHistory(data.history || []); setMeasurements(data.measurements || []); })
      .catch(() => { setHistory([]); setMeasurements([]); });
    api.get(`/api/irrigation/schedule/${id}`)
      .then(({ data }) => setResult((prev) => prev || { farm_id: Number(id), schedule: data.schedule, optimization: data.optimization }))
      .catch(() => {});
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setError('المتصفح لا يدعم تحديد الموقع. اضغط على الخريطة لتحديد مكان الأرض.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setForm((prev) => ({ ...prev, latitude: coords.latitude.toFixed(5), longitude: coords.longitude.toFixed(5) })),
      () => setError('لم نتمكن من قراءة موقعك تلقائياً. حدد مكان الأرض بالضغط على الخريطة أو اختيار المحافظة.'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 }
    );
  };

  const selectPumpType = (pumpId) => {
    const inch = Number(form.pipe_diameter_inch) || 6;
    const flow = PUMP_FLOW_MATRIX[pumpId]?.[inch] || 140;
    setForm((prev) => ({ ...prev, pump_type: pumpId, pump_flow_m3_h: String(flow) }));
  };

  const selectPipeDiameter = (inch) => {
    const pumpId = form.pump_type || 'diesel';
    const flow = PUMP_FLOW_MATRIX[pumpId]?.[inch] || 140;
    setForm((prev) => ({ ...prev, pipe_diameter_inch: String(inch), pump_flow_m3_h: String(flow) }));
  };

  const pumpFlowNum = Number(form.pump_flow_m3_h);
  const litersPerMinute = Number.isFinite(pumpFlowNum) && pumpFlowNum > 0 ? Math.round((pumpFlowNum * 1000) / 60) : null;

  const payload = () => {
    const body = {
      farm_name: form.farm_name || 'أرضي',
      crop_type: form.crop_type || 'rice',
      rice_variety: form.rice_variety || 'غير محدد',
      planting_date: form.planting_date || null,
      irrigation_system: form.irrigation_system || 'flood',
      soil_texture: form.soil_texture || 'unknown',
      pump_type: form.pump_type || 'diesel',
      pipe_diameter_inch: form.pipe_diameter_inch ? Number(form.pipe_diameter_inch) : 6,
      previous_crop: form.previous_crop || 'wheat',
      preview_stage: form.preview_stage || 'auto',
    };
    for (const key of ['area_feddan', 'season_days', 'land_preparation_mm', 'establishment_water_mm',
      'current_water_depth_mm', 'target_water_depth_mm', 'minimum_water_depth_mm']) {
      body[key] = Number(form[key]);
    }
    body.latitude = Number(form.latitude);
    body.longitude = Number(form.longitude);
    setNumberOrNull(body, form, 'efficiency_pct');
    setNumberOrNull(body, form, 'percolation_mm_day');
    setNumberOrNull(body, form, 'pump_flow_m3_h');
    setNumberOrNull(body, form, 'max_daily_delivery_m3');
    setNumberOrNull(body, form, 'available_water_m3_week');
    if (selectedFarm) body.farm_id = Number(selectedFarm);
    return body;
  };

  const runCalculation = async (endpoint = '/api/irrigation/calculate') => {
    if (String(form.latitude).trim() === '' || String(form.longitude).trim() === '' ||
        !Number.isFinite(Number(form.latitude)) || !Number.isFinite(Number(form.longitude))) {
      setError('حدد مكان الأرض على الخريطة أولاً.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post(endpoint, payload());
      if (endpoint.endsWith('/optimize')) {
        setResult((prev) => prev ? { ...prev, optimization: data.optimization, schedule: data.schedule } : prev);
      } else {
        setResult(data);
      }
      setSelectedFarm(String(data.farm_id));
      const farmResponse = await api.get('/api/irrigation/farms');
      setFarms(farmResponse.data.farms || []);
      const historyResponse = await api.get(`/api/irrigation/history/${data.farm_id}`);
      setHistory(historyResponse.data.history || []);
      setMeasurements(historyResponse.data.measurements || []);
      setTab('plan');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const forecast = result?.forecast_days || [];
  const maxWater = Math.max(1, ...forecast.map((d) => Number(d.field_net_demand_mm || 0)));
  const rainAlert = useMemo(() => forecast.find((day) => Number(day.rain_mm) >= 10), [forecast]);

  const saveWaterRecord = async (record) => {
    const { data } = await api.post('/api/irrigation/records', { farm_id: Number(selectedFarm || result?.farm_id), ...record });
    setMeasurements((prev) => [data, ...prev.filter((item) => item.record_id !== data.record_id)].slice(0, 100));
  };

  const field = (label, key, opts = {}) => (
    <label className="irr-field" key={key}>
      <span>{label}</span>
      {opts.options ? (
        <select value={form[key]} onChange={(e) => set(key, e.target.value)}>
          {opts.options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      ) : (
        <input type={opts.type || 'number'} value={form[key]} onChange={(e) => set(key, e.target.value)}
          min={opts.min} max={opts.max} step={opts.step || 'any'} placeholder={opts.placeholder || ''}
          inputMode={opts.type === 'number' ? 'decimal' : undefined} />
      )}
      {opts.help && <small>{opts.help}</small>}
    </label>
  );

  return (
    <section className="irrigation-module" dir="rtl">
      <div className="irrigation-heading">
        <div>
          <div className="irrigation-eyebrow"><Droplet size={16} /> خطة الزراعة والري الذكي</div>
          <h1>حدّد أرضك وماكينتك.. والمنصة تحسبلك الخطة كلها</h1>
          <p>حط دبوس على أرضك، واختار نوع الماكينة وقطر الماسورة؛ والنظام هيحددلك الشتلة المناسبة، موعد الزراعة بالظبط، كمية المياه، ومدة تشغيل الماكينة.</p>
        </div>
        <button type="button" className="btn out irrigation-back" onClick={back}><ArrowRight size={16} /> رجوع</button>
      </div>

      <div className="irrigation-tabs" role="tablist" aria-label="صفحات إدارة الري">
        <button type="button" className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}>تحديد الأرض والخطة</button>
        <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>سجل الخطط</button>
      </div>

      {tab === 'plan' ? <>
        <form className="irrigation-form" onSubmit={(e) => { e.preventDefault(); runCalculation(); }}>
          {farms.length > 0 && (
            <label className="irr-field irr-farm-select">
              <span>أرض محفوظة مسبقاً</span>
              <select value={selectedFarm} onChange={(e) => chooseFarm(e.target.value)}>
                <option value="">أرض جديدة</option>
                {farms.map((farm) => <option key={farm.farm_id} value={farm.farm_id}>{farm.farm_name} • {fmt(farm.area_feddan)} فدان</option>)}
              </select>
            </label>
          )}

          <div className="irrigation-section-title">
            <MapPin size={17} />
            <div>
              <strong>1. مكان الأرض على الخريطة</strong>
              <small>من مكان الدبوس، النظام هيعرف مناخ منطقتك ونوع التربة والشتلة الأنسب وميعاد زراعتها.</small>
            </div>
          </div>

          <MapPicker
            latitude={form.latitude}
            longitude={form.longitude}
            onSelect={(lat, lng) => setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))}
            onLocate={locate}
          />

          <div className="irrigation-section-title irr-sub-heading">
            <Sprout size={17} />
            <div>
              <strong>2. حجم الأرض (المساحة بالفدان)</strong>
              <small>أدخل مساحة الأرض علشان نحسبلك كمية المياه الإجمالية ووقت تشغيل الماكينة.</small>
            </div>
          </div>

          <div className="irr-step2-grid">
            <label className="irr-field">
              <span>مساحة الأرض (فدان)</span>
              <input type="number" min="0.01" step="any" value={form.area_feddan} onChange={(e) => set('area_feddan', e.target.value)} required />
            </label>
            <div className="irr-picker-group" style={{ marginBottom: 0 }}>
              <span className="irr-picker-label">المحصول الشتوي السابق (لتحديد إجهاد التربة):</span>
              <div className="irr-prev-crop-pills">
                {PREVIOUS_CROPS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`irr-gov-pill ${form.previous_crop === c.id ? 'active' : ''}`}
                    onClick={() => set('previous_crop', c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="irrigation-section-title irr-sub-heading">
            <Gauge size={17} />
            <div>
              <strong>3. نوع وقطر ماكينة الري</strong>
              <small>اختار نوع الماكينة وقطر ماسورة الضخ عشان نقولك تفتح الميه كام دقيقة بالظبط.</small>
            </div>
          </div>

          <div className="irr-picker-group">
            <span className="irr-picker-label">نوع الماكينة:</span>
            <div className="irr-choice-grid">
              {PUMP_TYPES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`irr-choice-card ${form.pump_type === p.id ? 'active' : ''}`}
                  onClick={() => selectPumpType(p.id)}
                >
                  <b>{p.label}</b>
                  <small>{p.desc}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="irr-picker-group">
            <span className="irr-picker-label">قطر ماسورة الضخ (البوصة):</span>
            <div className="irr-pipe-grid">
              {PIPE_DIAMETERS.map((pipe) => (
                <button
                  key={pipe.inch}
                  type="button"
                  className={`irr-pipe-btn ${String(form.pipe_diameter_inch) === String(pipe.inch) ? 'active' : ''}`}
                  onClick={() => selectPipeDiameter(pipe.inch)}
                >
                  {pipe.label}
                </button>
              ))}
            </div>
          </div>

          <div className="irr-flow-pill">
            <Gauge size={18} />
            <div>
              <span>قدرة الضخ التقديرية للماكينة</span>
              <b>{fmt(pumpFlowNum)} م³/ساعة ({fmt(litersPerMinute, 0)} لتر/دقيقة)</b>
            </div>
          </div>

          <details className="irrigation-advanced">
            <summary>إعدادات متقدمة للمهندس الزراعي (اختيارية)</summary>
            <p>النظام بيختار الأنسب تلقائياً من مكان الأرض؛ عدّل هنا فقط لو عندك قياسات أو اختيارات خاصة.</p>
            <div className="irrigation-fields">
              {field('اسم الأرض', 'farm_name', { type: 'text' })}
              {field('تصرف الماكينة الدقيق (م³/ساعة)', 'pump_flow_m3_h', { min: '1', step: '0.5', help: 'لو عارف التصرف الفعلي لطلمبتك.' })}
              {field('تاريخ الزراعة (اتركه فارغاً للتلقائي)', 'planting_date', { type: 'date' })}
              {field('الصنف (اتركه فارغاً للتلقائي)', 'rice_variety', { type: 'text', placeholder: 'تلقائي حسب المنطقة' })}
              {field('قوام التربة', 'soil_texture', { options: [['unknown', 'تلقائي حسب المنطقة'], ['clay', 'طينية'], ['loam', 'طميية / صفراء'], ['sand', 'رملية']] })}
              {field('طريقة الري', 'irrigation_system', { options: [['flood', 'غمر تقليدي'], ['laser_levelled', 'غمر مع تسوية بالليزر'], ['alternate_wetting_drying', 'ري بالتناوب (تجفيف وغمر)'], ['drip', 'تنقيط'], ['sprinkler', 'رش']] })}
              {field('طول الدورة (يوم)', 'season_days', { min: '90', max: '210' })}
              {field('محاكاة مرحلة النمو', 'preview_stage', { options: PREVIEW_STAGES })}
              {field('كفاءة الري (%)', 'efficiency_pct', { min: '30', max: '100', placeholder: 'تلقائي' })}
              {field('التسرب والترشيح (مم/يوم)', 'percolation_mm_day', { min: '1', max: '12', placeholder: 'تلقائي' })}
            </div>
          </details>

          {error && <div className="irr-error" role="alert">{error}</div>}
          <button type="submit" className="btn irrigation-submit" disabled={loading}>
            {loading ? <><LoaderCircle className="irr-spin" size={17} /> جاري إعداد الخطة الكاملة لأرضك...</> : <><Sprout size={17} /> اطلع بالخطة الكاملة لأرضك</>}
          </button>
        </form>

        {result && <>
          <Results result={result} maxWater={maxWater} rainAlert={rainAlert} onOptimize={() => runCalculation('/api/irrigation/optimize')} optimizing={loading} />
          <WaterRecordForm farmId={result.farm_id} records={measurements} onSave={saveWaterRecord} />
        </>}
      </> : <div className="irrigation-history">
        {farms.length === 0 ? <div className="irr-empty"><CalendarDays size={25} /><p>احفظ أول خطة عشان يظهر سجل الأرض هنا.</p><button type="button" className="btn sm" onClick={() => setTab('plan')}>تحديد أرض</button></div> : <>
          <label className="irr-field"><span>الأرض</span><select value={selectedFarm} onChange={(e) => chooseFarm(e.target.value)}><option value="">اختر أرضاً</option>{farms.map((farm) => <option key={farm.farm_id} value={farm.farm_id}>{farm.farm_name} • {fmt(farm.area_feddan)} فدان</option>)}</select></label>
          {history.length > 0 && <div className="irr-history-list">{history.map((entry) => <article key={entry.run_id}><div><b>{dateFmt(entry.computed_at.slice(0, 10))}</b><small>موعد الري المتوقع: {dateFmt(entry.next_irrigation_date)}</small></div><strong>{entry.seasonal_gross_m3 == null ? '—' : `${fmt(entry.seasonal_gross_m3)} م³ / الموسم`}</strong><span>{entry.saved_m3_scenario == null ? 'المقارنة غير متاحة' : `وفر سيناريو ${fmt(entry.saved_m3_scenario)} م³`}</span></article>)}</div>}
          {selectedFarm && <WaterRecordForm farmId={Number(selectedFarm)} records={measurements} onSave={saveWaterRecord} />}
          {!history.length && !measurements.length && <p className="irr-muted">مافيش خطط أو ريات فعلية محفوظة للأرض دي.</p>}
        </>}
      </div>}
    </section>
  );
}

function WaterRecordForm({ farmId, records, onSave }) {
  const [appliedAt, setAppliedAt] = useState(todayLocal());
  const [waterM3, setWaterM3] = useState('');
  const [depthMm, setDepthMm] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = records.reduce((sum, item) => sum + Number(item.water_m3 || 0), 0);
  const chartRecords = records.slice(0, 7).reverse();
  const maxRecord = Math.max(1, ...chartRecords.map((item) => Number(item.water_m3 || 0)));
  const save = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave({ applied_at: appliedAt, water_m3: Number(waterM3), depth_mm: depthMm === '' ? null : Number(depthMm), note });
      setWaterM3(''); setDepthMm(''); setNote('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  return <section className="irr-record-card">
    <div className="irr-record-heading"><div><Waves size={18} /><div><b>سجل الرية الفعلية</b><small>سجّل كميات الري الفعلية لمتابعة استهلاك أرضك.</small></div></div><strong>{fmt(total)} م³ <small>من {fmt(records.length, 0)} رية مسجلة</small></strong></div>
    <form className="irr-record-form" onSubmit={save}>
      <label><span>تاريخ الرية</span><input type="date" value={appliedAt} onChange={(e) => setAppliedAt(e.target.value)} required /></label>
      <label><span>كمية المياه (م³)</span><input type="number" min="0" step="0.1" value={waterM3} onChange={(e) => setWaterM3(e.target.value)} required /></label>
      <label><span>عمق المياه (مم، اختياري)</span><input type="number" min="0" step="0.1" value={depthMm} onChange={(e) => setDepthMm(e.target.value)} /></label>
      <label className="irr-record-note"><span>ملاحظة</span><input type="text" maxLength="500" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: رية بعد توقف المطر" /></label>
      <button className="btn sm" type="submit" disabled={saving || !farmId}>{saving ? 'جاري الحفظ...' : 'حفظ الرية'}</button>
    </form>
    {error && <div className="irr-error">{error}</div>}
    {chartRecords.length > 1 && <div className="irr-record-chart" role="img" aria-label="اتجاه كميات الري الفعلية المسجلة">
      {chartRecords.map((item) => <div key={item.record_id} title={`${dateFmt(item.applied_at)}: ${fmt(item.water_m3)} م³`}><i style={{ height: `${Math.max(5, Number(item.water_m3 || 0) / maxRecord * 100)}%` }} /><small>{dateFmt(item.applied_at).split(' ')[0]}</small></div>)}
    </div>}
    {records.length > 0 && <div className="irr-record-history">{records.slice(0, 8).map((item) => <div key={item.record_id}><span>{dateFmt(item.applied_at)}</span><b>{fmt(item.water_m3)} م³</b><small>{fmt(item.depth_mm)} مم</small></div>)}</div>}
  </section>;
}

function Results({ result, maxWater, rainAlert, onOptimize, optimizing }) {
  const projection = result.agronomy?.seasonal_projection;
  const optimization = result.optimization;
  const events = result.schedule?.days || [];
  const forecasts = result.forecast_days || [];
  const eventByDate = Object.fromEntries(events.map((day) => [day.date, day]));
  const rec = result.recommendation;
  const soil = result.soil_profile;
  const stagePlan = result.stage_plan || [];
  const irrCalendar = result.irrigation_calendar || [];
  const firstIrr = irrCalendar.find((ev) => ev.title_ar?.startsWith('رية رقم'));
  const isOffSeason = Boolean(result.is_off_season);
  const pumpFlowM3Min = result.schedule?.pump_flow_m3_min;
  const litersPerMin = pumpFlowM3Min ? Math.round(pumpFlowM3Min * 1000) : null;

  const singleIrrVolume = isOffSeason
    ? result.schedule?.typical_irrigation_m3
    : (result.schedule?.next_irrigation_date ? result.schedule?.next_irrigation_m3 : result.schedule?.typical_irrigation_m3);

  const singleIrrDuration = isOffSeason
    ? result.schedule?.typical_duration_text_ar
    : (result.schedule?.next_duration_text_ar || result.schedule?.typical_duration_text_ar);

  return <div className="irrigation-results" aria-live="polite">
    <div className="irr-result-title">
      <div>
        <CheckCircle2 size={20} />
        <div>
          <h2>الخطة الزراعية والمائية لأرضك</h2>
          <span>{rec?.region_ar || `مزرعة رقم ${result.farm_id}`}</span>
        </div>
      </div>
      <button className="btn out sm" type="button" onClick={onOptimize} disabled={optimizing}>
        {optimizing ? <LoaderCircle className="irr-spin" size={15} /> : <RefreshCw size={15} />} تحديث الحساب
      </button>
    </div>

    {result.season_warning_ar && (
      <div className="irr-season-alert" role="status">
        <AlertTriangle size={18} />
        <span>{result.season_warning_ar}</span>
      </div>
    )}

    {rec && (
      <section className="irr-rec-hero">
        <div className="irr-rec-grid">
          <div className="irr-rec-item">
            <span>الشتلة / الصنف المناسب لأرضك</span>
            <strong>{rec.effective_variety || rec.recommended_variety}</strong>
            <small>{rec.variety_reason_ar}</small>
          </div>
          <div className="irr-rec-item">
            <span>موعد الزراعة بالظبط</span>
            <strong>الشتل: {rec.transplant_window_ar}</strong>
            <small>المشتل: {rec.nursery_window_ar} • عمر المحصول: {fmt(result.crop?.season_days, 0)} يوم</small>
          </div>
        </div>
        {firstIrr && (
          <div className="irr-rec-tip irr-rec-action">
            <Clock3 size={16} />
            <span>
              <b>أول رية بعد الشتل:</b> تفتح الماكينة يوم <b>{dateFmt(firstIrr.date)}</b> الساعة <b>{firstIrr.time_ar}</b> لمدة <b>{firstIrr.duration_text_ar || '—'}</b> ({fmt(firstIrr.water_m3)} م³).
            </span>
          </div>
        )}
        <div className="irr-rec-tip">
          <Sprout size={16} />
          <span>{rec.agronomic_tip_ar}</span>
        </div>
        {soil && (
          <div className="irr-soil-strip">
            <div className="irr-soil-head">
              <b>تحليل التربة لموقع الدبوس: {soil.texture_ar}</b>
              <span className={`irr-soil-badge ${soil.is_live ? 'live' : ''}`}>
                {soil.is_live ? 'قمر صناعي SoilGrids 250م' : 'تقدير إقليمي'}
              </span>
            </div>
            <div className="irr-soil-metrics">
              <span>طين: <b>{fmt(soil.clay_pct)}%</b></span>
              <span>رمل: <b>{fmt(soil.sand_pct)}%</b></span>
              <span>طمي: <b>{fmt(soil.silt_pct)}%</b></span>
              {soil.ph != null && <span>الحموضة pH: <b>{fmt(soil.ph)}</b></span>}
              <span>التسرب: <b>{fmt(soil.estimated_percolation_mm_day)} مم/يوم</b></span>
            </div>
          </div>
        )}
      </section>
    )}

    {rainAlert && !isOffSeason && (
      <div className="irr-rain-alert">
        <CloudRain size={18} />
        <span>متوقع مطر يوم {dateFmt(rainAlert.date)} ({fmt(rainAlert.rain_mm)} مم). الخطة أدخلت المطر في ميزانية الماء؛ راجع التوقع قبل الري.</span>
      </div>
    )}

    <div className="irr-kpis">
      <article>
        <span>كمية المياه للرية الواحدة</span>
        <strong>{fmt(singleIrrVolume)} <small>م³</small></strong>
        <em>كل {fmt(result.schedule?.typical_interval_days, 0)} أيام في فترة الذروة • لـ {fmt(result.farm?.area_feddan)} فدان</em>
      </article>
      <article className="irr-kpi-pump">
        <span>مدة تشغيل الماكينة للرية</span>
        <strong className="irr-date">{singleIrrDuration || '—'}</strong>
        <em>
          {litersPerMin
            ? `بمعدل ${fmt(litersPerMin, 0)} لتر/دقيقة (${fmt(result.schedule?.pump_flow_m3_h)} م³/س)`
            : 'حدد تصرف الماكينة لحساب مدة التشغيل'}
        </em>
      </article>
      <article>
        <span>{isOffSeason ? 'الاستهلاك اليومي بالصيف' : 'احتياج الحقل اليوم'}</span>
        <strong>
          {fmt(isOffSeason ? result.schedule?.typical_daily_gross_m3 : result.agronomy?.today_gross_water_m3)} <small>م³/يوم</small>
        </strong>
        <em>{isOffSeason ? 'متوسط مرحلة طرد السنابل (مناخ الصيف)' : `${fmt(result.agronomy?.today_net_field_demand_mm)} مم صافي اليوم`}</em>
      </article>
      <article>
        <span>إجمالي احتياج الموسم الكامل</span>
        <strong>{projection ? fmt(projection.gross_irrigation_m3) : '—'} <small>{projection ? 'م³' : ''}</small></strong>
        <em>{projection ? `شامل الشراقة والتأسيس (${fmt(projection.gross_irrigation_mm)} مم)` : 'المتوسطات المناخية غير متاحة'}</em>
      </article>
    </div>

    {stagePlan.length > 0 && (
      <section className="irr-card">
        <h3><CalendarDays size={18} /> جدول مراحل الموسم الكامل وتشغيل الماكينة</h3>
        <p className="irr-muted">حسابات دقيقة لمناخ موسم الصيف في موقع أرضك — لكل مرحلة تعرف كمية الميه ووقت تشغيل الماكينة بالظبط.</p>
        <div className="irr-table-wrap">
          <table>
            <thead>
              <tr>
                <th>المرحلة</th>
                <th>الفترة المتوقعة</th>
                <th>الاحتياج اليومي</th>
                <th>معدل الري</th>
                <th>كمية الرية</th>
                <th>تشغيل الماكينة</th>
              </tr>
            </thead>
            <tbody>
              {stagePlan.map((st) => (
                <tr key={st.stage_ar}>
                  <td><b>{st.stage_ar}</b></td>
                  <td>{dateFmt(st.start_date)} – {dateFmt(st.end_date)}</td>
                  <td>{fmt(st.daily_gross_m3)} م³/يوم</td>
                  <td>كل {fmt(st.interval_days, 0)} أيام</td>
                  <td>{fmt(st.irrigation_m3)} م³</td>
                  <td><b className="irr-duration-cell">{st.duration_text_ar || '—'}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )}

    {irrCalendar.length > 0 && (
      <section className="irr-card">
        <h3><CalendarDays size={18} /> جدول الري والتوصيات الزراعية طول السنة الزراعية ({fmt(irrCalendar.length, 0)} موعد)</h3>
        <p className="irr-muted">جدول متكامل من المشتل وتجهيز الأرض حتى الحصاد: التاريخ، الساعة المفضلة للري، مدة تشغيل الماكينة، والتوصية الزراعية.</p>
        <div className="irr-table-wrap irr-calendar-scroll">
          <table>
            <thead>
              <tr>
                <th>الحدث / الرية</th>
                <th>التاريخ</th>
                <th>الساعة</th>
                <th>كمية المياه</th>
                <th>مدة فتح الماكينة</th>
                <th>التوصية الزراعية</th>
              </tr>
            </thead>
            <tbody>
              {irrCalendar.map((ev, idx) => (
                <tr key={`${ev.date}-${idx}`}>
                  <td><b>{ev.title_ar}</b><br /><small className="irr-muted">{ev.stage_ar}</small></td>
                  <td>{dateFmt(ev.date)}</td>
                  <td>{ev.time_ar}</td>
                  <td>{ev.water_m3 > 0 ? `${fmt(ev.water_m3)} م³` : '—'}</td>
                  <td>
                    <b className="irr-duration-cell">{ev.duration_text_ar || '—'}</b>
                    {ev.duration_minutes > 0 && Number(result.farm?.area_feddan) > 1 && (
                      <><br /><small className="irr-muted">({Math.round(ev.duration_minutes / Number(result.farm.area_feddan))} دقيقة / فدان)</small></>
                    )}
                  </td>
                  <td className="irr-advice-cell">{ev.advice_ar}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )}

    {!isOffSeason && (
      <div className="irr-grid-two">
        <section className="irr-card">
          <h3><CalendarDays size={18} /> توقعات الـ 7 أيام القادمة</h3>
          <div className="irr-chart" role="img" aria-label="احتياج الحقل اليومي المتوقع بالملليمتر">
            {forecasts.map((day) => {
              const event = eventByDate[day.date];
              const height = Math.max(4, Math.round((Number(day.field_net_demand_mm || 0) / maxWater) * 100));
              return <div className="irr-chart-col" key={day.date} title={`${dateFmt(day.date)} • مطر ${fmt(day.rain_mm)} مم • ري ${fmt(event?.irrigation_m3)} م³`}>
                <span>{event?.irrigation_m3 > 0 ? fmt(event.irrigation_m3) : '—'}</span>
                <div className="irr-chart-track"><i style={{ height: `${height}%` }} /><b style={{ height: `${Math.min(100, Number(day.rain_mm || 0) / Math.max(1, Number(day.rain_mm || 0), Number(day.field_net_demand_mm || 0)) * 100)}%` }} /></div>
                <small>{dateFmt(day.date).split(' ')[0]}</small>
              </div>;
            })}
          </div>
          <div className="irr-table-wrap">
            <table>
              <thead>
                <tr><th>اليوم</th><th>ET₀</th><th>المطر</th><th>كمية الري</th><th>تشغيل الماكينة</th></tr>
              </thead>
              <tbody>
                {forecasts.map((day) => {
                  const ev = eventByDate[day.date];
                  return (
                    <tr key={day.date}>
                      <td>{dateFmt(day.date)}</td>
                      <td>{fmt(day.et0_mm)} مم</td>
                      <td>{fmt(day.rain_mm)} مم</td>
                      <td>{fmt(ev?.irrigation_m3)} م³</td>
                      <td><b>{ev?.duration_text_ar || '—'}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="irr-card">
          <h3><Waves size={18} /> مقارنة التوفير بالمطر</h3>
          <div className="irr-compare-row"><span>الملء الثابت</span><b>{fmt(optimization?.baseline?.total_gross_m3)} م³</b></div>
          <div className="irr-compare-row optimized"><span>الخطة المراعية للمطر</span><b>{fmt(optimization?.optimized?.total_gross_m3)} م³</b></div>
          <div className="irr-compare-meter"><i style={{ width: `${Math.min(100, (Number(optimization?.optimized?.total_gross_m3 || 0) / Math.max(1, Number(optimization?.baseline?.total_gross_m3 || 1))) * 100)}%` }} /></div>
          <p className="irr-warning">{optimization?.warning_ar}</p>
        </section>
      </div>
    )}

    <details className="irr-card irr-details-box">
      <summary>التفاصيل العلمية والمصادر (FAO-56 و NASA POWER)</summary>
      <div className="irr-factor-list" style={{ marginTop: '12px' }}>
        <div><span>التسرب / الترشيح</span><b>{fmt(result.agronomy?.percolation_mm_day)} مم/يوم</b></div>
        <div><span>كفاءة الري</span><b>{fmt(result.agronomy?.efficiency_pct, 0)}%</b></div>
        <div><span>المساحة</span><b>{fmt(result.farm?.area_feddan)} فدان</b></div>
        <div><span>تصرف الماكينة</span><b>{result.schedule?.pump_flow_m3_h ? `${fmt(result.schedule.pump_flow_m3_h)} م³/س` : 'غير محدد'}</b></div>
      </div>
      {(result.agronomy?.assumptions_ar || []).map((line) => <p className="irr-assumption" key={line}>{line}</p>)}
      <div className="irr-links">{(result.agronomy?.sources || []).map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.name}</a>)}<a href="https://power.larc.nasa.gov/docs/services/api/temporal/daily/" target="_blank" rel="noreferrer">توثيق NASA POWER</a></div>
    </details>

    <div className="irr-data-note"><Clock3 size={15} /> التوصية تخطيطية مبنية على مناخ موقع أرضك ومعادلة FAO-56. راجع مهندساً زراعياً عند اختلاف منسوب الحقل.</div>
  </div>;
}
