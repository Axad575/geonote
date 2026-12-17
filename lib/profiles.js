// Профили опробования: параллельные линии через район работ с заданным шагом и азимутом,
// на каждой — точки отбора проб через заданное расстояние.
//
// project.profiles = { azimuth, spacing, step, lines: [{ no, line: [[lat, lon], [lat, lon]], m, points: [[lat, lon]…] }] }
//   azimuth — направление профилей от севера по часовой, °; spacing — расстояние между
//   профилями, м; step — шаг точек по профилю, м (0 — без точек); m — длина профиля, м.
// Линия идёт по азимуту; профили нумеруются слева направо, если смотреть вдоль азимута.
// Счёт в местной плоской системе вокруг центра района (погрешность < 0,1 % для районов до ~100 км).

export const PROFILE_COLOR = "#0969da";
export const PROFILE_DEFAULTS = { azimuth: 0, spacing: 100, step: 20 };
const MAX_LINES = 1000;
const MAX_POINTS = 20000;
const RAD = Math.PI / 180;
const r6 = (v) => Math.round(v * 1e6) / 1e6;

// Проверка параметров: null — всё в порядке, иначе код ошибки
export function profileParamsError({ azimuth, spacing, step }) {
  if (!Number.isFinite(azimuth) || azimuth < 0 || azimuth >= 360) return "azimuth";
  if (!Number.isFinite(spacing) || spacing < 1) return "spacing";
  if (!Number.isFinite(step) || step < 0) return "step";
  return null;
}

// geometry — Polygon / MultiPolygon района (GeoJSON, [lon, lat]).
// Возвращает { lines, km, points } или { error: "azimuth" | "spacing" | "step" | "tooMany" | "tooManyPoints" | "none" }
export function makeProfiles(geometry, params) {
  const err = profileParamsError(params);
  if (err) return { error: err };
  const { azimuth, spacing, step } = params;
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  const rings = polys.flat();
  if (!rings.length) return { error: "none" };

  // Местная плоская система, метры
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const ring of rings)
    for (const [lon, lat] of ring) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  const lat0 = (minLat + maxLat) / 2;
  const lon0 = (minLon + maxLon) / 2;
  const kx = 111320 * Math.cos(lat0 * RAD);
  const ky = 110574;
  const xy = rings.map((ring) => ring.map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky]));
  const back = (x, y) => [r6(lat0 + y / ky), r6(lon0 + x / kx)];

  const a = azimuth * RAD;
  const d = [Math.sin(a), Math.cos(a)]; // вдоль профиля
  const n = [Math.cos(a), -Math.sin(a)]; // поперёк, вправо
  const dot = (p, v) => p[0] * v[0] + p[1] * v[1];

  let smin = Infinity, smax = -Infinity;
  for (const ring of xy)
    for (const p of ring) {
      const s = dot(p, n);
      smin = Math.min(smin, s);
      smax = Math.max(smax, s);
    }
  // Профили симметрично относительно середины района
  const c = (smin + smax) / 2;
  const kmin = Math.ceil((smin - c) / spacing);
  const kmax = Math.floor((smax - c) / spacing);
  if (kmax - kmin + 1 > MAX_LINES) return { error: "tooMany" };

  const lines = [];
  let total = 0;
  let count = 0;
  for (let k = kmin; k <= kmax; k++) {
    const s = c + k * spacing;
    const ts = [];
    for (const ring of xy) {
      for (let i = 0; i < ring.length - 1; i++) {
        const p = ring[i];
        const q = ring[i + 1];
        const sp = dot(p, n) - s;
        const sq = dot(q, n) - s;
        if (sp > 0 === sq > 0) continue;
        const u = sp / (sp - sq);
        ts.push(dot([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u], d));
      }
    }
    ts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < ts.length; i += 2) {
      const t0 = ts[i];
      const len = ts[i + 1] - t0;
      if (len < 1) continue;
      const at = (t) => back(n[0] * s + d[0] * t, n[1] * s + d[1] * t);
      const points = [];
      if (step > 0) {
        for (let t = 0; t <= len + 1e-6; t += step) points.push(at(t0 + t));
        count += points.length;
        if (count > MAX_POINTS) return { error: "tooManyPoints" };
      }
      lines.push({ no: lines.length + 1, line: [at(t0), at(t0 + len)], m: Math.round(len), points });
      total += len;
    }
  }
  if (!lines.length) return { error: "none" };
  return { lines, km: total / 1000, points: count };
}

// Для карты (LeafletMap profiles): [{ id, line, points, done?, label, pointLabel(i) }]
// done — Set "no:k" отобранных пикетов (profileProgress): такие точки зелёные
export function profileLayers(profiles, labels, prefix = "", done = null) {
  if (!profiles?.lines?.length) return [];
  const step = profiles.step;
  return profiles.lines.map((p) => {
    const name = labels.profile.replace("{n}", p.no);
    return {
      id: `${prefix}${p.no}`,
      line: p.line,
      points: p.points ?? [],
      done: done ? (p.points ?? []).map((_, k) => done.has(`${p.no}:${k}`)) : null,
      label: `${prefix ? `${prefix} · ` : ""}${name} · ${p.m} ${labels.m}`,
      pointLabel: (i) => `${name} · ${labels.picket.replace("{k}", i).replace("{m}", i * step)}`,
    };
  });
}

// ---------- Записи на профилях ----------
// У записи: profileNo — номер профиля, picket — номер пикета (точки отбора) от начала профиля.

const distM = (a, b) => {
  const kx = 111320 * Math.cos(((a[0] + b[0]) / 2) * RAD);
  return Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * 110574);
};

export const findProfile = (profiles, no) => profiles?.lines?.find((p) => p.no === no) ?? null;
export const picketPoint = (profiles, no, k) => findProfile(profiles, no)?.points?.[k] ?? null;

// Подпись «П-3 · ПК 12 · 240 м»
export function picketText(profiles, no, k, labels) {
  const name = labels.profile.replace("{n}", no);
  if (k == null) return name;
  return `${name} · ${labels.picket.replace("{k}", k).replace("{m}", k * (profiles?.step ?? 0))}`;
}

// Ближайший пикет к точке: { no, k, d } (d — метры) или null
export function nearestPicket(profiles, lat, lon) {
  let best = null;
  for (const p of profiles?.lines ?? [])
    p.points?.forEach((pt, k) => {
      const d = distM(pt, [lat, lon]);
      if (!best || d < best.d) best = { no: p.no, k, d };
    });
  return best;
}

export const distanceToPicket = (profiles, no, k, lat, lon) => {
  const pt = picketPoint(profiles, no, k);
  return pt ? distM(pt, [lat, lon]) : null;
};

// Отобранные пикеты проекта: Set ключей "no:k" и счёт
export function profileProgress(profiles, records) {
  const done = new Set();
  for (const r of records) if (r.profileNo != null && r.picket != null && findProfile(profiles, r.profileNo)?.points?.[r.picket]) done.add(`${r.profileNo}:${r.picket}`);
  const total = (profiles?.lines ?? []).reduce((s, p) => s + (p.points?.length ?? 0), 0);
  return { done, count: done.size, total };
}
