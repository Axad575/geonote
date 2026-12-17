// Системы координат файлов импорта и экспорта: пересчёт в WGS 84 и обратно.
//
// Свои формулы (точные для полевой работы, с датумом СК-42 из lib/datum.js):
//   WGS 84 (EPSG:4326 и близкие), СК-42 в градусах (4284), Web Mercator (3857),
//   UTM WGS 84 (326xx/327xx), СК-42 Гаусса–Крюгера (284xx, 2492–2522),
//   любая поперечная Меркатора на WGS 84 / Красовском (в т. ч. из .prj).
// Остальные проекции из .prj (Ламберт, Альберс…) — через proj4 (загружается по требованию).
//
// CRS: { label, code?, geographic?, toSrc(lat, lon) → [x, y], toWgs(x, y) → [lat, lon] }

import { fromWgs84, toWgs84 } from "./datum";
import { ImportError } from "./geo";

const RAD = Math.PI / 180;
const R_MERC = 6378137;
const ELL = {
  wgs84: { a: 6378137, f: 1 / 298.257223563 },
  sk42: { a: 6378245, f: 1 / 298.3 },
};

// Поперечная Меркатора (ряды Крюгера, как в lib/geo.js toUtm/fromUtm)
function tm({ a, f }, { k0, lon0, lat0 = 0, fe, fn }) {
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const m = (phi) =>
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const m0 = m(lat0 * RAD);
  return {
    forward(lat, lon) {
      const phi = lat * RAD;
      const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
      const T = Math.tan(phi) ** 2;
      const C = ep2 * Math.cos(phi) ** 2;
      const A = Math.cos(phi) * (lon - lon0) * RAD;
      const x = fe + k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120);
      const y =
        fn +
        k0 * (m(phi) - m0 + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));
      return [x, y];
    },
    inverse(x, y) {
      const mu = (m0 + (y - fn) / k0) / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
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
      const D = (x - fe) / (N1 * k0);
      const lat =
        phi1 -
        ((N1 * tan1) / R1) *
          (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
      const lon = (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / cos1;
      return [lat / RAD, lon0 + lon / RAD];
    },
  };
}

export const geographic = (datum) =>
  datum === "sk42"
    ? {
        geographic: true,
        toSrc: (lat, lon) => {
          const p = fromWgs84(lat, lon, "sk42");
          return [p.lon, p.lat];
        },
        toWgs: (x, y) => {
          const p = toWgs84(y, x, "sk42");
          return [p.lat, p.lon];
        },
      }
    : { geographic: true, toSrc: (lat, lon) => [lon, lat], toWgs: (x, y) => [y, x] };

export const mercator = {
  toSrc: (lat, lon) => [R_MERC * lon * RAD, R_MERC * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))],
  toWgs: (x, y) => [(2 * Math.atan(Math.exp(y / R_MERC)) - Math.PI / 2) / RAD, x / R_MERC / RAD],
};

export function transverse(datum, params) {
  const p = tm(ELL[datum], params);
  // lon0 — осевой меридиан: по нему видно, что X и Y перепутаны (needsSwap)
  if (datum === "wgs84") return { toSrc: p.forward, toWgs: p.inverse, lon0: params.lon0 };
  return {
    lon0: params.lon0,
    toSrc: (lat, lon) => {
      const g = fromWgs84(lat, lon, datum);
      return p.forward(g.lat, g.lon);
    },
    toWgs: (x, y) => {
      const [lat, lon] = p.inverse(x, y);
      const g = toWgs84(lat, lon, datum);
      return [g.lat, g.lon];
    },
  };
}

const WGS_LIKE = new Set([4326, 4258, 4269, 4283, 4167, 4617, 4019]);
const MERC = new Set([3857, 3785, 900913, 102100, 102113]);

// Код EPSG → CRS или null, если формул для него нет
export function crsFromEpsg(code) {
  code = Number(code);
  const label = `EPSG:${code}`;
  if (WGS_LIKE.has(code)) return { label, code, ...geographic("wgs84") };
  if (code === 4284) return { label, code, ...geographic("sk42") };
  if (MERC.has(code)) return { label: "EPSG:3857", code: 3857, ...mercator };
  if (code >= 32601 && code <= 32660) return { label, code, ...transverse("wgs84", { k0: 0.9996, lon0: (code - 32600) * 6 - 183, fe: 500000, fn: 0 }) };
  if (code >= 32701 && code <= 32760) return { label, code, ...transverse("wgs84", { k0: 0.9996, lon0: (code - 32700) * 6 - 183, fe: 500000, fn: 10000000 }) };
  // Пулково 1942 / Гаусс–Крюгер, зона в первых цифрах восточной координаты
  if (code >= 28402 && code <= 28432) {
    const zone = code - 28400;
    return { label, code, ...transverse("sk42", { k0: 1, lon0: zone * 6 - 3, fe: zone * 1e6 + 500000, fn: 0 }) };
  }
  // Пулково 1942 / Гаусс–Крюгер CM 9E … CM 189E, без номера зоны
  if (code >= 2492 && code <= 2522) return { label, code, ...transverse("sk42", { k0: 1, lon0: 9 + (code - 2492) * 6, fe: 500000, fn: 0 }) };
  return null;
}

// Короткие подписи для списка выбора
export function crsName(code, t) {
  code = Number(code);
  if (code === 4326) return "WGS 84 · EPSG:4326";
  if (code === 4284) return `${t?.sk42 ?? "СК-42"} · EPSG:4284`;
  if (code === 3857) return "Web Mercator · EPSG:3857";
  if (code > 32600 && code <= 32660) return `UTM ${code - 32600}N · EPSG:${code}`;
  if (code > 32700 && code <= 32760) return `UTM ${code - 32700}S · EPSG:${code}`;
  if (code >= 28402 && code <= 28432) return `${t?.gk ?? "СК-42 ГК"} ${code - 28400} · EPSG:${code}`;
  return `EPSG:${code}`;
}

// Зоны по долготе
export const utmCode = (lon, lat = 1) => (lat >= 0 ? 32600 : 32700) + Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
export const gkCode = (lon) => 28400 + Math.min(32, Math.max(2, Math.floor(lon / 6) + 1));

// Список выбора: градусы, Web Mercator, UTM и СК-42 ГК для долготы района (±2 зоны)
export function crsOptions(lon = 66) {
  const u = utmCode(lon);
  const g = gkCode(lon);
  const near = (c, lo, hi) => [-2, -1, 0, 1, 2].map((d) => c + d).filter((x) => x >= lo && x <= hi);
  return [4326, 4284, 3857, ...near(u, 32601, 32660), ...near(g, 28402, 28432)];
}

// ---------- GeoTIFF: геоключи ----------

export function crsFromKeys(keys) {
  if (!keys) throw new ImportError("noGeo");
  const model = keys.GTModelTypeGeoKey;
  const datumOf = () => (keys.GeographicTypeGeoKey === 4284 || keys.GeogGeodeticDatumGeoKey === 6284 ? "sk42" : "wgs84");

  if (model === 2 || (!model && keys.GeographicTypeGeoKey)) {
    const code = keys.GeographicTypeGeoKey;
    const known = code && code !== 32767 ? crsFromEpsg(code) : null;
    if (known?.geographic) return known;
    if (code === 32767 || code == null) {
      const d = datumOf();
      return { label: d === "sk42" ? "СК-42" : "WGS 84", ...geographic(d) };
    }
    throw new ImportError("crs", { code: `EPSG:${code}` });
  }

  if (model === 1) {
    const code = keys.ProjectedCSTypeGeoKey;
    const known = code && code !== 32767 ? crsFromEpsg(code) : null;
    if (known) return known;
    // Пользовательская поперечная Меркатора в метрах
    if (code === 32767 && keys.ProjCoordTransGeoKey === 1 && (keys.ProjLinearUnitsGeoKey ?? 9001) === 9001) {
      const lon0 = keys.ProjNatOriginLongGeoKey ?? keys.ProjCenterLongGeoKey;
      if (lon0 != null) {
        const d = datumOf();
        return {
          label: `${d === "sk42" ? "СК-42" : "WGS 84"} · TM ${lon0}°`,
          ...transverse(d, {
            k0: keys.ProjScaleAtNatOriginGeoKey ?? keys.ProjScaleAtCenterGeoKey ?? 1,
            lon0,
            lat0: keys.ProjNatOriginLatGeoKey ?? keys.ProjCenterLatGeoKey ?? 0,
            fe: keys.ProjFalseEastingGeoKey ?? 0,
            fn: keys.ProjFalseNorthingGeoKey ?? 0,
          }),
        };
      }
    }
    throw new ImportError("crs", { code: code === 32767 ? keys.PCSCitationGeoKey || keys.GTCitationGeoKey || "user-defined" : `EPSG:${code}` });
  }
  throw new ImportError("noGeo");
}

// ---------- WKT (.prj шейпфайла, aux.xml, GeoPDF) ----------

const param = (wkt, names) => {
  for (const n of names) {
    const m = new RegExp(`PARAMETER\\[\\s*"${n}"\\s*,\\s*(-?[\\d.eE+-]+)`, "i").exec(wkt);
    if (m) return Number(m[1]);
  }
  return null;
};

// Датум WKT: Пулково / Красовский → СК-42, иначе WGS 84 (остальные — через proj4)
const wktDatum = (wkt) => (/pulkovo|krassow|krasov|sk-?42|D_Pulkovo/i.test(wkt) ? "sk42" : /WGS[_ ]?(19)?84|D_WGS_1984|ETRS|GRS[_ ]?1980|NAD83/i.test(wkt) ? "wgs84" : null);

// WKT → CRS (async — proj4 подгружается только для редких проекций). null — не распознали.
export async function crsFromWkt(wkt) {
  if (!wkt?.trim()) return null;
  const s = wkt.trim();
  const head = s.slice(0, 7).toUpperCase();
  const projected = head.startsWith("PROJCS") || head.startsWith("PROJCR") || head.startsWith("PROJECT");
  // Код EPSG в конце WKT (последний AUTHORITY относится ко всей системе)
  const auth = [...s.matchAll(/(?:AUTHORITY|ID)\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]/gi)].pop();
  if (auth) {
    const c = crsFromEpsg(auth[1]);
    if (c && Boolean(c.geographic) !== projected) return c;
  }
  if (!projected) {
    const d = wktDatum(s);
    if (d) return { label: d === "sk42" ? "СК-42" : "WGS 84", code: d === "sk42" ? 4284 : 4326, ...geographic(d) };
  } else {
    if (/Mercator_Auxiliary_Sphere|Pseudo[_ -]Mercator|Popular Visualisation/i.test(s)) return crsFromEpsg(3857);
    const utm = /UTM[_ ]zone[_ ](\d{1,2})\s*([NS])/i.exec(s);
    if (utm && wktDatum(s) === "wgs84") return crsFromEpsg((utm[2].toUpperCase() === "N" ? 32600 : 32700) + Number(utm[1]));
    if (/Transverse_Mercator|Gauss/i.test(s) && !/Oblique/i.test(s) && /UNIT\[\s*"(metre|meter|m)"/i.test(s.slice(s.lastIndexOf("PARAMETER")))) {
      const d = wktDatum(s);
      const lon0 = param(s, ["central_meridian", "Longitude of natural origin", "longitude_of_center"]);
      if (d && lon0 != null) {
        const p = {
          k0: param(s, ["scale_factor", "Scale factor at natural origin"]) ?? 1,
          lon0,
          lat0: param(s, ["latitude_of_origin", "Latitude of natural origin"]) ?? 0,
          fe: param(s, ["false_easting", "False easting"]) ?? 0,
          fn: param(s, ["false_northing", "False northing"]) ?? 0,
        };
        const name = /^\s*PROJ\w*\[\s*"([^"]+)"/i.exec(s)?.[1]?.replaceAll("_", " ") ?? `TM ${lon0}°`;
        return { label: name, ...transverse(d, p) };
      }
    }
  }
  // Остальное — через proj4
  try {
    const proj4 = (await import("proj4")).default;
    const p = proj4(s, "EPSG:4326");
    const [lon, lat] = p.forward([0, 0]);
    if (!Number.isFinite(lat + lon)) return null;
    const name = /^\s*\w+\[\s*"([^"]+)"/.exec(s)?.[1]?.replaceAll("_", " ") ?? "WKT";
    return {
      label: name,
      geographic: !projected,
      toWgs: (x, y) => {
        const [lo, la] = p.forward([x, y]);
        return [la, lo];
      },
      toSrc: (lat, lon) => p.inverse([lon, lat]),
    };
  } catch {
    return null;
  }
}

// WKT для .prj при выгрузке (в стиле ESRI — его читают QGIS, ArcGIS, MapInfo)
const GCS_WGS = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const GCS_SK42 =
  'GEOGCS["GCS_Pulkovo_1942",DATUM["D_Pulkovo_1942",SPHEROID["Krasovsky_1940",6378245.0,298.3]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const tmWkt = (name, gcs, { fe, fn, lon0, k0 }) =>
  `PROJCS["${name}",${gcs},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",${fe}],PARAMETER["False_Northing",${fn}],PARAMETER["Central_Meridian",${lon0}],PARAMETER["Scale_Factor",${k0}],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;

export function wktOf(code) {
  code = Number(code);
  if (code === 4284) return GCS_SK42;
  if (code === 3857)
    return 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]';
  if (code > 32600 && code <= 32660) return tmWkt(`WGS_1984_UTM_Zone_${code - 32600}N`, GCS_WGS, { fe: 500000, fn: 0, lon0: (code - 32600) * 6 - 183, k0: 0.9996 });
  if (code > 32700 && code <= 32760) return tmWkt(`WGS_1984_UTM_Zone_${code - 32700}S`, GCS_WGS, { fe: 500000, fn: 10000000, lon0: (code - 32700) * 6 - 183, k0: 0.9996 });
  if (code >= 28402 && code <= 28432) {
    const z = code - 28400;
    return tmWkt(`Pulkovo_1942_GK_Zone_${z}`, GCS_SK42, { fe: z * 1e6 + 500000, fn: 0, lon0: z * 6 - 3, k0: 1 });
  }
  return GCS_WGS;
}

// ---------- Определение по самим координатам ----------

// pts: [[x, y]…] из файла; lon — долгота района (центр проекта) для выбора зоны UTM.
// → код EPSG (догадка) — пользователь может поменять в окне импорта.
export function guessCrs(pts, lon = null) {
  const ok = pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (!ok.length) return 4326;
  const all = (f) => ok.every(f);
  if (all(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90)) return 4326;
  // СК-42 ГК: восточная координата с номером зоны впереди (7 500 000 — 7-я зона)
  const zones = new Set(ok.map(([x]) => Math.floor(x / 1e6)));
  if (zones.size === 1) {
    const z = [...zones][0];
    if (z >= 2 && z <= 32 && all(([, y]) => y > 0 && y < 9.4e6)) return 28400 + z;
  }
  // Перепутаны X и Y (у геодезистов X — на север): разберёт swapIfNeeded
  const zy = new Set(ok.map(([, y]) => Math.floor(y / 1e6)));
  if (zy.size === 1) {
    const z = [...zy][0];
    if (z >= 2 && z <= 32 && all(([x]) => x > 0 && x < 9.4e6) && all(([x]) => x > 1e6)) return 28400 + z;
  }
  // UTM: восточная 160–840 км
  if (all(([x, y]) => x > 1.6e5 && x < 8.4e5 && y >= 0 && y < 1e7)) return utmCode(lon ?? 66);
  if (all(([x, y]) => y > 1.6e5 && y < 8.4e5 && x >= 1e6 && x < 1e7)) return utmCode(lon ?? 66);
  if (all(([x, y]) => Math.abs(x) <= 20037509 && Math.abs(y) <= 20037509)) return 3857;
  return utmCode(lon ?? 66);
}

// ---------- Пересчёт объектов ----------

const mapCoords = (c, fn) => (typeof c[0] === "number" ? fn(c) : c.map((x) => mapCoords(x, fn)));

function mapGeom(g, fn) {
  if (!g) return g;
  if (g.type === "GeometryCollection") return { ...g, geometries: g.geometries.map((x) => mapGeom(x, fn)) };
  return { ...g, coordinates: mapCoords(g.coordinates, fn) };
}

const inRange = ([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;

function allIn(g) {
  if (!g) return true;
  if (g.type === "GeometryCollection") return g.geometries.every(allIn);
  const walk = (c) => (typeof c[0] === "number" ? inRange(c) : c.every(walk));
  return walk(g.coordinates);
}

const round = (v) => Math.round(v * 1e7) / 1e7;

// Объекты с координатами системы crs → WGS 84 (геометрии вне диапазона градусов — null).
// swap — X и Y местами (таблицы геодезистов: X — север, Y — восток).
export function reprojectFc(fc, crs, swap = false) {
  if (!crs) return fc;
  if (crs.code === 4326 && !swap) return { ...fc, features: fc.features.map((f) => (f.geometry && !allIn(f.geometry) ? { ...f, geometry: null } : f)) };
  const fn = (c) => {
    const [x, y] = swap ? [c[1], c[0]] : c;
    const [lat, lon] = crs.toWgs(x, y);
    return c.length > 2 ? [round(lon), round(lat), c[2]] : [round(lon), round(lat)];
  };
  return {
    ...fc,
    features: fc.features.map((f) => {
      const g = mapGeom(f.geometry, fn);
      return { ...f, geometry: g && allIn(g) ? g : null };
    }),
  };
}

// Перепутаны ли X и Y: пересчёт «как есть» даёт меньше годных точек, чем с обменом
export function needsSwap(pts, crs) {
  if (!crs || crs.geographic) return false;
  // Годная точка — в диапазоне градусов и (для поперечной Меркатора) не дальше 10° от осевого меридиана
  const good = (sw) =>
    pts.filter(([x, y]) => {
      const [lat, lon] = sw ? crs.toWgs(y, x) : crs.toWgs(x, y);
      return inRange([lon, lat]) && (crs.lon0 == null || Math.abs(lon - crs.lon0) <= 10);
    }).length;
  return good(true) > good(false);
}

// Обратный пересчёт для выгрузки: WGS 84 → crs
export function projectFc(fc, crs) {
  if (!crs || crs.code === 4326) return fc;
  const fn = (c) => {
    const [x, y] = crs.toSrc(c[1], c[0]);
    const r = (v) => Math.round(v * (crs.geographic ? 1e7 : 1000)) / (crs.geographic ? 1e7 : 1000);
    return c.length > 2 ? [r(x), r(y), c[2]] : [r(x), r(y)];
  };
  return { ...fc, features: fc.features.map((f) => ({ ...f, geometry: mapGeom(f.geometry, fn) })) };
}

// Все вершины (для догадки о системе)
export function sampleCoords(fc, max = 2000) {
  const out = [];
  const walk = (c) => {
    if (out.length >= max) return;
    if (typeof c[0] === "number") out.push(c);
    else c.forEach(walk);
  };
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "GeometryCollection") g.geometries.forEach((x) => walk(x.coordinates));
    else walk(g.coordinates);
    if (out.length >= max) break;
  }
  return out;
}
