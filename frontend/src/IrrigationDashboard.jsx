import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, CloudRain, Droplet, Info, LocateFixed, LoaderCircle, MapPin, RefreshCw, Sprout, Waves } from 'lucide-react';
import api, { errMsg } from './api';

const todayLocal = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const DEFAULTS = {
  farm_name: 'أرضي', latitude: '', longitude: '', area_feddan: '1', crop_type: 'rice',
  rice_variety: 'غير محدد', planting_date: todayLocal(), season_days: '150',
  irrigation_system: 'flood', soil_texture: 'unknown', efficiency_pct: '', percolation_mm_day: '',
  land_preparation_mm: '200', establishment_water_mm: '100', current_water_depth_mm: '50',
  target_water_depth_mm: '50', minimum_water_depth_mm: '20', pump_flow_m3_h: '', max_daily_delivery_m3: '',
  available_water_m3_week: '',
};

const fmt = (value, digits = 1) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('ar-EG', { maximumFractionDigits: digits }) : '—';
const dateFmt = (value) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }) : 'غير محدد';

const setNumberOrNull = (payload, form, key) => {
  payload[key] = form[key] === '' ? null : Number(form[key]);
};

export default function IrrigationDashboard({ back }) {
  const [form, setForm] = useState(DEFAULTS);
  const [farms, setFarms] = useState([]);
  const [selectedFarm, setSelectedFarm] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [measurements, setMeasurements] = useState([]);
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('plan');

  useEffect(() => {
    api.get('/api/irrigation/farms')
      .then(({ data }) => setFarms(data.farms || []))
      .catch(() => {});
    api.get('/api/irrigation/model-status')
      .then(({ data }) => setNotice(data.warning_ar || ''))
      .catch(() => {});
  }, []);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const chooseFarm = (id) => {
    setSelectedFarm(id);
    setError('');
    setResult(null);
    const farm = farms.find((x) => String(x.farm_id) === id);
    if (!farm) return;
    setForm({ ...DEFAULTS, ...Object.fromEntries(Object.entries(farm).map(([k, v]) => [k, v == null ? '' : String(v)])) });
    api.get(`/api/irrigation/history/${id}`)
      .then(({ data }) => { setHistory(data.history || []); setMeasurements(data.measurements || []); })
      .catch(() => { setHistory([]); setMeasurements([]); });
    api.get(`/api/irrigation/schedule/${id}`)
      .then(({ data }) => setResult((prev) => prev || { farm_id: Number(id), schedule: data.schedule, optimization: data.optimization }))
      .catch(() => {});
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setError('المتصفح لا يدعم تحديد الموقع. اكتبي إحداثيات الأرض يدويًا.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setForm((prev) => ({ ...prev, latitude: coords.latitude.toFixed(5), longitude: coords.longitude.toFixed(5) })),
      () => setError('ماقدرناش نحدد موقعك. اسمحي للموقع أو اكتبي إحداثيات الأرض يدويًا.'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 }
    );
  };

  const payload = () => {
    const body = { ...form };
    for (const key of ['area_feddan', 'season_days', 'land_preparation_mm', 'establishment_water_mm',
      'current_water_depth_mm', 'target_water_depth_mm', 'minimum_water_depth_mm']) body[key] = Number(body[key]);
    body.latitude = Number(body.latitude);
    body.longitude = Number(body.longitude);
    setNumberOrNull(body, form, 'efficiency_pct');
    setNumberOrNull(body, form, 'percolation_mm_day');
    setNumberOrNull(body, form, 'pump_flow_m3_h');
    setNumberOrNull(body, form, 'max_daily_delivery_m3');
    setNumberOrNull(body, form, 'available_water_m3_week');
    if (selectedFarm) body.farm_id = Number(selectedFarm);
    return body;
  };

  const runCalculation = async (endpoint = '/api/irrigation/calculate') => {
    setError('');
    setNotice('');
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

  const loadWeather = async () => {
    if (form.latitude === '' || form.longitude === '') {
      setError('أدخلي إحداثيات أرضك أولاً.');
      return;
    }
    setError('');
    setLoadingWeather(true);
    try {
      const { data } = await api.get('/api/irrigation/weather', { params: { latitude: Number(form.latitude), longitude: Number(form.longitude) } });
      setWeather(data);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoadingWeather(false);
    }
  };

  const forecast = result?.forecast_days || [];
  const maxWater = Math.max(1, ...forecast.map((d) => Number(d.field_net_demand_mm || 0)));
  const saved = result?.optimization?.water_saved_m3;
  const rainAlert = useMemo(() => forecast.find((day) => Number(day.rain_mm) >= 10), [forecast]);

  const saveWaterRecord = async (record) => {
    const { data } = await api.post('/api/irrigation/records', { farm_id: Number(selectedFarm || result?.farm_id), ...record });
    setMeasurements((prev) => [data, ...prev.filter((item) => item.record_id !== data.record_id)].slice(0, 100));
  };

  const field = (label, key, opts = {}) => (
    <label className="irr-field" key={key}>
      <span>{label}{opts.required && <b aria-label="مطلوب"> *</b>}</span>
      {opts.options ? (
        <select value={form[key]} onChange={(e) => set(key, e.target.value)}>
          {opts.options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      ) : (
        <input type={opts.type || 'number'} value={form[key]} onChange={(e) => set(key, e.target.value)}
          min={opts.min} max={opts.max} step={opts.step || 'any'} placeholder={opts.placeholder || ''} required={opts.required}
          inputMode={opts.type === 'number' ? 'decimal' : undefined} />
      )}
      {opts.help && <small>{opts.help}</small>}
    </label>
  );

  return (
    <section className="irrigation-module" dir="rtl">
      <div className="irrigation-heading">
        <div>
          <div className="irrigation-eyebrow"><Droplet size={16} /> إدارة المياه للأرز</div>
          <h1>محصولك محتاج كام متر مياه؟</h1>
          <p>احسبي احتياج المياه وجدول الري من بيانات الطقس المتاحة، مع توضيح مصدرها وافتراضاتها.</p>
        </div>
        <button type="button" className="btn out irrigation-back" onClick={back}><ArrowRight size={16} /> رجوع</button>
      </div>

      <div className="irrigation-tabs" role="tablist" aria-label="صفحات إدارة الري">
        <button type="button" className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}>بيانات الأرض والخطة</button>
        <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>سجل الخطط</button>
      </div>

      {tab === 'plan' ? <>
        <form className="irrigation-form" onSubmit={(e) => { e.preventDefault(); runCalculation(); }}>
          <div className="irrigation-section-title"><MapPin size={17} /><div><strong>بيانات الأرض والمحصول</strong><small>موقع الأرض مهم عشان الطقس يكون مناسب لمزرعتك.</small></div></div>
          {farms.length > 0 && <label className="irr-field irr-farm-select"><span>أرض محفوظة</span><select value={selectedFarm} onChange={(e) => chooseFarm(e.target.value)}><option value="">أرض جديدة</option>{farms.map((farm) => <option key={farm.farm_id} value={farm.farm_id}>{farm.farm_name} • {fmt(farm.area_feddan)} فدان</option>)}</select></label>}
          <div className="irrigation-fields">
            {field('اسم الأرض', 'farm_name', { type: 'text', required: true })}
            {field('المساحة (فدان)', 'area_feddan', { required: true, min: '0.01', step: '0.01' })}
            {field('خط العرض', 'latitude', { required: true, min: '-90', max: '90', step: '0.00001', placeholder: 'مثال: 31.04' })}
            {field('خط الطول', 'longitude', { required: true, min: '-180', max: '180', step: '0.00001', placeholder: 'مثال: 31.38' })}
            {field('المحصول', 'crop_type', { options: [['rice', 'الأرز']] })}
            {field('الصنف', 'rice_variety', { type: 'text', help: 'اكتبي اسم الصنف لو معروف؛ طول الدورة تقديري.' })}
            {field('تاريخ الزراعة أو الشتل', 'planting_date', { type: 'date', required: true })}
            {field('طول الدورة بالأيام', 'season_days', { required: true, min: '90', max: '210', help: 'تقدير قابل للتعديل حسب الصنف.' })}
            {field('طريقة الري', 'irrigation_system', { options: [['flood', 'غمر تقليدي'], ['laser_levelled', 'غمر مع تسوية بالليزر'], ['alternate_wetting_drying', 'ري بالتناوب تجفيف وغمر'], ['drip', 'تنقيط'], ['sprinkler', 'رش'], ['other', 'طريقة أخرى']] })}
            {field('قوام التربة', 'soil_texture', { options: [['unknown', 'مش عارفة'], ['clay', 'طينية'], ['loam', 'طميية'], ['sand', 'رملية']], help: 'لو مش متأكدة، اختاري «مش عارفة».' })}
          </div>
          <div className="irrigation-inline-actions">
            <button type="button" className="btn out" onClick={locate}><LocateFixed size={16} /> استخدم موقعي</button>
            <button type="button" className="btn out" onClick={loadWeather} disabled={loadingWeather}>
              {loadingWeather ? <LoaderCircle className="irr-spin" size={16} /> : <CloudRain size={16} />} جلب الطقس
            </button>
            <span>استخدمي موقع الأرض نفسه؛ موقعك الحالي اختياري.</span>
          </div>

          <details className="irrigation-advanced">
            <summary>إعدادات المياه المتقدمة والقياسات الفعلية</summary>
            <p>القيم المعبأة افتراضات أولية ظاهرة في النتيجة. استبدليها بقياسات مهندس أو قياسات الحقل متى توفرت.</p>
            <div className="irrigation-fields">
              {field('كفاءة الري (%)', 'efficiency_pct', { min: '30', max: '100', placeholder: 'حسب النظام، افتراضي لو فارغ' })}
              {field('التسرب والترشيح (مم/يوم)', 'percolation_mm_day', { min: '1', max: '12', placeholder: 'حسب التربة، افتراضي لو فارغ' })}
              {field('مياه تجهيز الأرض (مم)', 'land_preparation_mm', { min: '0', max: '400', help: 'افتراض FAO قابل للتعديل.' })}
              {field('مياه تأسيس طبقة الغمر (مم)', 'establishment_water_mm', { min: '0', max: '200', help: 'مرة واحدة في الموسم، وليست احتياجًا يوميًا.' })}
              {field('عمق الماء الحالي (مم)', 'current_water_depth_mm', { min: '0', max: '150' })}
              {field('مستوى إعادة الملء (مم)', 'target_water_depth_mm', { min: '20', max: '150' })}
              {field('أقل عمق آمن تختاريه (مم)', 'minimum_water_depth_mm', { min: '0', max: '100', help: 'لن تقل الخطة عنه؛ اختاريه حسب توصية المهندس.' })}
              {field('تصرف الطلمبة (م³/ساعة)', 'pump_flow_m3_h', { min: '0.01', placeholder: 'اختياري لحساب مدة التشغيل' })}
              {field('أقصى توريد يومي (م³)', 'max_daily_delivery_m3', { min: '0.01', placeholder: 'اختياري لو عندك حد للمياه' })}
              {field('المياه المتاحة للأسبوع (م³)', 'available_water_m3_week', { min: '0', placeholder: 'اختياري لتحديد حصة المياه' })}
            </div>
          </details>

          {error && <div className="irr-error" role="alert">{error}</div>}
          {notice && !result && <div className="irr-info"><Info size={17} /><span>{notice}</span></div>}
          <button type="submit" className="btn irrigation-submit" disabled={loading}>
            {loading ? <><LoaderCircle className="irr-spin" size={17} /> جاري حساب خطة الأرض...</> : <><Sprout size={17} /> احسبي احتياج المياه والجدول</>}
          </button>
        </form>

        {weather && <div className="irrigation-weather-preview">
          <h3><CloudRain size={18} /> بيانات الطقس للموقع</h3>
          <p>{weather.forecast?.is_climatology ? 'السيناريو المناخي من' : 'التوقعات من'} {weather.forecast?.source}. القياسات التاريخية من {weather.observed?.source || 'NASA POWER غير متاحة حاليًا'}.</p>
          <div className="irrigation-weather-days">{(weather.forecast?.days || []).slice(0, 5).map((day) => <div key={day.date}><b>{dateFmt(day.date)}</b><span>{fmt(day.tmin_c)}–{fmt(day.tmax_c)}°</span><small><CloudRain size={13} /> {fmt(day.rain_mm)} مم</small></div>)}</div>
          {(weather.warnings || []).map((warning) => <small className="irr-warning" key={warning}>{warning}</small>)}
        </div>}

        {result && <>
          <WaterRecordForm farmId={result.farm_id} records={measurements} onSave={saveWaterRecord} />
          <Results result={result} maxWater={maxWater} rainAlert={rainAlert} onOptimize={() => runCalculation('/api/irrigation/optimize')} optimizing={loading} />
        </>}
      </> : <div className="irrigation-history">
        {farms.length === 0 ? <div className="irr-empty"><CalendarDays size={25} /><p>احفظي أول خطة ري عشان يظهر سجل الأرض هنا.</p><button type="button" className="btn sm" onClick={() => setTab('plan')}>إضافة أرض</button></div> : <>
          <label className="irr-field"><span>الأرض</span><select value={selectedFarm} onChange={(e) => chooseFarm(e.target.value)}><option value="">اختاري أرضًا</option>{farms.map((farm) => <option key={farm.farm_id} value={farm.farm_id}>{farm.farm_name} • {fmt(farm.area_feddan)} فدان</option>)}</select></label>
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
    <div className="irr-record-heading"><div><Waves size={18} /><div><b>سجل الرية الفعلية</b><small>الأرقام المقاسة بتظهر في اتجاه الاستهلاك وتفيد تقييم النموذج مستقبلًا.</small></div></div><strong>{fmt(total)} م³ <small>من {fmt(records.length, 0)} رية مسجلة</small></strong></div>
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
  const rainDays = forecasts.filter((day) => Number(day.rain_mm) >= 10);

  return <div className="irrigation-results" aria-live="polite">
    <div className="irr-result-title"><div><CheckCircle2 size={20} /><div><h2>خطة الأرض</h2><span>محفوظة في حسابك • مزرعة رقم {result.farm_id}</span></div></div><button className="btn out sm" type="button" onClick={onOptimize} disabled={optimizing}>{optimizing ? <LoaderCircle className="irr-spin" size={15} /> : <RefreshCw size={15} />} إعادة الحساب</button></div>
    {rainAlert && <div className="irr-rain-alert"><CloudRain size={18} /><span>متوقع مطر يوم {dateFmt(rainAlert.date)} ({fmt(rainAlert.rain_mm)} مم). الخطة أدخلت المطر في ميزانية الماء؛ راجعي التوقع قبل الري.</span></div>}

    <div className="irr-kpis">
      <article><span>احتياج الحقل اليوم</span><strong>{fmt(result.agronomy?.today_gross_water_m3)} <small>م³ إجمالي</small></strong><em>{fmt(result.agronomy?.today_net_field_demand_mm)} مم صافي بعد المطر المتوقع</em></article>
      <article><span>ميعاد الري القادم</span><strong className="irr-date">{dateFmt(result.schedule?.next_irrigation_date)}</strong><em>{result.schedule?.next_irrigation_date ? `${fmt(result.schedule?.next_irrigation_m3)} م³ إجمالي` : 'لا توجد رية بالخطة الحالية'}</em></article>
      <article><span>احتياج الموسم المتوقع</span><strong>{projection ? fmt(projection.gross_irrigation_m3) : '—'} <small>{projection ? 'م³' : ''}</small></strong><em>{projection ? `${fmt(projection.gross_irrigation_mm)} مم إجمالي • متوسطات مناخية` : 'المتوسطات المناخية غير متاحة الآن'}</em></article>
      <article><span>وفر محتمل في سيناريو 7 أيام</span><strong>{optimization?.water_saved_m3 == null ? '—' : `${fmt(optimization.water_saved_m3)} م³`}</strong><em>{optimization?.water_saved_pct == null ? 'قيد القياس أو القدرة غير كافية' : `${fmt(optimization.water_saved_pct)}% مقابل ملء ثابت`}</em></article>
    </div>

    <div className="irr-grid-two">
      <section className="irr-card">
        <h3><CalendarDays size={18} /> جدول الري والتوقعات</h3>
        <p className="irr-muted">التوقع متاح للأيام المعروضة فقط. كمية الري من ميزانية الماء وعمق الحوض الذي أدخلتيه.</p>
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
        <div className="irr-chart-legend"><span><i /> احتياج صافي</span><span><b /> {result.weather?.forecast?.is_climatology ? 'مطر مناخي معتاد' : 'مطر متوقع'}</span><small>الأرقام فوق الأعمدة م³ ري مخطط</small></div>
        <div className="irr-table-wrap"><table><thead><tr><th>اليوم</th><th>المرحلة</th><th>ET₀</th><th>ETc</th><th>المطر</th><th>الري</th></tr></thead><tbody>
          {forecasts.map((day) => <tr key={day.date}><td>{dateFmt(day.date)}</td><td>{day.stage_ar}</td><td>{fmt(day.et0_mm)} مم</td><td>{fmt(day.etc_mm)} مم</td><td>{fmt(day.rain_mm)} مم</td><td>{fmt(eventByDate[day.date]?.irrigation_m3)} م³</td></tr>)}
        </tbody></table></div>
        <small className="irr-source">{result.weather?.forecast?.is_climatology ? 'السيناريو المناخي: ' : 'التوقعات: '}{result.weather?.forecast?.source}. تم حساب ET₀ بطريقة FAO-56.</small>
        {(result.weather?.warnings || []).map((warning) => <small className="irr-warning" key={warning}>{warning}</small>)}
      </section>

      <section className="irr-card">
        <h3><Waves size={18} /> مقارنة جدولين</h3>
        <div className="irr-compare-row"><span>الملء الثابت (سيناريو أساس)</span><b>{fmt(optimization?.baseline?.total_gross_m3)} م³</b></div>
        <div className="irr-compare-row optimized"><span>الخطة المراعية للمطر</span><b>{fmt(optimization?.optimized?.total_gross_m3)} م³</b></div>
        <div className="irr-compare-meter"><i style={{ width: `${Math.min(100, (Number(optimization?.optimized?.total_gross_m3 || 0) / Math.max(1, Number(optimization?.baseline?.total_gross_m3 || 1))) * 100)}%` }} /></div>
        <div className="irr-compare-detail"><span>الماء المتبقي آخر اليوم السابع</span><b>أساس {fmt(optimization?.baseline?.ending_water_depth_mm)} مم • خطة {fmt(optimization?.optimized?.ending_water_depth_mm)} مم</b></div>
        <p className="irr-warning">{optimization?.warning_ar}</p>
        {(optimization?.constraints_ar || []).map((line) => <p key={line} className="irr-constraint">✓ {line}</p>)}
      </section>
    </div>

    <div className="irr-grid-two">
      <section className="irr-card">
        <h3><Sprout size={18} /> مرحلة المحصول والجدول الزمني</h3>
        <div className="irr-current-stage"><b>{result.crop?.growth_stage?.name_ar}</b><span>اليوم {fmt(result.crop?.day_after_planting, 0)} من دورة متوقعة {fmt(result.crop?.season_days, 0)} يوم</span><small>Kc الحالي {fmt(result.crop?.growth_stage?.kc, 2)}</small></div>
        <div className="irr-timeline">{(result.crop?.timeline || []).map((item) => <article key={`${item.date}-${item.title}`}><i /><div><small>{dateFmt(item.date)}</small><b>{item.title}</b><span>{item.detail}</span></div></article>)}</div>
        <p className="irr-muted">مواعيد النمو إرشادية؛ راعي موعد الزراعة والصنف وملاحظة الحقل.</p>
      </section>

      <section className="irr-card">
        <h3><Info size={18} /> الحساب والعوامل المؤثرة</h3>
        <div className="irr-factor-list"><div><span>ET₀ متوسط التوقع</span><b>{fmt(result.agronomy?.mean_forecast_et0_mm_day)} مم/يوم</b></div><div><span>معامل الأرز Kc</span><b>{fmt(result.crop?.growth_stage?.kc, 2)}</b></div><div><span>التسرب / الترشيح</span><b>{fmt(result.agronomy?.percolation_mm_day)} مم/يوم</b></div><div><span>كفاءة الري المستخدمة</span><b>{fmt(result.agronomy?.efficiency_pct, 0)}%</b></div><div><span>المساحة</span><b>{fmt(result.farm?.area_feddan)} فدان</b></div></div>
        <h4>المصادر والافتراضات</h4>
        {(result.agronomy?.assumptions_ar || []).map((line) => <p className="irr-assumption" key={line}>{line}</p>)}
        <div className="irr-links">{(result.agronomy?.sources || []).map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.name}</a>)}<a href="https://power.larc.nasa.gov/docs/services/api/temporal/daily/" target="_blank" rel="noreferrer">توثيق NASA POWER</a></div>
      </section>
    </div>

    <section className="irr-card irr-ml-card"><h3><Info size={18} /> نموذج التعلم الآلي</h3><p>{result.ml?.warning_ar}</p><small>{result.ml?.next_step_ar}</small>{result.ml?.legacy_metrics && <small>المؤشرات القديمة: MAE {fmt(result.ml.legacy_metrics.MAE, 3)} مم وR² {fmt(result.ml.legacy_metrics.R2, 4)}؛ لا تمثل دقة ري فعلية للأرز.</small>}</section>
    <div className="irr-data-note"><Clock3 size={15} /> التوصية تخطيطية وليست أمر تشغيل آلي. راجعي مهندسًا زراعيًا عند اختلاف منسوب الحقل أو توفر قياسات أحدث.</div>
  </div>;
}
