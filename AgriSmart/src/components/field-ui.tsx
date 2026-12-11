import { useEffect, useRef, useState, type ReactNode } from "react";
import { currentLanguage } from "../lib/language";
export const num = (n: number) =>
  new Intl.NumberFormat(
    currentLanguage() === "en" ? "en-EG" : "ar-EG",
    { maximumFractionDigits: 1 },
  ).format(n);
const paths: Record<string, string> = {
  leaf: "M20 3C10 2 3 6 4 13s10 8 14 1c2-4 2-8 2-11ZM4 21l11-12",
  sprout:
    "M12 21v-9M12 16C5 17 2 12 2 8c6-1 10 2 10 8Zm0-4C11 5 16 2 22 3c0 6-4 9-10 9Z",
  water: "M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0c0-4-5-9-7-13ZM9 15c0 2 1 3 3 3",
  sun: "M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z",
  soil: "m2 9 10-5 10 5-10 5-10-5Zm1 5 9 4 9-4M3 18l9 4 9-4",
  chart: "M3 3v17h18M6 15l5-5 4 2 5-7",
  arrow: "M20 12H4m7-7-7 7 7 7",
  play: "m8 5 11 7-11 7Z",
  cart: "M2 3h3l3 12h11l3-9H6M10 20h.01M18 20h.01",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "m5 5 14 14M19 5 5 19",
  truck:
    "M2 5h12v12H2zM14 9h4l4 4v4h-8M9 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm11 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  shop: "M3 9h18l-2-6H5L3 9Zm1 0v11h16V9M9 20v-7h6v7",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  scan: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m2-3h14",
  box: "m12 2 9 5v10l-9 5-9-5V7l9-5Zm-9 5 9 5 9-5m-9 5v10",
  check: "m4 12 5 5L20 6",
  replay: "M3 10a9 9 0 1 1 2 8M3 3v7h7",
  down: "M12 3v17m-6-6 6 6 6-6",
  sliders: "M3 7h8m5 0h5M3 17h3m6 0h9M11 4v6M7 14v6",
  wave: "M1 13h4l3-7 5 13 3-10 3 4h4",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-9-6v6l4 3",
  bag: "M4 7h16l1 14H3L4 7Zm4 0V6a4 4 0 0 1 8 0v1",
  plant:
    "M12 22V10m0 7C4 17 3 12 3 9c6 0 9 3 9 8Zm0-4c1-6 5-8 9-8 0 5-2 8-9 8ZM12 10c-4-3-4-6 0-9 3 4 3 6 0 9Z",
  admin: "M12 3 4 6v5c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10V6l-8-3Zm0 5v5m0 3h.01",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z",
  star:
    "m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9L12 3Z",
};
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
const productImageFallback = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420"><g fill="none" stroke="#7899a1" stroke-linecap="round" stroke-linejoin="round" stroke-width="14"><rect x="236" y="102" width="168" height="216" rx="18"/><circle cx="288" cy="158" r="18"/><path d="m248 282 49-55 39 41 27-30 30 44"/></g></svg>',
)}`;
export function ProductPhoto({
  src,
  alt,
  fallbackAlt,
  className,
  loading,
}: {
  src?: string | null;
  alt: string;
  fallbackAlt: string;
  className?: string;
  loading?: "eager" | "lazy";
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const useFallback = !src || failedSource === src;
  return (
    <img
      className={className}
      src={useFallback ? productImageFallback : src}
      alt={useFallback ? fallbackAlt : alt}
      loading={loading}
      onError={useFallback ? undefined : () => {
        if (src) setFailedSource(src);
      }}
    />
  );
}
export function Mark() {
  return (
    <span className="wordmark" dir="ltr">
      <img className="wordmark-mark" src="/agrismart-mark.svg" alt="" aria-hidden="true" />
      <span><span className="wordmark-agri">Agri</span><span className="wordmark-smart">Smart</span></span>
    </span>
  );
}
export function Spark({ variant = 0 }: { variant?: number }) {
  const lines = [
    "0,20 7,19 13,22 19,12 24,14 30,8 35,13 41,11 47,14 54,7 59,9 65,4 73,8 80,4",
    "0,21 7,20 14,15 20,17 27,10 33,16 40,12 48,14 53,8 60,10 67,6 73,8 80,4",
    "0,22 9,21 17,22 24,17 31,18 38,13 45,14 52,9 59,11 66,6 73,7 80,3",
  ];
  return (
    <svg className="spark" viewBox="0 0 80 28" aria-hidden="true">
      <polygon
        points={"0,28 " + lines[variant % 3] + " 80,28"}
        fill="currentColor"
        opacity=".08"
      />
      <polyline
        points={lines[variant % 3]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
    </svg>
  );
}
export function Count({ value }: { value: number }) {
  const [shown, set] = useState(value);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ref.current || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    let id = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      let start = performance.now();
      function tick(t: number) {
        const p = Math.min(1, (t - start) / 850);
        set(Math.round(value * (0.72 + 0.28 * (1 - (1 - p) ** 3))));
        if (p < 1) id = requestAnimationFrame(tick);
      }
      id = requestAnimationFrame(tick);
    });
    io.observe(ref.current);
    return () => {
      io.disconnect();
      cancelAnimationFrame(id);
    };
  }, [value]);
  return <span ref={ref}>{num(shown)}</span>;
}
export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      d?.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      dir="rtl"
      aria-labelledby="panel-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialoginner">
        <header>
          <h2 id="panel-title">{title}</h2>
          <button className="round" onClick={close} aria-label="إغلاق">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
