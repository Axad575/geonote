"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

const KEY = "gn-theme";
const listeners = new Set();

function getTheme() {
  return document.documentElement.dataset.theme || "system";
}

function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Текущая тема для любых компонентов: "system" | "light" | "dark"
export function useTheme() {
  return useSyncExternalStore(subscribe, getTheme, () => "system");
}

export function setTheme(next) {
  const root = document.documentElement;
  try {
    if (next === "system") {
      delete root.dataset.theme;
      localStorage.removeItem(KEY);
    } else {
      root.dataset.theme = next;
      localStorage.setItem(KEY, next);
    }
  } catch {
    // localStorage недоступен — тема просто не запомнится
  }
  listeners.forEach((l) => l());
}

const ORDER = ["system", "light", "dark"];

function Icon({ theme }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (theme === "light")
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  if (theme === "dark")
    return (
      <svg {...common}>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    );
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  );
}

// labels: { system, light, dark, switch } — из словаря
export function ThemeToggle({ labels }) {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "system");

  // В dev-режиме Strict Mode пересоздаёт <html> и стирает data-theme,
  // выставленный встроенным скриптом. Возвращаем его до отрисовки.
  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if ((saved === "light" || saved === "dark") && getTheme() !== saved) {
        document.documentElement.dataset.theme = saved;
        listeners.forEach((l) => l());
      }
    } catch {
      // localStorage недоступен
    }
  }, []);
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];

  return (
    <button
      type="button"
      className="gn-btn"
      onClick={() => setTheme(next)}
      aria-label={`${labels[theme]}. ${labels.switch}`}
      title={labels[theme]}
    >
      <Icon theme={theme} />
    </button>
  );
}
