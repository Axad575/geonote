// Зарисовки (скетчи) записей: векторный документ в IndexedDB + помощники геометрии.
// В записи хранится только { id, kind, title, file }, сам рисунок — JSON по ключу file:
// { v: 1, w, h, bg: { type: "blank" | "grid" | "photo", photo?: <id файла фото> }, shapes: [...] }
// Фигуры: pen { pts: [[x, y, p]] } · line / arrow { a: [x, y], b: [x, y] } · poly { pts: [[x, y]] }
//         text { x, y, text, size } — у всех есть id, c (цвет), w (толщина).
// Геологический слой:
//   calib { a, b, m } — масштаб: отрезок вдоль предмета известной длины m (метры); один на лист, виден только в редакторе
//   scalebar { x, y, u } — масштабная линейка (длина подбирается по calib), u — подписи единиц на языке автора
//   north { x, y, rot } — стрелка севера с буквой «N» (международное обозначение, на любом языке),
//                        rot — поворот по часовой от верха листа, градусы
//   sample { x, y, label } — место отбора образца с номером
//   attitude { x, y, m, el, az, dip } — знак залегания: m — id замера записи, el/az/dip — его
//                        копия на момент постановки (по ней рисуем, если замера под рукой нет).
//                        Условный знак по азимуту с учётом стрелки севера,
//                        на разрезе — подпись «S0 045/32».

import { getFile, putFile } from "./file-store";

export const SKETCH_KINDS = ["outcrop", "section", "plan", "detail"];
export const SKETCH_COLORS = ["#1f2328", "#cf222e", "#0969da", "#1a7f37", "#8a5a2b", "#bf8700"];
export const SKETCH_WIDTHS = [2, 4, 8];
export const PAPER = { w: 1600, h: 1200 }; // лист без фото, условные единицы
export const GRID = 40; // шаг сетки; каждая пятая линия толще

let seq = 0;
export const sketchUid = (p = "sh") => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptySketchDoc = (bg = { type: "grid" }, size = PAPER) => ({ v: 1, w: size.w, h: size.h, bg, shapes: [] });

// ---------- Хранение ----------

const docs = new Map(); // file → Promise<doc | null>

export function loadSketchDoc(file) {
  if (!docs.has(file)) {
    docs.set(
      file,
      getFile(file)
        .then(async (blob) => (blob ? JSON.parse(await blob.text()) : null))
        .catch(() => null)
    );
  }
  return docs.get(file);
}

// Каждое сохранение пишет новый файл: старый нужен, пока форма записи не сохранена
export async function saveSketchDoc(doc) {
  const file = sketchUid("sk-");
  await putFile(file, new Blob([JSON.stringify(doc)], { type: "application/json" }));
  docs.set(file, Promise.resolve(doc));
  return file;
}

export const forgetSketchDoc = (file) => docs.delete(file);

// ---------- Геометрия ----------

const r1 = (n) => Math.round(n * 10) / 10;

// Сглаженный путь через середины отрезков (квадратичные кривые)
export function smoothPath(pts) {
  if (!pts.length) return "";
  if (pts.length < 3) return `M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join(" L")}`;
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += ` Q${r1(x)} ${r1(y)} ${r1((x + nx) / 2)} ${r1((y + ny) / 2)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${r1(last[0])} ${r1(last[1])}`;
}

export const polyPath = (pts) => (pts.length ? `M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join(" L")}` : "");

// Наконечник стрелки: два коротких отрезка от конца b назад
export function arrowHead(a, b, w) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const len = 10 + w * 3;
  const p = (da) => [b[0] - len * Math.cos(ang + da), b[1] - len * Math.sin(ang + da)];
  return polyPath([p(0.45), b, p(-0.45)]);
}

// Линия под углом, кратным 15° (с Shift)
export function snapAngle(a, b) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const step = Math.PI / 12;
  const s = Math.round(ang / step) * step;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [a[0] + len * Math.cos(s), a[1] + len * Math.sin(s)];
}

function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

const polyDist = (p, pts) => (pts.length === 1 ? Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) : pts.slice(1).reduce((m, q, i) => Math.min(m, segDist(p, pts[i], q)), Infinity));

// ---------- Масштаб, линейка, север, образцы ----------

export const calibOf = (shapes) => shapes.find((s) => s.t === "calib") ?? null;

// Единиц листа в одном метре
export function unitsPerMeter(calib) {
  if (!calib || !(calib.m > 0)) return null;
  const d = Math.hypot(calib.b[0] - calib.a[0], calib.b[1] - calib.a[1]);
  return d > 0 ? d / calib.m : null;
}

// Круглая длина линейки (1 · 2 · 5 × 10ⁿ м) около пятой части ширины листа
export function scalebarLength(upm, sheetW) {
  const target = (sheetW * 0.2) / upm;
  const p = 10 ** Math.floor(Math.log10(target));
  const lead = [5, 2, 1].find((k) => k * p <= target * 1.0001) ?? 1;
  return { m: Number((lead * p).toPrecision(3)), segs: lead === 2 ? 4 : 5 };
}

// 0.05 → «5 см», 2 → «2 м», 1500 → «1,5 км»
export function formatLength(m, u) {
  const n = (x) => String(Number(x.toPrecision(3))).replace(".", ",");
  if (m >= 1000) return `${n(m / 1000)} ${u.km}`;
  if (m >= 1) return `${n(m)} ${u.m}`;
  if (m >= 0.01) return `${n(m * 100)} ${u.cm}`;
  return `${n(m * 1000)} ${u.mm}`;
}

// ---------- Знаки залегания ----------

const toNum = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// Замер для знака: свежие значения из записи (meas — Map id → замер), иначе копия в фигуре.
// missing — замер удалён из записи
export function attitudeOf(s, meas) {
  const m = meas?.get(s.m);
  // Замер в форме ещё дописывают (пустой азимут или угол) — держимся прежней копии
  const src = m && toNum(m.az) != null && toNum(m.dip) != null ? m : s;
  return { el: src.el, az: toNum(src.az), dip: toNum(src.dip), missing: !!meas && !m };
}

// Замеры записи, которые можно поставить на рисунок (заполнены азимут и угол)
export const placeableMeasurements = (list = []) => list.filter((m) => m.id && toNum(m.az) != null && toNum(m.dip) != null);

// Обновить копии значений в знаках по текущим замерам записи
export function refreshAttitudes(shapes, measurements = []) {
  const meas = new Map(measurements.map((m) => [m.id, m]));
  return shapes.map((s) => {
    if (s.t !== "attitude" || !meas.has(s.m)) return s;
    const a = attitudeOf(s, meas);
    return a.el === s.el && a.az === s.az && a.dip === s.dip ? s : { ...s, el: a.el, az: a.az, dip: a.dip };
  });
}

export const northOf = (shapes) => shapes.find((s) => s.t === "north") ?? null;
export const attitudeSize = (w) => 56 + w * 10; // длина линии простирания

export const markSize = (w) => 10 + w * 3; // треугольник образца
export const northSize = (w) => 60 + w * 8; // длина стрелки севера
export const scalebarHeight = (w) => 6 + w * 2;

// Попадает ли точка (ластик) в фигуру с учётом радиуса; ctx = { upm, w } нужен линейке
export function hitShape(s, p, radius, ctx) {
  const r = radius + s.w / 2;
  if (s.t === "pen" || s.t === "poly") return polyDist(p, s.pts) <= r;
  if (s.t === "line" || s.t === "arrow") return segDist(p, s.a, s.b) <= r;
  if (s.t === "north") return Math.hypot(p[0] - s.x, p[1] - s.y) <= northSize(s.w) / 2 + radius;
  if (s.t === "sample") {
    const z = markSize(s.w);
    const fs = textSize(s.w) * 0.8;
    return p[0] >= s.x - z - radius && p[0] <= s.x + z + s.label.length * fs * 0.62 + radius && p[1] >= s.y - z - radius && p[1] <= s.y + z + radius;
  }
  if (s.t === "attitude") return Math.hypot(p[0] - s.x, p[1] - s.y) <= attitudeSize(s.w) * 0.6 + radius;
  if (s.t === "scalebar") {
    if (!ctx?.upm) return false;
    const L = scalebarLength(ctx.upm, ctx.w).m * ctx.upm;
    const fs = textSize(s.w) * 0.75;
    return p[0] >= s.x - radius && p[0] <= s.x + L + radius && p[1] >= s.y - fs - radius && p[1] <= s.y + scalebarHeight(s.w) + radius;
  }
  if (s.t === "text") {
    const lines = s.text.split("\n");
    const w = Math.max(...lines.map((l) => l.length)) * s.size * 0.6;
    const h = lines.length * s.size * 1.25;
    return p[0] >= s.x - radius && p[0] <= s.x + w + radius && p[1] >= s.y - s.size - radius && p[1] <= s.y - s.size + h + radius;
  }
  return false;
}

export const textSize = (w) => 14 + w * 4; // толщина 2/4/8 → кегль 22/30/46

// ---------- Экспорт ----------

const blobToDataUrl = (blob) =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });

// SVG-элемент зарисовки → самостоятельный SVG-файл (фото встраивается внутрь)
export async function svgMarkup(svgEl, doc) {
  const clone = svgEl.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("viewBox", `0 0 ${doc.w} ${doc.h}`);
  clone.setAttribute("width", doc.w);
  clone.setAttribute("height", doc.h);
  clone.removeAttribute("class");
  clone.removeAttribute("style");
  for (const img of clone.querySelectorAll("image")) {
    if (doc.bg.photo) {
      const blob = await getFile(doc.bg.photo);
      if (blob) img.setAttribute("href", await blobToDataUrl(blob));
    }
  }
  return new XMLSerializer().serializeToString(clone);
}

export async function svgToPng(markup, doc, scale = 1) {
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.round(doc.w * scale);
    c.height = Math.round(doc.h * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
