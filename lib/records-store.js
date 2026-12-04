"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { API_MODE, api, getBoot, pushDiff, setBoot, subscribeBoot, toServer, useBootReady } from "./api/client";
import { useProjects } from "./projects-store";
import { nextRecordId, nowIso } from "./records";
import { normalizeRecordDatum } from "./datum";

// Хранилище записей. Демо-режим: демо-данные + изменения пользователя в localStorage
// (по образцу lib/projects-store.js). Режим сервера: список из /bootstrap, изменения — в API.

const KEY = "gn-records-v1";
const Ctx = createContext(null);

let saved; // undefined — ещё не читали, null — пусто, массив — сохранённые записи
const listeners = new Set();

function readSaved() {
  if (API_MODE) return getBoot()?.records ?? null;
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

// Новая запись: если номер в пространстве уже занят другим участником, сервер выдаёт
// следующий — меняем номер и в кэше
async function putRecord(r, isNew) {
  const res = await api("PUT", `/records/${encodeURIComponent(r.id)}${isNew ? "?create=1" : ""}`, toServer(r));
  if (res.id !== r.id) setBoot("records", (getBoot()?.records ?? []).map((x) => (x.id === r.id ? { ...x, id: res.id } : x)));
}

function writeSaved(list) {
  if (API_MODE) {
    const prev = getBoot()?.records ?? [];
    setBoot("records", list);
    pushDiff(prev, list, {
      put: putRecord,
      del: (r) => api("DELETE", `/records/${encodeURIComponent(r.id)}?project=${encodeURIComponent(r.project)}`),
    });
    return;
  }
  saved = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb) {
  if (API_MODE) return subscribeBoot(cb);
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
  const ready = useBootReady();
  // Старые записи СК-42 хранили введённые числа в coords — приводим к WGS 84 (lib/datum.js)
  const all = useMemo(() => (stored ?? initial).map(normalizeRecordDatum), [stored, initial]);
  // Видны только записи проектов текущего пространства
  const { projects } = useProjects();
  const records = useMemo(() => {
    const ids = new Set(projects.map((p) => p.id));
    return all.filter((r) => ids.has(r.project));
  }, [all, projects]);
  const serverRecords = useMemo(() => {
    const ids = new Set(projects.map((p) => p.id));
    return initial.filter((r) => ids.has(r.project)).map(normalizeRecordDatum);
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
