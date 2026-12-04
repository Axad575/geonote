"use client";

import { useCallback, useSyncExternalStore } from "react";

// Формат показа координат — один на всё приложение (записи, списки, проект, карта),
// запоминается в localStorage этого браузера. Хранятся координаты всегда в градусах WGS 84.
// Значение: "dd" (градусы) | "dms" (градусы, минуты, секунды) | "utm".

export const COORD_FORMATS = ["dd", "dms", "utm"];
const KEY = "gn-coord-format";

let value; // undefined — ещё не читали

function read() {
  if (value === undefined) {
    try {
      const v = localStorage.getItem(KEY);
      value = COORD_FORMATS.includes(v) ? v : "dd";
    } catch {
      value = "dd";
    }
  }
  return value;
}

const listeners = new Set();

function write(v) {
  if (!COORD_FORMATS.includes(v)) return;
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

// [формат, setФормат]. До гидратации — "dd", как на сервере (иначе не совпадёт HTML).
export function useCoordFormat() {
  const fmt = useSyncExternalStore(subscribe, read, () => "dd");
  const set = useCallback((v) => write(v), []);
  return [fmt, set];
}
