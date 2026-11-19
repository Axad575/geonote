"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { useProjects } from "./projects-store";
import { nextRecordId, nowIso } from "./records";

// Хранилище записей, пока нет бэкенда: демо-данные + изменения пользователя
// в localStorage (по образцу lib/projects-store.js). Заменить на запросы к API.

const KEY = "gn-records-v1";
const Ctx = createContext(null);

let saved; // undefined — ещё не читали, null — пусто, массив — сохранённые записи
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
  saved = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb) {
  listeners.add(cb);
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

export function RecordsProvider({ initial, children }) {
  const stored = useSyncExternalStore(subscribe, readSaved, () => null);
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const all = stored ?? initial;
  // Видны только записи проектов текущего пространства
  const { projects } = useProjects();
  const records = useMemo(() => {
    const ids = new Set(projects.map((p) => p.id));
    return all.filter((r) => ids.has(r.project));
  }, [all, projects]);
  const serverRecords = useMemo(() => {
    const ids = new Set(projects.map((p) => p.id));
    return initial.filter((r) => ids.has(r.project));
  }, [initial, projects]);

  const change = useCallback((fn) => writeSaved(fn(readSaved() ?? initial)), [initial]);

  // Новые записи — сверху; номер присваивается по порядку
  const create = useCallback(
    (data) => {
      const id = nextRecordId(readSaved() ?? initial);
      change((list) => [{ ...data, id, createdAt: nowIso() }, ...list]);
      return id;
    },
    [change, initial]
  );

  const update = useCallback(
    (id, patch) => change((list) => list.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: nowIso() } : r))),
    [change]
  );

  const remove = useCallback((id) => change((list) => list.filter((r) => r.id !== id)), [change]);

  const value = useMemo(() => ({ records, serverRecords, ready, create, update, remove }), [records, serverRecords, ready, create, update, remove]);
  return <Ctx value={value}>{children}</Ctx>;
}

export function useRecords() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRecords: нет RecordsProvider выше по дереву");
  // Провайдер в layout гидратируется раньше страницы (она приходит потоком внутри
  // Suspense) и к этому моменту уже видит localStorage. Пока гидратируется сам
  // компонент-потребитель, отдаём то же, что видел сервер, — иначе HTML не совпадёт.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return hydrated ? ctx : { ...ctx, records: ctx.serverRecords, ready: false };
}
