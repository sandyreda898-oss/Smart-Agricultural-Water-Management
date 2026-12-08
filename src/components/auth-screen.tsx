import { useEffect, useState, type FormEvent } from "react";
import {
  authenticate,
  authenticateDemo,
  readAuthConfig,
  registerUser,
  type AppUser,
  type UserRole,
} from "../lib/auth";
import { localizedApiError } from "../lib/api";
import { applyLanguage, readLanguage, saveLanguage, type Language } from "../lib/language";
import { Icon, Mark } from "./field-ui";

type Mode = "login" | "register";
export function AuthScreen({
  mode: initialMode,
  onBack,
  onSuccess,
}: {
  mode: Mode;
  onBack: () => void;
  onSuccess: (user: AppUser) => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [language, setLanguage] = useState<Language>(() => readLanguage());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [role, setRole] = useState<Exclude<UserRole, "admin">>("customer");
  const t = (ar: string, en: string) => (language === "en" ? en : ar);

  useEffect(() => {
    let active = true;
    readAuthConfig()
      .then(({ demoEnabled: enabled }) => {
        if (active) setDemoEnabled(enabled);
      })
      .catch((reason) => {
        if (active) {
          setDemoEnabled(false);
          setError(localizedApiError(reason));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const switchLanguage = () => {
    const next = language === "ar" ? "en" : "ar";
    applyLanguage(next);
    saveLanguage(next);
    setLanguage(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      const user =
        mode === "login"
          ? await authenticate(
              String(data.get("email") || ""),
              String(data.get("password") || ""),
            )
          : await registerUser({
              name: String(data.get("name") || ""),
              email: String(data.get("email") || ""),
              password: String(data.get("password") || ""),
              phone: String(data.get("phone") || ""),
              role,
            });
      onSuccess(user);
    } catch (reason) {
      setError(localizedApiError(reason));
    } finally {
      setBusy(false);
    }
  };

  const signInAsDemo = async (demoRole: UserRole) => {
    setError("");
    setBusy(true);
    try {
      onSuccess(await authenticateDemo(demoRole));
    } catch (reason) {
      setError(localizedApiError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <button className="auth-back" onClick={onBack}>
        <Icon name="arrow" size={17} /> {t("رجوع للموقع", "Back to site")}
      </button>
      <section className="auth-brand-panel">
        <div className="auth-brand-static">
          <Mark />
        </div>
        <div className="auth-copy-block">
          <span className="auth-kicker">AgriSmart Platform</span>
          <h1>
            {mode === "login"
              ? t("مرحبًا بعودتك", "Welcome back")
              : t("ابدأ باستخدام AgriSmart", "Get started with AgriSmart")}
          </h1>
          <p>
            {t(
              "حساب واحد يفتح لك الأدوات المناسبة لدورك فقط، بينما تظل الطلبات والمخزون والتوصيل مترابطة في نفس المنظومة.",
              "One account gives you the tools for your role while orders, inventory, and delivery stay connected.",
            )}
          </p>
        </div>
        <div className="auth-role-preview">
          <div>
            <Icon name="sprout" />
            <span>
              <b>{t("المزارع", "Farmer")}</b>
              <small>{t("المنتجات، المخزون، الطلبات", "Products, inventory, and orders")}</small>
            </span>
          </div>
          <div>
            <Icon name="bag" />
            <span>
              <b>{t("العميل", "Customer")}</b>
              <small>{t("السوق، السلة، الطلبات، التتبع", "Marketplace, cart, orders, tracking")}</small>
            </span>
          </div>
          <div>
            <Icon name="truck" />
            <span>
              <b>{t("السائق", "Driver")}</b>
              <small>{t("طلبات التوصيل، الخريطة، المركبة", "Deliveries, map, vehicle")}</small>
            </span>
          </div>
        </div>
      </section>
      <section className="auth-form-panel">
        <div className="auth-card">
          <div className="auth-locale">
            <button type="button" className="language-toggle" onClick={switchLanguage}>
              {language === "ar" ? "English" : "العربية"}
            </button>
          </div>
          <div className="auth-switch">
            <button
              type="button"
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              {t("تسجيل الدخول", "Sign in")}
            </button>
            <button
              type="button"
              className={mode === "register" ? "active" : ""}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              {t("إنشاء حساب", "Create account")}
            </button>
          </div>
          <form onSubmit={submit}>
            {mode === "register" && (
              <>
                <label>{t("نوع الحساب", "Account type")}</label>
                <div className="role-pills">
                  {(
                    [
                      ["customer", "عميل", "Customer", "bag"],
                      ["farmer", "مزارع", "Farmer", "sprout"],
                      ["driver", "سائق", "Driver", "truck"],
                    ] as const
                  ).map(([id, ar, en, icon]) => (
                    <button
                      type="button"
                      key={id}
                      className={role === id ? "selected" : ""}
                      aria-pressed={role === id}
                      onClick={() => setRole(id)}
                    >
                      <Icon name={icon} size={17} />
                      {t(ar, en)}
                    </button>
                  ))}
                </div>
                <label>
                  {t("الاسم الكامل", "Full name")}
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder={
                      role === "farmer"
                        ? t("اسم المزرعة أو المزارع", "Farm or farmer name")
                        : t("الاسم الكامل", "Full name")
                    }
                  />
                </label>
                <label>
                  {t("رقم الهاتف", "Phone number")}
                  <input name="phone" type="tel" maxLength={32} placeholder="05X XXX XXXX" />
                </label>
              </>
            )}
            <label>
              {t("البريد الإلكتروني", "Email address")}
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                placeholder="name@example.com"
                dir="ltr"
              />
            </label>
            <label>
              {t("كلمة المرور", "Password")}
              <input
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                placeholder={t("8 أحرف على الأقل", "At least 8 characters")}
                dir="ltr"
              />
            </label>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button className="auth-submit" disabled={busy}>
              {busy
                ? t("جارٍ الإرسال…", "Submitting…")
                : mode === "login"
                  ? t("دخول إلى حسابي", "Sign in to my account")
                  : t("إنشاء الحساب", "Create account")}
              <Icon name="arrow" size={17} />
            </button>
          </form>
          {demoEnabled && mode === "login" && (
            <section className="demo-logins" aria-label={t("حسابات العرض", "Demo accounts")}>
              <header className="demo-head">
                <b>{t("دخول سريع للعرض", "Quick demo access")}</b>
                <small>{t("بيانات العرض المحلية فقط", "Local demo environment only")}</small>
              </header>
              {(
                [
                  ["customer", "العميل", "Customer", "bag"],
                  ["farmer", "المزارع", "Farmer", "sprout"],
                  ["driver", "السائق", "Driver", "truck"],
                  ["admin", "المسؤول", "Admin", "admin"],
                ] as const
              ).map(([demoRole, ar, en, icon]) => (
                <button
                  type="button"
                  key={demoRole}
                  disabled={busy}
                  onClick={() => void signInAsDemo(demoRole)}
                >
                  <span className={`demo-role ${demoRole}`}>{t(ar, en)}</span>
                  <span>
                    <b>{t(`الدخول كـ ${ar}`, `Continue as ${en}`)}</b>
                    <small>{t("لا حاجة إلى كلمة مرور", "No password required")}</small>
                  </span>
                  <Icon name={icon} size={16} />
                </button>
              ))}
            </section>
          )}
        </div>
      </section>
    </main>
  );
}
