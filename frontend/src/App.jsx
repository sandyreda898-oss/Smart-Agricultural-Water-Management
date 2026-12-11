import React, { useState, useEffect } from 'react';
import {
  Check,
  ChevronRight,
  Star,
  Home,
  Grid,
  User,
  LogOut,
  Settings,
  Send,
  Search,
  Droplet,
  ShoppingCart,
  Info,
  Sun,
  CloudSun,
  CloudRain,
  Lightbulb,
  Headphones,
  MessageSquare,
  CalendarDays,
  ShieldCheck,
} from 'lucide-react';
import api, { errMsg } from './api';
import { greetName } from './voice';
import DiseaseDiagnosis from './DiseaseDiagnosis';
import IrrigationDashboard from './IrrigationDashboard';

const SERVICES = [
  {
    code: 'market',
    title: 'السوق الزراعي',
    desc: 'بيع وشراء المنتجات الزراعية بأسعار مناسبة.',
    cta: 'ادخل إلى السوق',
    img: '/img/market.png',
    Icon: ShoppingCart,
  },
  {
    code: 'disease',
    title: 'أمراض النباتات',
    desc: 'كشف الأمراض ومعرفة العلاج المناسب.',
    cta: 'ابدأ الكشف',
    img: '/img/disease.png',
    Icon: Search,
  },
  {
    code: 'irrigation',
    title: 'الري الذكي',
    desc: 'إدارة الري وجدولة المواعيد.',
    cta: 'ابدأ الآن',
    img: '/img/irrigation.png',
    Icon: Droplet,
  },
];

const AGRISMART_BASE_URL = import.meta.env.VITE_AGRISMART_URL || 'http://127.0.0.1:5174';

const ROLES = [
  ['farmer', 'فلاح'],
  ['engineer', 'مهندس زراعي'],
  ['researcher', 'باحث زراعي'],
  ['customer', 'عميل'],
  ['driver', 'سائق'],
  ['trader', 'تاجر'],
  ['other', 'أخرى'],
];

const GOVS = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'دمياط',
  'الدقهلية',
  'الشرقية',
  'الغربية',
  'المنوفية',
  'القليوبية',
  'كفر الشيخ',
  'البحيرة',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'الإسماعيلية',
  'بورسعيد',
  'السويس',
  'الوادي الجديد',
  'مطروح',
  'شمال سيناء',
  'جنوب سيناء',
  'البحر الأحمر',
];

const GOVERNORATE_WEATHER_COORDS = {
  القاهرة: [30.0444, 31.2357], الجيزة: [30.0131, 31.2089], الإسكندرية: [31.2001, 29.9187],
  دمياط: [31.4175, 31.8144], الدقهلية: [31.0409, 31.3785], الشرقية: [30.5877, 31.502],
  الغربية: [30.7865, 31.0004], المنوفية: [30.5526, 31.0104], القليوبية: [30.466, 31.184],
  'كفر الشيخ': [31.1107, 30.9388], البحيرة: [31.0341, 30.4682], الفيوم: [29.3084, 30.8428],
  'بني سويف': [29.0661, 31.0994], المنيا: [28.1099, 30.7503], أسيوط: [27.1809, 31.1837],
  سوهاج: [26.5569, 31.6948], قنا: [26.1551, 32.716], الأقصر: [25.6872, 32.6396],
  أسوان: [24.0889, 32.8998], الإسماعيلية: [30.6043, 32.2723], بورسعيد: [31.2653, 32.3019],
  السويس: [29.9668, 32.5498], 'الوادي الجديد': [25.45, 30.55], مطروح: [31.3525, 27.2453],
  'شمال سيناء': [31.131, 33.7984], 'جنوب سيناء': [27.9158, 34.3299], 'البحر الأحمر': [27.2579, 33.8116],
};

async function fetchCurrentWeatherFallback(latitude, longitude) {
  const query = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m',
    timezone: 'Africa/Cairo', temperature_unit: 'celsius', wind_speed_unit: 'kmh',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, {
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error('خدمة الطقس غير متاحة الآن');
  const current = (await response.json()).current;
  if (!current || !Number.isFinite(Number(current.temperature_2m))) throw new Error('قراءة الطقس غير متاحة');
  const code = Number(current.weather_code);
  const descriptions = { 0: 'سماء صافية', 1: 'غالبًا صافٍ', 2: 'غائم جزئيًا', 3: 'غائم', 45: 'شبورة أو ضباب', 48: 'شبورة أو ضباب' };
  return {
    temperature_c: Number(current.temperature_2m), apparent_temperature_c: current.apparent_temperature,
    humidity_pct: current.relative_humidity_2m, wind_kmh: current.wind_speed_10m,
    weather_code: code, weather_ar: descriptions[code] || (code >= 51 && code <= 67 || code >= 80 && code <= 82 ? 'أمطار' : 'الحالة غير محددة'),
    is_day: Boolean(current.is_day), observed_at: current.time, source: 'Open-Meteo · اتصال مباشر احتياطي', cache_stale: false,
  };
}

const Logo = ({ onClick }) => (
  <button type="button" className="logo" onClick={onClick} aria-label="AgriSmart">
    <img src="/img/agrismart-logo.png" alt="" aria-hidden="true" />
    <span className="brand-wordmark"><span>Agri</span>Smart</span>
  </button>
);

const TopHeader = ({ onHome, onAbout, onPolicy, onLogin, showAbout = true, showPolicy = true }) => (
  <header className="hdr">
    <Logo onClick={onHome} />
    <div className="hdr-right">
      {showAbout && (
        <button type="button" className="hdr-link" onClick={onAbout || onHome}>
          <Info size={16} /> عن المنصة
        </button>
      )}
      {showPolicy && onPolicy && (
        <button type="button" className="hdr-link" onClick={onPolicy}>
          سياسة الاشتراك
        </button>
      )}
      {onLogin && (
        <button type="button" className="btn sm" onClick={onLogin}>
          تسجيل الدخول
        </button>
      )}
    </div>
  </header>
);

export default function App() {
  const [page, setPage] = useState('welcome');
  const [selected, setSelected] = useState([]);
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(!!localStorage.getItem('token'));
  const [policyFrom, setPolicyFrom] = useState('welcome');
  const [planNotice, setPlanNotice] = useState('');
  const adminRoute = new URLSearchParams(window.location.search).get('admin') === 'subscriptions';
  const adminSupportRoute = new URLSearchParams(window.location.search).get('admin') === 'support';
  const openPolicy = (from) => { setPolicyFrom(from); setPage('subscription-policy'); };

  useEffect(() => {
    const expiresAt = user?.subscription?.expires_at;
    if (!expiresAt) return undefined;
    const timer = window.setInterval(() => {
      if (Date.now() >= new Date(expiresAt).getTime()) {
        setUser((current) => current?.subscription?.status === 'expired' ? current : {
          ...current,
          subscription: { ...current.subscription, status: 'expired' },
        });
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [user?.subscription?.expires_at]);

  useEffect(() => {
    if (!booting) return;
    api
      .get('/api/me')
      .then((r) => {
        setUser(r.data);
        setPage('dashboard');
      })
      .catch(() => localStorage.removeItem('token'))
      .finally(() => setBooting(false));
  }, []);

  if (adminRoute) return <AdminSubscriptionRequests />;
  if (adminSupportRoute) return <AdminSupportMessages />;

  const logout = () => {
    localStorage.removeItem('token');
    setUser(null);
    setPage('welcome');
  };

  if (booting) {
    return (
      <div className="wrap" style={{ textAlign: 'center', paddingTop: 80 }}>
        جاري التحميل...
      </div>
    );
  }

  if (page === 'welcome') {
    return (
      <WelcomeScreen
        selected={selected}
        setSelected={setSelected}
        onLogin={() => setPage('login')}
        onRegister={(requestedServices) => {
          const chosen = requestedServices?.length ? requestedServices : selected;
          setSelected(chosen);
          if (chosen.length === 1 && chosen[0] === 'market') {
            const registrationUrl = new URL(AGRISMART_BASE_URL);
            registrationUrl.searchParams.set('start', 'register');
            window.location.assign(registrationUrl.href);
            return;
          }
          setPage('register');
        }}
        onAbout={() => setPage('about')}
        onPolicy={() => openPolicy('welcome')}
      />
    );
  }

  if (page === 'about') {
    return <AboutPage onHome={() => setPage('welcome')} onTeam={() => setPage('team')} onLogin={() => setPage('login')} onPolicy={() => openPolicy('about')} />;
  }

  if (page === 'team') {
    return <TeamPage onHome={() => setPage('welcome')} onAbout={() => setPage('about')} onLogin={() => setPage('login')} onPolicy={() => openPolicy('team')} />;
  }

  if (page === 'subscription-policy') {
    return <SubscriptionPolicyPage
      onHome={() => setPage(policyFrom)}
      onLogin={user ? null : () => setPage('login')}
      onStartTrial={() => user ? setPage('dashboard') : setPage('register')}
      onRegister={() => setPage('register')}
      onSupport={() => user ? setPage('support') : setPage('login')}
      user={user}
      notice={planNotice}
      setNotice={setPlanNotice}
    />;
  }

  if (page === 'support' && user) {
    return <SupportPage user={user} onBack={() => setPage(user.subscription?.status === 'expired' ? 'subscription-policy' : 'dashboard')} />;
  }

  const trialExpired = user?.subscription?.status === 'expired'
    || (user?.subscription?.expires_at && Date.now() >= new Date(user.subscription.expires_at).getTime());
  if (user && trialExpired && page !== 'subscription-policy') {
    return <SubscriptionPolicyPage
      onHome={() => setPage('subscription-policy')}
      onRegister={() => setPage('register')}
      onSupport={() => setPage('support')}
      user={user}
      notice="انتهت فترة التجربة المجانية. اختاري اشتراكًا مدفوعًا لمتابعة استخدام خدمات المنصة."
      setNotice={setPlanNotice}
    />;
  }

  if (page === 'login') {
    return (
      <Login
        onHome={() => setPage('welcome')}
        onPolicy={() => openPolicy('login')}
        onDone={(u) => {
          setUser(u);
          setPage('dashboard');
        }}
      />
    );
  }

  if (page === 'register') {
    return (
      <Register
        selected={selected}
        onHome={() => setPage('welcome')}
        back={() => setPage('welcome')}
        onPolicy={() => openPolicy('register')}
        onDone={(u, marketplaceAccount) => {
          setUser(u);
          setPlanNotice(marketplaceAccount?.status === 'created'
            ? 'تم إنشاء حسابك في السوق الزراعي تلقائيًا. استخدمي نفس البريد وكلمة المرور عند فتح السوق.'
            : marketplaceAccount?.status === 'exists'
            ? 'حسابك موجود بالفعل في السوق الزراعي؛ سجّلي الدخول إليه ببيانات السوق الحالية.'
            : marketplaceAccount?.status
            ? 'تم تسجيل حساب المنصة، لكن تعذر ربط حساب السوق حاليًا. سجّلي الخروج ثم الدخول مرة أخرى لإعادة المحاولة.'
            : '');
          setPolicyFrom('dashboard');
          setPage('subscription-policy');
        }}
      />
    );
  }

  return <Dashboard user={user} setUser={setUser} logout={logout} onPolicy={() => openPolicy('dashboard')} />;
}

function WelcomeScreen({ selected, setSelected, onLogin, onRegister, onAbout, onPolicy }) {
  const [msg, setMsg] = useState(
    'أهلاً وسهلاً بيك في زراعتك أذكى! تحب تشترك في كل خدمات المنصة ولا تختار خدمة معينة؟'
  );

  const toggle = (code) => {
    setSelected((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
  };

  const wantAllServices = () => {
    const allServices = SERVICES.map((s) => s.code);
    setSelected(allServices);
    onRegister(allServices);
  };

  const chooseOtherServices = () => {
    if (!selected.length) {
      setMsg('اختار خدمة واحدة على الأقل أو اضغط "أريد كل الخدمات" للمتابعة.');
      return;
    }
    onRegister(selected);
  };

  return (
    <>
      <TopHeader onHome={() => setSelected([])} onAbout={onAbout} onPolicy={onPolicy} onLogin={onLogin} />
      <div className="wrap welcome-wrap">
        <div className="landing-card">
          <div className="landing-banner">
            <img src="/img/farmer.png" alt="مزارع في الحقل" />
          </div>

          <div className="welcome-bubble-wrap">
            <div className="welcome-bubble">
              <div className="welcome-bubble-text">{msg}</div>
            </div>
          </div>

          <div className="landing-body">
            <div className="cards-3">
              {SERVICES.map((s) => {
                const isSel = selected.includes(s.code);
                return (
                  <div
                    key={s.code}
                    className={'svc-card' + (isSel ? ' sel' : '')}
                    onClick={() => toggle(s.code)}
                  >
                    {isSel && (
                      <div className="tick">
                        <Check size={15} />
                      </div>
                    )}
                    <img src={s.img} alt={s.title} />
                    <div className="svc-card-body">
                      <h3>{s.title}</h3>
                      <p>{s.desc}</p>
                      <button
                        type="button"
                        className="pick-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(s.code);
                        }}
                      >
                        <Check size={13} />
                        {isSel ? 'تم الاختيار' : 'اختيار الخدمة'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="landing-actions">
              <button type="button" className="btn lg" onClick={wantAllServices}>
                <Star size={17} /> أريد كل الخدمات
              </button>
              <button type="button" className="btn out lg" onClick={chooseOtherServices}>
                {selected.length === 1 && selected[0] === 'market' ? 'التسجيل في السوق الزراعي' : 'متابعة التسجيل'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function Register({ selected, back, onHome, onDone, onPolicy }) {
  const [f, setF] = useState({
    full_name: '',
    phone: '',
    email: '',
    governorate: 'دمياط',
    role: 'engineer',
    password: '',
  });
  const [errs, setErrs] = useState({});
  const [loading, setLoading] = useState(false);
  const [srv, setSrv] = useState('');

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const v = {};
    if (f.full_name.trim().length < 3) v.full_name = 'اكتب الاسم بالكامل';
    if (!/^01[0125]\d{8}$/.test(f.phone)) {
      v.phone = 'رقم الموبايل لازم يكون ١١ رقم ويبدأ بـ 01';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) v.email = 'اكتبي بريدًا إلكترونيًا صحيحًا';
    if (!f.governorate) v.governorate = 'اختر المحافظة';
    if (!f.role) v.role = 'اختر المسمى الوظيفي';
    if (f.password.length < 8) v.password = 'كلمة المرور لازم تكون ٨ حروف على الأقل';

    setErrs(v);
    setSrv('');
    if (Object.keys(v).length) return;

    const servicesToSend = selected.length ? selected : SERVICES.map((s) => s.code);
    setLoading(true);
    try {
      const { data } = await api.post('/api/auth/register', {
        ...f,
        services: servicesToSend,
      });
      localStorage.setItem('token', data.token);
      onDone(data.user, data.marketplace_account);
    } catch (x) {
      setSrv(errMsg(x));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <TopHeader onHome={onHome} onPolicy={onPolicy} onLogin={null} />
      <div className="wrap">
        <form className="reg-box" onSubmit={submit} noValidate>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 10,
            }}
          >
            <button type="button" className="btn sm out" onClick={back}>
              <ChevronRight size={15} /> رجوع
            </button>
            <div className="summary">
              الخدمات:{' '}
              {SERVICES.filter((s) =>
                (selected.length ? selected : SERVICES.map((x) => x.code)).includes(s.code)
              )
                .map((s) => s.title)
                .join(' • ')}
            </div>
          </div>

          <div className="reg-title">
            <h2>بيانات التسجيل</h2>
            <p>من فضلك أكمل بياناتك للبدء في استخدام المنصة</p>
          </div>

          <div className="reg-cols">
            <div className="reg-form-fields">
              <div className="field-line">
                <label htmlFor="full_name">الاسم بالكامل</label>
                <div>
                  <input
                    id="full_name"
                    placeholder="محمد علي أحمد"
                    value={f.full_name}
                    onChange={set('full_name')}
                  />
                  {errs.full_name && <div className="err">{errs.full_name}</div>}
                </div>
              </div>

              <div className="field-line">
                <label htmlFor="phone">رقم الهاتف</label>
                <div>
                  <input
                    id="phone"
                    placeholder="01012345678"
                    inputMode="numeric"
                    value={f.phone}
                    onChange={set('phone')}
                  />
                  {errs.phone && <div className="err">{errs.phone}</div>}
                </div>
              </div>

              <div className="field-line">
                <label htmlFor="email">البريد الإلكتروني</label>
                <div>
                  <input id="email" type="email" autoComplete="email" placeholder="name@example.com" value={f.email} onChange={set('email')} />
                  {errs.email && <div className="err">{errs.email}</div>}
                </div>
              </div>

              <div className="field-line">
                <label htmlFor="governorate">المحافظة</label>
                <div>
                  <select id="governorate" value={f.governorate} onChange={set('governorate')}>
                    <option value="">اختر</option>
                    {GOVS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  {errs.governorate && <div className="err">{errs.governorate}</div>}
                </div>
              </div>

              <div className="field-line">
                <label htmlFor="role">المسمى الوظيفي</label>
                <div>
                  <select id="role" value={f.role} onChange={set('role')}>
                    <option value="">اختر</option>
                    {ROLES.map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {errs.role && <div className="err">{errs.role}</div>}
                </div>
              </div>

              <div className="field-line">
                <label htmlFor="password">كلمة المرور</label>
                <div>
                  <input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={f.password}
                    onChange={set('password')}
                  />
                  {errs.password && <div className="err">{errs.password}</div>}
                </div>
              </div>
            </div>
          </div>

          {srv && (
            <div className="err" style={{ textAlign: 'center', marginTop: 12 }}>
              {srv}
            </div>
          )}

          <div className="row" style={{ marginTop: 20 }}>
            <button type="submit" className="btn lg" disabled={loading}>
              {loading ? (
                'جاري الإنشاء...'
              ) : (
                <>
                  <Check size={18} /> إنشاء الحساب
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

function Login({ onDone, onHome, onPolicy }) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const go = async (e) => {
    e.preventDefault();
    setErr('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/auth/login', { phone, password });
      localStorage.setItem('token', data.token);
      onDone(data.user);
    } catch (x) {
      setErr(errMsg(x));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <TopHeader onHome={onHome} onPolicy={onPolicy} onLogin={null} />
      <div className="wrap">
        <form className="panel" onSubmit={go}>
          <h2>تسجيل الدخول</h2>
          <p className="sub">أدخل رقم الهاتف وكلمة المرور للدخول إلى حسابك</p>
          <label className="f">
            رقم الهاتف
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01012345678"
              inputMode="numeric"
            />
          </label>
          <label className="f">
            كلمة المرور
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </label>
          {err && <div className="err">{err}</div>}
          <div className="row">
            <button type="submit" className="btn lg" disabled={loading}>
              {loading ? 'جاري الدخول...' : 'دخول'}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

function TrialCountdown({ expiresAt }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, new Date(expiresAt).getTime() - Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setRemaining(Math.max(0, new Date(expiresAt).getTime() - Date.now())), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  const seconds = Math.floor(remaining / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return <div className="trial-countdown-bar" role="status" aria-live="off">
    <span>الوقت المتبقي في تجربتك المجانية</span>
    <strong dir="ltr">{days} : {String(hours).padStart(2, '0')} : {String(minutes).padStart(2, '0')} : {String(secs).padStart(2, '0')}</strong>
    <small>يوم : ساعة : دقيقة : ثانية</small>
  </div>;
}

function SupportConversation({ user }) {
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api.get('/api/support/messages')
      .then(({ data }) => { if (active) setMessages(data); })
      .catch((error) => { if (active) setNotice(errMsg(error)); });
    load();
    const timer = window.setInterval(load, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const submit = async (event) => {
    event.preventDefault();
    if (message.trim().length < 5 || busy) return;
    setBusy(true); setNotice('');
    try {
      const { data } = await api.post('/api/support/messages', { message: message.trim() });
      setMessages((current) => [...current, { ...data, from_support: false }]);
      setMessage('');
      setNotice(data.email_sent ? 'وصلت رسالتك للدعم. هتلاقي ردنا هنا وعلى بريدك الإلكتروني.' : 'تم حفظ رسالتك للدعم. إشعار البريد غير متاح حاليًا.');
    } catch (error) { setNotice(errMsg(error)); }
    finally { setBusy(false); }
  };
  return <section className="panel support-chat" dir="rtl">
    <div className="support-chat-heading"><Headphones size={25} /><div><h2>تواصل مع الدعم</h2><p>اكتبي سؤالك هنا، وهتوصلك رسالتنا في المحادثة وعلى بريدك الإلكتروني.</p></div></div>
    <div className="support-chat-history" aria-live="polite">
      {messages.length ? messages.map((item) => <article className={'support-message' + (item.from_support ? ' from-support' : '')} key={item.id}>
        {item.from_support && <strong>فريق الدعم</strong>}<p>{item.message}</p><time>{new Date(item.created_at).toLocaleString('ar-EG')}</time>
      </article>) : <p className="support-empty">أهلًا {greetName(user)}، اكتبي رسالتك لفريق الدعم وسنساعدك.</p>}
    </div>
    <form className="support-chat-form" onSubmit={submit}>
      <label htmlFor="support-message">رسالتك</label>
      <textarea id="support-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={3000} minLength={5} required placeholder="اكتبي تفاصيل المشكلة أو استفسارك..." />
      <div><small>سيظهر اسمك ورقم هاتفك وبريدك مع الرسالة لفريق الدعم.</small><button type="submit" className="btn" disabled={busy || message.trim().length < 5}>{busy ? 'جارٍ الإرسال…' : 'إرسال للدعم'} <Send size={15} /></button></div>
    </form>
    {notice && <p className="support-chat-notice" role="status">{notice}</p>}
  </section>;
}

function SupportPage({ user, onBack }) {
  return <div className="support-page" dir="rtl">
    <TopHeader onHome={onBack} onLogin={null} showAbout={false} showPolicy={false} />
    <main className="wrap support-page-content"><button className="btn out sm" onClick={onBack}><ChevronRight size={15} /> رجوع</button><SupportConversation user={user} /></main>
  </div>;
}

function AdminSubscriptionRequests() {
  const [key, setKey] = useState('');
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const headers = () => ({ headers: { 'X-Admin-Key': key } });
  const loadRequests = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.get('/api/admin/subscription/requests', headers());
      setRequests(data);
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };
  const activate = async (requestId) => {
    setBusy(true); setError('');
    try {
      await api.post(`/api/admin/subscription/requests/${requestId}/activate`, {}, headers());
      await loadRequests();
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  return <main className="wrap admin-subscription-page" dir="rtl">
    <section className="panel">
      <h1>طلبات الاشتراك — لوحة الأدمن</h1>
      <p>أدخلي مفتاح الأدمن الموجود في إعدادات السيرفر، ثم راجعي الطلب وفعّليه يدويًا.</p>
      <form className="admin-key-form" onSubmit={(event) => { event.preventDefault(); loadRequests(); }}>
        <input type="password" autoComplete="current-password" aria-label="مفتاح الأدمن" placeholder="مفتاح الأدمن" value={key} onChange={(event) => setKey(event.target.value)} required />
        <button className="btn" disabled={busy}>{busy ? 'جاري التحميل…' : 'عرض الطلبات'}</button>
      </form>
      {error && <p className="checkout-error" role="alert">{error}</p>}
      {!!requests.length && <div className="admin-request-list">{requests.map((request) => <article key={request.id} className="admin-request-card">
        <div><strong>{request.full_name}</strong><span>{request.phone} · {request.email}</span><small>{request.plan === 'monthly' ? 'اشتراك شهري · ١٠٠ ج.م' : 'اشتراك سنوي · ٩٦٠ ج.م'} · {new Date(request.created_at).toLocaleString('ar-EG')}</small></div>
        {request.status === 'approved' ? <b className="admin-approved">تم التفعيل</b> : <button className="btn sm" disabled={busy} onClick={() => activate(request.id)}>تفعيل الاشتراك</button>}
      </article>)}</div>}
      {!busy && key && !error && !requests.length && <p className="sub">لا توجد طلبات اشتراك حتى الآن.</p>}
    </section>
  </main>;
}

function AdminSupportMessages() {
  const [key, setKey] = useState('');
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [notice, setNotice] = useState('');
  const loadMessages = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.get('/api/admin/support/messages', { headers: { 'X-Admin-Key': key } });
      setMessages(data);
    } catch (failure) { setError(errMsg(failure)); }
    finally { setBusy(false); }
  };
  const sendReply = async (event, messageId) => {
    event.preventDefault();
    const message = (drafts[messageId] || '').trim();
    if (!message) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.post(`/api/admin/support/messages/${messageId}/reply`, { message }, { headers: { 'X-Admin-Key': key } });
      setNotice(data.email_sent ? 'تم إرسال الرد وحُفظ في المحادثة.' : 'حُفظ الرد، لكن تعذر إرساله بالبريد لأن إعدادات البريد غير متاحة.');
      setDrafts((current) => ({ ...current, [messageId]: '' }));
      await loadMessages();
    } catch (failure) { setError(errMsg(failure)); setBusy(false); }
  };
  return <main className="wrap admin-subscription-page" dir="rtl"><section className="panel">
    <h1>رسائل الدعم</h1>
    <p>أدخلي مفتاح الأدمن لمراجعة رسائل المستخدمين، وافتحي البريد للرد عليهم مباشرة.</p>
    <form className="admin-key-form" onSubmit={(event) => { event.preventDefault(); loadMessages(); }}>
      <input type="password" autoComplete="current-password" aria-label="مفتاح الأدمن" placeholder="مفتاح الأدمن" value={key} onChange={(event) => setKey(event.target.value)} required />
      <button className="btn" disabled={busy}>{busy ? 'جاري التحميل…' : 'عرض الرسائل'}</button>
    </form>
    {error && <p className="checkout-error" role="alert">{error}</p>}
    {notice && <p className="support-chat-notice" role="status">{notice}</p>}
    {messages.map((item) => <article className="support-admin-message" key={item.id}>
      <div><strong>{item.full_name}</strong><span>{item.phone} · {item.email}</span><time>{new Date(item.created_at).toLocaleString('ar-EG')}</time></div>
      <p>{item.message}</p>
      {item.admin_reply && <div className="support-saved-reply"><strong>آخر رد:</strong><p>{item.admin_reply}</p></div>}
      <form className="support-admin-reply" onSubmit={(event) => sendReply(event, item.id)}>
        <textarea aria-label="اكتبي رد الدعم" value={drafts[item.id] || ''} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} maxLength={3000} placeholder="اكتبي ردًا يظهر في صفحة المستخدم ويُرسل لبريده..." />
        <button className="btn sm" disabled={busy || !(drafts[item.id] || '').trim()}>{busy ? 'جارٍ الإرسال…' : 'إرسال الرد'}</button>
      </form>
    </article>)}
    {!busy && key && !error && !messages.length && <p className="sub">لا توجد رسائل دعم حتى الآن.</p>}
  </section></main>;
}

function Dashboard({ user, setUser, logout, onPolicy }) {
  const [tab, setTab] = useState('home');
  const [open, setOpen] = useState(null);
  const [currentWeather, setCurrentWeather] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherReload, setWeatherReload] = useState(0);
  useEffect(() => {
    const refreshSubscription = () => api.get('/api/me').then((response) => setUser(response.data)).catch(() => {});
    const timer = window.setInterval(refreshSubscription, 30000);
    return () => window.clearInterval(timer);
  }, [setUser]);
  const [weatherError, setWeatherError] = useState('');
  const [weatherLatitude, weatherLongitude] = GOVERNORATE_WEATHER_COORDS[user.governorate] || GOVERNORATE_WEATHER_COORDS['دمياط'];

  useEffect(() => {
    let active = true;
    const loadWeather = () => {
      setWeatherLoading(true);
      setWeatherError('');
      api.get('/api/irrigation/current-weather', { params: { latitude: weatherLatitude, longitude: weatherLongitude } })
        .then(({ data }) => { if (active) setCurrentWeather(data); })
        .catch(async (error) => {
          try {
            const fallback = await fetchCurrentWeatherFallback(weatherLatitude, weatherLongitude);
            if (active) setCurrentWeather(fallback);
          } catch {
            if (active) { setCurrentWeather(null); setWeatherError(errMsg(error)); }
          }
        })
        .finally(() => { if (active) setWeatherLoading(false); });
    };
    loadWeather();
    const timer = window.setInterval(loadWeather, 30 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [weatherLatitude, weatherLongitude, weatherReload]);

  const mine = SERVICES.filter((s) => user.services.includes(s.code));

  const toggleSub = async (code) => {
    try {
      const { data } = user.services.includes(code)
        ? await api.delete(`/api/me/services/${code}`)
        : await api.post('/api/me/services', { services: [code] });
      setUser(data);
    } catch (x) {
      alert(errMsg(x));
    }
  };

  return (
    <div className={open === 'market' ? 'market-dashboard-wrap' : 'wrap'}>
      {user.subscription?.status === 'trialing' && <TrialCountdown expiresAt={user.subscription.expires_at} />}
      <div className="dash-bar">
        <div className="dash-tabs">
          <button
            type="button"
            className={'dash-tab' + (tab === 'home' && !open ? ' on' : '')}
            onClick={() => {
              setTab('home');
              setOpen(null);
            }}
          >
            <Home size={16} /> الرئيسية
          </button>
          <button
            type="button"
            className={'dash-tab' + (tab === 'svc' ? ' on' : '')}
            onClick={() => {
              setTab('svc');
              setOpen(null);
            }}
          >
            <Grid size={16} /> خدماتي
          </button>
          <button
            type="button"
            className={'dash-tab' + (tab === 'support' ? ' on' : '')}
            onClick={() => {
              setTab('support');
              setOpen(null);
            }}
          >
            <Headphones size={16} /> الدعم
          </button>
          <button type="button" className="dash-tab" onClick={onPolicy}>
            <Info size={16} /> سياسة الاشتراك
          </button>
          <button
            type="button"
            className={'dash-tab' + (tab === 'me' ? ' on' : '')}
            onClick={() => {
              setTab('me');
              setOpen(null);
            }}
          >
            <User size={16} /> حسابي
          </button>
        </div>

        <Logo
          onClick={() => {
            setTab('home');
            setOpen(null);
          }}
        />
      </div>

      <div className="dash-strip">
        <div className="user-info">
          <div className="user-circle">{user.voice === 'female' ? '👩‍🌾' : '👨‍🌾'}</div>
          <div>
            <div style={{ fontWeight: 900, fontSize: 14.5, color: 'var(--g)' }}>
              أهلاً {greetName(user)} ✓
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 700 }}>
              {user.role_ar} • {user.governorate}
            </div>
          </div>
        </div>

        <button type="button" className="btn sm out" onClick={logout}>
          <LogOut size={14} /> خروج
        </button>
      </div>

      {tab === 'me' ? (
        <div className="panel">
          <h2>حسابي</h2>
          <p><strong>الاسم:</strong> {user.full_name}</p>
          <p><strong>الهاتف:</strong> {user.phone}</p>
          <p><strong>البريد الإلكتروني:</strong> {user.email || 'غير مسجل'}</p>
          <p><strong>المحافظة:</strong> {user.governorate}</p>
          <p><strong>المسمى الوظيفي:</strong> {user.role_ar}</p>
        </div>
      ) : tab === 'svc' ? (
        <div className="panel">
          <h2>إدارة الخدمات</h2>
          {SERVICES.map((s) => {
            const subbed = user.services.includes(s.code);
            return (
              <div
                key={s.code}
                className="row"
                style={{ justifyContent: 'space-between', alignItems: 'center', margin: '12px 0' }}
              >
                <div>
                  <strong>{s.title}</strong>
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>{s.desc}</div>
                </div>
                <button
                  type="button"
                  className={'btn sm' + (subbed ? ' out' : '')}
                  onClick={() => toggleSub(s.code)}
                >
                  {subbed ? 'إلغاء الاشتراك' : 'اشترك'}
                </button>
              </div>
            );
          })}
        </div>
      ) : tab === 'support' ? (
        <SupportConversation user={user} />
      ) : open ? (
        <ServicePage s={SERVICES.find((x) => x.code === open)} user={user} back={() => setOpen(null)} />
      ) : (
        <div className="dash-grid">
          <div className="col-stack">
            <div className="card-box">
              <h3>خدماتك المشترك فيها</h3>
              <ul>
                {mine.map((s) => (
                  <li key={s.code}>
                    <Check size={15} color="#159447" />
                    {s.title}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn sm out"
                style={{ width: '100%' }}
                onClick={() => setTab('svc')}
              >
                <Settings size={14} /> إدارة الخدمات
              </button>
            </div>

            <div className="card-box" style={{ textAlign: 'center' }}>
              <Headphones size={24} color="#087a3d" />
              <h3 style={{ justifyContent: 'center', marginTop: 6, marginBottom: 4 }}>
                تحتاج إلى مساعدة؟
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--muted)' }}>
                تواصل مع فريق الدعم
              </p>
              <button
                type="button"
                className="btn sm"
                style={{ width: '100%' }}
                onClick={() => { setTab('support'); setOpen(null); }}
              >
                <MessageSquare size={14} /> افتح صفحة الدعم
              </button>
            </div>
          </div>

          <div className="center-panel">
            <h2>خدماتك الزراعية</h2>
            <p className="sub-p">اختاري الخدمة التي تريدين استخدامها</p>

            <div className="mini-cards">
              {mine.map((s) => (
                <div key={s.code} className="mini-card">
                  <img src={s.img} alt={s.title} />
                  <div className="mini-card-body">
                    <h4>{s.title}</h4>
                    <p>{s.desc}</p>
                    <button
                      type="button"
                      className="btn sm soft"
                      onClick={() => setOpen(s.code)}
                    >
                      <s.Icon size={14} /> {s.cta}
                    </button>
                  </div>
                </div>
              ))}
            </div>

          </div>

          <div className="col-stack">
            <div className="card-box">
              <h3>
                <Lightbulb size={17} color="#d4a017" /> نصائح زراعية لك اليوم
              </h3>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
                يُفضل ري المحاصيل في الصباح الباكر أو بعد الغروب.
              </p>
            </div>

            <div className="card-box weather-box">
              <h3 style={{ justifyContent: 'center', marginBottom: 4 }}>
                الطقس الآن في {user.governorate || 'دمياط'}
              </h3>
              {currentWeather?.weather_code >= 61 && currentWeather.weather_code < 90
                ? <CloudRain size={28} color="#5685a9" />
                : currentWeather?.weather_code > 0
                ? <CloudSun size={28} color="#d59d35" />
                : <Sun size={28} color="#f59e0b" />}
              <div className="weather-deg">{weatherLoading ? '...' : currentWeather ? `${Math.round(currentWeather.temperature_c)}°C` : '—'}</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--muted)' }}>{weatherLoading ? 'جاري تحديث القراءة' : currentWeather?.weather_ar || 'القراءة غير متاحة الآن'}</div>
              {currentWeather && <small className="weather-source">تقدير حالي لمركز المحافظة · {currentWeather.observed_at?.slice(11, 16) || ''}{currentWeather.cache_stale ? ' · آخر قراءة محفوظة' : ''}<br />المصدر: {currentWeather.source || 'Open-Meteo'} · تحديث تلقائي كل نصف ساعة</small>}
              {!currentWeather && !weatherLoading && <small className="weather-source">{weatherError || 'اتصلي بالإنترنت لتحديث الطقس'}</small>}
              <button type="button" className="btn sm out weather-refresh" disabled={weatherLoading} onClick={() => setWeatherReload((value) => value + 1)}>
                <CloudSun size={14} /> {weatherLoading ? 'جاري التحديث…' : 'تحديث الطقس'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="footer">معاً نحو زراعة أكثر إنتاجاً واستدامة</div>
    </div>
  );
}

function SubscriptionPolicyPage({ onHome, onLogin, onStartTrial, onRegister, onSupport, user, notice, setNotice }) {
  const [checkoutPlan, setCheckoutPlan] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [requestNotice, setRequestNotice] = useState('');
  const [requestEmail, setRequestEmail] = useState(user?.email || '');
  const trialExpired = user?.subscription?.status === 'expired'
    || (user?.subscription?.expires_at && Date.now() >= new Date(user.subscription.expires_at).getTime());

  const choosePaidPlan = (plan) => {
    if (!user) {
      setNotice('اعملي حساب أو سجلي الدخول أولًا، وبعدها اختاري الخطة المناسبة.');
      onRegister?.();
      return;
    }
    setNotice('');
    setCheckoutError('');
    setCheckoutPlan(plan);
  };

  const submitCheckout = async (event) => {
    event.preventDefault();
    setCheckoutBusy(true);
    setCheckoutError('');
    try {
      const { data } = await api.post('/api/subscription/requests', { plan: checkoutPlan, email: requestEmail });
      setRequestNotice(data.email_sent
        ? 'تم استلام طلبك بنجاح، وستتواصل معك الإدارة بعد مراجعته.'
        : 'تم استلام طلبك بنجاح، والإدارة ستراجعه وتتابع تفعيله.');
      setCheckoutPlan('');
    } catch (error) {
      setCheckoutError(errMsg(error));
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div className="subscription-page" dir="rtl">
      <TopHeader onHome={onHome} onLogin={onLogin} showAbout={false} showPolicy={false} />
      <main className="subscription-content">
        <header className="subscription-heading">
          <span className="about-leaf">🌱</span>
          <p className="about-kicker">زراعتك أذكى</p>
          <h1>الاشتراك في المنصة</h1>
          <p>احصل على تجربة كاملة من خدماتنا الذكية</p>
        </header>
        <section className="subscription-plans" aria-label="خطط الاشتراك">
          <article className="subscription-plan monthly-plan">
            <CalendarDays size={62} strokeWidth={2.2} />
            <h2>اشتراك شهري</h2>
            <strong className="plan-price"><b>100</b> ج.م</strong>
            <ul><li><Check /> جميع خدمات المنصة</li><li><Check /> دعم فني متميز</li><li><Check /> تحديثات مستمرة</li></ul>
            <button type="button" className="plan-button light" onClick={() => choosePaidPlan('monthly')}>اطلب التفعيل <ChevronRight size={20} /></button>
          </article>
          <article className="subscription-plan trial-plan featured-plan">
            <span className="plan-ribbon"><Star size={15} fill="currentColor" /> الأكثر اختياراً</span>
            <CalendarDays size={62} strokeWidth={2.2} />
            <h2>جرب مجانًا</h2>
            <strong className="plan-price"><b>7</b> أيام</strong>
            <p>اكتشف جميع مميزات المنصة بدون أي تكلفة</p>
            {user?.subscription?.status === 'trialing' && <small className="trial-end-date">تنتهي التجربة: {new Date(user.subscription.expires_at).toLocaleDateString('ar-EG')}</small>}
            <button type="button" className="plan-button light" disabled={trialExpired} onClick={onStartTrial}>{trialExpired ? 'انتهت التجربة' : 'ابدأ الآن'} <ChevronRight size={20} /></button>
          </article>
          <article className="subscription-plan annual-plan">
            <CalendarDays size={62} strokeWidth={2.2} />
            <h2>اشتراك سنوي</h2>
            <strong className="plan-price"><b>960</b> ج.م</strong>
            <ul><li><Check /> جميع خدمات المنصة</li><li><Check /> دعم فني متميز</li><li><Check /> توفير أكبر</li></ul>
            <button type="button" className="plan-button light" onClick={() => choosePaidPlan('annual')}>اطلب التفعيل <ChevronRight size={20} /></button>
          </article>
        </section>
        {requestNotice && <p className="plan-notice plan-success" role="status">{requestNotice}</p>}
        {trialExpired && user && <p className="plan-notice" role="status">
          {user.subscription?.plan === 'trial' ? 'انتهت فترة التجربة المجانية.' : 'انتهت مدة اشتراكك الحالية.'} اختاري خطة مدفوعة لمتابعة استخدام خدمات المنصة.
        </p>}
        {notice && <p className="plan-notice" role="status">{notice}</p>}
        <section className="cancellation-policy">
          <div className="cancellation-icon"><ShieldCheck size={64} /><span>×</span></div>
          <div>
            <h2>سياسة الإلغاء</h2>
            <p>يمكنك إلغاء استخدام الخدمة في أي وقت. لن يتم خصم أي مبلغ تلقائيًا؛ ويستمر الاشتراك المدفوع حتى نهاية المدة التي تم دفعها.</p>
            <hr />
            <p className="refund-note"><Info size={18} /> لن يتم استرداد المبالغ المدفوعة مسبقًا، ولكن ستستمر في الاستفادة من الخدمة حتى نهاية فترة الاشتراك الحالية.</p>
          </div>
        </section>
        <div className="subscription-support-link"><Headphones size={18} /><span>تحتاج لمساعدة؟</span><button type="button" onClick={onSupport}>تواصل مع الدعم</button></div>
        <p className="subscription-thanks">شكراً لاختيارك زراعتك أذكى <span>♥</span></p>
        <div className="about-actions"><button type="button" className="btn" onClick={onHome}>رجوع</button></div>
      </main>
      {checkoutPlan && <div className="checkout-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCheckoutPlan(''); }}>
        <form className="checkout-dialog" onSubmit={submitCheckout}>
          <button type="button" className="checkout-close" aria-label="إغلاق" onClick={() => setCheckoutPlan('')}>×</button>
          <h2>طلب تفعيل الاشتراك</h2>
          <p>الخطة {checkoutPlan === 'monthly' ? 'الشهرية · ١٠٠ ج.م' : 'السنوية · ٩٦٠ ج.م'}</p>
          <label>البريد الإلكتروني<input type="email" required autoComplete="email" value={requestEmail} onChange={(event) => setRequestEmail(event.target.value)} /></label>
          <p className="checkout-secure-note"><ShieldCheck size={18} /> هنبعت طلبك للإدارة للمراجعة والتفعيل اليدوي. مفيش أي سحب أو تجديد تلقائي.</p>
          {checkoutError && <p className="checkout-error" role="alert">{checkoutError}</p>}
          <button type="submit" className="btn lg" disabled={checkoutBusy}>{checkoutBusy ? 'جاري إرسال الطلب…' : 'إرسال طلب الاشتراك'}</button>
        </form>
      </div>}
    </div>
  );
}

function AboutPage({ onHome, onTeam, onLogin, onPolicy }) {
  return (
    <div className="about-page" dir="rtl">
      <TopHeader onHome={onHome} onLogin={onLogin} onPolicy={onPolicy} showAbout={false} />
      <main className="about-content">
        <header className="about-hero">
          <span className="about-leaf">🌱</span>
          <p className="about-kicker">نحو زراعة أكثر ذكاءً واستدامة</p>
          <h1>زراعتك أذكى <span>– Smart Agriculture</span></h1>
          <p>منصة زراعية ذكية تعتمد على تقنيات الذكاء الاصطناعي وتحليل البيانات لمساعدة المزارعين على اتخاذ قرارات زراعية أفضل، وزيادة الإنتاجية، وتقليل استهلاك المياه والموارد.</p>
          <p>نسعى إلى دمج التكنولوجيا الحديثة بالقطاع الزراعي من خلال تقديم حلول ذكية وسهلة الاستخدام، تساعد المزارع في متابعة المحاصيل، واكتشاف الأمراض، وتحسين عمليات الري، والوصول إلى الأسواق الزراعية.</p>
        </header>

        <section className="about-section">
          <h2>خدماتنا</h2>
          <div className="about-services">
            <article><span>🌿</span><div><h3>تشخيص أمراض النباتات</h3><p>استخدام الذكاء الاصطناعي لتحليل صور النباتات واكتشاف الأمراض، مع تقديم إرشادات العلاج والوقاية باللغة العربية.</p></div></article>
            <article><span>💧</span><div><h3>الري الذكي</h3><p>تقديم توصيات تساعد المزارعين على تحديد احتياجات المحاصيل من المياه وتحسين كفاءة استخدام الموارد المائية.</p></div></article>
            <article><span>🧑‍🌾</span><div><h3>الإرشاد الزراعي الذكي</h3><p>توفير معلومات وتوصيات تساعد المزارع خلال مراحل زراعة المحصول المختلفة.</p></div></article>
            <article><span>🛒</span><div><h3>السوق الزراعي</h3><p>ربط المزارعين بالعملاء لتسهيل بيع وشراء المنتجات الزراعية، مع توفير خدمة التوصيل.</p></div></article>
          </div>
        </section>

        <div className="about-pillars">
          <section className="about-section"><h2>رؤيتنا</h2><p>بناء مستقبل زراعي أكثر ذكاءً واستدامة، من خلال توظيف الذكاء الاصطناعي لخدمة المزارعين وتطوير القطاع الزراعي.</p></section>
          <section className="about-section"><h2>رسالتنا</h2><p>تحويل البيانات والتكنولوجيا إلى حلول عملية تساعد المزارعين على زيادة الإنتاج، وتقليل الهدر، وتحقيق أفضل استفادة من الموارد الطبيعية.</p></section>
        </div>

        <div className="about-actions">
          <button type="button" className="btn" onClick={onTeam}>صُنّاع المنصة | Meet Our Team</button>
          <button type="button" className="btn out" onClick={onHome}>العودة للرئيسية</button>
        </div>
      </main>
    </div>
  );
}

function TeamPage({ onHome, onAbout, onLogin, onPolicy }) {
  const team = [
    { slug: 'sandy', name: 'Sandy Reda', image: '/img/team/sandy-reda.jpg', linkedin: 'https://www.linkedin.com/in/sandy-reda8' },
    { slug: 'sagda', name: 'Sagda Samy', image: '/img/team/sagda-samy.png', linkedin: 'https://www.linkedin.com/in/sagda-samy' },
    { slug: 'rana', name: 'Rana Ahmed', image: '/img/team/rana-abdalla.jpg', linkedin: 'https://www.linkedin.com/in/rana-abdalla' },
    { slug: 'menna', name: 'Menna Saad', image: '/img/team/menna-saad.jpg', linkedin: 'https://www.linkedin.com/in/menna-saad-920911298' },
    { slug: 'ahmed', name: 'Ahmed Hamada', image: '/img/team/ahmed-hamada.png', linkedin: 'https://www.linkedin.com/in/ahmed-hamada9' },
  ];
  return (
    <div className="team-page" dir="rtl">
      <TopHeader onHome={onHome} onAbout={onAbout} onLogin={onLogin} onPolicy={onPolicy} />
      <main className="team-content">
        <span className="about-kicker">🌱 زراعتك أذكى</span>
        <h1>صُنّاع المنصة <span>| Meet Our Team</span></h1>
        <p className="team-intro">«وراء كل فكرة مبتكرة فريق يؤمن بقدرة التكنولوجيا على صناعة التغيير. تعرّفوا على الفريق الذي عمل على تطوير زراعتك أذكى.»</p>
        <div className="team-grid">
          {team.map((member) => (
            <article className={`team-card team-${member.slug}`} key={member.name}>
              <div className="team-avatar"><img src={member.image} alt={`صورة ${member.name}`} /></div>
              <h2>{member.name}</h2>
              <a href={member.linkedin} target="_blank" rel="noreferrer"><b className="team-linkedin-mark" aria-hidden="true">in</b> LinkedIn</a>
            </article>
          ))}
        </div>
        <button type="button" className="btn out" onClick={onAbout}>العودة إلى عن المنصة</button>
      </main>
    </div>
  );
}

const ServicePage = ({ s, user, back }) => s.code === 'disease' ? (
  <DiseaseDiagnosis back={back} />
) : s.code === 'irrigation' ? (
  <IrrigationDashboard user={user} back={back} />
) : s.code === 'market' ? (
  <div className="marketplace-embed">
    <div className="marketplace-embed-bar">
      <button type="button" className="btn out sm" onClick={back}><ChevronRight size={15} /> رجوع للمنصة</button>
      <strong><ShoppingCart size={16} /> السوق الزراعي · AgriSmart</strong>
    </div>
    <iframe title="السوق الزراعي AgriSmart" src={AGRISMART_BASE_URL} loading="lazy" />
  </div>
) : (
  <div className="panel">
    <h2>{s.title}</h2>
    <p className="sub">{s.desc}</p>
    <div className="row">
      <button type="button" className="btn out" onClick={back}>
        رجوع للرئيسية
      </button>
    </div>
  </div>
);
