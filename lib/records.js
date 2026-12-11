// Общие помощники для записей — работают и на сервере, и в браузере.
import { fill } from "./i18n/fill";
import { coordText } from "./geo";

export const ME = 1; // id текущего пользователя в демо-команде

export const RECORD_TYPES = ["outcrop", "attitude", "sample", "well", "route"];

// Структурные элементы: S0 — слоистость, S1/S2 — сланцеватость, J — трещины,
// F — разлом, V — жила, L — линейность (для неё az/dip — азимут и угол погружения)
export const ELEMENTS = ["S0", "S1", "S2", "J1", "J2", "J3", "F", "V", "L"];
export const elementKind = (el) =>
  el === "S0" ? "bedding" : el[0] === "S" ? "foliation" : el[0] === "J" ? "joint" : el === "F" ? "fault" : el === "V" ? "vein" : "lineation";

export const QUALITIES = ["good", "fair", "poor"];
export const GRAINS = ["veryFine", "fine", "medium", "coarse", "veryCoarse"];
export const TEXTURES = ["massive", "layered", "schistose", "porous", "brecciated"];
export const WEATHERING = ["fresh", "slight", "moderate", "high", "complete"];
export const SAMPLE_KINDS = ["rock", "ore", "mineral", "soil"];
export const ANALYSES = ["none", "thinSection", "chemistry", "mineralogy", "dating"];
export { DATUMS } from "./datum";

// Пользовательский текст: у демо-данных — { ru, uz, en }, у введённого — строка
export const localText = (v, lang) => (v == null ? "" : typeof v === "string" ? v : v[lang] ?? "");

const pad3 = (n) => String(Math.round(n)).padStart(3, "0");
// { el: "S0", az: 45, dip: 32 } → "S0 045/32"
// В черновике замер может быть ещё не заполнен (az/dip = null)
export const measurementText = (m) => (m.az == null || m.dip == null ? `${m.el} —` : `${m.el} ${pad3(m.az)}/${Math.round(m.dip)}`);

// "2026-10-24T14:32" → "24.10 14:32" / "24.10.2026 14:32"
export const shortDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
export const fullDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)} ${iso.slice(11, 16)}`;

// fmt — формат показа: "dd" | "dms" | "utm" (lib/coord-format-store)
export function coordsText(r, t, lang, fmt = "dd") {
  // У маршрута coords — только начало трека, полезнее длина
  if (r.type === "route" && r.trackKm) return fill(t.track, { km: String(r.trackKm).replace(".", lang === "en" ? "." : ",") });
  if (r.coords) return `${coordText(r.coords.lat, r.coords.lon, fmt)}${r.coords.acc != null ? ` ±${r.coords.acc}` : ""}`;
  if (r.trackKm) return fill(t.track, { km: String(r.trackKm).replace(".", lang === "en" ? "." : ",") });
  return "—";
}

// Породы точки. В обнажении их бывает несколько (переслаивание, дайка во вмещающих),
// поэтому у записи массив rocks; у старых записей — одно поле rock + details.
// r.rock (названия через « · ») и r.details (первая порода) хранятся и дальше —
// по ним работают списки, поиск и карта.
export const ROCK_FIELDS = ["color", "grain", "texture", "minerals", "weathering", "alteration", "fossils"];

export function recordRocks(r) {
  if (Array.isArray(r.rocks)) return r.rocks;
  const d = r.details ?? {};
  if (!r.rock && !ROCK_FIELDS.some((k) => d[k])) return [];
  return [{ id: "rk1", name: r.rock ?? "", share: null, ...d }];
}

// ["известняк", "доломит"] → "известняк · доломит" (для форм — названия уже строки)
export const rocksSummary = (rocks) => rocks.map((x) => x.name.trim()).filter(Boolean).join(" · ") || null;

export function rockText(r, t, lang) {
  const rock = localText(r.rock, lang);
  if (rock) return rock;
  if (r.layers) return fill(t.layers, { n: r.layers });
  return "—";
}

// Следующий номер: GN-0143 → GN-0144
export function nextRecordId(records) {
  const max = records.reduce((m, r) => Math.max(m, Number(/GN-(\d+)/.exec(r.id)?.[1] ?? 0)), 0);
  return `GN-${String(max + 1).padStart(4, "0")}`;
}

// Расстояние между точками, м (гаверсинус)
export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Местное время в формате записей ("2026-11-13T14:05") — только в обработчиках, не при рендере
export function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Заполненность разделов записи — для боковой панели (какие показывать — lib/record-types)
export function completeness(r) {
  return {
    station: Boolean(r.date && r.project && (r.coords || r.trackKm)),
    // У скважины порода — в интервалах разреза
    rock: Boolean(r.rock || r.layers),
    measurements: r.measurements.length,
    well: Boolean(r.wellNo || r.depth != null || r.drillMethod),
    lithology: r.intervals?.length ?? 0,
    samples: r.samples.length,
    photos: r.photos.length,
    summary: Boolean(r.summary),
  };
}
