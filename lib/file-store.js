import { API_MODE, currentWorkspace, downloadBlob, removeFile, uploadFile } from "./api/client";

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
export const getFile = (id) => (API_MODE ? downloadBlob(id) : run("readonly", (s) => s.get(id)));
export const deleteFile = (id) => (API_MODE ? removeFile(id) : run("readwrite", (s) => s.delete(id)));

// Открыть файл в новой вкладке (PDF и картинки браузер показывает сам)
export async function openFile(id) {
  const blob = await getFile(id);
  if (!blob) return false;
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
