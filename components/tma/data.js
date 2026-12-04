import { ME, nowIso } from "@/lib/records";

// Типы записи, которые можно создать в мини-приложении (маршрут — только в полной версии)
export const TMA_TYPES = ["outcrop", "attitude", "sample", "well"];

// Новая запись из мини-приложения — та же схема, что у веб-формы (RecordForm), source: "telegram"
export function tmaRecord({ type = "outcrop", project, coords = null, rock = "", measurement = null, summary = "", photos = [], draft = true }) {
  const name = rock.trim();
  return {
    date: nowIso(),
    type,
    project,
    author: ME,
    coords,
    datum: "wgs84",
    place: "",
    rock: name || null,
    rocks: name ? [{ id: "rk1", name, share: null }] : [],
    details: {},
    measurements: measurement ? [{ id: "m1", quality: "good", note: "", ...measurement }] : [],
    samples: [],
    photos,
    unit: "",
    contacts: "",
    summary: summary.trim(),
    draft,
    source: "telegram",
  };
}

// "045/32", "45 32", "045 / 32" → { az: 45, dip: 32 }; пусто → null; ошибка → false
export function parseAzDip(text) {
  const s = text.trim();
  if (!s) return null;
  const m = /^(\d{1,3}(?:[.,]\d+)?)\s*[/\s\\-]\s*(\d{1,2}(?:[.,]\d+)?)$/.exec(s);
  if (!m) return false;
  const az = Number(m[1].replace(",", "."));
  const dip = Number(m[2].replace(",", "."));
  if (!(az >= 0 && az <= 360 && dip >= 0 && dip <= 90)) return false;
  return { az: az === 360 ? 0 : az, dip };
}

export const azDipText = (m) => (m?.az == null || m?.dip == null ? "" : `${String(Math.round(m.az)).padStart(3, "0")}/${Math.round(m.dip)}`);

// Проект по умолчанию: проект последней своей записи, иначе первый активный
export function defaultProject(records, projects) {
  const ids = new Set(projects.map((p) => p.id));
  const mine = records.filter((r) => r.author === ME && ids.has(r.project)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return mine?.project ?? projects.find((p) => p.status === "active")?.id ?? projects[0]?.id ?? null;
}

export const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
