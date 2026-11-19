// Поиск по данным приложения: записи, проекты, образцы, задачи, файлы, библиотека,
// а также «рядом с точкой» по введённым координатам. Чистые функции — без React.
import { fill } from "./i18n/fill";
import { projectDescription, projectName } from "./projects";
import { distanceM, localText } from "./records";

export const GROUPS = ["near", "records", "projects", "samples", "tasks", "files", "library"];
const NEAR_RADIUS_M = 50000;

// Нижний регистр, ё → е, без лишних пробелов
export const normalize = (s) => String(s ?? "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
export const tokenize = (q) => normalize(q).split(" ").filter(Boolean);

// «41.31, 69.24» / «41,31 69,24» / «41.31;69.24» → { lat, lon }
export function parseCoords(q) {
  const m = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*$/.exec(q);
  if (!m) return null;
  const lat = Number(m[1].replace(",", "."));
  const lon = Number(m[2].replace(",", "."));
  // Нужна дробная часть хотя бы у одного числа — иначе «12 30» это просто текст
  if (!/[.,]/.test(m[1]) && !/[.,]/.test(m[2])) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

// Оценка совпадения: все слова запроса должны встретиться; выше — в названии и в начале слов
function score(tokens, title, rest) {
  const t = normalize(title);
  const all = `${t} ${normalize(rest)}`;
  let s = 0;
  for (const tok of tokens) {
    if (!all.includes(tok)) return 0;
    // Одна буква («проект b») — только начало слова, иначе совпадёт почти всё
    if (tok.length === 1 && !new RegExp(`(^|[^\\p{L}\\p{N}])${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(all)) return 0;
    if (t === tok) s += 100;
    else if (t.startsWith(tok)) s += 40;
    else if (new RegExp(`(^|[\\s·,(«"-])${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)) s += 25;
    else if (t.includes(tok)) s += 15;
    else s += 5;
  }
  return s;
}

// Фрагмент поля вокруг первого совпадения: «…контакт с песчаниками в 20 м…»
function snippet(text, tokens) {
  const norm = text.toLowerCase().replace(/ё/g, "е");
  const tok = tokens.find((x) => norm.includes(x));
  if (!tok) return null;
  const i = norm.indexOf(tok);
  const from = Math.max(0, i - 30);
  const to = Math.min(text.length, i + tok.length + 40);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

// «143» или «0143» тоже находит GN-0143
function idAliases(id) {
  const n = /(\d+)$/.exec(id)?.[1] ?? "";
  return `${id} ${n} ${String(Number(n))}`;
}

/**
 * ctx: { lang, records, projects, documents, types, tp, tl, t }
 *   types — названия типов записей; tp — словарь projects + projectTpl;
 *   tl — словарь library; t — словарь search; fields — подписи полей записи
 * Возвращает { coords, groups: { near: [...], records: [...], ... }, total }
 * Элемент: { key, group, title, subtitle, href, score, meta? }
 */
export function search(query, ctx) {
  const { lang, records, projects, documents, types, tp, tl, t, fields } = ctx;
  const groups = Object.fromEntries(GROUPS.map((g) => [g, []]));
  const q = query.trim();
  if (!q) return { coords: null, groups, total: 0 };

  const base = `/${lang}`;
  const pName = (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, tp.projectTpl) : "";
  };
  const txt = (v) => localText(v, lang);

  // Координаты: записи вокруг точки, ближние сверху
  const coords = parseCoords(q);
  if (coords) {
    groups.near = records
      .filter((r) => r.coords)
      .map((r) => ({ r, d: distanceM(coords, r.coords) }))
      .filter((x) => x.d <= NEAR_RADIUS_M)
      .sort((a, b) => a.d - b.d)
      .map(({ r, d }) => ({
        key: `near-${r.id}`,
        group: "near",
        title: r.id,
        subtitle: [types[r.type], txt(r.rock), pName(r.project)].filter(Boolean).join(" · "),
        href: `${base}/records/${r.id}`,
        score: NEAR_RADIUS_M - d,
        meta: d,
      }));
    return { coords, groups, total: groups.near.length };
  }

  const tokens = tokenize(q);

  for (const r of records) {
    const d = r.details ?? {};
    const title = r.id;
    const rest = [
      idAliases(r.id),
      types[r.type],
      txt(r.rock),
      txt(r.place),
      txt(r.summary),
      txt(r.unit),
      txt(r.contacts),
      txt(d.minerals),
      txt(d.color),
      txt(d.alteration),
      txt(d.fossils),
      pName(r.project),
      r.measurements.map((m) => m.el).join(" "),
      r.draft ? t.draft : "",
    ].join(" · ");
    const s = score(tokens, title, rest);
    const subtitle = [types[r.type], txt(r.rock) || txt(r.summary), pName(r.project)].filter(Boolean).join(" · ");
    // Если слово нашлось в поле, которого нет в подписи, — покажем, где именно
    let note = null;
    if (s && fields) {
      const sub = normalize(`${r.id} ${subtitle}`);
      const missing = tokens.filter((x) => !sub.includes(x));
      if (missing.length) {
        const hidden = [
          ["place", r.place], ["summary", r.summary], ["unit", r.unit], ["contacts", r.contacts],
          ["minerals", d.minerals], ["color", d.color], ["alteration", d.alteration], ["fossils", d.fossils],
        ];
        for (const [k, v] of hidden) {
          const frag = snippet(txt(v), missing);
          if (frag) {
            note = `${fields[k]}: ${frag}`;
            break;
          }
        }
      }
    }
    if (s)
      groups.records.push({
        key: `r-${r.id}`,
        group: "records",
        title: r.id,
        subtitle,
        note,
        href: `${base}/records/${r.id}`,
        score: s + (r.draft ? 0 : 1),
        date: r.date,
      });

    for (const smp of r.samples) {
      const ss = score(tokens, smp.id, `${idAliases(smp.id)} ${r.id}`);
      if (ss)
        groups.samples.push({
          key: `s-${smp.id}`,
          group: "samples",
          title: smp.id,
          subtitle: fill(t.sampleOf, { id: r.id }),
          href: `${base}/records/${r.id}`,
          score: ss,
        });
    }
  }

  for (const p of projects) {
    const name = projectName(p, tp.projectTpl);
    const s = score(tokens, name, [projectDescription(p, tp.description), tp.categories[p.category], tp.statuses[p.status], p.letter].join(" · "));
    if (s)
      groups.projects.push({
        key: `p-${p.id}`,
        group: "projects",
        title: name,
        subtitle: [tp.statuses[p.status], tp.categories[p.category]].filter(Boolean).join(" · "),
        href: `${base}/projects/${p.id}`,
        score: s + (p.status === "archived" ? 0 : 2),
      });

    for (const task of p.taskList ?? []) {
      const title = typeof task.title === "string" ? task.title : task.title[lang];
      const s2 = score(tokens, title, name);
      if (s2)
        groups.tasks.push({
          key: `t-${task.id}`,
          group: "tasks",
          title,
          subtitle: fill(t.taskOf, { project: name }),
          href: `${base}/projects/${p.id}?tab=tasks`,
          score: s2 + (task.status === "done" ? 0 : 1),
        });
    }
    for (const file of p.files ?? []) {
      const s3 = score(tokens, file.name, name);
      if (s3)
        groups.files.push({
          key: `f-${file.id}`,
          group: "files",
          title: file.name,
          subtitle: fill(t.fileOf, { project: name }),
          href: `${base}/projects/${p.id}?tab=files`,
          score: s3,
        });
    }
  }

  for (const doc of documents) {
    const title = doc.title;
    const s = score(tokens, title, [doc.authors, ...(doc.tags ?? []), tl.topics[doc.topic], tl.formats[doc.format], doc.year].join(" · "));
    if (s)
      groups.library.push({
        key: `d-${doc.id}`,
        group: "library",
        title,
        subtitle: [doc.authors, tl.topics[doc.topic], doc.year].filter(Boolean).join(" · "),
        href: `${base}/library/${doc.id}`,
        score: s,
      });
  }

  for (const g of GROUPS) {
    groups[g].sort((a, b) => b.score - a.score || (b.date ?? "").localeCompare(a.date ?? ""));
  }
  const total = GROUPS.reduce((n, g) => n + groups[g].length, 0);
  return { coords, groups, total };
}

// Разбивка строки на части для подсветки совпадений: [{ text, hit }]
export function highlight(text, query) {
  const tokens = tokenize(query);
  const src = String(text ?? "");
  if (!tokens.length || !src) return [{ text: src, hit: false }];
  // Та же длина, что у исходной строки, — чтобы позиции совпадений совпали
  const norm = src.toLowerCase().replace(/ё/g, "е");
  const marks = new Array(src.length).fill(false);
  for (const tok of tokens) {
    let i = norm.indexOf(tok);
    while (i !== -1) {
      for (let k = i; k < i + tok.length; k++) marks[k] = true;
      i = norm.indexOf(tok, i + tok.length);
    }
  }
  const parts = [];
  for (let i = 0; i < src.length; i++) {
    const last = parts.at(-1);
    if (last && last.hit === marks[i]) last.text += src[i];
    else parts.push({ text: src[i], hit: marks[i] });
  }
  return parts;
}
