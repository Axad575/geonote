import { lang } from "next/root-params";
import { notFound } from "next/navigation";
import { isLocale } from "@/lib/i18n/config";

const dictionaries = {
  ru: () => import("./dictionaries/ru.json").then((m) => m.default),
  uz: () => import("./dictionaries/uz.json").then((m) => m.default),
  en: () => import("./dictionaries/en.json").then((m) => m.default),
};

export async function getLocale() {
  const locale = await lang();
  if (!isLocale(locale)) notFound();
  return locale;
}

export async function getDictionary() {
  const locale = await getLocale();
  return dictionaries[locale]();
}

export { fill as format } from "@/lib/i18n/fill";
