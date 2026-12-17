// Выгрузка объектов (FeatureCollection в WGS 84) во все форматы карты:
// GeoJSON, KML, KMZ, GPX, CSV (WKT), Excel, Shapefile, DXF — и растров: GeoTIFF, PNG + world-файл, KMZ.
// Используется для импортированных слоёв (MapDetails) и для записей (lib/export.js).

import { crsFromEpsg, gkCode, projectFc, utmCode, wktOf } from "./crs";
import { shapefileFiles } from "./shapefile";
import { toDxf } from "./dxf";
import { writeXlsx } from "./xlsx";
import { writeZip } from "./zip";

const esc = (s) => String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
const valText = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

// ---------- WKT ----------

const pt = (c) => c.slice(0, 2).join(" ");
const ring = (r) => `(${r.map(pt).join(", ")})`;
export function toWkt(g) {
  if (!g) return "";
  switch (g.type) {
    case "Point":
      return `POINT (${pt(g.coordinates)})`;
    case "MultiPoint":
      return `MULTIPOINT (${g.coordinates.map((c) => `(${pt(c)})`).join(", ")})`;
    case "LineString":
      return `LINESTRING ${ring(g.coordinates)}`;
    case "MultiLineString":
      return `MULTILINESTRING (${g.coordinates.map(ring).join(", ")})`;
    case "Polygon":
      return `POLYGON (${g.coordinates.map(ring).join(", ")})`;
    case "MultiPolygon":
      return `MULTIPOLYGON (${g.coordinates.map((p) => `(${p.map(ring).join(", ")})`).join(", ")})`;
    case "GeometryCollection":
      return `GEOMETRYCOLLECTION (${g.geometries.map(toWkt).join(", ")})`;
    default:
      return "";
  }
}

// ---------- Таблица (CSV / Excel) ----------

const fieldsOf = (fc) => {
  const keys = [];
  for (const f of fc.features) for (const k of Object.keys(f.properties ?? {})) if (!keys.includes(k)) keys.push(k);
  return keys;
};

// Строки таблицы: свойства, затем lat/lon (для точек — сама точка) и геометрия WKT
export function tableRows(fc) {
  const keys = fieldsOf(fc);
  return [
    [...keys, "lat", "lon", "wkt"],
    ...fc.features.map((f) => {
      const g = f.geometry;
      const p = g?.type === "Point" ? g.coordinates : null;
      return [...keys.map((k) => (typeof f.properties?.[k] === "number" ? f.properties[k] : valText(f.properties?.[k]))), p ? p[1] : "", p ? p[0] : "", toWkt(g)];
    }),
  ];
}

const cell = (v) => {
  const s = valText(v);
  return /[",\r\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const csvOf = (rows) => `﻿${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;

// ---------- KML / GPX ----------

const kmlColor = (hex = "#cf222e", alpha = "ff") => {
  const h = hex.replace("#", "").padEnd(6, "0");
  return `${alpha}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
};
const kc = (c) => `${c[0]},${c[1]}${c[2] != null ? `,${c[2]}` : ""}`;

function kmlGeom(g) {
  if (!g) return "";
  switch (g.type) {
    case "Point":
      return `<Point><coordinates>${kc(g.coordinates)}</coordinates></Point>`;
    case "LineString":
      return `<LineString><tessellate>1</tessellate><coordinates>${g.coordinates.map(kc).join(" ")}</coordinates></LineString>`;
    case "Polygon":
      return `<Polygon>${g.coordinates
        .map((r, i) => `<${i ? "innerBoundaryIs" : "outerBoundaryIs"}><LinearRing><coordinates>${r.map(kc).join(" ")}</coordinates></LinearRing></${i ? "innerBoundaryIs" : "outerBoundaryIs"}>`)
        .join("")}</Polygon>`;
    case "MultiPoint":
      return `<MultiGeometry>${g.coordinates.map((c) => kmlGeom({ type: "Point", coordinates: c })).join("")}</MultiGeometry>`;
    case "MultiLineString":
      return `<MultiGeometry>${g.coordinates.map((c) => kmlGeom({ type: "LineString", coordinates: c })).join("")}</MultiGeometry>`;
    case "MultiPolygon":
      return `<MultiGeometry>${g.coordinates.map((c) => kmlGeom({ type: "Polygon", coordinates: c })).join("")}</MultiGeometry>`;
    case "GeometryCollection":
      return `<MultiGeometry>${g.geometries.map(kmlGeom).join("")}</MultiGeometry>`;
    default:
      return "";
  }
}

// opts: { name, color, labelField, describe(f) }
export function fcToKml(fc, { name = "Geo-Note", color, labelField, describe } = {}) {
  const pms = fc.features
    .filter((f) => f.geometry)
    .map((f) => {
      const props = f.properties ?? {};
      const title = labelField ? props[labelField] : props.name ?? props.id ?? "";
      const data = Object.entries(props)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(valText(v))}</value></Data>`)
        .join("");
      const desc = describe ? describe(f) : "";
      return `<Placemark>${title !== "" ? `<name>${esc(title)}</name>` : ""}${desc ? `<description>${esc(desc)}</description>` : ""}<styleUrl>#s</styleUrl>${data ? `<ExtendedData>${data}</ExtendedData>` : ""}${kmlGeom(f.geometry)}</Placemark>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${esc(name)}</name>
<Style id="s"><LineStyle><color>${kmlColor(color)}</color><width>3</width></LineStyle><PolyStyle><color>${kmlColor(color, "40")}</color></PolyStyle><IconStyle><color>${kmlColor(color)}</color></IconStyle></Style>
${pms.join("\n")}
</Document>
</kml>
`;
}

// GPX: точки → wpt, линии → trk, полигоны → trk по внешнему кольцу
export function fcToGpx(fc, { name = "Geo-Note", labelField } = {}) {
  const wpts = [];
  const trks = [];
  const title = (f) => esc(labelField ? f.properties?.[labelField] : f.properties?.name ?? f.properties?.id ?? "");
  const wpt = (c, f) => `<wpt lat="${c[1]}" lon="${c[0]}">${c[2] != null ? `<ele>${c[2]}</ele>` : ""}<name>${title(f)}</name></wpt>`;
  const seg = (line) => `<trkseg>${line.map((c) => `<trkpt lat="${c[1]}" lon="${c[0]}">${c[2] != null ? `<ele>${c[2]}</ele>` : ""}</trkpt>`).join("")}</trkseg>`;
  const walk = (g, f) => {
    if (!g) return;
    if (g.type === "Point") wpts.push(wpt(g.coordinates, f));
    else if (g.type === "MultiPoint") g.coordinates.forEach((c) => wpts.push(wpt(c, f)));
    else if (g.type === "LineString") trks.push(`<trk><name>${title(f)}</name>${seg(g.coordinates)}</trk>`);
    else if (g.type === "MultiLineString") trks.push(`<trk><name>${title(f)}</name>${g.coordinates.map(seg).join("")}</trk>`);
    else if (g.type === "Polygon") trks.push(`<trk><name>${title(f)}</name>${seg(g.coordinates[0])}</trk>`);
    else if (g.type === "MultiPolygon") trks.push(`<trk><name>${title(f)}</name>${g.coordinates.map((p) => seg(p[0])).join("")}</trk>`);
    else if (g.type === "GeometryCollection") g.geometries.forEach((x) => walk(x, f));
  };
  fc.features.forEach((f) => walk(f.geometry, f));
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Geo-Note" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(name)}</name></metadata>
${[...wpts, ...trks].join("\n")}
</gpx>
`;
}

// ---------- Системы координат выгрузки ----------

// Центр объектов — для выбора зоны UTM / ГК
export function centerLon(fc) {
  let sum = 0;
  let n = 0;
  const walk = (c) => {
    if (typeof c[0] === "number") {
      sum += c[0];
      n++;
    } else c.forEach(walk);
  };
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "GeometryCollection") g.geometries.forEach((x) => walk(x.coordinates));
    else walk(g.coordinates);
    if (n > 5000) break;
  }
  return n ? sum / n : 66;
}

// "wgs84" | "utm" | "gk" → код EPSG для этих объектов
export function exportEpsg(kind, fc) {
  const lon = centerLon(fc);
  return kind === "utm" ? utmCode(lon) : kind === "gk" ? gkCode(lon) : 4326;
}

// ---------- Общая выгрузка ----------

export const VECTOR_EXPORTS = ["geojson", "kml", "kmz", "gpx", "csv", "xlsx", "shp", "dxf"];
// Форматы, где можно выбрать систему координат (DXF — только в метрах)
export const CRS_EXPORTS = { shp: ["wgs84", "utm", "gk"], dxf: ["utm", "gk"], csv: ["wgs84", "utm", "gk"], xlsx: ["wgs84", "utm", "gk"] };

const MIME = {
  geojson: "application/geo+json",
  kml: "application/vnd.google-earth.kml+xml",
  kmz: "application/vnd.google-earth.kmz",
  gpx: "application/gpx+xml",
  csv: "text/csv;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  shp: "application/zip",
  dxf: "application/dxf",
};

// Таблица в выбранной системе: для проекции вместо lat/lon — x/y и код EPSG
function projectedRows(fc, epsg) {
  if (epsg === 4326) return tableRows(fc);
  const crs = crsFromEpsg(epsg);
  const p = projectFc(fc, crs);
  const keys = fieldsOf(fc);
  return [
    [...keys, "x_east", "y_north", "epsg", "wkt"],
    ...p.features.map((f) => {
      const c = f.geometry?.type === "Point" ? f.geometry.coordinates : null;
      return [...keys.map((k) => (typeof f.properties?.[k] === "number" ? f.properties[k] : valText(f.properties?.[k]))), c ? c[0] : "", c ? c[1] : "", epsg, toWkt(f.geometry)];
    }),
  ];
}

// fc — в WGS 84; opts: { name, file, color, labelField, crs: "wgs84"|"utm"|"gk", sheets?, describe? }
// → { blob, filename }
export async function exportVector(fc, format, opts = {}) {
  const file = opts.file ?? "geonote";
  const name = opts.name ?? file;
  const epsg = CRS_EXPORTS[format] ? exportEpsg(opts.crs ?? CRS_EXPORTS[format][0], fc) : 4326;
  const suffix = epsg === 4326 ? "" : ` (EPSG ${epsg})`;
  let data;
  let ext = format;
  if (format === "geojson") data = JSON.stringify({ type: "FeatureCollection", name, features: fc.features }, null, 2);
  else if (format === "kml") data = fcToKml(fc, opts);
  else if (format === "kmz") data = await writeZip([{ name: "doc.kml", data: fcToKml(fc, opts) }], MIME.kmz);
  else if (format === "gpx") data = fcToGpx(fc, opts);
  else if (format === "csv") data = csvOf(projectedRows(fc, epsg));
  else if (format === "xlsx") data = await writeXlsx(opts.sheets ?? [{ name: name.slice(0, 31), rows: projectedRows(fc, epsg) }]);
  else if (format === "shp") {
    ext = "zip";
    const base = file.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "layer";
    data = await writeZip(shapefileFiles(projectFc(fc, crsFromEpsg(epsg)), base, epsg));
  } else if (format === "dxf") {
    data = toDxf(projectFc(fc, crsFromEpsg(epsg)), {
      layerOf: opts.layerOf ?? (() => name),
      labelOf: (f) => (opts.labelField ? f.properties?.[opts.labelField] : f.properties?.name ?? f.properties?.id ?? ""),
    });
  } else throw new Error(`format ${format}`);
  const blob = data instanceof Blob ? data : new Blob([data], { type: MIME[format] });
  return { blob, filename: `${file}${suffix}.${format === "shp" ? "shp.zip" : ext}` };
}

// ---------- Растры ----------

export const RASTER_EXPORTS = ["tif", "png", "kmz"];

const R = 6378137;
const merc = (lat, lon) => [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];

async function rgbaOf(blob) {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

// layer: { name, bounds: [[s, w], [n, e]] }, image — Blob растра (WebP/PNG в Web Mercator)
export async function exportRaster(layer, image, format, file) {
  const [[s, w], [n, e]] = layer.bounds;
  if (format === "kmz") {
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(layer.name)}</name>
<GroundOverlay><name>${esc(layer.name)}</name><Icon><href>image.png</href></Icon><LatLonBox><north>${n}</north><south>${s}</south><east>${e}</east><west>${w}</west></LatLonBox></GroundOverlay>
</Document></kml>
`;
    // Google Earth растягивает картинку линейно по широте — для небольших карт разница незаметна
    const { canvas } = await rgbaOf(image);
    const png = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    return { blob: await writeZip([{ name: "doc.kml", data: kml }, { name: "image.png", data: png, store: true }], MIME.kmz), filename: `${file}.kmz` };
  }
  const { canvas, data } = await rgbaOf(image);
  const W = canvas.width;
  const H = canvas.height;
  const [x0, y0] = merc(s, w);
  const [x1, y1] = merc(n, e);
  const sx = (x1 - x0) / W;
  const sy = (y1 - y0) / H;
  if (format === "png") {
    const png = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    // World-файл: центр левого верхнего пикселя
    const pgw = [sx, 0, 0, -sy, x0 + sx / 2, y1 - sy / 2].map((v) => v.toFixed(10)).join("\r\n");
    const files = [
      { name: `${file}.png`, data: png, store: true },
      { name: `${file}.pgw`, data: pgw },
      { name: `${file}.png.aux.xml`, data: `<PAMDataset><SRS>${esc(wktOf(3857))}</SRS></PAMDataset>` },
      { name: `${file}.prj`, data: wktOf(3857) },
    ];
    return { blob: await writeZip(files), filename: `${file}.png.zip` };
  }
  // GeoTIFF RGBA, EPSG:3857
  const { writeArrayBuffer } = await import("geotiff");
  const buf = writeArrayBuffer(new Uint8Array(data), {
    width: W,
    height: H,
    BitsPerSample: [8, 8, 8, 8],
    SamplesPerPixel: [4],
    PhotometricInterpretation: 2,
    ExtraSamples: [2],
    SampleFormat: [1, 1, 1, 1],
    ModelPixelScale: [sx, sy, 0],
    ModelTiepoint: [0, 0, 0, x0, y1, 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 3857,
  });
  return { blob: new Blob([buf], { type: "image/tiff" }), filename: `${file}.tif` };
}

// Скачать Blob
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[\\/:*?"<>|]+/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
