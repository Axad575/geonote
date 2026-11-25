"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { API_MODE, api, getBoot, pushDiff, setBoot, subscribeBoot, toServer } from "./api/client";
import { documents as demoDocs } from "./demo-data";
import { deleteFile, putFile } from "./file-store";
import { ME, nowIso } from "./records";

// Библиотека, пока нет сервера: демо-документы + состояние пользователя в localStorage
// { saved: [id], offline: [id], mine: [документ], suggestions: [предложение] }.
// Свои файлы: описание — здесь, содержимое — в lib/file-store (IndexedDB или сервер).
// Режим сервера: mine и suggestions — таблицы API, saved/offline — личное состояние (/me/state).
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
      value: { saved: lib.state.saved ?? [], offline: lib.state.offline ?? [], mine: lib.mine, suggestions: lib.suggestions },
    };
  }
  return fromBoot.value;
}

function writeBoot(v) {
  const prev = readBoot() ?? { saved: [], offline: [], mine: [], suggestions: [] };
  setBoot("library", { mine: v.mine, suggestions: v.suggestions, state: { saved: v.saved, offline: v.offline } });
  pushDiff(prev.mine, v.mine, {
    put: (d) => api("PUT", `/library/${encodeURIComponent(d.id)}`, toServer(d)),
    del: (d) => api("DELETE", `/library/${encodeURIComponent(d.id)}`),
  });
  pushDiff(prev.suggestions, v.suggestions, {
    put: (x) => api("PUT", `/library/suggestions/${encodeURIComponent(x.id)}`, x),
    del: (x) => api("DELETE", `/library/suggestions/${encodeURIComponent(x.id)}`),
  });
  if (prev.saved !== v.saved || prev.offline !== v.offline) api("PATCH", "/me/state", { saved: v.saved, offline: v.offline }).catch(console.error);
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
  saved = v;
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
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
export const docKey = (d) => String(d.id ?? d);

// Состояние по умолчанию — из демо-данных
const initial = () => ({
  saved: demoDocs.filter((d) => d.saved).map(docKey),
  offline: demoDocs.filter((d) => d.offline).map(docKey),
  mine: [],
  suggestions: [],
});

export const isOwn = (d) => String(d.id).startsWith("u-");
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

  const docs = useMemo(() => [...demoDocs, ...state.mine], [state.mine]);
  const savedSet = useMemo(() => new Set(state.saved), [state.saved]);
  const offlineSet = useMemo(() => new Set(state.offline), [state.offline]);

  const change = useCallback((fn) => write(fn({ ...initial(), ...read() })), []);
  const toggle = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  const toggleSaved = useCallback((d) => change((s) => ({ ...s, saved: toggle(s.saved, docKey(d)) })), [change]);
  const toggleOffline = useCallback((d) => change((s) => ({ ...s, offline: toggle(s.offline, docKey(d)) })), [change]);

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
      change((s) => ({ ...s, mine: s.mine.filter((d) => d.id !== id), saved: s.saved.filter((x) => x !== id), offline: s.offline.filter((x) => x !== id) }));
    },
    [change]
  );

  const suggest = useCallback(
    (data) => change((s) => ({ ...s, suggestions: [{ ...data, id: `s-${Date.now().toString(36)}`, status: "review", createdAt: nowIso() }, ...s.suggestions] })),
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
    addDoc,
    updateDoc,
    removeDoc,
    suggest,
    withdraw,
  };
}
