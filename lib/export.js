// Выгрузка и печать: оформление по международным стандартам.
//   ISO 8601 — даты (2026-10-24 14:32), ISO 6709 — координаты (41.31234°N 69.24012°E),
//   ISO 216 — форматы листа, ISO 7200 — поля титульного блока,
//   RFC 4180 — CSV, RFC 7946 — GeoJSON, OGC KML 2.2, GPX 1.1.
// Работает и на сервере, и в браузере (кроме downloadText).
import { elementKind, localText, recordRocks } from "./records";
import { needsTrueAz, sortedIntervals, trueAz, wellDepth } from "./record-types";
import { wellLogSvg } from "./well-log-svg";

// Коды EPSG для систем координат записи (r.coords всегда WGS 84, см. lib/datum.js)
import { EPSG } from "./datum";
export { EPSG };

// Листы ISO 216 и Letter (ANSI) — ширина × высота в мм, книжная ориентация
export const PAPERS = { a4: [210, 297], a3: [297, 420], letter: [216, 279] };
export const PAPER_LABELS = { a4: "A4 · 210×297", a3: "A3 · 297×420", letter: "Letter · 216×279" };

// Поля листа по ISO 5457: 20 мм слева под подшивку, 10 мм с остальных сторон
// (снизу больше — там колонтитул с номером листа)
export const MARGINS = { top: 10, right: 10, bottom: 16, left: 20 };

// ---------- Даты (ISO 8601) ----------

// "2026-10-24T14:32" → "2026-10-24 14:32"
export const isoDateTime = (iso) => (iso ? iso.slice(0, 16).replace("T", " ") : "");
export const isoDay = (iso) => (iso ? iso.slice(0, 10) : "");
// "2026-11-29" → "20261129" (для обозначения документа)
export const compactDay = (iso) => isoDay(iso).replaceAll("-", "");

// ---------- Координаты (ISO 6709) ----------

const hemi = (v, pos, neg) => (v >= 0 ? pos : neg);

// 41.31234, 69.24012 → "41.31234°N 69.24012°E"
export function ddText(lat, lon, digits = 5) {
  return `${Math.abs(lat).toFixed(digits)}°${hemi(lat, "N", "S")} ${Math.abs(lon).toFixed(digits)}°${hemi(lon, "E", "W")}`;
}

function dms(v) {
  const a = Math.abs(v);
  let d = Math.floor(a);
  let m = Math.floor((a - d) * 60);
  let s = Math.round(((a - d) * 60 - m) * 600) / 10;
  if (s >= 60) (s = 0), (m += 1);
  if (m >= 60) (m = 0), (d += 1);
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(1).padStart(4, "0")}″`;
}

// 41.31234, 69.24012 → "41°18′44.4″N 69°14′24.4″E"
export const dmsText = (lat, lon) => `${dms(lat)}${hemi(lat, "N", "S")} ${dms(lon)}${hemi(lon, "E", "W")}`;

export const coordText = (c, fmt) => (!c ? "" : fmt === "dms" ? dmsText(c.lat, c.lon) : ddText(c.lat, c.lon));

// Строка ISO 6709 для машин: +41.31234+069.24012+812CRSWGS_84/
export function iso6709(c) {
  const sign = (v, w) => `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(5).padStart(w + 6, "0")}`;
  return `${sign(c.lat, 2)}${sign(c.lon, 3)}${c.alt != null ? `${c.alt < 0 ? "-" : "+"}${Math.abs(c.alt)}` : ""}CRSWGS_84/`;
}

// Охват точек: { w, e, s, n }
export function extentOf(points) {
  if (!points.length) return null;
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  return { w: Math.min(...lons), e: Math.max(...lons), s: Math.min(...lats), n: Math.max(...lats) };
}

// ---------- Обозначение документа (ISO 7200: identification number) ----------

// GN-A-PR-20261129 — отчёт по проекту A; GN-0143-FN-20261129 — полевое описание точки
export function docNumber(kind, id, day) {
  const code = String(id).toUpperCase().replace(/[^A-Z0-9-]+/g, "");
  const base = code.startsWith("GN-") ? code : `GN-${code}`;
  return `${base}-${kind === "project" ? "PR" : "FN"}-${compactDay(day)}`;
}

// Безопасное имя файла
export const fileSafe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim() || "geonote";

// ---------- CSV (RFC 4180) ----------

const cell = (v) => {
  if (v == null) return "";
  const s = String(v);
  return /[",\r\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

// BOM — чтобы Excel открыл UTF-8 с кириллицей без настройки
export const toCsv = (rows) => `﻿${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;

// ctx = { lang, types, projectLabel(id), nameOf(id) }
const rockName = (r, lang) => recordRocks(r).map((x) => localText(x.name, lang).trim()).filter(Boolean).join(" · ") || localText(r.rock, lang);

export function pointsRows(records, ctx) {
  const { lang } = ctx;
  return [
    [
      "id", "date", "type", "project", "author", "lat", "lon", "alt_m", "acc_m", "epsg", "iso6709", "datum_src", "lat_src", "lon_src",
      "place", "rock", "unit", "measurements", "samples", "photos", "summary",
      // Замер
      "instrument", "az_ref", "declination_deg",
      // Скважина
      "well_no", "drill_method", "diameter_mm", "inclination_deg", "azimuth_deg", "depth_plan_m", "depth_m", "water_found_m", "water_level_m", "intervals",
    ],
    ...records.map((r) => [
      r.id,
      isoDateTime(r.date),
      ctx.types[r.type] ?? r.type,
      ctx.projectLabel(r.project),
      ctx.nameOf(r.author),
      r.coords?.lat,
      r.coords?.lon,
      r.coords?.alt,
      r.coords?.acc,
      r.coords ? EPSG.wgs84 : "",
      r.coords ? iso6709(r.coords) : "",
      // В какой системе геолог ввёл координаты и исходные числа (если не WGS 84)
      r.coords ? (r.datum ?? "wgs84") : "",
      r.coordsSrc?.lat ?? "",
      r.coordsSrc?.lon ?? "",
      localText(r.place, lang),
      rockName(r, lang),
      localText(r.unit, lang),
      r.measurements.length,
      r.samples.length,
      r.photos.length,
      localText(r.summary, lang),
      r.instrument ?? "",
      r.azRef ?? "",
      r.declination ?? "",
      r.wellNo ?? "",
      r.drillMethod ?? "",
      r.diameter ?? "",
      r.incl ?? "",
      r.wellAz ?? "",
      r.depthPlan ?? "",
      r.type === "well" ? wellDepth(r) ?? "" : "",
      r.waterFound ?? "",
      r.waterLevel ?? "",
      r.type === "well" ? sortedIntervals(r).length : "",
    ]),
  ];
}

export const pointsCsv = (records, ctx) => toCsv(pointsRows(records, ctx));

// Азимуты — как записаны; если они магнитные и склонение известно, рядом — истинный
export function measurementsRows(records) {
  return [
    ["record", "date", "lat", "lon", "element", "kind", "dip_direction", "dip", "quality", "note", "az_ref", "declination_deg", "true_dip_direction"],
    ...records.flatMap((r) =>
      r.measurements.map((m) => [
        r.id, isoDateTime(r.date), r.coords?.lat, r.coords?.lon, m.el, elementKind(m.el), m.az, m.dip, m.quality, m.note,
        r.azRef ?? "",
        r.declination ?? "",
        needsTrueAz(r) && m.az != null ? Math.round(trueAz(m.az, r.declination) * 10) / 10 : "",
      ]),
    ),
  ];
}

export const measurementsCsv = (records) => toCsv(measurementsRows(records));

// Образцы всех записей — ведомость для лаборатории
export function samplesRows(records, ctx) {
  const { lang } = ctx;
  return [
    ["sample", "record", "record_type", "date", "project", "lat", "lon", "kind", "method", "analysis", "status", "weight_kg", "channel_length_m", "from_m", "to_m", "lab", "result", "note"],
    ...records.flatMap((r) =>
      r.samples.map((s) => [
        s.id, r.id, r.type, isoDateTime(r.date), ctx.projectLabel(r.project), r.coords?.lat, r.coords?.lon,
        s.kind, s.method ?? "", s.analysis, s.status ?? "", s.weight ?? "", s.length ?? "", s.from ?? "", s.to ?? "",
        localText(s.lab, lang), localText(s.result, lang), localText(s.note, lang),
      ]),
    ),
  ];
}

export const samplesCsv = (records, ctx) => toCsv(samplesRows(records, ctx));

// Разрез скважин: интервалы сверху вниз. Колонки как в таблицах литологии программ
// для скважин (hole_id, from, to): вместе с points.csv (устья) их можно загрузить туда.
export function intervalsRows(records, ctx) {
  const { lang } = ctx;
  return [
    ["hole_id", "well_no", "project", "lat", "lon", "alt_m", "from_m", "to_m", "thickness_m", "rock", "description", "recovery_pct"],
    ...records.flatMap((r) =>
      sortedIntervals(r).map((x) => [
        r.id, r.wellNo ?? "", ctx.projectLabel(r.project), r.coords?.lat, r.coords?.lon, r.coords?.alt,
        x.from, x.to, Math.round((x.to - x.from) * 100) / 100,
        localText(x.rock, lang), localText(x.desc, lang), x.recovery ?? "",
      ]),
    ),
  ];
}

export const intervalsCsv = (records, ctx) => toCsv(intervalsRows(records, ctx));

// ---------- GeoJSON (RFC 7946) ----------

function pointProps(r, ctx) {
  const { lang } = ctx;
  return {
    id: r.id,
    date: r.date,
    type: r.type,
    project: ctx.projectLabel(r.project),
    author: ctx.nameOf(r.author),
    place: localText(r.place, lang),
    rock: rockName(r, lang),
    unit: localText(r.unit, lang),
    summary: localText(r.summary, lang),
    alt_m: r.coords?.alt ?? null,
    acc_m: r.coords?.acc ?? null,
    measurements: r.measurements.map((m) => ({ el: m.el, az: m.az, dip: m.dip, quality: m.quality })),
    samples: r.samples.map((s) => ({
      id: s.id,
      kind: s.kind,
      analysis: s.analysis,
      method: s.method ?? null,
      weight_kg: s.weight ?? null,
      from_m: s.from ?? null,
      to_m: s.to ?? null,
      status: s.status ?? null,
      length_m: s.length ?? null,
      lab: localText(s.lab, lang) || null,
      result: localText(s.result, lang) || null,
    })),
    ...(r.type === "attitude" && { instrument: r.instrument ?? null, az_ref: r.azRef ?? null, declination_deg: r.declination ?? null }),
    ...(r.type === "well" && {
      well_no: r.wellNo ?? null,
      drill_method: r.drillMethod ?? null,
      diameter_mm: r.diameter ?? null,
      inclination_deg: r.incl ?? null,
      azimuth_deg: r.wellAz ?? null,
      depth_plan_m: r.depthPlan ?? null,
      depth_m: wellDepth(r),
      water_found_m: r.waterFound ?? null,
      water_level_m: r.waterLevel ?? null,
      intervals: sortedIntervals(r).map((x) => ({ from_m: x.from, to_m: x.to, rock: localText(x.rock, lang), description: localText(x.desc, lang) || null, recovery_pct: x.recovery ?? null })),
    }),
  };
}

// Маршруты с треком (линия [[lat, lon]…])
const tracked = (records) => records.filter((r) => r.type === "route" && r.track?.length >= 2);

// RFC 7946 требует WGS 84 — r.coords уже в WGS 84; для точек, введённых в СК-42,
// в свойствах — исходный датум и числа (datum, lat_src, lon_src)
export function toGeoJson(records, ctx, area = null, name = "") {
  const features = records
    .filter((r) => r.coords)
    .map((r) => ({
      type: "Feature",
      id: r.id,
      geometry: { type: "Point", coordinates: r.coords.alt != null ? [r.coords.lon, r.coords.lat, r.coords.alt] : [r.coords.lon, r.coords.lat] },
      properties: {
        ...pointProps(r, ctx),
        datum: r.datum ?? "wgs84",
        ...(r.coordsSrc ? { lat_src: r.coordsSrc.lat, lon_src: r.coordsSrc.lon } : {}),
      },
    }));
  // Треки маршрутов — линиями (точки маршрута — отдельные объекты выше)
  for (const r of tracked(records)) {
    features.push({
      type: "Feature",
      id: `${r.id}-track`,
      geometry: { type: "LineString", coordinates: r.track.map(([lat, lon]) => [lon, lat]) },
      properties: { id: r.id, kind: "route-track", type: r.type, route_no: r.routeNo ?? null, date: r.date, end_date: r.endDate ?? null, length_km: r.trackKm ?? null, project: ctx.projectLabel(r.project) },
    });
  }
  if (area?.geometry) features.unshift({ type: "Feature", id: "area", geometry: area.geometry, properties: { kind: "work-area", name, km2: Number(area.km2?.toFixed(3)) } });
  return JSON.stringify({ type: "FeatureCollection", name, features }, null, 2);
}

// ---------- KML 2.2 и GPX 1.1 ----------

const xml = (s) => String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

function describe(r, ctx) {
  const p = pointProps(r, ctx);
  // Скважина: номер и глубина, затем разрез «0–0,4 почвенный слой; …»
  const well =
    r.type === "well"
      ? [
          [p.well_no, p.depth_m != null && `${p.depth_m} m`].filter(Boolean).join(" · "),
          p.intervals.map((x) => `${x.from_m}–${x.to_m} m ${x.rock}`).join("; "),
        ]
      : [];
  return [...well, r.type === "well" ? null : p.rock, p.place, r.measurements.map((m) => `${m.el} ${m.az ?? "—"}/${m.dip ?? "—"}`).join(", "), p.summary].filter(Boolean).join("\n");
}

export function toKml(records, ctx, area = null, name = "Geo-Note") {
  const pts = records.filter((r) => r.coords);
  const ring = (c) => c.map(([lon, lat]) => `${lon},${lat},0`).join(" ");
  const polys =
    area?.geometry?.type === "Polygon" ? [area.geometry.coordinates] : area?.geometry?.type === "MultiPolygon" ? area.geometry.coordinates : [];
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${xml(name)}</name>
<Style id="track"><LineStyle><color>ff2e22cf</color><width>3</width></LineStyle></Style>
<Style id="area"><LineStyle><color>ff8939bf</color><width>2</width></LineStyle><PolyStyle><color>338939bf</color></PolyStyle></Style>
${polys
  .map(
    ([outer, ...holes]) => `<Placemark><name>${xml(name)}</name><styleUrl>#area</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(outer)}</coordinates></LinearRing></outerBoundaryIs>${holes
      .map((h) => `<innerBoundaryIs><LinearRing><coordinates>${ring(h)}</coordinates></LinearRing></innerBoundaryIs>`)
      .join("")}</Polygon></Placemark>`,
  )
  .join("\n")}
${tracked(records)
  .map(
    (r) => `<Placemark><name>${xml(r.routeNo || r.id)}</name><styleUrl>#track</styleUrl><LineString><tessellate>1</tessellate><coordinates>${r.track.map(([lat, lon]) => `${lon},${lat},0`).join(" ")}</coordinates></LineString></Placemark>`,
  )
  .join("\n")}
${pts
  .map(
    (r) => `<Placemark><name>${xml(r.id)}</name><TimeStamp><when>${xml(r.date.slice(0, 16))}:00</when></TimeStamp><description>${xml(describe(r, ctx))}</description><Point><coordinates>${r.coords.lon},${r.coords.lat},${r.coords.alt ?? 0}</coordinates></Point></Placemark>`,
  )
  .join("\n")}
</Document>
</kml>
`;
}

export function toGpx(records, ctx, name = "Geo-Note") {
  const pts = records.filter((r) => r.coords);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Geo-Note" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${xml(name)}</name></metadata>
${pts
  .map(
    (r) => `<wpt lat="${r.coords.lat}" lon="${r.coords.lon}">${r.coords.alt != null ? `<ele>${r.coords.alt}</ele>` : ""}<time>${xml(r.date.slice(0, 16))}:00</time><name>${xml(r.id)}</name><desc>${xml(describe(r, ctx))}</desc><type>${xml(ctx.types[r.type] ?? r.type)}</type></wpt>`,
  )
  .join("\n")}
${tracked(records)
  .map((r) => `<trk><name>${xml(r.routeNo || r.id)}</name><trkseg>${r.track.map(([lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"/>`).join("")}</trkseg></trk>`)
  .join("\n")}
</gpx>
`;
}

// ---------- Скачивание ----------

export function downloadText(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Форматы данных: расширение, MIME, построитель. payload = { records, ctx, area, name, raw }
export const DATA_FORMATS = {
  csv: { ext: "csv", mime: "text/csv;charset=utf-8", build: (p) => pointsCsv(p.records, p.ctx) },
  csvMeasurements: { ext: "measurements.csv", mime: "text/csv;charset=utf-8", build: (p) => measurementsCsv(p.records) },
  csvSamples: { ext: "samples.csv", mime: "text/csv;charset=utf-8", when: (rs) => rs.some((r) => r.samples.length), build: (p) => samplesCsv(p.records, p.ctx) },
  csvIntervals: { ext: "intervals.csv", mime: "text/csv;charset=utf-8", when: (rs) => rs.some((r) => sortedIntervals(r).length), build: (p) => intervalsCsv(p.records, p.ctx) },
  // Колонка одной скважины (форма экспорта записи); ctx.well — словарь record.well
  svgLog: {
    ext: "log.svg",
    mime: "image/svg+xml",
    when: (rs, kind) => kind === "record" && rs.length === 1 && rs[0].type === "well" && sortedIntervals(rs[0]).length > 0,
    build: (p) => wellLogSvg(p.records[0], { lang: p.ctx.lang, w: p.ctx.well }),
  },
  geojson: { ext: "geojson", mime: "application/geo+json", geo: true, build: (p) => toGeoJson(p.records, p.ctx, p.area, p.name) },
  kml: { ext: "kml", mime: "application/vnd.google-earth.kml+xml", geo: true, build: (p) => toKml(p.records, p.ctx, p.area, p.name) },
  gpx: { ext: "gpx", mime: "application/gpx+xml", geo: true, build: (p) => toGpx(p.records, p.ctx, p.name) },
  // Двоичные форматы: buildBlob → Promise<{ blob, filename }> (lib/vector-export)
  kmz: { ext: "kmz", geo: true, buildBlob: async (p) => (await vx()).exportVector(recordsFc(p), "kmz", { name: p.name, file: p.file }) },
  xlsx: {
    ext: "xlsx",
    buildBlob: async (p) => {
      const sheets = [
        { name: "points", rows: pointsRows(p.records, p.ctx) },
        { name: "measurements", rows: measurementsRows(p.records) },
        ...(p.records.some((r) => r.samples.length) ? [{ name: "samples", rows: samplesRows(p.records, p.ctx) }] : []),
        ...(p.records.some((r) => sortedIntervals(r).length) ? [{ name: "intervals", rows: intervalsRows(p.records, p.ctx) }] : []),
      ];
      return (await vx()).exportVector(recordsFc(p), "xlsx", { name: p.name, file: p.file, sheets });
    },
  },
  shp: { ext: "shp.zip", geo: true, crs: ["wgs84", "utm", "gk"], buildBlob: async (p) => (await vx()).exportVector(flatFc(p), "shp", { name: p.name, file: p.file, crs: p.crs }) },
  dxf: {
    ext: "dxf",
    geo: true,
    crs: ["utm", "gk"],
    buildBlob: async (p) =>
      (await vx()).exportVector(flatFc(p), "dxf", { name: p.name, file: p.file, crs: p.crs, layerOf: (f) => f.properties.kind === "work-area" ? "area" : f.properties.type ?? "points", labelField: "id" }),
  },
  json: { ext: "json", mime: "application/json", build: (p) => JSON.stringify({ format: "geonote-export", version: 1, exportedAt: p.at, ...p.raw }, null, 2) },
};

// Записи → объекты для двоичных форматов (как в GeoJSON: точки, треки, район работ)
const vx = () => import("./vector-export");
const recordsFc = (p) => JSON.parse(toGeoJson(p.records, p.ctx, p.area, p.name));
// Для таблиц атрибутов (.dbf, DXF) — вложенные списки строкой, тип записи — подписью
function flatFc(p) {
  const fc = recordsFc(p);
  return {
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: Object.fromEntries(
        Object.entries(f.properties).map(([k, v]) => [
          k,
          k === "measurements" ? (v ?? []).map((m) => `${m.el} ${m.az ?? "—"}/${m.dip ?? "—"}`).join("; ") : k === "samples" ? (v ?? []).map((x) => x.id).join("; ") : k === "intervals" ? (v ?? []).length : v,
        ])
      ),
    })),
  };
}

// ---------- Параметры печатного документа (в адресе страницы печати) ----------

// Разделы по порядку. Полевые описания всех точек в отчёте по проекту и файлы — по желанию.
export const PRINT_SECTIONS = {
  record: ["station", "rock", "structure", "sampleList", "photos", "sketches", "summary", "signatures"],
  project: ["passport", "area", "register", "measurements", "samples", "tasks", "members", "files", "records", "metadata", "signatures"],
};
const DEFAULT_OFF = { record: [], project: ["files", "records"] };
export const defaultSections = (kind) => PRINT_SECTIONS[kind].filter((s) => !DEFAULT_OFF[kind].includes(s));

export const DOC_STATUSES = ["draft", "issued", "approved"];

export function printQuery(o) {
  const q = new URLSearchParams({ s: o.sections.join(","), paper: o.paper, orient: o.orient, coord: o.coord, map: o.map, rev: o.rev, st: o.status, d: o.date });
  for (const k of ["by", "chk", "appr"]) if (o[k]?.trim()) q.set(k, o[k].trim());
  return q.toString();
}

const oneOf = (v, list, def) => (list.includes(v) ? v : def);

export function readPrintOptions(sp, kind) {
  const s = sp.get("s");
  return {
    sections: s == null ? defaultSections(kind) : PRINT_SECTIONS[kind].filter((x) => s.split(",").includes(x)),
    paper: oneOf(sp.get("paper"), Object.keys(PAPERS), "a4"),
    orient: oneOf(sp.get("orient"), ["portrait", "landscape"], "portrait"),
    coord: oneOf(sp.get("coord"), ["dd", "dms"], "dd"),
    // Подложка схемы: "none" | стандартная (lib/basemap-store) | "xyz:<id своей карты>"
    map: /^(none|scheme|satellite|topo|geology|xyz:[\w-]{1,64})$/.test(sp.get("map") ?? "") ? sp.get("map") : "none",
    rev: (sp.get("rev") || "A").slice(0, 8),
    status: oneOf(sp.get("st"), DOC_STATUSES, "draft"),
    date: /^\d{4}-\d{2}-\d{2}$/.test(sp.get("d") ?? "") ? sp.get("d") : "",
    by: (sp.get("by") ?? "").slice(0, 80),
    chk: (sp.get("chk") ?? "").slice(0, 80),
    appr: (sp.get("appr") ?? "").slice(0, 80),
  };
}
