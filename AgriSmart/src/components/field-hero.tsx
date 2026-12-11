import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Icon, Mark } from "./field-ui";
import type { Language } from "../lib/language";

type Indicator = { left: number; width: number };

export function Hero({
  login,
  register,
  market,
  language,
  onLanguageChange,
}: {
  login: () => void;
  register: () => void;
  market: () => void;
  language: Language;
  onLanguageChange: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [solid, setSolid] = useState(false);
  const [active, setActive] = useState("home");
  const [indicator, setIndicator] = useState<Indicator>({ left: 0, width: 0 });
  const navRef = useRef<HTMLElement>(null);
  const bubbleRaf = useRef<number | null>(null);
  const navRaf = useRef<number | null>(null);
  const navTarget = useRef<string | null>(null);
  const links = [
    ["home", language === "en" ? "Home" : "الرئيسية"],
    ["market", language === "en" ? "Marketplace" : "السوق"],
    ["solutions", language === "en" ? "How it works" : "كيف تعمل"],
    ["delivery", language === "en" ? "Delivery" : "التوصيل"],
    ["about", language === "en" ? "About" : "من نحن"],
  ];

  useEffect(() => {
    const update = () => {
      setSolid(scrollY > 24);
      if (!navTarget.current) {
        let id = "home";
        for (const [key] of links) {
          const el = document.getElementById(key);
          if (el && el.getBoundingClientRect().top < innerHeight * 0.42) id = key;
        }
        setActive(id);
      }
    };
    update();
    addEventListener("scroll", update, { passive: true });
    return () => removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    const measure = () => {
      const nav = navRef.current;
      const current = nav?.querySelector<HTMLAnchorElement>(`a[href="#${active}"]`);
      if (!nav || !current) return;
      const nr = nav.getBoundingClientRect();
      const ar = current.getBoundingClientRect();
      const width = Math.max(16, Math.min(28, ar.width * 0.42));
      setIndicator({ left: ar.left - nr.left + ar.width / 2 - width / 2, width });
    };
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [active, menu, language]);


  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (navRaf.current !== null) cancelAnimationFrame(navRaf.current);
    const reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const target = Math.max(0, window.scrollY + el.getBoundingClientRect().top - 86);
    if (reduce) {
      window.scrollTo(0, target);
      setActive(id);
      return;
    }
    const start = window.scrollY;
    const delta = target - start;
    const duration = Math.min(620, Math.max(360, Math.abs(delta) * 0.10));
    const started = performance.now();
    navTarget.current = id;
    setActive(id);
    setMenu(false);
    document.documentElement.classList.add("is-nav-scrolling");
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      window.scrollTo(0, start + delta * eased);
      if (t < 1) navRaf.current = requestAnimationFrame(step);
      else {
        navRaf.current = null;
        navTarget.current = null;
        document.documentElement.classList.remove("is-nav-scrolling");
      }
    };
    navRaf.current = requestAnimationFrame(step);
  };

  const moveBubbles = (event: ReactPointerEvent<HTMLElement>) => {
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    const root = event.currentTarget;
    const rect = root.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - .5;
    const y = (event.clientY - rect.top) / rect.height - .5;
    if (bubbleRaf.current !== null) cancelAnimationFrame(bubbleRaf.current);
    bubbleRaf.current = requestAnimationFrame(() => {
      root.querySelectorAll<HTMLElement>(".hero-orb").forEach((orb) => {
        const depth = Number(orb.dataset.depth || 1);
        orb.style.transform = `translate3d(${x * depth * 30}px, ${y * depth * 24}px, 0)`;
      });
    });
  };

  const resetBubbles = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.querySelectorAll<HTMLElement>(".hero-orb").forEach((orb) => {
      orb.style.transform = "translate3d(0,0,0)";
    });
  };

  return (
    <>
      <header className={`mast ${solid ? "solid " : ""}${menu ? "menuopen" : ""}`}>
        <div className="mast-inner">
          <a className="brand" href="#home" aria-label={language === "en" ? "AgriSmart home" : "AgriSmart الرئيسية"} onClick={(e)=>{e.preventDefault();scrollToSection("home")}}>
            <Mark />
          </a>
          <nav ref={navRef} aria-label={language === "en" ? "Main navigation" : "التنقل الرئيسي"} className="animated-nav">
            {links.map(([id, name]) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={active === id ? "location" : undefined}
                onClick={(e) => { e.preventDefault(); scrollToSection(id); }}
              >
                {name}
              </a>
            ))}
            <span
              key={active}
              className="nav-travel-indicator"
              aria-hidden="true"
              style={{ left: indicator.left, width: indicator.width }}
            />
          </nav>
          <div className="navtools public-nav-actions">
            <button className="public-language-toggle" lang={language === "ar" ? "en" : "ar"} onClick={onLanguageChange} aria-label={language === "ar" ? "Switch to English" : "التبديل إلى العربية"}>{language === "ar" ? "English" : "العربية"}</button>
            <button className="login-nav" onClick={login}>{language === "en" ? "Sign in" : "تسجيل الدخول"}</button>
            <button className="navstart" onClick={register}>
              {language === "en" ? "Create account" : "إنشاء حساب"} <Icon name="arrow" size={15} />
            </button>
            <button
              className="toggle"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
              aria-label={language === "en" ? "Menu" : "القائمة"}
            >
              <Icon name={menu ? "close" : "menu"} />
            </button>
          </div>
        </div>
      </header>

      <section className="hero" id="home" onPointerMove={moveBubbles} onPointerLeave={resetBubbles}>
        <div className="hero-orbs" aria-hidden="true">
          <span className="hero-orb orb-one" data-depth="1.35" />
          <span className="hero-orb orb-two" data-depth=".9" />
          <span className="hero-orb orb-three" data-depth="1.7" />
          <span className="hero-orb orb-four" data-depth=".7" />
          <span className="hero-orb orb-five" data-depth="1.1" />
        </div>
        <div className="hero-grid wrap">
          <div className="herocopy">
            <div className="eyebrow"><i /> {language === "en" ? "Agricultural marketplace" : "السوق الزراعي"}</div>
            <h1>{language === "en" ? <>From the farm<br />to <em>your market</em></> : <>من المزرعة <br />إلى <em>سوقك</em></>}</h1>
            <p>{language === "en" ? <>AgriSmart connects farmers and customers to buy and sell agricultural products and supplies, with orders and delivery managed in one place.</> : <>تربط <bdi>AgriSmart</bdi> المزارعين بالعملاء لبيع وشراء المنتجات والمستلزمات الزراعية، مع إدارة الطلبات والتوصيل في مكان واحد.</>}</p>
            <div className="hero-actions">
              <button className="discover" onClick={market}>
                {language === "en" ? "Explore AgriSmart" : "اكتشف AgriSmart"} <Icon name="arrow" size={17} />
              </button>
              <a className="how" href="#solutions" onClick={(e)=>{e.preventDefault();scrollToSection("solutions")}}>
                <span><Icon name="play" size={13} /></span> {language === "en" ? "How does it work?" : "كيف تعمل المنصة؟"}
              </a>
            </div>
          </div>

          <div className="plot plot-static-old">
            <div className="terrain">
              <img
                fetchPriority="high"
                src="/agrismart-farm-hero.png"
                width="1152"
                height="768"
                alt={language === "en" ? "Floating miniature farm with crops, greenhouse, and soil layers" : "مزرعة مصغرة عائمة بمحاصيل وبيت زجاجي وطبقات من التربة"}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
