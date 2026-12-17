// Shapefile (ESRI): чтение из .zip (.shp + .dbf + .prj + .cpg) и запись в .zip.
// Геометрия: точки, мультиточки, линии, полигоны (и их варианты Z / M).
// Атрибуты .dbf — в кодировке из .cpg, по байту языка или угаданной (UTF-8 / cp1251 / cp866).

import { ImportError } from "./geo";
import { baseName, findEntry } from "./zip";
import { wktOf } from "./crs";

// ---------- Чтение ----------

function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[i][0] - r[j][0]) * (r[i][1] + r[j][1]);
  return s / 2; // > 0 — по часовой стрелке (внешнее кольцо в шейпфайле)
}

function inRing([x, y], r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// Кольца → Polygon / MultiPolygon: внешние по часовой, дыры — внутрь своих внешних
function polygonOf(rings) {
  const outer = [];
  const holes = [];
  for (const r of rings) (ringArea(r) >= 0 ? outer : holes).push(r);
  if (!outer.length) return { type: "Polygon", coordinates: rings };
  const polys = outer.map((o) => [o]);
  for (const h of holes) {
    const p = polys.find((x) => inRing(h[0], x[0])) ?? polys[0];
    p.push(h);
  }
  return polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
}

function readShp(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (v.getInt32(0) !== 9994) throw new ImportError("badFile");
  const end = Math.min(buf.byteLength, v.getInt32(24) * 2);
  const geoms = [];
  let p = 100;
  while (p + 12 <= end) {
    const len = v.getInt32(p + 4) * 2;
    const o = p + 8;
    p = o + len;
    const type = v.getInt32(o, true);
    const base = type % 10; // 1 точка, 3 линия, 5 полигон, 8 мультиточка (Z: 11…, M: 21…)
    const hasZ = type >= 11 && type <= 18;
    if (type === 0) {
      geoms.push(null);
      continue;
    }
    if (base === 1) {
      const c = [v.getFloat64(o + 4, true), v.getFloat64(o + 12, true)];
      if (hasZ) c.push(v.getFloat64(o + 20, true));
      geoms.push({ type: "Point", coordinates: c });
      continue;
    }
    if (base === 8) {
      const n = v.getInt32(o + 36, true);
      const pts = [];
      for (let i = 0; i < n; i++) pts.push([v.getFloat64(o + 40 + i * 16, true), v.getFloat64(o + 48 + i * 16, true)]);
      geoms.push(n === 1 ? { type: "Point", coordinates: pts[0] } : { type: "MultiPoint", coordinates: pts });
      continue;
    }
    if (base === 3 || base === 5) {
      const np = v.getInt32(o + 36, true);
      const n = v.getInt32(o + 40, true);
      const parts = [];
      for (let i = 0; i < np; i++) parts.push(v.getInt32(o + 44 + i * 4, true));
      const ptsAt = o + 44 + np * 4;
      const zAt = ptsAt + n * 16 + 16;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const c = [v.getFloat64(ptsAt + i * 16, true), v.getFloat64(ptsAt + i * 16 + 8, true)];
        if (hasZ && zAt + i * 8 + 8 <= p) c.push(v.getFloat64(zAt + i * 8, true));
        pts.push(c);
      }
      const lines = parts.map((s, i) => pts.slice(s, parts[i + 1] ?? n)).filter((l) => l.length);
      if (base === 3) geoms.push(lines.length === 1 ? { type: "LineString", coordinates: lines[0] } : { type: "MultiLineString", coordinates: lines });
      else geoms.push(polygonOf(lines));
      continue;
    }
    geoms.push(null); // мультипатч и прочее
  }
  return geoms;
}

const LDID = { 0x26: "ibm866", 0x65: "ibm866", 0x66: "ibm866", 0xc9: "windows-1251", 0x57: "windows-1251", 0x03: "windows-1252" };

function cpgEncoding(text) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/utf-?8/.test(t)) return "utf-8";
  if (/1251/.test(t)) return "windows-1251";
  if (/866/.test(t)) return "ibm866";
  if (/1252|latin/.test(t)) return "windows-1252";
  try {
    return new TextDecoder(t).encoding;
  } catch {
    return null;
  }
}

function readDbf(buf, encoding) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = v.getUint32(4, true);
  const headLen = v.getUint16(8, true);
  const recLen = v.getUint16(10, true);
  let enc = encoding ?? LDID[buf[29]] ?? null;
  if (!enc) {
    // Угадать: корректный UTF-8 или cp1251
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(headLen, Math.min(buf.length, headLen + recLen * 200)));
      enc = "utf-8";
    } catch {
      enc = "windows-1251";
    }
  }
  const dec = new TextDecoder(enc);
  const fields = [];
  for (let p = 32; p + 32 <= headLen && buf[p] !== 0x0d; p += 32) {
    let name = "";
    for (let i = 0; i < 11 && buf[p + i]; i++) name += String.fromCharCode(buf[p + i]);
    fields.push({ name: dec.decode(buf.subarray(p, p + 11)).replace(/\0.*$/, "") || name, type: String.fromCharCode(buf[p + 11]), len: buf[p + 16] });
  }
  const rows = [];
  for (let r = 0; r < n; r++) {
    let p = headLen + r * recLen;
    if (p + recLen > buf.length) break;
    const deleted = buf[p] === 0x2a;
    p++;
    const props = {};
    for (const f of fields) {
      const raw = dec.decode(buf.subarray(p, p + f.len)).trim();
      p += f.len;
      if (f.type === "N" || f.type === "F") props[f.name] = raw === "" || /^\*+$/.test(raw) ? null : Number(raw);
      else if (f.type === "L") props[f.name] = /^[YyTt]/.test(raw) ? true : /^[NnFf]/.test(raw) ? false : null;
      else if (f.type === "D") props[f.name] = /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : raw || null;
      else props[f.name] = raw;
    }
    rows.push(deleted ? null : props);
  }
  return rows;
}

// Записи архива → { data: FeatureCollection (в системе файла), wkt }
// Все шейпфайлы архива сливаются в один слой (поле _layer — имя файла, если их несколько).
export async function readShapefileZip(entries) {
  const shps = entries.filter((e) => e.name.toLowerCase().endsWith(".shp") && !e.name.startsWith("__MACOSX"));
  if (!shps.length) throw new ImportError("noShp");
  const features = [];
  let wkt = null;
  for (const shp of shps) {
    const stem = shp.name.slice(0, -4).toLowerCase();
    const sib = (ext) => entries.find((e) => e.name.toLowerCase() === stem + ext);
    const geoms = readShp(await shp.read());
    const dbf = sib(".dbf");
    const cpg = sib(".cpg");
    const prj = sib(".prj");
    if (prj && !wkt) wkt = await prj.text();
    const rows = dbf ? readDbf(await dbf.read(), cpg ? cpgEncoding(await cpg.text()) : null) : [];
    geoms.forEach((g, i) => {
      if (rows[i] === null) return; // удалённая запись
      const props = { ...(rows[i] ?? {}) };
      if (shps.length > 1) props._layer = baseName(shp.name);
      features.push({ type: "Feature", properties: props, geometry: g });
    });
  }
  if (!features.length) throw new ImportError("empty");
  return { data: { type: "FeatureCollection", features }, wkt };
}

export const hasShapefile = (entries) => Boolean(findEntry(entries, ".shp"));

// ---------- Запись ----------

const KINDS = {
  points: { type: 1, test: (t) => t === "Point" || t === "MultiPoint" },
  lines: { type: 3, test: (t) => t === "LineString" || t === "MultiLineString" },
  polygons: { type: 5, test: (t) => t === "Polygon" || t === "MultiPolygon" },
};

// Простые геометрии (GeometryCollection разбирается на части)
function flatten(fc) {
  const out = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "GeometryCollection") g.geometries.forEach((x) => out.push({ ...f, geometry: x }));
    else if (g.type === "MultiPoint") g.coordinates.forEach((c) => out.push({ ...f, geometry: { type: "Point", coordinates: c } }));
    else out.push(f);
  }
  return out;
}

const bbox = (pts) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return pts.length ? [x0, y0, x1, y1] : [0, 0, 0, 0];
};

// Внешние кольца — по часовой, дыры — против (как требует формат)
const orient = (r, cw) => (ringArea(r) >= 0 === cw ? r : [...r].reverse());

function partsOf(g) {
  if (g.type === "LineString") return [g.coordinates];
  if (g.type === "MultiLineString") return g.coordinates;
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return polys.flatMap((p) => p.map((r, i) => orient(r, i === 0)));
}

function writeShp(feats, type) {
  const recs = feats.map((f) => {
    if (type === 1) {
      const [x, y] = f.geometry.coordinates;
      const b = new DataView(new ArrayBuffer(20));
      b.setInt32(0, 1, true);
      b.setFloat64(4, x, true);
      b.setFloat64(12, y, true);
      return { buf: b, box: [x, y, x, y] };
    }
    const parts = partsOf(f.geometry);
    const pts = parts.flat();
    const b = new DataView(new ArrayBuffer(44 + parts.length * 4 + pts.length * 16));
    const box = bbox(pts);
    b.setInt32(0, type, true);
    box.forEach((x, i) => b.setFloat64(4 + i * 8, x, true));
    b.setInt32(36, parts.length, true);
    b.setInt32(40, pts.length, true);
    let k = 0;
    parts.forEach((p, i) => {
      b.setInt32(44 + i * 4, k, true);
      k += p.length;
    });
    const at = 44 + parts.length * 4;
    pts.forEach(([x, y], i) => {
      b.setFloat64(at + i * 16, x, true);
      b.setFloat64(at + i * 16 + 8, y, true);
    });
    return { buf: b, box };
  });
  const all = recs.reduce((b, r) => [Math.min(b[0], r.box[0]), Math.min(b[1], r.box[1]), Math.max(b[2], r.box[2]), Math.max(b[3], r.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const header = (len) => {
    const h = new DataView(new ArrayBuffer(100));
    h.setInt32(0, 9994);
    h.setInt32(24, len / 2);
    h.setInt32(28, 1000, true);
    h.setInt32(32, type, true);
    all.forEach((x, i) => h.setFloat64(36 + i * 8, Number.isFinite(x) ? x : 0, true));
    return h;
  };
  const shpParts = [];
  const shxParts = [];
  let offset = 100;
  recs.forEach((r, i) => {
    const rh = new DataView(new ArrayBuffer(8));
    rh.setInt32(0, i + 1);
    rh.setInt32(4, r.buf.byteLength / 2);
    shpParts.push(rh, r.buf);
    const x = new DataView(new ArrayBuffer(8));
    x.setInt32(0, offset / 2);
    x.setInt32(4, r.buf.byteLength / 2);
    shxParts.push(x);
    offset += 8 + r.buf.byteLength;
  });
  return { shp: new Blob([header(offset), ...shpParts]), shx: new Blob([header(100 + recs.length * 8), ...shxParts]) };
}

// Поля .dbf: имена до 10 байт (уникальные), числа — N, остальное — C (UTF-8, до 254 байт)
function writeDbf(feats) {
  const enc = new TextEncoder();
  const keys = [];
  for (const f of feats) for (const k of Object.keys(f.properties ?? {})) if (!keys.includes(k)) keys.push(k);
  const val = (v) => (v == null ? null : typeof v === "object" ? JSON.stringify(v) : v);
  const used = new Set();
  const fields = keys.map((k) => {
    const vals = feats.map((f) => val(f.properties?.[k])).filter((v) => v != null && v !== "");
    const numeric = vals.length > 0 && vals.every((v) => typeof v === "number" && Number.isFinite(v));
    const ints = numeric && vals.every((v) => Number.isInteger(v));
    let name = k.replace(/[^\w]/g, "_").slice(0, 10) || "field";
    for (let i = 1; used.has(name.toUpperCase()); i++) name = `${name.slice(0, 10 - String(i).length)}${i}`;
    used.add(name.toUpperCase());
    const len = numeric ? (ints ? 18 : 19) : Math.min(254, Math.max(1, ...vals.map((v) => enc.encode(String(v)).length)));
    return { key: k, name, type: numeric ? "N" : "C", len, dec: numeric && !ints ? 8 : 0 };
  });
  if (!fields.length) fields.push({ key: "__id", name: "ID", type: "N", len: 10, dec: 0 });
  const headLen = 32 + fields.length * 32 + 1;
  const recLen = 1 + fields.reduce((s, f) => s + f.len, 0);
  const out = new Uint8Array(headLen + recLen * feats.length + 1);
  const v = new DataView(out.buffer);
  const now = new Date();
  out[0] = 3;
  out[1] = now.getFullYear() - 1900;
  out[2] = now.getMonth() + 1;
  out[3] = now.getDate();
  v.setUint32(4, feats.length, true);
  v.setUint16(8, headLen, true);
  v.setUint16(10, recLen, true);
  out[29] = 0; // кодировка — в .cpg
  fields.forEach((f, i) => {
    const p = 32 + i * 32;
    for (let j = 0; j < f.name.length; j++) out[p + j] = f.name.charCodeAt(j);
    out[p + 11] = f.type.charCodeAt(0);
    out[p + 16] = f.len;
    out[p + 17] = f.dec;
  });
  out[headLen - 1] = 0x0d;
  feats.forEach((feat, r) => {
    let p = headLen + r * recLen;
    out[p++] = 0x20;
    for (const f of fields) {
      let s = f.key === "__id" ? String(r + 1) : val(feat.properties?.[f.key]);
      s = s == null ? "" : f.type === "N" ? (f.dec ? Number(s).toFixed(f.dec) : String(s)) : String(s);
      let bytes = enc.encode(s);
      if (bytes.length > f.len) {
        // обрезать, не разрывая символ UTF-8
        let n = f.len;
        while (n > 0 && (bytes[n] & 0xc0) === 0x80) n--;
        bytes = bytes.subarray(0, n);
      }
      out.fill(0x20, p, p + f.len);
      if (f.type === "N") out.set(bytes, p + f.len - bytes.length);
      else out.set(bytes, p);
      p += f.len;
    }
  });
  out[out.length - 1] = 0x1a;
  return out;
}

// FeatureCollection (уже в нужной системе) → файлы для .zip: по одному шейпфайлу на тип геометрии
export function shapefileFiles(fc, name, epsg = 4326) {
  const feats = flatten(fc);
  const files = [];
  const kinds = Object.entries(KINDS).filter(([, k]) => feats.some((f) => k.test(f.geometry.type)));
  for (const [kind, k] of kinds) {
    const list = feats.filter((f) => k.test(f.geometry.type));
    const stem = kinds.length > 1 ? `${name}_${kind}` : name;
    const { shp, shx } = writeShp(list, k.type);
    files.push(
      { name: `${stem}.shp`, data: shp },
      { name: `${stem}.shx`, data: shx },
      { name: `${stem}.dbf`, data: writeDbf(list) },
      { name: `${stem}.prj`, data: wktOf(epsg) },
      { name: `${stem}.cpg`, data: "UTF-8" }
    );
  }
  return files;
}
