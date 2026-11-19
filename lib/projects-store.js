"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { withUpdatedLabels } from "./projects";
import { useWorkspace } from "./workspace-store";
import { projectWorkspace } from "./workspaces";

// Хранилище проектов, пока нет бэкенда: демо-данные + изменения пользователя
// в localStorage. Заменить на запросы к API.

// v2 — у проектов появились taskList и files
const KEY = "gn-projects-v2";
const Ctx = createContext(null);

// ---------- localStorage как внешний источник ----------

let saved; // undefined — ещё не читали, null — пусто, массив — сохранённые проекты
const listeners = new Set();

function readSaved() {
  if (saved === undefined) {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      saved = Array.isArray(v) ? v : null;
    } catch {
      saved = null;
    }
  }
  return saved;
}

function writeSaved(list) {
  saved = list.map(({ updatedLabel, ...p }) => p);
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb) {
  listeners.add(cb);
  // Изменения из другой вкладки
  const onStorage = (e) => {
    if (e.key === KEY) {
      saved = undefined;
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

const noop = () => () => {};

// ---------- Провайдер ----------

const JUST_NOW = { value: 0, unit: "minute" };

export function ProjectsProvider({ lang, initial, children }) {
  // На сервере и при гидратации — null, дальше — содержимое localStorage
  const stored = useSyncExternalStore(subscribe, readSaved, () => null);
  // ready — localStorage прочитан; до этого созданные пользователем проекты неизвестны
  const ready = useSyncExternalStore(noop, () => true, () => false);

  const { current } = useWorkspace();
  const all = useMemo(() => (stored ? withUpdatedLabels(stored, lang) : initial), [stored, lang, initial]);
  // Видны только проекты текущего пространства
  const projects = useMemo(() => all.filter((p) => projectWorkspace(p) === current?.id), [all, current]);

  const change = useCallback((fn) => writeSaved(fn(readSaved() ?? initial)), [initial]);

  const create = useCallback(
    (data) => {
      const id = `p${Date.now().toString(36)}`;
      const d = new Date();
      const two = (n) => String(n).padStart(2, "0");
      const createdAt = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
      change((list) => [
        { id, workspace: current?.id, tasks: { done: 0, total: 0, overdue: 0 }, createdAt, taskList: [], files: [], stations: 0, measures: 0, ...data, updated: JUST_NOW },
        ...list,
      ]);
      return id;
    },
    [change, current]
  );

  const update = useCallback(
    (id, patch) => change((list) => list.map((p) => (p.id === id ? { ...p, ...patch, updated: JUST_NOW } : p))),
    [change]
  );

  const remove = useCallback((id) => change((list) => list.filter((p) => p.id !== id)), [change]);

  const value = useMemo(() => ({ projects, allProjects: all, ready, create, update, remove }), [projects, all, ready, create, update, remove]);
  return <Ctx value={value}>{children}</Ctx>;
}

export function useProjects() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProjects: нет ProjectsProvider выше по дереву");
  return ctx;
}

// Районы работ проектов: Map(id проекта → project.area). У демо-данных на сервере районов
// нет, а сохранённые в браузере видны провайдеру ещё до гидратации страницы (она приходит
// потоком внутри Suspense). Пока гидратируется сам потребитель — пусто, как на сервере,
// иначе HTML не совпадёт (см. useRecords).
const NO_AREAS = new Map();
export function useProjectAreas() {
  const { allProjects } = useProjects();
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return useMemo(() => (hydrated ? new Map(allProjects.filter((p) => p.area?.geometry).map((p) => [p.id, p.area])) : NO_AREAS), [hydrated, allProjects]);
}
