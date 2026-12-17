// Геоданные для страницы «Карта»: разбор файлов импорта в GeoJSON,
// подсчёт объектов, форматы координат. Работает только в браузере (DOMParser).

// Что читает веб-версия (formatOf → ключ). "img" — сканы JPG/PNG/PDF, "shp" — .zip или .shp+.dbf
export const SUPPORTED = ["geojson", "kml", "kmz", "gpx", "csv", "xlsx", "shp", "dxf", "tif", "img", "mbtiles"];
// Векторные форматы (для района работ и т. п.)
export const VECTOR_FORMATS = ["geojson", "kml", "kmz", "gpx", "csv", "xlsx", "shp", "dxf"];
// Нужна конвертация в другой программе
export const UNSUPPORTED = ["xls", "dwg"];
export const MAX_FILE_MB = 10;
// Что выбирается в окне файла
export const ACCEPT =
  ".geojson,.json,.kml,.kmz,.gpx,.csv,.txt,.xlsx,.xls,.zip,.shp,.shx,.dbf,.prj,.cpg,.dxf,.tif,.tiff,.tfw,.jpg,.jpeg,.png,.webp,.gif,.bmp,.pdf,.jgw,.pgw,.wld,.aux.xml,.mbtiles";

export function formatOf(name) {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "json" || ext === "geojson") return "geojson";
  if (ext === "kml") return "kml";
  if (ext === "kmz") return "kmz";
  if (ext === "gpx") return "gpx";
  if (ext === "csv" || ext === "txt") return "csv";
  if (ext === "zip" || ext === "shp" || ext === "dbf" || ext === "shx") return "shp";
  if (ext === "tif" || ext === "tiff" || ext === "geotiff" || ext === "gtiff") return "tif";
  if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "pdf"].includes(ext)) return "img";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  return ext;
}

export class ImportError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

// ---------- Разбор ----------

// Возвращает { data: FeatureCollection, columns? } или бросает ImportError
export function parseFile(text, format, opts = {}) {
  if (format === "geojson") return { data: parseGeoJSON(text) };
  if (format === "kml") return { data: parseKML(text) };
  if (format === "gpx") return { data: parseGPX(text) };
  if (format === "csv") return parseCSV(text, opts);
  throw new ImportError("unsupported");
}

function parseGeoJSON(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    throw new ImportError("badFile");
  }
  let features;
  if (v?.type === "FeatureCollection") features = v.features ?? [];
  else if (v?.type === "Feature") features = [v];
  else if (v?.type && v.coordinates) features = [{ type: "Feature", properties: {}, geometry: v }];
  else throw new ImportError("badFile");
  // Координаты вне диапазона градусов (UTM и т. п.) пересчитывает окно импорта (lib/crs.js)
  return collection(features.map((f) => ({ type: "Feature", properties: f.properties ?? {}, geometry: f.geometry ?? null })));
}

function xml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new ImportError("badFile");
  return doc;
}

// getElementsByTagName без учёта пространства имён (kml:Placemark и Placemark)
const tags = (el, name) => [...el.getElementsByTagNameNS("*", name)];
const childText = (el, name) => tags(el, name)[0]?.textContent.trim() ?? "";

const kmlCoords = (s) =>
  s
    .trim()
    .split(/\s+/)
    .map((p) => p.split(",").map(Number))
    .filter((c) => c.length >= 2 && c.every(Number.isFinite))
    .map(([lon, lat, alt]) => (alt != null ? [lon, lat, alt] : [lon, lat]));

function kmlGeometry(el) {
  const parts = [];
  for (const p of tags(el, "Point")) parts.push({ type: "Point", coordinates: kmlCoords(childText(p, "coordinates"))[0] });
  for (const l of tags(el, "LineString")) parts.push({ type: "LineString", coordinates: kmlCoords(childText(l, "coordinates")) });
  for (const pg of tags(el, "Polygon")) {
    const outer = tags(pg, "outerBoundaryIs")[0];
    const rings = [outer, ...tags(pg, "innerBoundaryIs")].filter(Boolean).map((b) => kmlCoords(childText(b, "coordinates")));
    parts.push({ type: "Polygon", coordinates: rings });
  }
  const ok = parts.filter((g) => g.coordinates?.length);
  if (!ok.length) return null;
  return ok.length === 1 ? ok[0] : { type: "GeometryCollection", geometries: ok };
}

function parseKML(text) {
  const doc = xml(text);
  const features = tags(doc, "Placemark").map((pm) => {
    const properties = {};
    const name = [...pm.children].find((c) => c.localName === "name")?.textContent.trim();
    if (name) properties.name = name;
    const desc = [...pm.children].find((c) => c.localName === "description")?.textContent.trim();
    if (desc) properties.description = desc;
    for (const d of tags(pm, "Data")) properties[d.getAttribute("name")] = childText(d, "value");
    for (const d of tags(pm, "SimpleData")) properties[d.getAttribute("name")] = d.textContent.trim();
    return { type: "Feature", properties, geometry: kmlGeometry(pm) };
  });
  if (!features.length) throw new ImportError("empty");
  return collection(features);
}

const gpxPt = (p) => {
  const c = [Number(p.getAttribute("lon")), Number(p.getAttribute("lat"))];
  const ele = childText(p, "ele");
  return ele ? [...c, Number(ele)] : c;
};

function parseGPX(text) {
  const doc = xml(text);
  const features = [];
  for (const w of tags(doc, "wpt")) {
    const name = childText(w, "name");
    features.push({ type: "Feature", properties: name ? { name } : {}, geometry: { type: "Point", coordinates: gpxPt(w) } });
  }
  for (const trk of tags(doc, "trk")) {
    const segs = tags(trk, "trkseg").map((s) => tags(s, "trkpt").map(gpxPt)).filter((s) => s.length > 1);
    if (!segs.length) continue;
    const name = [...trk.children].find((c) => c.localName === "name")?.textContent.trim();
    features.push({
      type: "Feature",
      properties: name ? { name } : {},
      geometry: segs.length === 1 ? { type: "LineString", coordinates: segs[0] } : { type: "MultiLineString", coordinates: segs },
    });
  }
  for (const rte of tags(doc, "rte")) {
    const pts = tags(rte, "rtept").map(gpxPt);
    if (pts.length < 2) continue;
    const name = childText(rte, "name");
    features.push({ type: "Feature", properties: name ? { name } : {}, geometry: { type: "LineString", coordinates: pts } });
  }
  if (!features.length) throw new ImportError("empty");
  return collection(features);
}

// Разделитель — тот, которого больше в первой строке
function splitCSV(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0] ?? "";
  const sep = [";", ",", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const row = (line) => {
    const out = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (q && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (ch === sep && !q) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  return { columns: row(head), rows: lines.slice(1).map(row) };
}

const LAT_NAMES = ["lat", "latitude", "y", "широта", "kenglik", "northing", "north", "север", "n"];
const LON_NAMES = ["lon", "lng", "long", "longitude", "x", "долгота", "uzunlik", "easting", "east", "восток", "e"];
export const guessColumn = (columns, names) => columns.find((c) => names.includes(c.toLowerCase().trim())) ?? "";
export const guessLat = (columns) => guessColumn(columns, LAT_NAMES);
export const guessLon = (columns) => guessColumn(columns, LON_NAMES);

const num = (s) => {
  const n = Number(String(s).replace(",", "."));
  return s !== "" && Number.isFinite(n) ? n : null;
};

// Таблица → точки по столбцам широты / долготы (или Y / X в проекции — пересчёт потом)
export function tableToFc(columns, rows, { latCol, lonCol } = {}) {
  const lat = latCol ?? guessLat(columns);
  const lon = lonCol ?? guessLon(columns);
  const li = columns.indexOf(lat);
  const oi = columns.indexOf(lon);
  const features = rows.map((r) => {
    const properties = Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ""]));
    const y = li >= 0 ? num(r[li]) : null;
    const x = oi >= 0 ? num(r[oi]) : null;
    const ok = x != null && y != null;
    return { type: "Feature", properties, geometry: ok ? { type: "Point", coordinates: [x, y] } : null };
  });
  return { data: collection(features), columns, latCol: lat, lonCol: lon };
}

function parseCSV(text, opts = {}) {
  const { columns, rows } = splitCSV(text);
  if (!columns.length || !rows.length) throw new ImportError("empty");
  return { ...tableToFc(columns, rows, opts), rows };
}

const collection = (features) => ({ type: "FeatureCollection", features });

function firstCoord(g) {
  if (!g) return null;
  if (g.type === "GeometryCollection") return firstCoord(g.geometries?.[0]);
  let c = g.coordinates;
  while (Array.isArray(c?.[0])) c = c[0];
  return Array.isArray(c) && c.length >= 2 ? c : null;
}

// ---------- Сведения об объектах ----------

const kindOf = (type) => (/Point/.test(type) ? "points" : /Line/.test(type) ? "lines" : /Polygon/.test(type) ? "polygons" : "other");

// { points, lines, polygons, empty, total, lengthKm, fields }
export function stats(fc) {
  const s = { points: 0, lines: 0, polygons: 0, empty: 0, total: fc.features.length, lengthKm: 0, fields: [] };
  const fields = new Set();
  const walk = (g) => {
    if (g.type === "GeometryCollection") return g.geometries.forEach(walk);
    const k = kindOf(g.type);
    if (k !== "other") s[k]++;
    if (g.type === "LineString") s.lengthKm += lineKm(g.coordinates);
    if (g.type === "MultiLineString") g.coordinates.forEach((l) => (s.lengthKm += lineKm(l)));
  };
  for (const f of fc.features) {
    Object.keys(f.properties ?? {}).forEach((k) => fields.add(k));
    if (!f.geometry) s.empty++;
    else walk(f.geometry);
  }
  s.fields = [...fields];
  return s;
}

// Основной тип геометрии слоя — для подписи «214 линий»
export const mainKind = (s) => (["points", "lines", "polygons"].map((k) => [k, s[k]]).sort((a, b) => b[1] - a[1])[0] ?? ["points", 0])[0];

export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export const lineKm = (coords) => coords.slice(1).reduce((s, c, i) => s + distanceM(coords[i], c), 0) / 1000;

// Длина объекта (линии) в км или null
export function featureLengthKm(f) {
  const g = f.geometry;
  if (g?.type === "LineString") return lineKm(g.coordinates);
  if (g?.type === "MultiLineString") return g.coordinates.reduce((s, l) => s + lineKm(l), 0);
  return null;
}

// Точка объекта для записи: сама точка или первая вершина
export const featurePoint = (f) => {
  const c = firstCoord(f.geometry);
  return c ? { lat: c[1], lon: c[0] } : null;
};

// Поле подписи: «name», «название» … или первое текстовое
export function guessLabelField(fields) {
  const pref = ["name", "название", "nomi", "title", "id"];
  return fields.find((f) => pref.includes(f.toLowerCase())) ?? fields[0] ?? "";
}

// ---------- Форматы координат ----------

export function dms(v, pos, neg) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const s = ((a - d) * 60 - m) * 60;
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(1).padStart(4, "0")}″${v >= 0 ? pos : neg}`;
}

// WGS 84 → UTM (формулы Крюгера, точность ~1 мм в пределах зоны)
export function toUtm(lat, lon) {
  const zone = Math.floor((lon + 180) / 6) + 1;
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const rad = Math.PI / 180;
  const phi = lat * rad;
  const lam = (lon - (zone * 6 - 183)) * rad;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * lam;
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const x = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  let y =
    k0 *
    (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));
  if (lat < 0) y += 10000000;
  return { zone, hemi: lat >= 0 ? "N" : "S", x, y };
}

// UTM → WGS 84 (обратные формулы Крюгера); x — восточное смещение, y — северное
export function fromUtm(x, y, zone, hemi = "N") {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const xx = x - 500000;
  const yy = hemi === "S" ? y - 10000000 : y;
  const mu = yy / k0 / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const N1 = a / Math.sqrt(1 - e2 * sin1 ** 2);
  const T1 = tan1 ** 2;
  const C1 = ep2 * cos1 ** 2;
  const R1 = (a * (1 - e2)) / (1 - e2 * sin1 ** 2) ** 1.5;
  const D = xx / (N1 * k0);
  const lat =
    phi1 -
    ((N1 * tan1) / R1) *
      (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon = (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / cos1;
  return { lat: (lat * 180) / Math.PI, lon: zone * 6 - 183 + (lon * 180) / Math.PI };
}

export function coordText(lat, lon, mode) {
  if (mode === "dms") return `${dms(lat, "N", "S")} ${dms(lon, "E", "W")}`;
  if (mode === "utm") {
    const u = toUtm(lat, lon);
    return `${u.zone}${u.hemi} ${Math.round(u.x)} E ${Math.round(u.y)} N`;
  }
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

// Численный масштаб экрана: 1 : N при 96 dpi, округлённый до «красивого» числа
export function scaleDenominator(lat, zoom) {
  const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (zoom + 8);
  const n = mpp / 0.000264583;
  const p = 10 ** Math.floor(Math.log10(n));
  const nice = [1, 2, 2.5, 5, 10].map((k) => k * p).reduce((best, v) => (Math.abs(v - n) < Math.abs(best - n) ? v : best));
  return Math.round(nice);
}

// Скачивание GeoJSON — без сервера, через ссылку на Blob
export function downloadGeoJSON(name, fc) {
  const blob = new Blob([JSON.stringify(fc, null, 2)], { type: "application/geo+json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[\\/:*?"<>|]+/g, "_")}.geojson`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Цвета слоёв «Данные проекта» — по типу записи (как в макете)
export const TYPE_COLORS = { outcrop: "#1e9650", attitude: "#2f6fdb", sample: "#d97706", well: "#8250df", route: "#cf222e" };

// Азимут падения первого планарного замера (S0/S1/S2) — для знака залегания на карте
export const planarAz = (r) => r.measurements?.find((m) => /^S/.test(m.el) && m.az != null)?.az ?? null;

// Запись → точка для карты (components/map/LeafletMap)
export const recordPoint = (r) => ({ id: r.id, type: r.type, lat: r.coords.lat, lon: r.coords.lon, color: TYPE_COLORS[r.type] ?? "#1e9650", az: planarAz(r) });
