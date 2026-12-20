"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ME } from "../records";

// Режим сервера: данные пользователя приходят из geonote-api через /api/v1 (прокси
// app/api/v1/[...path]/route.js добавляет токен из cookie). Хранилища (projects-store,
// records-store, …) в этом режиме читают общий кэш отсюда и отправляют изменения на сервер;
// страницы и компоненты об этом не знают. Без GN_API_URL — демо-режим в localStorage.
export const API_MODE = process.env.NEXT_PUBLIC_GN_API === "1";

const BASE = "/api/v1";

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

// init.raw — вернуть сам Response (для файлов: JSON-файл зарисовки не разбирать)
export async function api(method, path, body, { raw, ...init } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body !== undefined && !(body instanceof Blob) ? { "content-type": "application/json" } : undefined,
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    ...init,
  });
  if (res.status === 401 && typeof window !== "undefined") {
    // Сессия истекла — на вход (адрес /ru/… → /ru/login)
    const lang = location.pathname.split("/")[1] || "ru";
    // Полная перезагрузка намеренно: сбросить кэш данных прежней сессии
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    location.assign(`/${lang}/login`);
    throw new ApiError(401, "unauthorized");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(res.status, err.error || "http_" + res.status);
  }
  if (raw) return res;
  return (res.headers.get("content-type") || "").includes("json") ? res.json() : res;
}

// ---------- Ссылки на людей: «я» = ME на клиенте, email на сервере ----------
// Поля, где хранится участник: author, assignee, from, lead, owner; id внутри members.

const USER_KEYS = new Set(["author", "assignee", "from", "lead", "owner"]);

function mapUsers(v, from, to, inMembers = false) {
  if (Array.isArray(v)) return v.map((x) => mapUsers(x, from, to, inMembers));
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if ((USER_KEYS.has(k) || (inMembers && k === "id")) && val === from) out[k] = to;
    else if (k === "members" && Array.isArray(val)) out[k] = val.map((m) => mapUsers(m, from, to, true));
    else if (val && typeof val === "object" && k !== "data" && k !== "geometry") out[k] = mapUsers(val, from, to);
    else out[k] = val;
  }
  return out;
}

// ---------- Общий кэш ----------
// boot: undefined — не загружали, null — загружается, объект — данные /bootstrap

let boot;
let myEmail = null;
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

export const toLocal = (obj) => (myEmail ? mapUsers(obj, myEmail, ME) : obj);
export const toServer = (obj) => (myEmail ? mapUsers(obj, ME, myEmail) : obj);

// Время сервера (ISO, UTC) → местное в формате записей "2026-11-13T14:05"
function localIso(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// catalog — общий каталог; старый сервер его не присылает
const localLibrary = (l) => ({ catalog: l.catalog ?? [], mine: (l.mine ?? []).map(toLocal), suggestions: l.suggestions ?? [], state: l.state ?? {} });

async function load() {
  try {
    const b = await api("GET", "/bootstrap");
    myEmail = b.user.email;
    // Курсор журнала изменений (новый сервер); без него автообновление перечитывает /bootstrap
    cursor = Number.isFinite(b.cursor) ? b.cursor : null;
    boot = {
      user: b.user,
      workspaces: b.workspaces.map((w) => ({
        ...w,
        members: w.members.map((m) => ({ ...m, id: m.email === myEmail ? ME : m.email })),
      })),
      invitations: b.invitations.map((x) => ({ ...x, at: localIso(x.at) })),
      projects: b.projects.map(toLocal),
      records: b.records.map(toLocal),
      layers: b.layers.map(toLocal),
      library: localLibrary(b.library),
      unreadTickets: b.unreadTickets ?? 0,
    };
  } catch (e) {
    console.error("Geo-Note: не удалось загрузить данные с сервера", e);
    boot = { error: true, user: null, workspaces: [], invitations: [], projects: [], records: [], layers: [], library: localLibrary({}), unreadTickets: 0 };
  }
  notify();
  if (!boot.error) {
    markSynced(null);
    startAutoRefresh();
  }
}

export function getBoot() {
  if (!API_MODE || typeof window === "undefined") return null;
  if (boot === undefined) {
    boot = null;
    load();
  }
  return boot;
}

export function subscribeBoot(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Заменить часть кэша (локально, без запроса)
export function setBoot(key, value) {
  if (!boot) return;
  boot = { ...boot, [key]: value };
  notify();
}

// Перечитать всё с сервера (после принятия приглашения и т. п.)
export function reloadBoot() {
  if (!API_MODE) return Promise.resolve();
  return load();
}

// Каталог и решения по предложениям меняет разработчик — обновить при открытии библиотеки.
// Пока есть неотправленное или кэш успел измениться, ответ не применяем.
export async function refreshLibrary() {
  if (!API_MODE || !boot || boot.error || pending.size) return;
  const before = boot.library;
  const { library } = await api("GET", "/library");
  if (boot?.library === before && !pending.size) setBoot("library", localLibrary(library));
}

// Непрочитанные ответы поддержки (счётчик в меню)
export const useUnreadTickets = () => useSyncExternalStore(subscribeBoot, () => getBoot()?.unreadTickets ?? 0, () => 0);

// Вход другим пользователем: забыть данные прежнего
export function resetBoot() {
  boot = undefined;
  myEmail = null;
  cursor = null;
  fileCache.clear();
}

// true, когда данные с сервера получены (в демо-режиме — после гидратации)
const noop = () => () => {};
export function useBootReady() {
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const loaded = useSyncExternalStore(subscribeBoot, () => Boolean(getBoot()), () => false);
  return hydrated && (!API_MODE || loaded);
}

// ---------- Отправка изменений ----------
// Изменения уходят по очереди, в порядке действий пользователя.

let queue = Promise.resolve();
export function enqueue(fn) {
  queue = queue.then(fn).catch((e) => {
    console.error("Geo-Note: изменение не сохранено на сервере", e);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("gn-sync-error", { detail: e }));
  });
  return queue;
}

// Сравнить списки по id: новые и изменённые (другая ссылка на объект) → put, исчезнувшие → del
// Пока изменение объекта не дошло до сервера, автообновление его не трогает (pending)
export function pushDiff(prev, next, { put, del }) {
  const before = new Map((prev ?? []).map((x) => [String(x.id), x]));
  const after = new Map((next ?? []).map((x) => [String(x.id), x]));
  const send = (id, fn) => {
    pending.set(id, (pending.get(id) ?? 0) + 1);
    enqueue(() => fn().finally(() => (pending.get(id) > 1 ? pending.set(id, pending.get(id) - 1) : pending.delete(id))));
  };
  for (const [id, item] of after) {
    const old = before.get(id);
    if (old !== item) send(id, () => put(item, !old));
  }
  for (const [id, old] of before) if (!after.has(id)) send(id, () => del(old));
}

// ---------- Автообновление ----------
// Режим сервера: раз в 20 с (на странице live-маршрута — чаще, см. useAutoRefresh) сайт
// спрашивает /sync/changes?since=cursor и вливает изменения других участников и телефонов
// в общий кэш. Вкладка в фоне не опрашивает; при возвращении на неё и при появлении
// сети — сразу. Без курсора (старый сервер) — раз в минуту перечитывает /bootstrap.

let cursor = null;
const pending = new Map(); // id → число неотправленных изменений
const DEFAULT_MS = 20000;
const wanted = new Map(); // кто просит обновлять чаще: ключ → интервал, мс
let timer = null;
let pulling = null;
let lastFull = 0;
let status = { at: null, error: false };
const statusListeners = new Set();

function markSynced(error) {
  status = error ? { ...status, error: true } : { at: Date.now(), error: false };
  statusListeners.forEach((l) => l());
}

const interval = () => Math.min(DEFAULT_MS, ...wanted.values());

// Рабочие пространства записи — по проекту (у записей в кэше нет поля workspace)
function wsOfRecord(r, projects) {
  return r.workspace ?? projects.find((p) => p.id === r.project)?.workspace ?? null;
}

const LISTS = { project: "projects", record: "records", layer: "layers" };

function applyChanges(changes) {
  if (!boot || !changes.length) return;
  const next = { projects: boot.projects, records: boot.records, layers: boot.layers };
  let changed = false;
  for (const c of changes) {
    const key = LISTS[c.entity];
    if (!key || pending.has(String(c.id))) continue;
    const list = next[key];
    const same = (x) => String(x.id) === String(c.id) && (c.entity !== "record" || !c.workspace || wsOfRecord(x, next.projects) === c.workspace);
    const at = list.findIndex(same);
    if (c.op === "delete") {
      if (at >= 0) {
        next[key] = list.filter((_, i) => i !== at);
        changed = true;
      }
      continue;
    }
    const old = at >= 0 ? list[at] : null;
    if (old && old.version != null && c.version != null && old.version >= c.version) continue;
    // Подпись «обновлён …» у проектов приходит только с /bootstrap — оставляем прежнюю
    const item = { ...(old?.updated ? { updated: old.updated } : {}), ...toLocal(c.data) };
    next[key] = at >= 0 ? list.map((x, i) => (i === at ? item : x)) : [item, ...list];
    changed = true;
  }
  if (changed) {
    boot = { ...boot, ...next };
    notify();
  }
}

// Подтянуть изменения сейчас (кнопка «Обновить», возвращение на вкладку)
export async function refreshNow() {
  if (!API_MODE || typeof window === "undefined" || !boot || boot.error) return;
  if (pulling) return pulling;
  pulling = (async () => {
    try {
      if (cursor == null) {
        // Старый сервер: целиком, но не чаще раза в минуту и не поверх неотправленного
        if (pending.size || Date.now() - lastFull < 60000) return;
        lastFull = Date.now();
        await load();
        return;
      }
      let more = true;
      for (let i = 0; more && i < 20; i++) {
        const res = await api("GET", `/sync/changes?since=${cursor}&limit=500`);
        applyChanges(res.changes ?? []);
        if (res.unreadTickets != null && res.unreadTickets !== boot.unreadTickets) setBoot("unreadTickets", res.unreadTickets);
        cursor = res.cursor;
        more = res.more;
        // Пространство добавили или убрали — перечитать всё
        const ids = (res.workspaces ?? []).map((w) => w.id).sort().join();
        if (ids && ids !== boot.workspaces.map((w) => w.id).sort().join() && !pending.size) {
          await load();
          return;
        }
      }
      markSynced(null);
    } catch (e) {
      if (e?.status !== 401) markSynced(e);
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!document.hidden && navigator.onLine !== false) await refreshNow();
    schedule();
  }, interval());
}

let started = false;
function startAutoRefresh() {
  if (started || typeof window === "undefined") return;
  started = true;
  schedule();
  const wake = () => {
    if (document.hidden) return;
    refreshNow();
    schedule();
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
}

// Попросить обновлять чаще, пока компонент на экране (live-маршрут: 5000 мс)
export function requestRefreshRate(key, ms) {
  if (ms) wanted.set(key, ms);
  else wanted.delete(key);
  if (started) schedule();
}

// { at: время последнего обновления (мс) или null, error } — для подписи «обновлено … назад»
export function useSyncStatus() {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => status,
    () => status
  );
}

// Текущее пространство (выбирает lib/workspace-store) — к нему привязываются загруженные файлы
let currentWs = null;
export const currentWorkspace = () => currentWs;
export function setCurrentWorkspace(id) {
  currentWs = id;
}

// ---------- Файлы ----------

const fileCache = new Map(); // id → Blob, чтобы не скачивать фото повторно

// workspace: id пространства (файл увидят его участники) или null — только владелец
export async function uploadFile(id, blob, workspace) {
  const qs = workspace ? `?workspace=${encodeURIComponent(workspace)}` : "";
  await api("PUT", `/files/${encodeURIComponent(id)}${qs}`, undefined, {
    body: blob,
    headers: {
      "content-type": "application/octet-stream",
      "x-file-type": blob.type || "application/octet-stream",
      "x-file-name": encodeURIComponent(blob.name || id),
    },
  });
  fileCache.set(id, blob);
}

export async function downloadBlob(id) {
  if (fileCache.has(id)) return fileCache.get(id);
  try {
    const res = await api("GET", `/files/${encodeURIComponent(id)}`, undefined, { raw: true });
    const blob = await res.blob();
    fileCache.set(id, blob);
    return blob;
  } catch (e) {
    if (e.status === 404) return undefined;
    throw e;
  }
}

export async function removeFile(id) {
  fileCache.delete(id);
  // keepalive — запрос доходит, даже если вкладку закрывают (отмена формы проекта)
  await api("DELETE", `/files/${encodeURIComponent(id)}`, undefined, { keepalive: true });
}

// Обновлять данные чаще, пока компонент на экране (ключ — кто просит)
export function useAutoRefresh(key, ms) {
  useEffect(() => {
    if (!API_MODE || !ms) return;
    requestRefreshRate(key, ms);
    refreshNow();
    return () => requestRefreshRate(key, 0);
  }, [key, ms]);
}
