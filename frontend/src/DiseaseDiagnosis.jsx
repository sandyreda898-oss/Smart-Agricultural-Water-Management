import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, Clock3, Leaf, LoaderCircle, MessageCircle, RotateCcw, Search, ShieldCheck, Upload, X } from 'lucide-react';
import api, { errMsg } from './api';

const emptyMessages = [
  { from: 'assistant', text: 'اسألني عن الأعراض أو الوقاية أو خطوات التعامل المبدئية.' },
];

export default function DiseaseDiagnosis({ back }) {
  const fileRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [cropName, setCropName] = useState('');
  const [result, setResult] = useState(null);
  const [treatment, setTreatment] = useState(null);
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState(emptyMessages);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const openCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('الكاميرا المباشرة غير متاحة في هذا المتصفح. استخدمي رفع صورة أو افتحي الموقع عبر localhost أو HTTPS.');
      setCameraOpen(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (error) {
      const denied = error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError';
      setCameraError(denied
        ? 'اسمحي للمتصفح باستخدام الكاميرا من علامة القفل بجوار عنوان الموقع، ثم حاولي مرة أخرى.'
        : 'لم نتمكن من تشغيل الكاميرا. تأكدي أنها متصلة وغير مستخدمة في تطبيق آخر.');
      setCameraOpen(true);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      selectFile(new File([blob], `plant-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      stopCamera();
    }, 'image/jpeg', 0.92);
  };

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const loadHistory = async () => {
    try {
      const response = await api.get('/api/disease/history');
      setHistory(response.data.diagnoses || []);
    } catch {
      setHistory([]);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const selectFile = (candidate) => {
    if (!candidate) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(candidate.type)) {
      setStatus('اختاري صورة JPG أو PNG أو WEBP.');
      return;
    }
    if (candidate.size > 10 * 1024 * 1024) {
      setStatus('حجم الصورة لازم يكون أقل من 10 ميجابايت.');
      return;
    }
    setFile(candidate);
    setResult(null);
    setTreatment(null);
    setStatus(`الصورة جاهزة للتحليل: ${candidate.name}`);
  };

  const analyze = async () => {
    if (!file) {
      setStatus('اختاري صورة أو صوري ورقة النبات الأول.');
      return;
    }
    setBusy(true);
    setStatus('جاري تحليل الصورة بالموديل المدرّب...');
    const form = new FormData();
    form.append('file', file);
    if (cropName.trim()) form.append('crop_name', cropName.trim());
    try {
      const response = await api.post('/api/disease/predict', form);
      const diagnosis = response.data;
      setResult(diagnosis);
      const details = await api.get(
        `/api/disease/${encodeURIComponent(diagnosis.predicted_class)}/treatment`
      );
      setTreatment(details.data);
      setMessages(emptyMessages);
      setStatus(
        diagnosis.low_confidence
          ? 'النتيجة غير مؤكدة بدرجة كافية؛ اعرضي النبات على مهندس زراعي.'
          : 'اكتمل التشخيص واتحفظ في سجل التشخيصات.'
      );
      await loadHistory();
    } catch (error) {
      setStatus(errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  const ask = async (event) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || !result) return;
    setQuestion('');
    setMessages((items) => [...items, { from: 'farmer', text }]);
    try {
      const response = await api.post('/api/disease/assistant/ask', {
        predicted_class: result.predicted_class,
        question: text,
      });
      setMessages((items) => [...items, { from: 'assistant', text: response.data.reply }]);
    } catch (error) {
      setMessages((items) => [...items, { from: 'assistant', text: errMsg(error) }]);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setTreatment(null);
    setStatus('جاهزين لصورة جديدة.');
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <section className="disease-module" dir="rtl">
      <div className="disease-topline">
        <button type="button" className="btn sm out" onClick={back}>رجوع للمنصة</button>
        <span className="disease-kicker"><Leaf size={16} /> خدمة أمراض النبات</span>
      </div>
      <header className="disease-heading">
        <h2>تشخيص أمراض النبات</h2>
        <p>صوري ورقة النبات أو اختاري صورة واضحة، والموديل المدرّب هيعرض أقرب فئة وأدلة التعامل الأولية.</p>
      </header>

      <div className="disease-layout">
        <div className="disease-card disease-upload-card">
          <h3><Upload size={19} /> صورة النبات</h3>
          <label className="disease-field-label" htmlFor="disease-crop">اسم المحصول (اختياري)</label>
          <input id="disease-crop" className="disease-input" value={cropName} onChange={(e) => setCropName(e.target.value)} placeholder="مثال: طماطم" />
          <input ref={fileRef} className="disease-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => selectFile(e.target.files?.[0])} />
          <div className={`disease-dropzone${preview ? ' has-image' : ''}`} onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); selectFile(e.dataTransfer.files?.[0]); }} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}>
            {preview ? <img src={preview} alt="معاينة ورقة النبات" /> : <><span className="disease-upload-icon"><Upload size={24} /></span><strong>اختاري صورة الورقة</strong><small>JPG أو PNG أو WEBP — بحد أقصى 10 ميجابايت</small></>}
          </div>
          <div className="disease-button-row">
            <button type="button" className="btn out" onClick={() => fileRef.current?.click()}><Upload size={16} /> رفع صورة</button>
            <button type="button" className="btn out" onClick={openCamera}><Camera size={16} /> فتح الكاميرا</button>
          </div>
          <div className="disease-button-row">
            <button type="button" className="btn" disabled={!file || busy} onClick={analyze}>{busy ? <LoaderCircle className="disease-spin" size={17} /> : <Search size={17} />}{busy ? 'جاري التحليل...' : 'حلّل الصورة'}</button>
            {(file || result) && <button type="button" className="btn sm out" onClick={reset}><RotateCcw size={15} /> صورة جديدة</button>}
          </div>
          {status && <p className="disease-status" role="status">{status}</p>}
        </div>

        <div className="disease-card disease-result-card">
          <h3><ShieldCheck size={19} /> نتيجة التشخيص</h3>
          {!result ? (
            <div className="disease-empty"><Leaf size={34} /><p>نتيجة التحليل هتظهر هنا بعد رفع الصورة.</p></div>
          ) : (
            <>
              <div className={`disease-result-banner ${result.disease_status === 'Healthy' ? 'is-healthy' : 'is-infected'}`}>
                {result.disease_status === 'Healthy' ? <CheckCircle2 size={22} /> : <AlertCircle size={22} />}
                <div><strong>{result.disease_status === 'Healthy' ? 'النبات مصنف سليم' : 'النبات مصنف مصاب'}</strong><span>{result.arabic_name} — {treatment?.english_label || result.predicted_class}</span></div>
                <b>{result.confidence}%</b>
              </div>
              {result.low_confidence && <div className="disease-warning">الثقة أقل من الحد الإرشادي. النتيجة مبدئية وقد تحتاج فحصًا مباشرًا.</div>}
              <div className="disease-info-grid">
                <div><small>المحصول</small><strong>{treatment?.crop_ar || cropName || 'غير محدد'}</strong></div>
                <div><small>الفئة الأصلية للموديل</small><strong className="disease-class-name">{result.predicted_class}</strong></div>
              </div>
              <section className="disease-detail-section"><h4>ما هو المرض؟</h4><p>{treatment?.egyptian_explanation || 'لا يوجد شرح متاح لهذه الفئة.'}</p></section>
              <section className="disease-detail-section"><h4>الأعراض</h4><ul>{(treatment?.short_symptoms || []).map((item) => <li key={item}>{item}</li>)}</ul></section>
              <section className="disease-detail-section"><h4>أسباب الإصابة</h4><p>{treatment?.causes || 'غير متاح.'}</p></section>
              <section className="disease-detail-section"><h4>خطوات التعامل المبدئية</h4><ul>{(treatment?.treatment_steps || []).map((item) => <li key={item}>{item}</li>)}</ul></section>
              <section className="disease-detail-section"><h4>المواد الفعالة</h4><p>{treatment?.recommended_active_ingredients?.length ? treatment.recommended_active_ingredients.join('، ') : 'لم يتم التحقق من مادة فعالة مسجلة للمحصول والمرض في مصر؛ لا ترشيح تلقائي لمبيد أو جرعة.'}</p></section>
              <section className="disease-detail-section"><h4>طريقة الاستخدام والوقاية</h4><p>{treatment?.application_method}</p><ul>{(treatment?.prevention_tips || []).map((item) => <li key={item}>{item}</li>)}</ul></section>
              <section className="disease-safety"><h4><ShieldCheck size={16} /> احتياطات مهمة</h4><ul>{(treatment?.safety_precautions || []).map((item) => <li key={item}>{item}</li>)}</ul><p>{treatment?.when_to_consult}</p></section>
              <section className="disease-detail-section"><h4>المراجع</h4><ul className="disease-reference-list">{(treatment?.references || []).map((ref) => <li key={ref.url}><a href={ref.url} target="_blank" rel="noreferrer">{ref.title}</a></li>)}</ul></section>
              <p className="disease-saved"><CheckCircle2 size={16} /> {result.saved ? 'التشخيص اتحفظ في سجل حسابك.' : 'لم يتم تأكيد حفظ التشخيص.'}</p>
            </>
          )}
        </div>
      </div>

      {result && <div className="disease-lower-grid">
        <section className="disease-card disease-chat">
          <h3><MessageCircle size={19} /> اسألي المساعد الزراعي</h3>
          <p className="disease-muted">الإجابات مبنية على نتيجة الموديل ومعلومات المرض المسجلة؛ المساعد مش بيحدد مبيدات أو جرعات.</p>
          <div className="disease-messages" aria-live="polite">{messages.map((message, index) => <div key={`${message.from}-${index}`} className={`disease-message ${message.from}`}>{message.text}</div>)}</div>
          <form className="disease-ask-form" onSubmit={ask}><input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} placeholder="مثال: إزاي أحمي باقي المحصول؟" /><button className="btn sm" type="submit" disabled={!question.trim()}>إرسال</button></form>
        </section>
        <section className="disease-card disease-history" id="disease-history">
          <div className="disease-history-heading"><h3><Clock3 size={19} /> سجل التشخيصات</h3><button type="button" className="btn sm out" onClick={loadHistory}>تحديث السجل</button></div>
          {!history.length ? <p className="disease-muted">مافيش تشخيصات محفوظة لسه.</p> : <div className="disease-history-list">{history.map((item) => <article className="disease-history-item" key={item.diagnosis_id}><div><strong>{item.arabic_disease_name}</strong><small>{item.crop_name || 'محصول غير محدد'} · {item.confidence_score}% · {item.diagnosis_date ? new Date(item.diagnosis_date).toLocaleDateString('ar-EG') : ''}</small></div><span>{item.diagnosis_status === 'Healthy' ? 'سليم' : 'مصاب'}</span></article>)}</div>}
        </section>
      </div>}

      {cameraOpen && <div className="disease-camera-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) stopCamera(); }}>
        <section className="disease-camera-dialog" role="dialog" aria-modal="true" aria-labelledby="camera-dialog-title">
          <div className="disease-camera-heading"><h3 id="camera-dialog-title">صوّري ورقة النبات</h3><button type="button" className="btn sm out" onClick={stopCamera} aria-label="إغلاق الكاميرا"><X size={18} /></button></div>
          {cameraError ? <p className="disease-camera-error" role="alert">{cameraError}</p> : <video ref={videoRef} className="disease-camera-preview" autoPlay playsInline muted />}
          <div className="disease-button-row"><button type="button" className="btn" onClick={capturePhoto} disabled={!!cameraError}><Camera size={17} /> التقاط الصورة</button><button type="button" className="btn out" onClick={stopCamera}>إلغاء</button></div>
        </section>
      </div>}
    </section>
  );
}
