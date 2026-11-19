// Общие настройки языков — используются и на сервере, и в браузере.
export const locales = ["ru", "uz", "en"];
export const defaultLocale = "ru";
export const LOCALE_COOKIE = "NEXT_LOCALE";

// Как язык подписан в переключателе (всегда на самом языке).
export const localeNames = {
  ru: "Русский",
  uz: "Oʻzbekcha",
  en: "English",
};

export const localeShort = { ru: "RU", uz: "UZ", en: "EN" };

export function isLocale(value) {
  return locales.includes(value);
}
