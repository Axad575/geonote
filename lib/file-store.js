import { API_MODE, api, currentWorkspace, downloadBlob, removeFile, uploadFile } from "./api/client";

// Файлы пользователя. Демо-режим — IndexedDB браузера (в localStorage они не помещаются:
// там лимит ~5 МБ на сайт и только строки). Режим сервера — geonote-api (/files).

const DB = "gn-files";
const STORE = "files";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// opts.personal — файл видит только владелец (свои документы библиотеки);
// иначе — участники текущего пространства (фото и зарисовки записей)
export const putFile = (id, blob, opts = {}) =>
  API_MODE ? uploadFile(id, blob, opts.personal ? null : currentWorkspace()) : run("readwrite", (s) => s.put(blob, id));
export async function getFile(id) {
  const local = () => run("readonly", (s) => s.get(id));
  if (!API_MODE) return local();
  try {
    return await downloadBlob(id);
  } catch (e) {
    // Нет связи — файл мог быть сохранён для офлайна (keepOffline)
    const saved = await local().catch(() => null);
    if (saved) return saved;
    throw e;
  }
}
export const deleteFile = (id) => (API_MODE ? removeFile(id) : run("readwrite", (s) => s.delete(id)));

// Копия файла с сервера в этом браузере: открывается и без связи
export async function keepOffline(id) {
  const blob = await downloadBlob(id);
  if (!blob) throw new Error("file_not_found");
  await run("readwrite", (s) => s.put(blob, id));
}
export const dropOffline = (id) => run("readwrite", (s) => s.delete(id));

// Загрузить файлы на сервер личными и передать их id в save(ids). Не получилось
// сохранить — загруженное удаляем, чтобы на сервере не копились ничьи файлы.
export async function withUploads(prefix, files, save) {
  const ids = [];
  try {
    for (const f of files) {
      const id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      await uploadFile(id, f, null);
      ids.push(id);
    }
    return await save(ids);
  } catch (e) {
    await Promise.all(ids.map((id) => api("DELETE", `/files/${id}`).catch(() => {})));
    throw e;
  }
}

// Файл мог прислать другой человек: HTML или SVG, открытые во вкладке, выполнили бы
// свой скрипт на нашем адресе. Показываем только безопасные типы, остальное скачиваем.
const VIEWABLE = /^(image\/(jpeg|png|webp|gif|avif|bmp)|application\/pdf|text\/plain|video\/|audio\/)/i;

// Открыть файл в новой вкладке (PDF и картинки браузер показывает сам)
export async function openFile(id, name) {
  const blob = await getFile(id);
  if (!blob) return false;
  if (!VIEWABLE.test(blob.type)) return downloadFile(id, name || blob.name || id);
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export async function downloadFile(id, name) {
  const blob = await getFile(id);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
