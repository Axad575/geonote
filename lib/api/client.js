"use client";

import { useSyncExternalStore } from "react";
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

async function load() {
  try {
    const b = await api("GET", "/bootstrap");
    myEmail = b.user.email;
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
      library: { ...b.library, mine: b.library.mine.map(toLocal) },
    };
  } catch (e) {
    console.error("Geo-Note: не удалось загрузить данные с сервера", e);
    boot = { error: true, user: null, workspaces: [], invitations: [], projects: [], records: [], layers: [], library: { mine: [], suggestions: [], state: {} } };
  }
  notify();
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

// Вход другим пользователем: забыть данные прежнего
export function resetBoot() {
  boot = undefined;
  myEmail = null;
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
export function pushDiff(prev, next, { put, del }) {
  const before = new Map((prev ?? []).map((x) => [String(x.id), x]));
  const after = new Map((next ?? []).map((x) => [String(x.id), x]));
  for (const [id, item] of after) {
    const old = before.get(id);
    if (old !== item) enqueue(() => put(item, !old));
  }
  for (const [id, old] of before) if (!after.has(id)) enqueue(() => del(old));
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
  await api("DELETE", `/files/${encodeURIComponent(id)}`);
}
