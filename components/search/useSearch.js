"use client";

import { useMemo } from "react";
import { useLibrary } from "@/lib/library-store";
import { useProjects } from "@/lib/projects-store";
import { useRecords } from "@/lib/records-store";
import { search } from "@/lib/search";

// Результаты поиска по текущим данным хранилищ.
// d — нужные части словаря: { t: search, types, tp: projects + projectTpl, tl: library }
export function useSearch(query, lang, d) {
  const { records } = useRecords();
  const { projects } = useProjects();
  const { docs: documents } = useLibrary();
  return useMemo(
    () => search(query, { lang, records, projects, documents, types: d.types, tp: d.tp, tl: d.tl, t: d.t, fields: d.fields }),
    [query, lang, records, projects, documents, d]
  );
}

// Недавние запросы — удобство для одного пользователя, хранятся в браузере
const RECENT_KEY = "gn-recent-searches";

export function readRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function rememberQuery(q) {
  const v = q.trim();
  if (!v) return;
  try {
    const list = [v, ...readRecent().filter((x) => x !== v)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {}
}

export function clearRecent() {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {}
}
