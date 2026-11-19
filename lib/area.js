// Район работ проекта: контур (Polygon / MultiPolygon в WGS 84) и расчёты по нему.
// project.area = { geometry, source: "drawn"|"rect"|"file"|"points", fileName, km2, perimeterKm, center: { lat, lon } }
// Координаты в GeoJSON — [lon, lat]; в редакторе вершины — [lat, lon] (как в Leaflet).
// Чистый JS без DOM — можно вызывать и на сервере.

import { lineKm } from "./geo";

// Цвет контура района на всех картах
export const AREA_COLOR = "#bf3989";

const R = 6371008.8;
const rad = Math.PI / 180;

// ---------- Площадь и периметр ----------

// Площадь кольца на сфере, м² (кольцо [lon, lat], замкнутое или нет)
function ringAreaM2(ring) {
  const n = ring.length;
  if (n < 3) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const [l1, p1] = ring[i];
    const [l2, p2] = ring[(i + 1) % n];
    s += (l2 - l1) * rad * (2 + Math.sin(p1 * rad) + Math.sin(p2 * rad));
  }
  return Math.abs((s * R * R) / 2);
}

const polygonsOf = (g) => (g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []);

export function areaKm2(g) {
  return polygonsOf(g).reduce((s, [outer, ...holes]) => s + ringAreaM2(outer) - holes.reduce((h, r) => h + ringAreaM2(r), 0), 0) / 1e6;
}

const closed = (ring) => (ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ? [...ring, ring[0]] : ring);

export function perimeterKm(g) {
  return polygonsOf(g).reduce((s, [outer]) => s + lineKm(closed(outer)), 0);
}

// Все вершины внешних колец — [lat, lon], для охвата карты
export function areaLatLngs(g) {
  return polygonsOf(g).flatMap(([outer]) => outer.map(([lon, lat]) => [lat, lon]));
}

// Центр — середина охвата
export function areaCenter(g) {
  const pts = areaLatLngs(g);
  if (!pts.length) return null;
  const lats = pts.map((p) => p[0]);
  const lons = pts.map((p) => p[1]);
  return { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
}

// Собрать район из геометрии: площадь, периметр, центр считаются здесь
export function makeArea(geometry, source, fileName = null) {
  return { geometry, source, fileName, km2: areaKm2(geometry), perimeterKm: perimeterKm(geometry), center: areaCenter(geometry) };
}

// ---------- Вершины редактора ↔ GeoJSON ----------

// [[lat, lon], …] → Polygon (holes — внутренние кольца, сохраняются при правке внешнего)
export function ringToPolygon(ring, holes = []) {
  return { type: "Polygon", coordinates: [closed(ring.map(([lat, lon]) => [lon, lat])), ...holes] };
}

// Polygon → вершины внешнего кольца без повтора первой
export function polygonToRing(g) {
  if (g?.type !== "Polygon") return null;
  const outer = g.coordinates[0].map(([lon, lat]) => [lat, lon]);
  const [a, b] = [outer[0], outer.at(-1)];
  return outer.length > 1 && a[0] === b[0] && a[1] === b[1] ? outer.slice(0, -1) : outer;
}

// ---------- Проверки ----------

function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b) && o(a, b, c) !== 0 && o(a, b, d) !== 0;
}

// Ошибка контура из вершин [lat, lon] или null: few — меньше 3 вершин, cross — стороны
// пересекаются, zero — нулевая площадь
export function ringError(ring) {
  if (ring.length < 3) return "few";
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // соседние стороны делят вершину — их не сравниваем
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return "cross";
    }
  }
  if (areaKm2(ringToPolygon(ring)) < 1e-6) return "zero";
  return null;
}

// Очень большой район — скорее всего ошибка (например, файл в другой проекции)
export const AREA_WARN_KM2 = 5000;

// ---------- Контур по точкам ----------

// Выпуклая оболочка [lon, lat] (монотонная цепь)
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// Контур вокруг точек [lon, lat] с отступом bufferM: оболочка из окружностей вокруг
// каждой вершины. Работает и для одной-двух точек.
export function hullPolygon(points, bufferM = 500) {
  if (!points.length) return null;
  const core = hull(points);
  const around = [];
  // 8 шагов — восьмиугольник: контур выглядит ровно, а вершин мало, их удобно править
  const STEPS = 8;
  for (const [lon, lat] of core) {
    const dLat = bufferM / 111320;
    const dLon = bufferM / (111320 * Math.cos(lat * rad));
    for (let k = 0; k < STEPS; k++) {
      const t = (2 * Math.PI * k) / STEPS;
      around.push([lon + dLon * Math.cos(t), lat + dLat * Math.sin(t)]);
    }
  }
  const ring = hull(around).map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)]);
  return { type: "Polygon", coordinates: [closed(ring)] };
}

// Все вершины любой геометрии — [lon, lat]
export function allCoords(g, out = []) {
  if (!g) return out;
  if (g.type === "GeometryCollection") g.geometries.forEach((x) => allCoords(x, out));
  else if (g.type === "Point") out.push(g.coordinates);
  else {
    const walk = (c) => (typeof c[0] === "number" ? out.push(c) : c.forEach(walk));
    walk(g.coordinates);
  }
  return out;
}

// Полигоны файла по отдельности: [{ geometry: Polygon, name }]
export function filePolygons(fc, nameField) {
  const out = [];
  fc.features.forEach((f, i) => {
    const name = (nameField && f.properties?.[nameField]) || null;
    const push = (g) => {
      if (g?.type === "Polygon") out.push({ geometry: g, name, index: i });
      else if (g?.type === "MultiPolygon") g.coordinates.forEach((c) => out.push({ geometry: { type: "Polygon", coordinates: c }, name, index: i }));
      else if (g?.type === "GeometryCollection") g.geometries.forEach(push);
    };
    push(f.geometry);
  });
  return out;
}

// Несколько полигонов → один MultiPolygon (или Polygon, если он один)
export function mergePolygons(list) {
  if (list.length === 1) return list[0].geometry;
  return { type: "MultiPolygon", coordinates: list.map((p) => p.geometry.coordinates) };
}

// ---------- Точка и район ----------

function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Лежит ли точка внутри района (с учётом «дыр»)
export function pointInArea(g, lat, lon) {
  return polygonsOf(g).some(([outer, ...holes]) => inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat)));
}

// Расстояние от точки до границы района, м (локальная плоская проекция — для подписи «≈ 1,2 км»)
export function distanceToAreaM(g, lat, lon) {
  const kx = 111320 * Math.cos(lat * rad);
  const ky = 110540;
  let best = Infinity;
  for (const poly of polygonsOf(g)) {
    for (const ring of poly) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1][0] - lon) * kx;
        const ay = (ring[i - 1][1] - lat) * ky;
        const bx = (ring[i][0] - lon) * kx;
        const by = (ring[i][1] - lat) * ky;
        const dx = bx - ax;
        const dy = by - ay;
        const len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
  }
  return best;
}

// Запись с координатами вне района (project.area). Без района или координат — false
export function recordOutsideArea(r, area) {
  if (!r?.coords || !area?.geometry) return false;
  return !pointInArea(area.geometry, r.coords.lat, r.coords.lon);
}

// ---------- Ввод вершин координатами ----------

// Текст «по вершине на строку» → { ring: [[lat, lon]…] } или { line } с номером плохой строки.
// wgs84: «широта долгота» (разделители — пробел, запятая с пробелом, «;», табуляция;
// десятичная запятая допускается); utm41/utm42: «X Y» (восток, север) в этой зоне.
// Если в строке три числа — первое считается номером точки.
export function parseVertices(text, crs, fromUtm) {
  const ring = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let parts = line.split(/\s*;\s*|\t+|,\s+|\s+/).filter(Boolean);
    if (parts.length === 1) parts = parts[0].split(",");
    const nums = parts.map((p) => Number(p.replace(",", ".")));
    if (nums.length === 3) nums.shift();
    if (nums.length !== 2 || nums.some((n) => !Number.isFinite(n))) return { line: i + 1 };
    const [a, b] = nums;
    if (crs === "utm41" || crs === "utm42") {
      if (a < 100000 || a > 900000 || b < 0 || b > 10000000) return { line: i + 1 };
      const p = fromUtm(a, b, crs === "utm41" ? 41 : 42, "N");
      ring.push([p.lat, p.lon]);
    } else {
      if (Math.abs(a) > 90 || Math.abs(b) > 180) return { line: i + 1 };
      ring.push([a, b]);
    }
  }
  // Замыкающая точка, повторяющая первую, не нужна
  if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
  return { ring };
}

// Вершины → текст для поля ввода в выбранной системе
export function verticesText(ring, crs, toUtm) {
  return ring
    .map(([lat, lon]) => {
      if (crs === "utm41" || crs === "utm42") {
        const u = toUtm(lat, lon);
        return `${Math.round(u.x)} ${Math.round(u.y)}`;
      }
      return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    })
    .join("\n");
}

// ---------- Система координат ----------

// Зона UTM по центру района (для Узбекистана — 41N или 42N); null — вне этих зон
export function suggestCrs(center) {
  if (!center || center.lat < 0) return null;
  if (center.lon >= 60 && center.lon < 66) return "utm41";
  if (center.lon >= 66 && center.lon < 72) return "utm42";
  return null;
}
