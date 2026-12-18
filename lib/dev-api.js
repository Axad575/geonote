"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";

// Данные консоли разработчика из geonote-api (/admin/*).
// { data, error, reload }: при повторной загрузке прежние данные остаются на экране
export function useAdmin(path) {
  const [state, setState] = useState({ path: null, data: null, error: null });
  const load = useCallback(
    () =>
      api("GET", `/admin${path}`).then(
        (data) => setState({ path, data, error: null }),
        (error) => setState((s) => ({ path, data: s.path === path ? s.data : null, error }))
      ),
    [path]
  );
  useEffect(() => {
    load();
  }, [load]);
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : null, reload: load };
}

export const adminPost = (path, body = {}) => api("POST", `/admin${path}`, body);

// 1536 → «1,5 КБ»
export function bytesText(b, lang, units) {
  const keys = ["b", "kb", "mb", "gb"];
  let i = 0;
  let v = Number(b) || 0;
  while (v >= 1024 && i < keys.length - 1) {
    v /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: v < 10 && i ? 1 : 0 }).format(v)} ${units[keys[i]]}`;
}

const STEPS = [["year", 31536e3], ["month", 2592e3], ["day", 86400], ["hour", 3600], ["minute", 60]];

export const within = (iso, ms) => Boolean(iso) && Date.now() - new Date(iso).getTime() < ms;

// ISO-время → «2 часа назад»
export function agoText(iso, lang) {
  const sec = (new Date(iso).getTime() - Date.now()) / 1000;
  const [unit, size] = STEPS.find(([, s]) => Math.abs(sec) >= s) ?? ["minute", 60];
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(Math.trunc(sec / size), unit);
}

// Секунды → «3 дня» / «5 часов»
export function durationText(sec, lang) {
  const [unit, size] = STEPS.slice(2).find(([, s]) => sec >= s) ?? ["minute", 60];
  return new Intl.NumberFormat(lang, { style: "unit", unit, unitDisplay: "long" }).format(Math.floor(sec / size));
}
