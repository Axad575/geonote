// Чтение файлов импорта карты: какой это формат и что из него получилось.
//
// readImport(files, { lon }) → одно из:
//   { kind: "vector", format, name, raw, crs, guessed, table? }
//       raw — FeatureCollection в координатах файла; crs — код EPSG (число) или объект CRS
//       из .prj (если такой системы нет в списке); guessed — система угадана по числам.
//       table — для CSV / Excel: { columns, rows, latCol, lonCol, sheets?, sheet }
//   { kind: "raster", format, name, raster }   — уже в Web Mercator (GeoTIFF, MBTiles, GroundOverlay)
//   { kind: "scan", format, name, src, georef, world? }
//       картинка без привязки (или с world-файлом без .prj — тогда world.text и система)
// Ошибки — ImportError (lib/geo.js).

import { ImportError, MAX_FILE_MB, formatOf, parseFile, tableToFc } from "./geo";
import { crsFromEpsg, crsFromWkt, guessCrs, sampleCoords } from "./crs";
import { baseName, findEntry, readZip } from "./zip";

export const RASTER_MAX_MB = 250;

const ext = (name) => name.toLowerCase().split(".").pop();
const stem = (name) => name.replace(/\.[^.]+$/, "");

// GeoJSON может нести систему в поле crs (старый стандарт 2008 года)
function geojsonCrs(text) {
  const m = /"crs"\s*:\s*\{[^}]*"name"\s*:\s*"[^"]*?(?:EPSG::?|EPSG:)(\d+)"/i.exec(text.slice(0, 5000));
  return m ? Number(m[1]) : null;
}

// Система координат объектов: из файла (.prj / crs) или угаданная
async function withCrs(base, { wkt = null, code = null, lon }) {
  if (code) {
    const c = crsFromEpsg(code);
    if (c) return { ...base, crs: c.code ?? code, guessed: false };
  }
  if (wkt) {
    const c = await crsFromWkt(wkt);
    if (c) return { ...base, crs: c.code ?? c, guessed: false };
  }
  return { ...base, crs: guessCrs(sampleCoords(base.raw), lon), guessed: true };
}

// Главный файл набора: архив / картинка, к ним — world-файл и .prj
function pickMain(files) {
  const order = ["zip", "kmz", "shp", "mbtiles", "tif", "tiff", "pdf", "jpg", "jpeg", "png", "webp", "gif", "bmp", "xlsx", "xls", "dxf", "kml", "gpx", "geojson", "json", "csv", "txt"];
  return [...files].sort((a, b) => {
    const ia = order.indexOf(ext(a.name));
    const ib = order.indexOf(ext(b.name));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  })[0];
}

const TEXT_FORMATS = ["geojson", "gpx", "csv"];

export async function readImport(fileList, { lon = null } = {}) {
  const files = [...fileList];
  const main = pickMain(files);
  const format = formatOf(main.name);
  const name = stem(main.name);
  const sib = (exts) => files.find((f) => f !== main && exts.includes(ext(f.name)));
  const big = (mb) => {
    if (main.size > mb * 1024 * 1024) throw new ImportError("tooBig", { mb });
  };

  if (format === "xls") throw new ImportError("oldExcel");
  if (format === "dwg") throw new ImportError("dwg");

  if (TEXT_FORMATS.includes(format)) {
    big(MAX_FILE_MB);
    const text = await main.text();
    const p = parseFile(text, format);
    if (format === "csv") return withCrs({ kind: "vector", format, name, raw: p.data, table: { columns: p.columns, rows: p.rows, latCol: p.latCol, lonCol: p.lonCol } }, { lon });
    if (format === "geojson") return withCrs({ kind: "vector", format, name, raw: p.data }, { code: geojsonCrs(text), lon });
    return { kind: "vector", format, name, raw: p.data, crs: 4326, guessed: false };
  }

  if (format === "kml") {
    big(MAX_FILE_MB);
    // KML с GroundOverlay — картинка выбрана вместе с ним
    const entries = files.filter((f) => f !== main).map((f) => ({ name: f.name, read: async () => new Uint8Array(await f.arrayBuffer()) }));
    return kmlOrOverlay(await main.text(), { format, name, entries });
  }

  if (format === "xlsx") {
    big(MAX_FILE_MB * 3);
    const { readXlsx } = await import("./xlsx");
    const sheets = await readXlsx(main);
    // Первый лист, где нашлись столбцы координат (а не титульный «Справка»)
    const { guessLat, guessLon } = await import("./geo");
    const at = sheets.findIndex((sh) => {
      const head = (sh.rows[0] ?? []).map((c) => String(c ?? "").trim());
      return guessLat(head) && guessLon(head) && sh.rows.length > 1;
    });
    return withCrs(tableImport(sheets, Math.max(0, at), { format, name }), { lon });
  }

  if (format === "dxf") {
    big(MAX_FILE_MB * 5);
    const { dxfText, parseDxf } = await import("./dxf");
    const raw = parseDxf(dxfText(new Uint8Array(await main.arrayBuffer())));
    const prj = sib(["prj"]);
    return withCrs({ kind: "vector", format, name, raw }, { wkt: prj ? await prj.text() : null, lon });
  }

  if (format === "shp") {
    big(RASTER_MAX_MB);
    // Архив .zip — или отдельные файлы .shp + .dbf + .prj, выбранные вместе
    let entries;
    if (ext(main.name) === "zip") {
      try {
        entries = await readZip(main);
      } catch {
        throw new ImportError("badFile");
      }
      if (!findEntry(entries, ".shp")) {
        // В архиве может лежать KML / GeoJSON / GeoTIFF
        const inner = entries.find((e) => ["kml", "geojson", "json", "gpx", "csv", "dxf", "tif", "tiff"].includes(ext(e.name)));
        if (!inner) throw new ImportError("noShp");
        const blob = new File([await inner.read()], baseName(inner.name) + "." + ext(inner.name));
        return readImport([blob], { lon });
      }
    } else {
      entries = files.map((f) => ({ name: f.name, read: async () => new Uint8Array(await f.arrayBuffer()), text: () => f.text() }));
      if (!files.some((f) => ext(f.name) === "dbf")) throw new ImportError("shpParts");
    }
    const { readShapefileZip } = await import("./shapefile");
    const { data, wkt } = await readShapefileZip(entries);
    return withCrs({ kind: "vector", format, name, raw: data }, { wkt, lon });
  }

  if (format === "kmz") {
    big(RASTER_MAX_MB);
    let entries;
    try {
      entries = await readZip(main);
    } catch {
      throw new ImportError("badFile");
    }
    const kmlEntry = findEntry(entries, "doc.kml") ?? findEntry(entries, ".kml");
    if (!kmlEntry) throw new ImportError("badFile");
    const text = await kmlEntry.text();
    return kmlOrOverlay(text, { format, name, entries });
  }

  if (format === "mbtiles") {
    big(RASTER_MAX_MB);
    const { readMbtiles } = await import("./raster");
    const raster = await readMbtiles(main);
    return { kind: "raster", format, name: raster.name || name, raster };
  }

  if (format === "tif") {
    const { readGeoTiff } = await import("./geotiff");
    try {
      const raster = await readGeoTiff(main);
      return { kind: "raster", format, name, raster };
    } catch (e) {
      // TIFF без геоключей, но с .tfw — как скан с world-файлом
      if (!(e instanceof ImportError && e.code === "noGeo" && sib(["tfw", "wld"]))) throw e;
      return scanImport(main, files, { format: "img", name, lon, tiff: true });
    }
  }

  if (format === "img") {
    big(RASTER_MAX_MB);
    return scanImport(main, files, { format, name, lon });
  }

  throw new ImportError("unsupported", { ext: ext(main.name).toUpperCase() });
}

// Таблица (лист Excel) → объекты по столбцам широты / долготы
export function tableImport(sheets, index, { format, name }) {
  const sheet = sheets[index];
  const [columns = [], ...rows] = sheet.rows;
  const cols = columns.map((c, i) => String(c ?? "").trim() || `col${i + 1}`);
  const p = tableToFc(cols, rows.map((r) => r.map((x) => String(x ?? ""))));
  return {
    kind: "vector",
    format,
    name,
    raw: p.data,
    table: { columns: cols, rows: rows.map((r) => r.map((x) => String(x ?? ""))), latCol: p.latCol, lonCol: p.lonCol, sheets: sheets.map((s) => s.name), sheet: index, all: sheets },
  };
}

// KML: объекты — векторный слой; если объектов нет, а есть GroundOverlay — растр
async function kmlOrOverlay(text, { format, name, entries = [] }) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const tags = (el, t) => [...el.getElementsByTagNameNS("*", t)];
  const placemarks = tags(doc, "Placemark").length;
  const overlay = tags(doc, "GroundOverlay")[0];
  if (placemarks || !overlay) {
    const p = parseFile(text, "kml");
    return { kind: "vector", format, name, raw: p.data, crs: 4326, guessed: false };
  }
  const box = tags(overlay, "LatLonBox")[0];
  const href = tags(overlay, "href")[0]?.textContent.trim();
  const img = href && entries.find((e) => e.name === href || e.name.endsWith("/" + href) || e.name.toLowerCase() === href.toLowerCase());
  if (!box || !img) throw new ImportError("empty");
  const num = (t) => Number(tags(box, t)[0]?.textContent ?? 0);
  const { affineFromLatLonBox, boundsOf, decodeImage, warpToMercator } = await import("./raster");
  const src = await decodeImage(new Blob([await img.read()]));
  const geo = affineFromLatLonBox({ n: num("north"), s: num("south"), e: num("east"), w: num("west"), rotation: num("rotation") }, src.width, src.height);
  const out = await warpToMercator(src, { toPix: geo.toPix, bounds: boundsOf(geo.toGeo, src.width, src.height) });
  return {
    kind: "raster",
    format,
    name: tags(overlay, "name")[0]?.textContent.trim() || name,
    raster: { ...out, crs: "WGS 84", kind: "rgb", bands: 4, width: src.srcWidth, height: src.srcHeight },
  };
}

// Скан: картинка или PDF; привязка — GeoPDF, world-файл (+ .prj / .aux.xml) или вручную
async function scanImport(main, files, { format, name, lon, tiff = false }) {
  const r = await import("./raster");
  let src;
  let georef = null;
  if (ext(main.name) === "pdf") {
    const pdf = await r.readPdf(main);
    src = pdf.src;
    georef = pdf.georef;
  } else if (tiff) {
    const { fromBlob } = await import("geotiff");
    const im = await (await fromBlob(main)).getImage(0);
    const k = Math.min(1, r.MAX_SIDE / Math.max(im.getWidth(), im.getHeight()));
    const width = Math.max(1, Math.round(im.getWidth() * k));
    const height = Math.max(1, Math.round(im.getHeight() * k));
    const rgb = await im.readRGB({ width, height, interleave: true, enableAlpha: false });
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
    src = { rgba, width, height, scale: k };
  } else {
    src = await r.decodeImage(main);
  }
  const preview = await r.previewOf(src);
  const worldFile = files.find((f) => f !== main && r.isWorldFile(f.name));
  let world = null;
  if (!georef && worldFile) {
    const text = await worldFile.text();
    const prj = files.find((f) => ext(f.name) === "prj");
    const aux = files.find((f) => f.name.toLowerCase().endsWith(".aux.xml"));
    let wkt = prj ? await prj.text() : null;
    if (!wkt && aux) wkt = /<SRS[^>]*>([\s\S]*?)<\/SRS>/i.exec(await aux.text())?.[1]?.replace(/&quot;/g, '"') ?? null;
    const crs = (wkt && (await crsFromWkt(wkt))) || null;
    const code = crs ? crs.code ?? null : guessCrs([r.worldOrigin(text)], lon);
    world = { text, crs: crs ?? code, guessed: !crs, scale: src.scale ?? 1 };
  }
  return { kind: "scan", format, name, src, preview, georef, world };
}
