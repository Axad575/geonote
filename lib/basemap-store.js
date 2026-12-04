"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { isPersonal, useMapLayers } from "./map-layers-store";

// Выбранная подложка — одна на все карты (большая и мини-карты), запоминается в
// localStorage. Значение: "scheme" | "satellite" | "topo" | "geology" | "xyz:<id слоя>".
// Свои карты — слои формата "xyz" из lib/map-layers-store.

const KEY = "gn-basemap";

// Стандартные подложки (тайлы XYZ). Используются картами (LeafletMap) и схемой в печатных документах.
export const BASEMAPS = {
  scheme: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
    className: "gn-tiles-scheme",
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Esri, Maxar, Earthstar Geographics",
    maxZoom: 19,
  },
  topo: {
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA), &copy; OpenStreetMap',
    maxZoom: 17,
  },
  // Геологическая карта Macrostrat поверх схемы. Для Средней Азии у неё есть
  // только обзорный слой до z5 — дальше эти тайлы растягиваются (nativeZoom)
  geology: {
    url: "https://tiles.macrostrat.org/carto/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://macrostrat.org">Macrostrat</a>',
    maxZoom: 18,
    over: "scheme",
    opacity: 0.5,
    nativeZoom: 5,
  },
};

// Тайловые слои подложки снизу вверх и подпись источников (простым текстом) —
// для печатной схемы. Своя карта и геология лежат поверх схемы OSM.
// null — подложка не найдена (своя карта удалена)
export function basemapStack(basemap, custom = []) {
  const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/&copy;/g, "©");
  const layer = (d, extra = {}) => ({ url: d.url, maxZoom: d.maxZoom, opacity: 1, ...extra });
  const own = customOf(basemap, custom);
  if (basemap.startsWith("xyz:") && !own) return null;
  const def = own ? { url: own.url, attribution: own.name, maxZoom: 19, over: "scheme", opacity: own.opacity / 100 } : BASEMAPS[basemap];
  if (!def) return null;
  const list = def.over
    ? [layer(BASEMAPS[def.over]), layer(def, { opacity: def.opacity, maxZoom: def.nativeZoom ?? def.maxZoom })]
    : [layer(def)];
  const attribution = [...new Set([def.over && plain(BASEMAPS[def.over].attribution), own ? own.name : plain(def.attribution)].filter(Boolean))].join("; ");
  return { layers: list, attribution };
}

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
