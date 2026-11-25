"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { API_MODE, api, getBoot, pushDiff, setBoot, subscribeBoot, toServer, useBootReady } from "./api/client";
import { demoMapLayers } from "./demo-data";
import { useProjects } from "./projects-store";
import { ME, nowIso } from "./records";

// Импортированные слои карты, пока нет бэкенда: демо-слои + загруженные
// пользователем в localStorage (по образцу lib/records-store.js).
// Слой: { id, name, format, project, author, createdAt, color, weight, opacity,
//         visible, labelField, data: FeatureCollection } или для подложки
//         по ссылке { format: "xyz", url, scope } без data.
// scope (только у своих карт XYZ): "personal" — видит только автор, во всех проектах
//   (project = null); "project" или нет поля — видят участники проекта project.

const KEY = "gn-map-layers-v1";

let saved; // undefined — ещё не читали, null — пусто, массив — сохранённые слои
let memory = null; // если файл не поместился в localStorage — держим в памяти до перезагрузки
const listeners = new Set();

// В режиме сервера демо-слоёв нет
const fallback = API_MODE ? [] : demoMapLayers;

function readSaved() {
  if (API_MODE) return getBoot()?.layers ?? null;
  if (memory) return memory;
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

// Возвращает false, если браузер не смог сохранить (переполнено хранилище)
function writeSaved(list) {
  if (API_MODE) {
    const prev = getBoot()?.layers ?? [];
    setBoot("layers", list);
    pushDiff(prev, list, {
      put: (l) => api("PUT", `/layers/${encodeURIComponent(l.id)}`, toServer(l)),
      del: (l) => api("DELETE", `/layers/${encodeURIComponent(l.id)}`),
    });
    return true;
  }
  let ok = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    saved = list;
    memory = null;
  } catch {
    memory = list;
    ok = false;
  }
  listeners.forEach((l) => l());
  return ok;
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

// Личная карта: видна только автору, в любом проекте
export const isPersonal = (l) => l.scope === "personal";

export const LAYER_COLORS = ["#cf222e", "#d97706", "#2f6fdb", "#1e9650", "#8250df", "#57606a"];

export function useMapLayers() {
  const stored = useSyncExternalStore(subscribe, readSaved, () => null);
  const ready = useBootReady();
  const all = stored ?? fallback;
  // Слои видны только в проектах текущего пространства
  const { projects } = useProjects();
  const layers = useMemo(() => {
    const ids = new Set(projects.map((p) => p.id));
    return all.filter((l) => (isPersonal(l) ? l.author === ME : ids.has(l.project)));
  }, [all, projects]);

  const change = useCallback((fn) => writeSaved(fn(readSaved() ?? fallback)), []);

  const add = useCallback(
    (layer) => {
      const id = `L${Date.now().toString(36)}`;
      const list = readSaved() ?? fallback;
      const color = layer.color ?? LAYER_COLORS[list.length % LAYER_COLORS.length];
      const ok = change((l) => [
        { weight: 3, opacity: 100, visible: true, author: ME, createdAt: nowIso(), ...layer, color, id },
        ...l,
      ]);
      return { id, persisted: ok };
    },
    [change]
  );

  const update = useCallback((id, patch) => change((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l))), [change]);
  const remove = useCallback((id) => change((list) => list.filter((l) => l.id !== id)), [change]);

  return { layers, ready, add, update, remove };
}
