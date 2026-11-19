"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { isPersonal, useMapLayers } from "./map-layers-store";

// Выбранная подложка — одна на все карты (большая и мини-карты), запоминается в
// localStorage. Значение: "scheme" | "satellite" | "topo" | "geology" | "xyz:<id слоя>".
// Свои карты — слои формата "xyz" из lib/map-layers-store.

const KEY = "gn-basemap";
export const STANDARD_BASEMAPS = ["scheme", "satellite", "topo", "geology"];

let value; // undefined — ещё не читали
const listeners = new Set();

function read() {
  if (value === undefined) {
    try {
      value = localStorage.getItem(KEY) || "scheme";
    } catch {
      value = "scheme";
    }
  }
  return value;
}

function write(v) {
  value = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb) {
  listeners.add(cb);
  const onStorage = (e) => {
    if (e.key === KEY) {
      value = undefined;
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

// project — показывать карты этого проекта (null — всех проектов пространства);
// личные карты (scope "personal") видны всегда.
// Возвращает { basemap, setBasemap, custom: [слои xyz], options: [{ id, label? , layer? }] }.
// Пока компонент не гидратирован — «scheme», как на сервере (иначе не совпадёт HTML).
export function useBasemap(project = null) {
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const stored = useSyncExternalStore(subscribe, read, () => "scheme");
  const { layers } = useMapLayers();
  const custom = useMemo(
    () => (hydrated ? layers.filter((l) => l.format === "xyz" && (isPersonal(l) || !project || l.project === project)) : []),
    [hydrated, layers, project]
  );
  const ids = [...STANDARD_BASEMAPS, ...custom.map((l) => `xyz:${l.id}`)];
  // Своя карта удалена или из другого проекта — показываем схему
  const basemap = hydrated && ids.includes(stored) ? stored : "scheme";
  const setBasemap = useCallback((v) => write(v), []);
  return { basemap, setBasemap, custom };
}

// Слой своей карты по значению подложки
export const customOf = (basemap, custom) => (basemap.startsWith("xyz:") ? custom.find((l) => `xyz:${l.id}` === basemap) ?? null : null);
