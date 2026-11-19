"use client";

import { useSyncExternalStore } from "react";
import { useWorkspace } from "@/lib/workspace-store";

function partOfDay() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "day";
  if (h >= 17 && h < 23) return "evening";
  return "night";
}

const noop = () => () => {};

// Приветствие по местному времени пользователя. На сервере — нейтральное.
export function Greeting({ t }) {
  const part = useSyncExternalStore(noop, partOfDay, () => "default");
  // После регистрации знаем имя: «Добрый вечер, Анвар!»
  const first = useWorkspace().account?.name?.split(" ")[0];
  const text = first ? t[part].replace(/!$/, `, ${first}!`) : t[part];
  return <p className="m-0 mb-1.5 text-lg font-semibold">{text}</p>;
}
