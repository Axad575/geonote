// DXF (AutoCAD, ASCII): чтение объектов чертежа и запись в формате R12 — его открывают
// AutoCAD, MapInfo, QGIS, CREDO, Micromine. Координаты в DXF — в метрах проекции
// (система в файле не хранится — её выбирают при импорте и экспорте).

import { ImportError } from "./geo";

// ---------- Чтение ----------

// Байты → текст: R2007+ (AC1021…) — UTF-8, раньше — кодовая страница из $DWGCODEPAGE
export function dxfText(bytes) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 20000)));
  if (head.startsWith("AutoCAD Binary DXF")) throw new ImportError("dxfBinary");
  const ver = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d{4})/.exec(head)?.[1];
  if (ver && Number(ver) >= 1021) return new TextDecoder().decode(bytes);
  const cp = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(cp ? `windows-${cp}` : "windows-1251").decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

function pairs(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i].trim()), lines[i + 1]]);
  return out;
}

const circle = (cx, cy, r, a0 = 0, a1 = 360) => {
  if (a1 <= a0) a1 += 360;
  const n = Math.max(8, Math.ceil((a1 - a0) / 10));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
};

// Дуга между вершинами полилинии (bulge = tg(угол/4))
function bulgePts([x0, y0], [x1, y1], b) {
  if (!b) return [];
  const d = Math.hypot(x1 - x0, y1 - y0);
  if (!d) return [];
  const th = 4 * Math.atan(b);
  const r = d / (2 * Math.sin(th / 2));
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const h = Math.sqrt(Math.max(0, r * r - (d / 2) ** 2)) * Math.sign(b) * (Math.abs(th) > Math.PI ? -1 : 1);
  const cx = mx - (h * (y1 - y0)) / d;
  const cy = my + (h * (x1 - x0)) / d;
  const a0 = Math.atan2(y0 - cy, x0 - cx);
  const n = Math.max(2, Math.ceil(Math.abs(th) / (Math.PI / 18)));
  return Array.from({ length: n - 1 }, (_, i) => {
    const a = a0 + (th * (i + 1)) / n;
    return [cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)];
  });
}

function polyCoords(verts, closed) {
  const out = [];
  verts.forEach((v, i) => {
    out.push([v.x, v.y]);
    const next = verts[i + 1] ?? (closed ? verts[0] : null);
    if (next && v.b) out.push(...bulgePts([v.x, v.y], [next.x, next.y], v.b));
  });
  if (closed && out.length > 2) out.push(out[0]);
  return out;
}

// Текст DXF → FeatureCollection в координатах чертежа. Свойства: layer, entity, text
export function parseDxf(text) {
  const p = pairs(text);
  const start = p.findIndex(([c, v], i) => c === 2 && v.trim() === "ENTITIES" && p[i - 1]?.[1].trim() === "SECTION");
  if (start < 0) throw new ImportError("badFile");
  const features = [];
  const add = (geometry, props) => geometry && features.push({ type: "Feature", properties: props, geometry });
  let i = start + 1;
  while (i < p.length) {
    const [c, v] = p[i];
    if (c !== 0) {
      i++;
      continue;
    }
    const type = v.trim();
    if (type === "ENDSEC") break;
    // Группы объекта до следующего «0»
    const g = [];
    i++;
    while (i < p.length && p[i][0] !== 0) g.push(p[i++]);
    const val = (code) => g.find(([k]) => k === code)?.[1];
    const num = (code, d = 0) => {
      const s = val(code);
      return s == null ? d : Number(s);
    };
    const props = { layer: (val(8) ?? "0").trim(), entity: type };
    if (type === "POINT") add({ type: "Point", coordinates: [num(10), num(20)] }, props);
    else if (type === "LINE") add({ type: "LineString", coordinates: [[num(10), num(20)], [num(11), num(21)]] }, props);
    else if (type === "LWPOLYLINE") {
      const verts = [];
      for (const [k, s] of g) {
        if (k === 10) verts.push({ x: Number(s), y: 0, b: 0 });
        else if (k === 20 && verts.length) verts[verts.length - 1].y = Number(s);
        else if (k === 42 && verts.length) verts[verts.length - 1].b = Number(s);
      }
      const closed = (num(70) & 1) === 1;
      const coords = polyCoords(verts, closed);
      if (coords.length >= 2) add(closed && coords.length >= 4 ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords }, props);
    } else if (type === "POLYLINE") {
      const closed = (num(70) & 1) === 1;
      const verts = [];
      while (i < p.length && p[i][1].trim() === "VERTEX") {
        const vg = [];
        i++;
        while (i < p.length && p[i][0] !== 0) vg.push(p[i++]);
        const vv = (code) => Number(vg.find(([k]) => k === code)?.[1] ?? 0);
        verts.push({ x: vv(10), y: vv(20), b: vv(42) });
      }
      if (i < p.length && p[i][1].trim() === "SEQEND") {
        i++;
        while (i < p.length && p[i][0] !== 0) i++;
      }
      const coords = polyCoords(verts, closed);
      if (coords.length >= 2) add(closed && coords.length >= 4 ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords }, props);
    } else if (type === "CIRCLE") add({ type: "Polygon", coordinates: [circle(num(10), num(20), num(40))] }, props);
    else if (type === "ARC") add({ type: "LineString", coordinates: circle(num(10), num(20), num(40), num(50), num(51)) }, props);
    else if (type === "TEXT" || type === "MTEXT" || type === "ATTRIB") {
      const t = g.filter(([k]) => k === 1 || k === 3).map(([, s]) => s).join("");
      add({ type: "Point", coordinates: [num(10), num(20)] }, { ...props, text: t.replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "").trim() });
    } else if (type === "INSERT") add({ type: "Point", coordinates: [num(10), num(20)] }, { ...props, block: (val(2) ?? "").trim() });
    else if (type === "SPLINE") {
      const fit = [];
      const ctl = [];
      for (const [k, s] of g) {
        if (k === 11) fit.push([Number(s), 0]);
        else if (k === 21 && fit.length) fit[fit.length - 1][1] = Number(s);
        else if (k === 10) ctl.push([Number(s), 0]);
        else if (k === 20 && ctl.length) ctl[ctl.length - 1][1] = Number(s);
      }
      const pts = fit.length >= 2 ? fit : ctl;
      if (pts.length >= 2) add({ type: "LineString", coordinates: pts }, props);
    }
  }
  if (!features.length) throw new ImportError("empty");
  return { type: "FeatureCollection", features };
}

// ---------- Запись (R12) ----------

// cp1251 для русских подписей (R12 не знает UTF-8); узбекская латиница — ASCII
function cp1251(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c >= 0x410 && c <= 0x44f) out.push(c - 0x350);
    else if (c === 0x401) out.push(0xa8);
    else if (c === 0x451) out.push(0xb8);
    else if (c === 0x2bb || c === 0x2bc || c === 0x2018 || c === 0x2019) out.push(0x27);
    else if (c === 0x2116) out.push(0xb9);
    else if (c === 0xb0) out.push(0xb0);
    else out.push(0x3f);
  }
  return new Uint8Array(out);
}

const layerName = (s) => String(s || "0").replace(/[<>/\\":;?*|=,]/g, "_").slice(0, 31) || "0";
const fmt = (v) => (Math.round(v * 1000) / 1000).toString();

// FeatureCollection (координаты уже в метрах проекции) → байты DXF.
// layerOf(f) — слой объекта, labelOf(f) — подпись точки (текст рядом с ней).
export function toDxf(fc, { layerOf = () => "0", labelOf = () => "", textHeight = 5 } = {}) {
  const L = [];
  const put = (code, v) => L.push(String(code), String(v));
  const layers = new Set(["0"]);
  const entities = [];
  const ent = (fn) => entities.push(fn);
  const line = (coords, layer, closed) =>
    ent(() => {
      put(0, "POLYLINE");
      put(8, layer);
      put(66, 1);
      put(70, closed ? 1 : 0);
      for (const [x, y] of closed ? coords.slice(0, -1) : coords) {
        put(0, "VERTEX");
        put(8, layer);
        put(10, fmt(x));
        put(20, fmt(y));
      }
      put(0, "SEQEND");
      put(8, layer);
    });
  const walk = (g, layer, label) => {
    if (!g) return;
    if (g.type === "GeometryCollection") return g.geometries.forEach((x) => walk(x, layer, label));
    if (g.type === "Point" || g.type === "MultiPoint") {
      for (const [x, y] of g.type === "Point" ? [g.coordinates] : g.coordinates) {
        ent(() => {
          put(0, "POINT");
          put(8, layer);
          put(10, fmt(x));
          put(20, fmt(y));
        });
        if (label)
          ent(() => {
            put(0, "TEXT");
            put(8, `${layer}_labels`.slice(0, 31));
            put(10, fmt(x + textHeight * 0.6));
            put(20, fmt(y + textHeight * 0.3));
            put(40, textHeight);
            put(1, label);
          });
      }
      if (label) layers.add(`${layer}_labels`.slice(0, 31));
    } else if (g.type === "LineString") line(g.coordinates, layer, false);
    else if (g.type === "MultiLineString") g.coordinates.forEach((c) => line(c, layer, false));
    else if (g.type === "Polygon") g.coordinates.forEach((r) => line(r, layer, true));
    else if (g.type === "MultiPolygon") g.coordinates.forEach((p) => p.forEach((r) => line(r, layer, true)));
  };
  for (const f of fc.features) {
    const layer = layerName(layerOf(f));
    layers.add(layer);
    walk(f.geometry, layer, String(labelOf(f) ?? "").replace(/[\r\n]+/g, " ").slice(0, 250));
  }
  put(0, "SECTION");
  put(2, "HEADER");
  put(9, "$ACADVER");
  put(1, "AC1009");
  put(9, "$DWGCODEPAGE");
  put(3, "ANSI_1251");
  put(9, "$INSUNITS");
  put(70, 6); // метры
  put(0, "ENDSEC");
  put(0, "SECTION");
  put(2, "TABLES");
  put(0, "TABLE");
  put(2, "LAYER");
  put(70, layers.size);
  let color = 1;
  for (const l of layers) {
    put(0, "LAYER");
    put(2, l);
    put(70, 0);
    put(62, l === "0" ? 7 : (color++ % 6) + 1);
    put(6, "CONTINUOUS");
  }
  put(0, "ENDTAB");
  put(0, "ENDSEC");
  put(0, "SECTION");
  put(2, "ENTITIES");
  entities.forEach((fn) => fn());
  put(0, "ENDSEC");
  put(0, "EOF");
  return cp1251(L.join("\r\n") + "\r\n");
}
