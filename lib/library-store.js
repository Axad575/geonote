"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { API_MODE, api, getBoot, pushDiff, refreshLibrary, setBoot, subscribeBoot, toServer } from "./api/client";
import { documents as demoDocs } from "./demo-data";
import { deleteFile, dropOffline, keepOffline, putFile, withUploads } from "./file-store";
import { ME, nowIso } from "./records";

// Библиотека. Демо-режим: демо-документы + состояние пользователя в localStorage
// { saved: [id], offline: [id], mine: [документ], suggestions: [предложение] }.
// Свои файлы: описание — здесь, содержимое — в lib/file-store (IndexedDB или сервер).
// Режим сервера: catalog (общий каталог), mine и suggestions — таблицы API, saved — личное
// состояние (/me/state). Офлайн-копии — только в этом браузере: файл в IndexedDB,
// список { id документа: id файла } — в localStorage (OFFLINE_KEY).
// id документов сравниваем строками: у демо — числа, у своих — "u-…".

const KEY = "gn-library-v1";
const EMPTY = null;

let saved; // undefined — ещё не читали
const listeners = new Set();

// Состояние из кэша сервера; тот же объект, пока кэш библиотеки не менялся
let fromBoot = { src: null, value: null };
function readBoot() {
  const lib = getBoot()?.library;
  if (!lib) return EMPTY;
  if (fromBoot.src !== lib) {
    fromBoot = {
      src: lib,
      value: { catalog: lib.catalog, saved: lib.state.saved ?? [], mine: lib.mine, suggestions: lib.suggestions },
    };
  }
  return fromBoot.value;
}

function writeBoot(v) {
  const prev = readBoot();
  if (!prev) return; // данные ещё не загружены
  setBoot("library", { ...getBoot().library, mine: v.mine, suggestions: v.suggestions, state: { ...getBoot().library.state, saved: v.saved } });
  pushDiff(prev.mine, v.mine, {
    put: (d) => api("PUT", `/library/${encodeURIComponent(d.id)}`, toServer(d)),
    del: (d) => api("DELETE", `/library/${encodeURIComponent(d.id)}`),
  });
  pushDiff(prev.suggestions, v.suggestions, {
    put: (x) => api("PUT", `/library/suggestions/${encodeURIComponent(x.id)}`, x),
    del: (x) => api("DELETE", `/library/suggestions/${encodeURIComponent(x.id)}`),
  });
  if (prev.saved !== v.saved) api("PATCH", "/me/state", { saved: v.saved }).catch(console.error);
}

function read() {
  if (API_MODE) return readBoot();
  if (saved === undefined) {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      saved = v && typeof v === "object" ? v : EMPTY;
    } catch {
      saved = EMPTY;
    }
  }
  return saved;
}

function write(v) {
  if (API_MODE) return writeBoot(v);
  // Каталог в демо-режиме всегда из кода — в браузере его не храним
  const { catalog: _, ...own } = v;
  saved = own;
  try {
    localStorage.setItem(KEY, JSON.stringify(own));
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

// ---------- Офлайн-копии (режим сервера) ----------

const OFFLINE_KEY = "gn-library-offline";
const NONE = {};
let kept; // undefined — ещё не читали
const keptListeners = new Set();

function readKept() {
  if (kept === undefined) {
    try {
      kept = JSON.parse(localStorage.getItem(OFFLINE_KEY)) || NONE;
    } catch {
      kept = NONE;
    }
  }
  return kept;
}

function writeKept(v) {
  kept = v;
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(v));
  } catch {}
  keptListeners.forEach((l) => l());
}

const subscribeKept = (cb) => {
  keptListeners.add(cb);
  return () => keptListeners.delete(cb);
};

async function toggleKept(d) {
  const k = docKey(d);
  const old = readKept()[k];
  if (old !== d.fileId) await keepOffline(d.fileId);
  // Прежнюю копию удаляем: документ убрали из офлайна или у него сменился файл
  if (old) await dropOffline(old).catch(() => {});
  const next = { ...readKept() };
  if (old === d.fileId) delete next[k];
  else next[k] = d.fileId;
  writeKept(next);
}

const noop = () => () => {};
export const docKey = (d) => String(d.id ?? d);

// Состояние по умолчанию — из демо-данных; в режиме сервера — пусто, пока данные не загружены
const initial = () =>
  API_MODE
    ? { catalog: [], saved: [], mine: [], suggestions: [] }
    : {
        catalog: demoDocs,
        saved: demoDocs.filter((d) => d.saved).map(docKey),
        offline: demoDocs.filter((d) => d.offline).map(docKey),
        mine: [],
        suggestions: [],
      };

export const isOwn = (d) => String(d.id).startsWith("u-");
// id файла документа в lib/file-store; null — файла нет (демо-документ или только ссылка)
export const docFile = (d) => (isOwn(d) ? d.id : d.fileId ?? null);
// Ссылку мог задать другой пользователь — открываем только http(s)
export const docUrl = (d) => (/^https?:\/\//i.test(d.url ?? "") ? d.url : null);
export const MAX_UPLOAD_MB = 50;

// format библиотеки по файлу: pdf | map | table
export function libraryFormat(file) {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (["csv", "xls", "xlsx", "ods", "tsv"].includes(ext)) return "table";
  if (["kml", "kmz", "gpx", "geojson", "tif", "tiff", "png", "jpg", "jpeg", "webp"].includes(ext)) return "map";
  return "pdf";
}

// Пока компонент не гидратирован — состояние из демо-данных, как на сервере
// (иначе счётчики и списки не совпадут с HTML сервера).
export function useLibrary() {
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const stored = useSyncExternalStore(subscribe, read, () => EMPTY);
  const state = useMemo(() => ({ ...initial(), ...(hydrated ? stored : null) }), [hydrated, stored]);

  const docs = useMemo(() => [...state.catalog, ...state.mine], [state.catalog, state.mine]);
  const savedSet = useMemo(() => new Set(state.saved), [state.saved]);
  const keptFiles = useSyncExternalStore(subscribeKept, readKept, () => NONE);
  const offlineSet = useMemo(
    () => new Set(API_MODE ? docs.filter((d) => d.fileId && keptFiles[docKey(d)] === d.fileId).map(docKey) : state.offline),
    [docs, keptFiles, state.offline]
  );

  const change = useCallback((fn) => write(fn({ ...initial(), ...read() })), []);
  const toggle = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  const toggleSaved = useCallback((d) => change((s) => ({ ...s, saved: toggle(s.saved, docKey(d)) })), [change]);
  // В режиме сервера скачивает файл — ошибку (нет связи, нет места) показывает страница
  const toggleOffline = useCallback(
    async (d) => (API_MODE ? toggleKept(d) : change((s) => ({ ...s, offline: toggle(s.offline, docKey(d)) }))),
    [change]
  );
  const canOffline = (d) => !isOwn(d) && (!API_MODE || Boolean(d.fileId));

  // Свой файл: сначала содержимое в IndexedDB, потом описание — чтобы не было описания без файла
  const addDoc = useCallback(
    async (meta, file) => {
      const id = `u-${Date.now().toString(36)}`;
      await putFile(id, file, { personal: true });
      const doc = {
        ...meta,
        id,
        section: "mine",
        author: ME,
        createdAt: nowIso(),
        fileName: file.name,
        mime: file.type,
        sizeMb: Math.max(0.1, Math.round((file.size / 1024 / 1024) * 10) / 10),
      };
      change((s) => ({ ...s, mine: [doc, ...s.mine] }));
      return id;
    },
    [change]
  );

  const updateDoc = useCallback(
    async (id, meta, file) => {
      const patch = { ...meta };
      if (file) {
        await putFile(id, file, { personal: true });
        Object.assign(patch, { fileName: file.name, mime: file.type, sizeMb: Math.max(0.1, Math.round((file.size / 1024 / 1024) * 10) / 10) });
      }
      change((s) => ({ ...s, mine: s.mine.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: nowIso() } : d)) }));
    },
    [change]
  );

  const removeDoc = useCallback(
    async (id) => {
      await deleteFile(id).catch(() => {});
      change((s) => ({ ...s, mine: s.mine.filter((d) => d.id !== id), saved: s.saved.filter((x) => x !== id), ...(s.offline && { offline: s.offline.filter((x) => x !== id) }) }));
    },
    [change]
  );

  const suggest = useCallback(
    async (data, file) => {
      const x = { ...data, id: `s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, status: "review", createdAt: nowIso() };
      if (!API_MODE) return change((s) => ({ ...s, suggestions: [x, ...s.suggestions] }));
      await withUploads("sg", file ? [file] : [], ([fileId]) => api("PUT", `/library/suggestions/${x.id}`, { ...x, fileId }));
      const lib = getBoot()?.library;
      if (lib) setBoot("library", { ...lib, suggestions: [x, ...lib.suggestions] });
      await refreshLibrary().catch(() => {});
    },
    [change]
  );
  const withdraw = useCallback((id) => change((s) => ({ ...s, suggestions: s.suggestions.filter((x) => x.id !== id) })), [change]);

  return {
    ready: hydrated,
    docs,
    saved: savedSet,
    offline: offlineSet,
    suggestions: state.suggestions,
    toggleSaved,
    toggleOffline,
    canOffline,
    addDoc,
    updateDoc,
    removeDoc,
    suggest,
    withdraw,
  };
}
