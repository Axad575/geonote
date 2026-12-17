"use client";

import { useSyncExternalStore } from "react";

// Текущее время, обновляется раз в step мс (подписи «12 с назад», время в пути).
// На сервере и при гидратации — 0: компоненты показывают пустое значение, потом настоящее.

const stores = new Map(); // step → { subscribe, get }

function storeFor(step) {
  let s = stores.get(step);
  if (s) return s;
  let now = 0;
  let timer = null;
  const listeners = new Set();
  const tick = () => {
    now = Date.now();
    listeners.forEach((l) => l());
  };
  s = {
    subscribe(cb) {
      listeners.add(cb);
      if (!timer) {
        now = Date.now();
        timer = setInterval(tick, step);
      }
      queueMicrotask(cb);
      return () => {
        listeners.delete(cb);
        if (!listeners.size) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    get: () => now,
  };
  stores.set(step, s);
  return s;
}

const server = () => 0;

export function useNow(step = 1000) {
  const s = storeFor(step);
  return useSyncExternalStore(s.subscribe, s.get, server);
}
