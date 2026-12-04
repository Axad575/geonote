"use client";

import { remember } from "@/components/LanguageSwitcher";
import { isLocale } from "@/lib/i18n/config";

// Язык мини-приложения. Режим хранится на устройстве (в Telegram — у его встроенного браузера):
// "auto" — как в Telegram (user.language_code), по умолчанию; "manual" — выбран в Настройках.
// Сам язык, как и в веб-версии, — в адресе (/ru/tg…) и в cookie NEXT_LOCALE.

const MODE_KEY = "gn-tma-lang";

export function langMode() {
  try {
    return localStorage.getItem(MODE_KEY) === "manual" ? "manual" : "auto";
  } catch {
    return "auto";
  }
}

export function setLangMode(mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {}
}

// "uz", "ru-RU", "en" → наш язык; другие языки Telegram → null (остаётся текущий)
export function telegramLocale(user) {
  const code = String(user?.language_code ?? "").toLowerCase().split("-")[0];
  return isLocale(code) ? code : null;
}

// Тот же экран на другом языке: /ru/tg/records?x=1 → /uz/tg/records?x=1.
// Смена языка меняет корневой layout, поэтому переход полный — Telegram SDK
// при перезагрузке берёт данные запуска из sessionStorage.
export function switchLocale(next) {
  remember(next);
  const { pathname, search } = window.location;
  const parts = pathname.split("/");
  if (parts[1] === next) return false;
  parts[1] = next;
  window.location.replace(parts.join("/") + search);
  return true;
}
