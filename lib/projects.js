// Общие помощники для проектов — работают и на сервере, и в браузере.

// Подпись «2 часа назад». Для демо-данных считается на сервере (withUpdatedLabels
// в layout), для сохранённых в браузере — только после гидратации.
export function updatedLabel(p, lang) {
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(p.updated.value, p.updated.unit);
}

export function withUpdatedLabels(projects, lang) {
  return projects.map((p) => ({ ...p, updatedLabel: updatedLabel(p, lang) }));
}

// Демо-проекты без своего названия подписываются «Проект A» и т. п.
export function projectName(p, tpl) {
  return p.name || tpl.replace("{x}", p.letter ?? "");
}

export function projectDescription(p, fallback) {
  return p.letter && !p.name ? fallback : p.description || "";
}

export const progressOf = (p) => (p.tasks.total ? (p.tasks.done / p.tasks.total) * 100 : 0);

// "2026-09-01" → "01.09"
export const dm = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : "—");
// "2026-09-01" → "01.09.2026"
export const dmy = (iso) => (iso ? `${dm(iso)}.${iso.slice(0, 4)}` : "—");

// ---------- Задачи ----------

// «Сегодня» для демо-данных: от него считаются просроченные задачи.
// Фиксированная дата — чтобы сервер и браузер показывали одно и то же.
export const DEMO_TODAY = "2026-11-13";

// Счётчики для списка проектов: выполнено / всего / просрочено
export function taskCounts(list, today = DEMO_TODAY) {
  return {
    done: list.filter((x) => x.status === "done").length,
    total: list.length,
    overdue: list.filter((x) => x.status !== "done" && x.due && x.due < today).length,
  };
}
