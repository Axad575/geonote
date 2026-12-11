// Маршруты: запись типа "route" и её точки наблюдения.
//
// Запись маршрута: routeNo ("М-7"), date — начало, endDate — окончание, crew, goal, weather,
//   track — линия [[lat, lon]…] в WGS 84 (или null), trackKm — длина (по треку или вручную),
//   coords — начало трека (для карты, списков и поиска).
// Точка маршрута — обычная запись любого другого типа с routeId (id записи маршрута),
//   routePoint (номер точки: 1, 2, …) и interval — описанием пути от предыдущей точки.
import { fill } from "./i18n/fill";
import { distanceM } from "./records";

export const isRoute = (r) => r?.type === "route";

// Точки маршрута по порядку номеров (без номера — в конце, по времени)
export function routePoints(records, routeId) {
  return records
    .filter((x) => x.routeId === routeId && x.id !== routeId)
    .sort((a, b) => (a.routePoint ?? 1e9) - (b.routePoint ?? 1e9) || a.date.localeCompare(b.date));
}

export const nextPointNo = (records, routeId) => routePoints(records, routeId).reduce((m, x) => Math.max(m, x.routePoint ?? 0), 0) + 1;

// Номер нового маршрута в проекте: М-7 → М-8 (по числу в конце номера)
export function nextRouteNo(records, project, tpl) {
  const max = records
    .filter((x) => isRoute(x) && x.project === project)
    .reduce((m, x) => Math.max(m, Number(/(\d+)\s*$/.exec(x.routeNo ?? "")?.[1] ?? 0)), 0);
  return fill(tpl, { n: max + 1 });
}

// «М-7» — номер маршрута или id записи, если номера нет
export const routeLabel = (route) => route?.routeNo || route?.id || "";
export const pointLabel = (n, t) => (n == null ? "—" : fill(t.route.pointTpl, { n }));

// Длина линии [[lat, lon]…], м
export function lineLengthM(line) {
  if (!line || line.length < 2) return 0;
  let m = 0;
  for (let i = 1; i < line.length; i++) m += distanceM({ lat: line[i - 1][0], lon: line[i - 1][1] }, { lat: line[i][0], lon: line[i][1] });
  return m;
}

// Длина в км с точностью до метра — чтобы округление при показе совпадало с расстояниями
export const kmOf = (line) => Math.round(lineLengthM(line)) / 1000;

// Линия маршрута для карты: трек, а если его нет — точки по порядку
export function routeLine(route, points) {
  if (route.track?.length >= 2) return route.track;
  const pts = points.filter((p) => p.coords).map((p) => [p.coords.lat, p.coords.lon]);
  return pts.length >= 2 ? pts : null;
}

// Трек из точек маршрута (кнопка «Собрать по точкам»)
export const trackFromPoints = (points) => points.filter((p) => p.coords).map((p) => [p.coords.lat, p.coords.lon]);

// Длинные треки GPS (тысячи вершин) прореживаем — запись хранится целиком в одной строке базы
export function thin(line, max = 2000) {
  if (line.length <= max) return line;
  const step = (line.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => line[Math.round(i * step)]);
}

const valid = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

// Трек из файла GPX, KML или GeoJSON → [[lat, lon]…] или null.
// GPX: trkpt, иначе rtept, иначе wpt. KML: все LineString и gx:Track по порядку.
// GeoJSON: LineString / MultiLineString, иначе точки по порядку.
export function parseTrack(text, name = "") {
  const ext = name.toLowerCase().split(".").pop();
  let line = [];
  if (ext === "geojson" || ext === "json" || /^\s*[{[]/.test(text)) {
    let gj;
    try {
      gj = JSON.parse(text);
    } catch {
      return null;
    }
    const geoms = gj.type === "FeatureCollection" ? gj.features.map((f) => f.geometry) : gj.type === "Feature" ? [gj.geometry] : [gj];
    const lines = geoms.filter(Boolean).flatMap((g) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []));
    const coords = lines.length ? lines.flat() : geoms.filter((g) => g?.type === "Point").map((g) => g.coordinates);
    line = coords.map((c) => [Number(c[1]), Number(c[0])]);
  } else {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) return null;
    const byTag = (tag) => [...doc.getElementsByTagNameNS("*", tag)];
    if (ext === "gpx" || byTag("gpx").length) {
      const pts = [byTag("trkpt"), byTag("rtept"), byTag("wpt")].find((x) => x.length) ?? [];
      line = pts.map((p) => [Number(p.getAttribute("lat")), Number(p.getAttribute("lon"))]);
    } else {
      // KML: <coordinates>lon,lat[,alt] …</coordinates> внутри LineString; gx:coord — "lon lat alt"
      for (const ls of byTag("LineString")) {
        const c = ls.getElementsByTagNameNS("*", "coordinates")[0]?.textContent ?? "";
        for (const tuple of c.trim().split(/\s+/)) {
          const [lon, lat] = tuple.split(",").map(Number);
          line.push([lat, lon]);
        }
      }
      if (!line.length) {
        for (const g of byTag("coord")) {
          const [lon, lat] = g.textContent.trim().split(/\s+/).map(Number);
          line.push([lat, lon]);
        }
      }
    }
  }
  line = line.filter(([lat, lon]) => valid(lat, lon)).map(([lat, lon]) => [Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6]);
  return line.length >= 2 ? thin(line) : null;
}

// Продолжительность маршрута: "2026-10-21T09:40" … "2026-10-21T17:30" → минуты
export function durationMin(from, to) {
  if (!from || !to) return null;
  const m = (new Date(to) - new Date(from)) / 60000;
  return Number.isFinite(m) && m > 0 ? Math.round(m) : null;
}

export function durationText(min, t) {
  if (min == null) return null;
  const h = Math.floor(min / 60);
  return fill(t.route.duration, { h, m: String(min % 60).padStart(2, "0") });
}

// ---------- Точки в форме маршрута ----------
// Строка редактора: { id, recId (id записи или null для новой), type, lat, lon, rock, interval }
// lat/lon — строки полей ввода (WGS 84)
let rowSeq = 0;
export const rowId = () => `rp${Date.now().toString(36)}${rowSeq++}`;

const numOf = (s) => (s === "" || s == null ? null : Number(String(s).replace(",", ".")));

export const emptyPointRow = (patch = {}) => ({ id: rowId(), recId: null, type: "outcrop", lat: "", lon: "", rock: "", interval: "", ...patch });

export function pointRowFromRecord(r, txt) {
  return {
    id: rowId(),
    recId: r.id,
    type: r.type,
    lat: r.coords ? r.coords.lat.toFixed(6) : "",
    lon: r.coords ? r.coords.lon.toFixed(6) : "",
    rock: txt(r.rock),
    interval: txt(r.interval),
  };
}

// Координаты строки или null, если поля пустые или неверные
export function rowCoords(row) {
  const lat = numOf(row.lat);
  const lon = numOf(row.lon);
  return valid(lat, lon) ? { lat, lon } : null;
}

export const rowsLine = (rows) => rows.map(rowCoords).filter(Boolean).map((c) => [c.lat, c.lon]);
