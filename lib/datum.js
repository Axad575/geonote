// Датумы (системы отсчёта) координат и пересчёт между ними. Работает и на сервере, и в браузере.
//
// Правило хранения записи:
//   r.coords    — всегда WGS 84 (на них работают карта, район работ, расстояния, поиск, экспорт);
//   r.datum     — в какой системе геолог ввёл координаты ("wgs84" | "sk42");
//   r.coordsSrc — { lat, lon } как введены, только если r.datum не WGS 84.
// Старые записи СК-42 без coordsSrc хранили введённые числа прямо в coords —
// normalizeRecordDatum пересчитывает их при чтении.

export const DATUMS = ["wgs84", "sk42"];
export const EPSG = { wgs84: 4326, sk42: 4284 };

const ELLIPSOIDS = {
  wgs84: { a: 6378137, f: 1 / 298.257223563 },
  sk42: { a: 6378245, f: 1 / 298.3 }, // эллипсоид Красовского
};

// СК-42 → WGS 84: параметры ГОСТ Р 51794-2008, в соглашении «position vector»
// (как +towgs84=23.57,-140.95,-79.8,0,0.35,0.79,-0.22 в PROJ). Точность — первые метры;
// если у заказчика есть местные параметры для Узбекистана, их можно подставить сюда.
const TO_WGS84 = {
  sk42: { dx: 23.57, dy: -140.95, dz: -79.8, rx: 0, ry: 0.35, rz: 0.79, ppm: -0.22 },
};

const RAD = Math.PI / 180;
const SEC = RAD / 3600;

function toEcef(lat, lon, h, { a, f }) {
  const e2 = f * (2 - f);
  const p = lat * RAD;
  const l = lon * RAD;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  return [(N + h) * Math.cos(p) * Math.cos(l), (N + h) * Math.cos(p) * Math.sin(l), (N * (1 - e2) + h) * Math.sin(p)];
}

function fromEcef([x, y, z], { a, f }) {
  const e2 = f * (2 - f);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + e2 * N * Math.sin(lat), p);
  }
  return { lat: lat / RAD, lon: Math.atan2(y, x) / RAD };
}

// Преобразование Гельмерта (7 параметров, малые углы); inverse — обратное направление
function helmert([x, y, z], t, inverse = false) {
  const k = inverse ? -1 : 1;
  const rx = k * t.rx * SEC;
  const ry = k * t.ry * SEC;
  const rz = k * t.rz * SEC;
  const s = 1 + k * t.ppm * 1e-6;
  return [
    k * t.dx + s * (x - rz * y + ry * z),
    k * t.dy + s * (rz * x + y - rx * z),
    k * t.dz + s * (-ry * x + rx * y + z),
  ];
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

// Координаты в датуме datum → WGS 84
export function toWgs84(lat, lon, datum = "wgs84") {
  const t = TO_WGS84[datum];
  if (!t) return { lat, lon };
  const p = fromEcef(helmert(toEcef(lat, lon, 0, ELLIPSOIDS[datum]), t), ELLIPSOIDS.wgs84);
  return { lat: round6(p.lat), lon: round6(p.lon) };
}

// WGS 84 → координаты в датуме datum (для показа в форме, если геолог работает в СК-42)
export function fromWgs84(lat, lon, datum = "wgs84") {
  const t = TO_WGS84[datum];
  if (!t) return { lat, lon };
  const p = fromEcef(helmert(toEcef(lat, lon, 0, ELLIPSOIDS.wgs84), t, true), ELLIPSOIDS[datum]);
  return { lat: round6(p.lat), lon: round6(p.lon) };
}

// Запись к правилу хранения (см. выше). Не меняет записи WGS 84 и уже пересчитанные.
export function normalizeRecordDatum(r) {
  const datum = r.datum ?? "wgs84";
  if (!r.coords || datum === "wgs84" || r.coordsSrc || !TO_WGS84[datum]) return r;
  const src = { lat: r.coords.lat, lon: r.coords.lon };
  return { ...r, coordsSrc: src, coords: { ...r.coords, ...toWgs84(src.lat, src.lon, datum) } };
}
