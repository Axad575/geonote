// Особенности типов записей: порядок разделов, поля замера, образца и скважины.
// Работает и на сервере, и в браузере.
import { fill } from "./i18n/fill";
import { elementKind, localText } from "./records";

// ---------- Порядок разделов ----------

// Разделы после «Станции» по типу записи; массив — разделы в одну строку.
// photos без номера, остальные нумеруются по порядку.
export const LAYOUT = {
  outcrop: ["rock", "measurements", "samples", "photos"],
  attitude: ["measurements", "rock", "samples", "photos"],
  sample: ["samples", "rock", "measurements", "photos"],
  well: ["well", "lithology", "samples", "photos"],
  route: [["photos"]],
};
export const layoutOf = (type) => LAYOUT[type] ?? LAYOUT.outcrop;

// Разделы для «Заполненности» — только те, что важны для типа
export const COMPLETENESS = {
  outcrop: ["station", "rock", "measurements", "samples", "photos", "summary"],
  attitude: ["station", "measurements", "rock", "photos", "summary"],
  sample: ["station", "samples", "rock", "photos", "summary"],
  well: ["station", "well", "lithology", "samples", "photos", "summary"],
  route: ["station", "photos", "summary"],
};
export const completenessKeys = (type) => COMPLETENESS[type] ?? COMPLETENESS.outcrop;

// ---------- Замер ----------

export const INSTRUMENTS = ["compass", "brunton", "clar", "phone"];
export const AZ_REFS = ["magnetic", "true"];

const rad = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;

// Истинный азимут из магнитного: восточное склонение со знаком «+»
export const trueAz = (az, decl) => (az == null || decl == null ? null : norm360(az + decl));

// Нужен ли столбец истинного азимута: азимуты магнитные и склонение известно
export const needsTrueAz = (r) => r.azRef === "magnetic" && r.declination != null && r.declination !== 0;

// Прибор, азимуты и склонение прошлого замера — подставляются в новый (в этом браузере)
const ATT_KEY = "gn-attitude-defaults";
export function attitudeDefaults() {
  try {
    return JSON.parse(localStorage.getItem(ATT_KEY)) ?? null;
  } catch {
    return null;
  }
}
export function saveAttitudeDefaults({ instrument, azRef, declination }) {
  try {
    localStorage.setItem(ATT_KEY, JSON.stringify({ instrument, azRef, declination }));
  } catch {}
}

// Среднее направление (Фишер). Плоскость — по полюсам, линейность — по самим направлениям.
// Возвращает { n, az, dip, k } (k — кучность, при n ≥ 2 и разбросе > 0)
export function meanOrientation(list, lineation) {
  const vs = list.map((m) => {
    const trend = lineation ? m.az : m.az + 180;
    const plunge = lineation ? m.dip : 90 - m.dip;
    return [Math.cos(plunge * rad) * Math.cos(trend * rad), Math.cos(plunge * rad) * Math.sin(trend * rad), Math.sin(plunge * rad)];
  });
  const s = vs.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
  const R = Math.hypot(...s);
  if (!R) return null;
  let [x, y, z] = s.map((c) => c / R);
  if (z < 0) [x, y, z] = [-x, -y, -z]; // нижняя полусфера
  const trend = norm360(Math.atan2(y, x) / rad);
  const plunge = Math.asin(Math.min(1, z)) / rad;
  const n = list.length;
  const k = n >= 2 && n - R > 1e-9 ? (n - 1) / (n - R) : null;
  return lineation ? { n, az: trend, dip: plunge, k } : { n, az: norm360(trend + 180), dip: 90 - plunge, k };
}

// Сводка по элементам: S0, J1… — число замеров и среднее
export function statsByElement(measurements) {
  const valid = measurements.filter((m) => Number.isFinite(m.az) && Number.isFinite(m.dip));
  const els = [...new Set(valid.map((m) => m.el))];
  return els.map((el) => {
    const list = valid.filter((m) => m.el === el);
    return { el, ...meanOrientation(list, elementKind(el) === "lineation") };
  });
}

// ---------- Образец ----------

// 2.5 → «2,5» (кроме английского)
export const dec = (n, lang) => (n == null ? "" : lang === "en" ? String(n) : String(n).replace(".", ","));

// Сведения об образце одной строкой — для печати: «Бороздовая, 1,5 м · 22,6–23,3 м · 4,8 кг · …»
// t — словарь record
export function sampleDetails(s, t, lang) {
  const m = (n) => `${dec(n, lang)} ${t.well.mShort}`;
  return [
    s.method && [t.sampling.methods[s.method], s.length != null && m(s.length)].filter(Boolean).join(", "),
    s.from != null && s.to != null && `${dec(s.from, lang)}–${m(s.to)}`,
    s.weight != null && fill(t.sampling.kg, { n: dec(s.weight, lang) }),
    s.status && s.status !== "taken" && t.sampling.statuses[s.status],
    localText(s.result, lang),
    localText(s.note, lang),
  ]
    .filter(Boolean)
    .join(" · ");
}

export const SAMPLE_METHODS = ["grab", "chip", "channel", "core", "bulk"];
export const SAMPLE_STATUSES = ["taken", "sent", "done"];

// { n, kg, sent, done } для подписи над таблицей образцов
export function samplesStats(samples) {
  const kg = samples.reduce((a, s) => a + (Number.isFinite(s.weight) ? s.weight : 0), 0);
  return {
    n: samples.length,
    kg: Math.round(kg * 100) / 100,
    sent: samples.filter((s) => s.status === "sent").length,
    done: samples.filter((s) => s.status === "done").length,
  };
}

// ---------- Скважина ----------

export const DRILL_METHODS = ["core", "auger", "percussion", "rotary", "rc"];

// Интервалы по глубине (сверху вниз)
export const sortedIntervals = (r) => [...(r.intervals ?? [])].filter((x) => x.from != null && x.to != null).sort((a, b) => a.from - b.from);

// Глубина: фактическая, иначе — по низу последнего интервала
export function wellDepth(r) {
  if (r.depth != null) return r.depth;
  const list = sortedIntervals(r);
  return list.length ? Math.max(...list.map((x) => x.to)) : null;
}

// Названия пород по разрезу без повторов (сводка для списков и поиска)
export const intervalsSummary = (intervals, lang) =>
  [...new Set(intervals.map((x) => localText(x.rock, lang).trim()).filter(Boolean))].join(" · ") || null;

// Средний выход керна по интервалам с известным выходом (взвешенно по мощности)
export function meanRecovery(r) {
  const list = sortedIntervals(r).filter((x) => x.recovery != null);
  const len = list.reduce((a, x) => a + (x.to - x.from), 0);
  return len ? Math.round(list.reduce((a, x) => a + x.recovery * (x.to - x.from), 0) / len) : null;
}

// Первый неверный интервал формы (строки — строки ввода): «от» < «до», без перекрытий.
// Пустые строки пропускаем. → индекс или -1
export function badInterval(rows, num) {
  const parsed = rows.map((x, i) => ({ i, from: num(x.from), to: num(x.to), empty: x.from === "" && x.to === "" && !x.rock.trim() }));
  for (const x of parsed) {
    if (x.empty) continue;
    if (!(x.from >= 0) || !(x.to > x.from)) return x.i;
  }
  const filled = parsed.filter((x) => !x.empty).sort((a, b) => a.from - b.from);
  for (let j = 1; j < filled.length; j++) if (filled[j].from < filled[j - 1].to - 1e-9) return filled[j].i;
  return -1;
}

// Цвет породы в колонке — по ключевому слову названия (на трёх языках), иначе нейтральный
const ROCK_COLORS = [
  [/почв|soil|topsoil|tuproq-oʻsimlik/i, "#8b6f47"],
  [/насып|made ground|toʻkma/i, "#a39e93"],
  [/лёсс|лесс|loess|lyoss/i, "#e3c98f"],
  [/кора выветр|weathering crust|nurash poʻsti/i, "#c98b5e"],
  [/гипс|соль|gypsum|salt|gips|tuz/i, "#e9e4f2"],
  [/щебен|дресв|rubble|grus|sheben|dresva/i, "#bfae8f"],
  [/зона дробл|crushed|maydalanish/i, "#9c8f8a"],
  [/суглин|супес|делюв|пролюв|loam|colluv|proluv|qumloq|soz|delyuv|prolyuv/i, "#c9a66b"],
  [/глин|clay|gil/i, "#9aa58c"],
  [/песок|sand\b|qum\b/i, "#f2d98a"],
  [/песчан|sandstone|qumtosh/i, "#e8c66a"],
  [/галеч|гравий|валун|конгломер|gravel|boulder|conglomer|shagʻal|xarsang|konglomer/i, "#d4b483"],
  [/алевр|siltstone|alevrolit/i, "#c8c0a0"],
  [/сланц|shale|schist|slanets/i, "#8a9a8a"],
  [/доломит|dolomit/i, "#b8cde0"],
  [/известн|мергел|limestone|marl|ohaktosh|mergel/i, "#9fc0e0"],
  [/гранит|granit/i, "#e8a6a0"],
  [/диорит|габбро|базальт|diorit|gabbro|basalt|bazalt/i, "#6f7f74"],
  [/кварц|quartz|kvars/i, "#f0f0f0"],
  [/руд|сульфид|\bore\b|sulfid|ruda/i, "#b07a6a"],
];
export function rockColor(name) {
  return ROCK_COLORS.find(([re]) => re.test(name ?? ""))?.[1] ?? "#d0d7de";
}
