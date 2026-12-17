// Растры на карте: перепроекция в Web Mercator и чтение «картинок с привязкой».
//   • сканы JPG / PNG / WebP / GIF / BMP и PDF (первая страница) — привязка по
//     world-файлу (.jgw/.pgw/.wld + .prj), по GeoPDF или вручную по 3+ точкам;
//   • наложения GroundOverlay из KML/KMZ (LatLonBox);
//   • MBTiles с растровыми плитками (sql.js).
// Итог — { blob, bounds: [[s, w], [n, e]], width, height } для L.imageOverlay, как у GeoTIFF.
// Работает только в браузере (canvas).

import { mercator } from "./crs";
import { ImportError } from "./geo";

export const MAX_SIDE = 4096; // длинная сторона читаемого и итогового растра
const GRID = 8; // шаг сетки, в узлах которой пересчитываются координаты точно

// ---------- Перепроекция ----------

// Граница по точкам на сторонах растра: toGeo(c, r) → [lat, lon]
export function boundsOf(toGeo, width, height) {
  let s = 90, w = 180, n = -90, e = -180;
  const N = 24;
  for (let i = 0; i <= N; i++) {
    for (const [c, r] of [
      [(width * i) / N, 0],
      [(width * i) / N, height],
      [0, (height * i) / N],
      [width, (height * i) / N],
    ]) {
      const [lat, lon] = toGeo(c, r);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new ImportError("georef");
      s = Math.min(s, lat);
      n = Math.max(n, lat);
      w = Math.min(w, lon);
      e = Math.max(e, lon);
    }
  }
  s = Math.max(s, -85);
  n = Math.min(n, 85);
  if (!(s < n && w < e) || w < -180 || e > 180) throw new ImportError("georef");
  return [
    [s, w],
    [n, e],
  ];
}

async function encode(canvas) {
  // WebP с прозрачностью; где браузер не умеет — PNG
  const blob = (await new Promise((ok) => canvas.toBlob(ok, "image/webp", 0.9))) ?? (await new Promise((ok) => canvas.toBlob(ok, "image/png")));
  if (!blob) throw new ImportError("badFile");
  return blob;
}

// src: { rgba, width, height }; toPix(lat, lon) → [c, r] пикселя src; bounds — охват в WGS 84
export async function warpToMercator(src, { toPix, bounds }) {
  const [[s, w], [nn, e]] = bounds;
  const { rgba, width: rw, height: rh } = src;
  const [mx0, my0] = mercator.toSrc(s, w);
  const [mx1, my1] = mercator.toSrc(nn, e);
  const aspect = (mx1 - mx0) / (my1 - my0);
  let ow = Math.round(Math.sqrt(rw * rh * aspect));
  let oh = Math.round(ow / aspect);
  const fit = Math.min(1, MAX_SIDE / Math.max(ow, oh));
  ow = Math.max(1, Math.round(ow * fit));
  oh = Math.max(1, Math.round(oh * fit));

  // Пиксель итогового растра → пиксель источника: точно в узлах сетки, между ними — билинейно
  const gx = Math.ceil(ow / GRID) + 1;
  const gy = Math.ceil(oh / GRID) + 1;
  const cs = new Float64Array(gx * gy);
  const rs = new Float64Array(gx * gy);
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      const [lat, lon] = mercator.toWgs(mx0 + ((i * GRID + 0.5) / ow) * (mx1 - mx0), my1 - ((j * GRID + 0.5) / oh) * (my1 - my0));
      const [c, r] = toPix(lat, lon);
      cs[j * gx + i] = c;
      rs[j * gx + i] = r;
    }
  }
  const img = new ImageData(ow, oh);
  const d = img.data;
  for (let y = 0; y < oh; y++) {
    const j = Math.floor(y / GRID);
    const fy = (y - j * GRID) / GRID;
    for (let x = 0; x < ow; x++) {
      const i = Math.floor(x / GRID);
      const fx = (x - i * GRID) / GRID;
      const a = j * gx + i;
      const c = (cs[a] * (1 - fx) + cs[a + 1] * fx) * (1 - fy) + (cs[a + gx] * (1 - fx) + cs[a + gx + 1] * fx) * fy;
      const r = (rs[a] * (1 - fx) + rs[a + 1] * fx) * (1 - fy) + (rs[a + gx] * (1 - fx) + rs[a + gx + 1] * fx) * fy;
      if (!(c >= 0 && r >= 0 && c < rw && r < rh)) continue;
      const si = (Math.floor(r) * rw + Math.floor(c)) * 4;
      const di = (y * ow + x) * 4;
      d[di] = rgba[si];
      d[di + 1] = rgba[si + 1];
      d[di + 2] = rgba[si + 2];
      d[di + 3] = rgba[si + 3];
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = ow;
  canvas.height = oh;
  canvas.getContext("2d").putImageData(img, 0, 0);
  return { blob: await encode(canvas), bounds, width: ow, height: oh };
}

// ---------- Картинки ----------

export const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "bmp"];
const WORLD_EXT = ["jgw", "jpgw", "pgw", "pngw", "wld", "gfw", "bpw", "bmpw", "tfw", "wpw"];

// Картинка (Blob) → { rgba, width, height } не больше MAX_SIDE по длинной стороне.
// scale — во сколько раз уменьшено (для world-файла исходного размера).
export async function decodeImage(blob, max = MAX_SIDE) {
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    throw new ImportError("badFile");
  }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const width = Math.max(1, Math.round(bmp.width * k));
  const height = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0, width, height);
  const out = { rgba: ctx.getImageData(0, 0, width, height).data, width, height, scale: k, srcWidth: bmp.width, srcHeight: bmp.height };
  bmp.close?.();
  return out;
}

// Предпросмотр для окна импорта (картинка поменьше)
export async function previewOf(src, max = 1200) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(src.width * k));
  canvas.height = Math.max(1, Math.round(src.height * k));
  const full = document.createElement("canvas");
  full.width = src.width;
  full.height = src.height;
  full.getContext("2d").putImageData(new ImageData(src.rgba, src.width, src.height), 0, 0);
  canvas.getContext("2d").drawImage(full, 0, 0, canvas.width, canvas.height);
  return encode(canvas);
}

// ---------- Аффинная привязка ----------

// Решение 3×3 (метод Крамера)
function solve3(m, v) {
  const det = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const D = det(m);
  if (Math.abs(D) < 1e-12) return null;
  return [0, 1, 2].map((k) => det(m.map((row, i) => row.map((x, j) => (j === k ? v[i] : x)))) / D);
}

// Наименьшие квадраты: u = a·x + b·y + c по парам точек
function fitAffine(pts, key) {
  const m = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const v = [0, 0, 0];
  for (const p of pts) {
    const row = [p.x, p.y, 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j];
      v[i] += row[i] * p[key];
    }
  }
  return solve3(m, v);
}

// Точки привязки [{ c, r, lat, lon }] (пиксели — в размере src) → { toPix, toGeo, rmsM }.
// Связь пиксель ↔ метры Web Mercator считается аффинной (сдвиг, поворот, масштаб, перекос).
export function affineFromGcps(gcps) {
  if (gcps.length < 3) return null;
  const pts = gcps.map((g) => {
    const [mx, my] = mercator.toSrc(g.lat, g.lon);
    return { x: g.c, y: g.r, mx, my };
  });
  const fx = fitAffine(pts, "mx");
  const fy = fitAffine(pts, "my");
  if (!fx || !fy) return null;
  const [a, b, c] = fx;
  const [d, e, f] = fy;
  const det = a * e - b * d;
  if (Math.abs(det) < 1e-12) return null;
  const toGeo = (col, row) => mercator.toWgs(a * col + b * row + c, d * col + e * row + f);
  const toPix = (lat, lon) => {
    const [mx, my] = mercator.toSrc(lat, lon);
    const X = mx - c;
    const Y = my - f;
    return [(e * X - b * Y) / det, (a * Y - d * X) / det];
  };
  // Невязка в метрах на местности (масштаб Меркатора — через cos широты)
  let sum = 0;
  for (const p of pts) {
    const k = Math.cos((mercator.toWgs(p.mx, p.my)[0] * Math.PI) / 180);
    sum += ((a * p.x + b * p.y + c - p.mx) * k) ** 2 + ((d * p.x + e * p.y + f - p.my) * k) ** 2;
  }
  return { toGeo, toPix, rmsM: pts.length > 3 ? Math.sqrt(sum / pts.length) : null };
}

// World-файл: 6 строк A, D, B, E, C, F — x = A·col + B·row + C, y = D·col + E·row + F
// (C, F — центр левого верхнего пикселя). crs — система координат (из .prj или выбранная).
// scale — во сколько раз картинка уменьшена при чтении.
export function affineFromWorld(text, crs, scale = 1) {
  const v = text.trim().split(/\s+/).map(Number);
  if (v.length < 6 || v.some((x) => !Number.isFinite(x))) return null;
  const [A, D, B, E, C, F] = v;
  const det = A * E - B * D;
  if (!det) return null;
  const toGeo = (col, row) => {
    const c = col / scale - 0.5;
    const r = row / scale - 0.5;
    return crs.toWgs(A * c + B * r + C, D * c + E * r + F);
  };
  const toPix = (lat, lon) => {
    const [x, y] = crs.toSrc(lat, lon);
    const X = x - C;
    const Y = y - F;
    return [((E * X - B * Y) / det + 0.5) * scale, ((A * Y - D * X) / det + 0.5) * scale];
  };
  return { toGeo, toPix, rmsM: null };
}

// Координаты левого верхнего угла world-файла — чтобы угадать систему (градусы, UTM, ГК)
export const worldOrigin = (text) => {
  const v = text.trim().split(/\s+/).map(Number);
  return [v[4], v[5]];
};

export const isWorldFile = (name) => WORLD_EXT.includes(name.toLowerCase().split(".").pop());

// ---------- PDF ----------

// Первая страница PDF → { rgba, width, height } + привязка GeoPDF (если есть, best effort):
// словарь /VP … /Measure /GEO с /GPTS (широта, долгота углов) и /LPTS, /BBox.
export async function readPdf(file) {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  }
  const data = new Uint8Array(await file.arrayBuffer());
  // Сырой текст — искать /GPTS до того, как pdf.js заберёт буфер
  const raw = new TextDecoder("latin1").decode(data.subarray(0, Math.min(data.length, 64 * 1024 * 1024)));
  let doc;
  const task = pdfjs.getDocument({ data });
  try {
    doc = await task.promise;
  } catch (e) {
    console.error("Geo-Note: PDF", e);
    throw new ImportError("badFile");
  }
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(MAX_SIDE / Math.max(base.width, base.height), 6);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
  const src = { rgba: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  const gcps = geoPdfGcps(raw, (x, y) => vp.convertToViewportPoint(x, y));
  await task.destroy?.();
  return { src, georef: gcps ? affineFromGcps(gcps) : null };
}

function geoPdfGcps(raw, toPx) {
  const i = raw.indexOf("/GPTS");
  if (i < 0) return null;
  const nums = (key, from) => {
    const k = raw.indexOf(key, from);
    if (k < 0 || k - from > 4000) return null;
    const m = /\[([^\]]*)\]/.exec(raw.slice(k, k + 2000));
    return m ? m[1].trim().split(/\s+/).map(Number) : null;
  };
  // Словарь Viewport, которому принадлежит /Measure: ищем /BBox до него
  const from = Math.max(0, i - 3000);
  const gpts = nums("/GPTS", i - 1);
  const lpts = nums("/LPTS", from) ?? [0, 1, 0, 0, 1, 0, 1, 1];
  const bboxAt = raw.lastIndexOf("/BBox", i);
  const bbox = bboxAt >= 0 && i - bboxAt < 3000 ? nums("/BBox", bboxAt) : null;
  if (!gpts || gpts.length < 6 || !bbox || bbox.length !== 4) return null;
  const [x0, y0, x1, y1] = bbox;
  const out = [];
  for (let k = 0; k + 1 < gpts.length && k + 1 < lpts.length; k += 2) {
    const [c, r] = toPx(x0 + lpts[k] * (x1 - x0), y0 + lpts[k + 1] * (y1 - y0));
    out.push({ c, r, lat: gpts[k], lon: gpts[k + 1] });
  }
  return out.length >= 3 && out.every((g) => Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180) ? out : null;
}

// ---------- GroundOverlay (KML / KMZ) ----------

// LatLonBox { n, s, e, w, rotation° против часовой } → привязка картинки width × height
export function affineFromLatLonBox({ n, s, e, w, rotation = 0 }, width, height) {
  const cLat = (n + s) / 2;
  const cLon = (e + w) / 2;
  const th = (rotation * Math.PI) / 180;
  const k = Math.cos((cLat * Math.PI) / 180);
  // Картинка растянута на прямоугольник, затем повёрнута вокруг центра (в метрах на местности)
  const toGeo = (c, r) => {
    const lon = w + (c / width) * (e - w);
    const lat = n - (r / height) * (n - s);
    const dx = (lon - cLon) * k;
    const dy = lat - cLat;
    return [cLat + dx * Math.sin(th) + dy * Math.cos(th), cLon + (dx * Math.cos(th) - dy * Math.sin(th)) / k];
  };
  const toPix = (lat, lon) => {
    const dx = (lon - cLon) * k;
    const dy = lat - cLat;
    const ux = dx * Math.cos(th) + dy * Math.sin(th);
    const uy = -dx * Math.sin(th) + dy * Math.cos(th);
    return [((cLon + ux / k - w) / (e - w)) * width, ((n - (cLat + uy)) / (n - s)) * height];
  };
  return { toGeo, toPix, rmsM: null };
}

// ---------- MBTiles ----------

const tileLon = (x, z) => (x / 2 ** z) * 360 - 180;
const tileLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

// Растровые плитки складываются в одну картинку не больше MAX_SIDE (плитки — уже в Web Mercator)
export async function readMbtiles(file) {
  const init = (await import("sql.js/dist/sql-wasm-inline.js")).default;
  const SQL = await init();
  let db;
  try {
    db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new ImportError("badFile");
  }
  try {
    const meta = {};
    try {
      for (const [k, v] of db.exec("SELECT name, value FROM metadata")[0]?.values ?? []) meta[k] = v;
    } catch {
      throw new ImportError("badFile");
    }
    if (/pbf|mvt/i.test(meta.format ?? "")) throw new ImportError("mbtilesVector");
    const zooms = db.exec("SELECT zoom_level, count(*), min(tile_column), max(tile_column), min(tile_row), max(tile_row) FROM tiles GROUP BY zoom_level ORDER BY zoom_level")[0]?.values ?? [];
    if (!zooms.length) throw new ImportError("empty");
    // Самый подробный уровень, который помещается в MAX_SIDE
    const fits = zooms.filter(([, , x0, x1, y0, y1]) => (x1 - x0 + 1) * 256 <= MAX_SIDE && (y1 - y0 + 1) * 256 <= MAX_SIDE);
    const [z, , x0, x1, ty0, ty1] = fits.length ? fits[fits.length - 1] : zooms[0];
    const cols = x1 - x0 + 1;
    const rows = ty1 - ty0 + 1;
    // TMS: строка снизу вверх → XYZ
    const yTop = 2 ** z - 1 - ty1;
    let size = 256;
    const canvas = document.createElement("canvas");
    let ctx = null;
    const stmt = db.prepare("SELECT tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = ?");
    stmt.bind([z]);
    while (stmt.step()) {
      const [x, ty, data] = stmt.get();
      let bmp;
      try {
        bmp = await createImageBitmap(new Blob([data]));
      } catch {
        continue;
      }
      if (!ctx) {
        size = bmp.width || 256;
        const k = Math.min(1, MAX_SIDE / (Math.max(cols, rows) * size));
        canvas.width = Math.round(cols * size * k);
        canvas.height = Math.round(rows * size * k);
        size *= k;
        ctx = canvas.getContext("2d");
      }
      const y = 2 ** z - 1 - ty;
      ctx.drawImage(bmp, (x - x0) * size, (y - yTop) * size, size, size);
      bmp.close?.();
    }
    stmt.free();
    if (!ctx) throw new ImportError("empty");
    const bounds = [
      [tileLat(yTop + rows, z), tileLon(x0, z)],
      [tileLat(yTop, z), tileLon(x1 + 1, z)],
    ];
    return { blob: await encode(canvas), bounds, width: canvas.width, height: canvas.height, crs: "EPSG:3857", kind: "rgb", bands: 4, zoom: z, name: meta.name };
  } finally {
    db.close();
  }
}
