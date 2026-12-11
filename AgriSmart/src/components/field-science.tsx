import { useState, useEffect, useRef } from "react";
import { Icon, num, Count } from "./field-ui";
export function Science() {
  const [scan, setScan] = useState(100),
    [zone, setZone] = useState(0),
    [split, setSplit] = useState(52);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );
  function start() {
    if (timer.current) clearInterval(timer.current);
    setScan(0);
    let n = 0;
    timer.current = setInterval(() => {
      n += 10;
      setScan(n);
      if (n === 100 && timer.current) {
        clearInterval(timer.current);
        timer.current = null;
      }
    }, 120);
  }
  return (
    <>
      <section className="dark-section scroll-reveal" id="smart">
        <div className="wrap science">
          <div className="scanpic">
            <img
              loading="lazy"
              src="/field/leaf.webp"
              alt="ورقة طماطم عليها بقع صغيرة للفحص"
            />
            <div className={"reticle " + (scan < 100 ? "working" : "")}>
              <i />
              <i />
              <i />
              <i />
              <b />
            </div>
            <span className="picture-label">
              <i />
              عينة من ورقة طماطم
            </span>
          </div>
          <div>
            <div className="section-tag">
              <Icon name="scan" /> فحص النبات بالذكاء الاصطناعي
            </div>
            <h2>
              ذكاء اصطناعي
              <br />
              يفهم مزرعتك
            </h2>
            <p>
              تتبّع علامات المرض على الورقة قبل أن تمتد إلى بقية المحصول. جرّب
              فحص العيّنة المعروضة.
            </p>
            <div className="scanresults" aria-live="polite">
              <div>
                <small>صحة الورقة</small>
                <b>{scan === 100 ? "٨٤٪" : "قيد الفحص"}</b>
              </div>
              <div>
                <small>المرض المحتمل</small>
                <b>{scan === 100 ? "اللفحة المبكرة" : "جارٍ التحليل"}</b>
              </div>
              <div>
                <small>نسبة الثقة</small>
                <b>{scan === 100 ? "٩٤٪" : num(scan) + "٪"}</b>
              </div>
            </div>
            <p className="recommend">
              <strong>التوصية</strong>{" "}
              {scan === 100
                ? "افحص الأوراق المصابة واعزل الأجزاء المتضررة."
                : "يُفحص سطح الورقة وتوزيع البقع."}
            </p>
            <button
              className="linebutton"
              disabled={scan < 100}
              onClick={start}
            >
              <Icon name="scan" />
              {scan < 100 ? "جارٍ فحص العيّنة" : "أعد فحص العيّنة"}
            </button>
          </div>
        </div>
      </section>
      <section className="water-section scroll-reveal" id="irrigation">
        <div className="wrap water-grid">
          <div>
            <div className="section-tag">
              <Icon name="water" /> الري الذكي
            </div>
            <h2>لأن كل قطرة مهمة</h2>
            <p>
              قارن بين استهلاك المياه في الري التقليدي والري بحسب حاجة التربة.
            </p>
            <div className="waterstats">
              <div>
                <b>١٠٠٪</b>
                <small>الري التقليدي</small>
              </div>
              <div>
                <b>٦٨٪</b>
                <small>باستخدام AgriSmart</small>
              </div>
              <div>
                <b>
                  <Count value={32} />٪
                </b>
                <small>توفير المياه</small>
              </div>
            </div>
            <div className="zones" aria-label="منطقة الري">
              {["الخضراوات", "الحبوب", "البيت الزجاجي"].map((z, i) => (
                <button
                  key={z}
                  aria-pressed={zone === i}
                  onClick={() => setZone(i)}
                >
                  {z}
                </button>
              ))}
            </div>
            <span className="zoneres" aria-live="polite">
              رطوبة التربة {num([68, 61, 74][zone])}٪ ·{" "}
              {
                [
                  "الري بالتنقيط نشط",
                  "موعد الري التالي عند الغروب",
                  "الرطوبة مناسبة",
                ][zone]
              }
            </span>
          </div>
          <div className="waterimage">
            <img
              loading="lazy"
              src="/field/water.webp"
              alt="خطوط ري بين النباتات"
            />
            <div
              className="drylayer"
              style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }}
            />
            <div className="waterline" style={{ left: split + "%" }}>
              <span>‹ ›</span>
            </div>
            <input
              type="range"
              dir="ltr"
              value={split}
              min="0"
              max="100"
              aria-label="قارن التربة الجافة بالتربة المرويّة"
              onChange={(e) => setSplit(+e.target.value)}
            />
            <span className="watercap wc1">تربة جافة</span>
            <span className="watercap wc2">تربة مرويّة</span>
          </div>
        </div>
      </section>
    </>
  );
}
