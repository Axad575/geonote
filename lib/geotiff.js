// GeoTIFF на карте: чтение файла в браузере (библиотека geotiff), перепроекция
// в Web Mercator и картинка для L.imageOverlay. Растр хранится уже перепроецированным
// (WebP/PNG до 2048 пкс по длинной стороне), поэтому на карте ложится точно по границам.
//
// Системы координат: WGS 84 (EPSG:4326 и близкие), СК-42 в градусах (4284),
// Web Mercator (3857), UTM WGS 84 (326xx/327xx), СК-42 Гаусса–Крюгера (284xx, 2492–2522)
// и пользовательская поперечная Меркатора на WGS 84 / Красовском.
// Работает только в браузере (canvas).

import { fromBlob } from "geotiff";
import { crsFromKeys } from "./crs";
import { ImportError } from "./geo";
import { MAX_SIDE, warpToMercator } from "./raster";

export const TIF_MAX_MB = 250;

// ---------- Пиксели ----------

// Гипсометрическая шкала для высот и других одноканальных данных
const RAMP = [
  [0, [38, 115, 0]],
  [0.25, [132, 183, 80]],
  [0.5, [240, 220, 130]],
  [0.75, [176, 120, 60]],
  [1, [250, 250, 250]],
];
function ramp(t) {
  for (let i = 1; i < RAMP.length; i++) {
    if (t <= RAMP[i][0]) {
      const [t0, c0] = RAMP[i - 1];
      const [t1, c1] = RAMP[i];
      const k = (t - t0) / (t1 - t0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k));
    }
  }
  return RAMP[RAMP.length - 1][1];
}

// Значение тега (отложенные теги библиотека читает асинхронно); first — первое из массива
async function tag(fd, name) {
  try {
    return await fd.loadValue(name);
  } catch {
    return undefined;
  }
}
const first = (v) => (v == null || typeof v === "number" ? v : v[0]);

// Обзорный уровень поменьше, но не мельче нужного размера
async function pickImage(tiff, main, rw) {
  const n = await tiff.getImageCount();
  let best = main;
  for (let i = 1; i < n; i++) {
    const im = await tiff.getImage(i);
    const sub = first(await tag(im.fileDirectory, "NewSubfileType")) ?? 0;
    if (sub & 4 || im.getSamplesPerPixel() !== main.getSamplesPerPixel()) continue; // маски
    if (im.getWidth() >= rw && im.getWidth() < best.getWidth()) best = im;
  }
  return best;
}

// Растр в RGBA размера rw × rh; kind — как раскрашен
async function readRgba(tiff, main, rw, rh) {
  const im = await pickImage(tiff, main, rw);
  const fd = main.fileDirectory;
  const pi = first(await tag(fd, "PhotometricInterpretation"));
  const spp = main.getSamplesPerPixel();
  const bits = main.getBitsPerSample(0);
  const fmt = first(await tag(fd, "SampleFormat")) ?? 1; // 1 — целые без знака, 2 — со знаком, 3 — float
  const nodata = main.getGDALNoData();
  const opts = { width: rw, height: rh, resampleMethod: "nearest", interleave: true };
  const out = new Uint8ClampedArray(rw * rh * 4);
  const n = rw * rh;

  // Палитра (часто у сканов геокарт)
  if (pi === 3) {
    const idx = await im.readRasters({ ...opts, samples: [0] });
    const cm = await tag(fd, "ColorMap");
    if (!cm) throw new ImportError("badFile");
    const k = cm.length / 3;
    for (let i = 0; i < n; i++) {
      const v = idx[i];
      out[i * 4] = cm[v] >> 8;
      out[i * 4 + 1] = cm[k + v] >> 8;
      out[i * 4 + 2] = cm[2 * k + v] >> 8;
      out[i * 4 + 3] = v === nodata ? 0 : 255;
    }
    return { rgba: out, kind: "palette" };
  }

  // Цветные: YCbCr (JPEG), CMYK, Lab — переводит сама библиотека
  if (pi === 5 || pi === 6 || pi === 8) {
    const rgb = await im.readRGB(opts);
    for (let i = 0; i < n; i++) {
      out[i * 4] = rgb[i * 3];
      out[i * 4 + 1] = rgb[i * 3 + 1];
      out[i * 4 + 2] = rgb[i * 3 + 2];
      out[i * 4 + 3] = 255;
    }
    return { rgba: out, kind: "rgb" };
  }

  // RGB (и многоканальные снимки — первые три канала)
  if (spp >= 3 && (pi === 2 || fmt !== 3)) {
    const extra = first(await tag(fd, "ExtraSamples"));
    const alpha = pi === 2 && spp >= 4 && extra != null && extra !== 0;
    const samples = alpha ? [0, 1, 2, 3] : [0, 1, 2];
    const r = await im.readRasters({ ...opts, samples });
    const st = samples.length;
    const scale = bits > 8 ? 255 / (2 ** bits - 1) : 1;
    for (let i = 0; i < n; i++) {
      const a = r[i * st];
      const b = r[i * st + 1];
      const c = r[i * st + 2];
      out[i * 4] = a * scale;
      out[i * 4 + 1] = b * scale;
      out[i * 4 + 2] = c * scale;
      const empty = nodata != null && a === nodata && b === nodata && c === nodata;
      out[i * 4 + 3] = empty ? 0 : alpha ? r[i * st + 3] * scale : 255;
    }
    return { rgba: out, kind: "rgb" };
  }

  // Один канал: 8 бит — оттенки серого, иначе (высоты, float) — растяжка и шкала
  const v = await im.readRasters({ ...opts, samples: [0] });
  const bad = (x) => x == null || Number.isNaN(x) || x === nodata || (fmt === 3 && Math.abs(x) > 1e30);
  if (bits === 8 && fmt !== 3) {
    const inv = pi === 0;
    for (let i = 0; i < n; i++) {
      const g = inv ? 255 - v[i] : v[i];
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g;
      out[i * 4 + 3] = bad(v[i]) ? 0 : 255;
    }
    return { rgba: out, kind: "gray" };
  }
  // 2–98 % по выборке значений
  const sample = [];
  const step = Math.max(1, Math.floor(n / 200000));
  for (let i = 0; i < n; i += step) if (!bad(v[i])) sample.push(v[i]);
  if (!sample.length) throw new ImportError("empty");
  sample.sort((a, b) => a - b);
  const lo = sample[Math.floor(sample.length * 0.02)];
  const hi = sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.98))];
  const span = hi - lo || 1;
  for (let i = 0; i < n; i++) {
    if (bad(v[i])) continue;
    const [r, g, b] = ramp(Math.min(1, Math.max(0, (v[i] - lo) / span)));
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return { rgba: out, kind: "values", min: sample[0], max: sample[sample.length - 1], lo, hi };
}

// ---------- Главное ----------

// file: File/Blob. Возвращает { blob, bounds: [[s, w], [n, e]], crs, width, height, bands, kind, min?, max? }
export async function readGeoTiff(file) {
  if (file.size > TIF_MAX_MB * 1024 * 1024) throw new ImportError("tooBig", { mb: TIF_MAX_MB });
  let tiff, main;
  try {
    tiff = await fromBlob(file);
    main = await tiff.getImage(0);
  } catch {
    throw new ImportError("badFile");
  }
  const crs = crsFromKeys(main.getGeoKeys());
  let origin, res;
  try {
    origin = main.getOrigin();
    res = main.getResolution();
  } catch {
    throw new ImportError("noGeo");
  }
  const mw = main.getWidth();
  const mh = main.getHeight();
  const [ox, oy] = origin;
  const [rx, ry] = res;

  // Размер чтения
  const k = Math.min(1, MAX_SIDE / Math.max(mw, mh));
  const rw = Math.max(1, Math.round(mw * k));
  const rh = Math.max(1, Math.round(mh * k));

  // Границы в WGS 84 по точкам на сторонах растра
  let s = 90, w = 180, nn = -90, e = -180;
  const N = 24;
  for (let i = 0; i <= N; i++) {
    for (const [c, r] of [
      [(mw * i) / N, 0],
      [(mw * i) / N, mh],
      [0, (mh * i) / N],
      [mw, (mh * i) / N],
    ]) {
      const [lat, lon] = crs.toWgs(ox + c * rx, oy + r * ry);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new ImportError("crs", { code: crs.label });
      s = Math.min(s, lat);
      nn = Math.max(nn, lat);
      w = Math.min(w, lon);
      e = Math.max(e, lon);
    }
  }
  s = Math.max(s, -85);
  nn = Math.min(nn, 85);
  if (!(s < nn && w < e) || w < -180 || e > 180) throw new ImportError("crs", { code: crs.label });

  let src;
  try {
    src = await readRgba(tiff, main, rw, rh);
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError("badFile");
  }

  // Пиксель чтения ↔ координаты
  const kx = mw / rw;
  const ky = mh / rh;
  const { blob } = await warpToMercator(
    { rgba: src.rgba, width: rw, height: rh },
    {
      toPix: (lat, lon) => {
        const [x, y] = crs.toSrc(lat, lon);
        return [(x - ox) / rx / kx, (y - oy) / ry / ky];
      },
      bounds: [
        [s, w],
        [nn, e],
      ],
    }
  );

  return {
    blob,
    bounds: [
      [s, w],
      [nn, e],
    ],
    crs: crs.label,
    width: mw,
    height: mh,
    bands: main.getSamplesPerPixel(),
    kind: src.kind,
    ...(src.kind === "values" ? { min: src.min, max: src.max } : {}),
  };
}
