"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { TYPE_COLORS } from "@/lib/geo";
import { localText, measurementText } from "@/lib/records";

// Общие части экранов мини-приложения

const TYPE_PATHS = {
  outcrop: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  attitude: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
  sample: "M13 5l6 6-2.5 2.5-6-6zM10.5 7.5L3 15l3 3 7.5-7.5",
  well: "M8 3h8M12 3v14M9 17h6l-3 4z",
  route: "M5 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4zM19 9a2 2 0 1 0 0-4a2 2 0 1 0 0 4zM6.5 15.5C9 11 15 13 17.5 8.5",
};

export function Icon({ d, small = true, className = "", style }) {
  return (
    <svg className={`tma-ic ${small ? "tma-ic--s" : ""} ${className}`} viewBox="0 0 24 24" aria-hidden="true" style={style}>
      <path d={d} />
    </svg>
  );
}

export const ICONS = {
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z",
  camera: "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM20 20l-4-4",
  target: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3",
  chevron: "M9 6l6 6-6 6",
  send: "M21 3L3 10.5l7 3 3 7.5zM10 13.5L21 3",
  x: "M6 6l12 12M18 6L6 18",
  offline: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.4M12 20h.01",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};

export function TypeBadge({ type, size = 38 }) {
  return (
    <span className="tma-tb" style={{ background: TYPE_COLORS[type] ?? TYPE_COLORS.outcrop, width: size, height: size }}>
      <Icon d={TYPE_PATHS[type] ?? TYPE_PATHS.outcrop} />
    </span>
  );
}

// Вторая строка записи: у замера — значения, иначе порода или текст
export function recordLine(r, lang) {
  if (r.type === "attitude" && r.measurements?.length) return r.measurements.slice(0, 3).map(measurementText).join(" · ");
  return localText(r.rock, lang) || localText(r.summary, lang) || "";
}

export const timeOf = (iso) => iso?.slice(11, 16) ?? "";

// Локальная дата "YYYY-MM-DD" — только в браузере (на сервере null, чтобы HTML совпал)
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const noop = () => () => {};
export function useToday() {
  return useSyncExternalStore(noop, () => dayKey(new Date()), () => null);
}
export function shiftDay(key, days) {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

export function RecordRow({ r, href, lang, types, extra, meta }) {
  const line = recordLine(r, lang);
  return (
    <Link href={href} className="tma-li">
      <TypeBadge type={r.type} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <b className="truncate">
            {r.id} · {types[r.type] ?? r.type}
          </b>
          <span className="ml-auto shrink-0 text-[13px] text-muted">{timeOf(r.date)}</span>
        </div>
        {line && <div className="truncate text-[13px]">{line}</div>}
        {meta && <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">{meta}</div>}
      </div>
      {extra}
    </Link>
  );
}

// Онлайн / офлайн
const subscribeOnline = (cb) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function OfflineBanner({ text }) {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="tma-banner">
      <Icon d={ICONS.offline} />
      {text}
    </div>
  );
}

const TABS = [
  { key: "home", path: "", d: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" },
  { key: "records", path: "/records", d: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" },
  { key: "map", path: "/map", d: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" },
  { key: "projects", path: "/projects", d: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
];

// Нижние разделы — на экранах без MainButton (Главная, Записи, Карта, Проекты)
export function TmaTabs({ lang, t }) {
  const pathname = usePathname();
  const base = `/${lang}/tg`;
  return (
    <nav className="tma-tabs" aria-label={t.menu}>
      {TABS.map((tab) => {
        const href = base + tab.path;
        const on = tab.path ? pathname.startsWith(href) : pathname === base;
        return (
          <Link key={tab.key} href={href} aria-current={on ? "page" : undefined}>
            <Icon d={tab.d} small={false} />
            <span>{t.tabs[tab.key]}</span>
          </Link>
        );
      })}
    </nav>
  );
}
