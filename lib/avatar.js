"use client";

import { API_MODE } from "./api/client";

// Фото профиля. Снимок обрезается и сжимается в браузере до квадрата 512 px —
// на сервер уходит 30–80 КБ вместо 5–10 МБ с телефона, а сервер хранит одну версию.
// Режим сервера: PUT /me/avatar, картинка по ссылке /api/v1/avatars/<id> (id меняется
// при каждой замене, поэтому браузер кэширует её надолго). Демо-режим: файл в IndexedDB.

export const AVATAR_SIZE = 512;
export const AVATAR_SOURCE_MAX_MB = 20; // исходный снимок, до обрезки
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp", "image/heic", "image/heif"];

// Проверка выбранного файла: null — подходит, иначе код ошибки для словаря
export function checkAvatarFile(file) {
  // SVG не принимаем: он может содержать скрипты. Без типа (бывает у HEIC) — по расширению
  if (!file || !(file.type ? TYPES.includes(file.type) : /\.(jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i.test(file.name))) return "notImage";
  if (file.size > AVATAR_SOURCE_MAX_MB * 1024 * 1024) return "tooLarge";
  return null;
}

// Декодировать снимок с учётом поворота (EXIF). HEIC умеет только Safari — иначе ошибка "unsupported"
export async function decodeImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw Object.assign(new Error("unsupported"), { code: "unsupported" });
  }
}

// Минимальный масштаб, при котором картинка закрывает квадрат рамки целиком
export const coverScale = (img, box) => box / Math.min(img.width, img.height);

// Не дать сдвинуть картинку так, чтобы в рамке появилось пустое место.
// view = { zoom (≥1), x, y } — сдвиг центра картинки от центра рамки в px рамки
export function clampView(img, box, view) {
  const s = coverScale(img, box) * view.zoom;
  const mx = Math.max(0, (img.width * s - box) / 2);
  const my = Math.max(0, (img.height * s - box) / 2);
  return { zoom: view.zoom, x: Math.min(mx, Math.max(-mx, view.x)), y: Math.min(my, Math.max(-my, view.y)) };
}

// Нарисовать картинку в квадрат size×size так же, как она видна в рамке box
export function drawView(ctx, img, box, view, size) {
  const k = size / box;
  const s = coverScale(img, box) * view.zoom * k;
  const w = img.width * s;
  const h = img.height * s;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, size / 2 + view.x * k - w / 2, size / 2 + view.y * k - h / 2, w, h);
}

// Итоговый файл: WebP, где браузер умеет его кодировать, иначе JPEG.
// Прозрачный фон (PNG) заливаем белым — у JPEG прозрачности нет.
export async function renderAvatar(img, box, view) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  drawView(ctx, img, box, view, AVATAR_SIZE);
  const toBlob = (type, q) => new Promise((res) => canvas.toBlob(res, type, q));
  let blob = await toBlob("image/webp", 0.86);
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", 0.88);
  if (!blob) throw Object.assign(new Error("encode"), { code: "unsupported" });
  return new File([blob], blob.type === "image/webp" ? "avatar.webp" : "avatar.jpg", { type: blob.type });
}

// Адрес картинки в режиме сервера (в демо-режиме — blob: из IndexedDB, см. Avatar.js)
export const serverAvatarUrl = (id) => (API_MODE && id ? `/api/v1/avatars/${encodeURIComponent(id)}` : null);

// Инициалы и цвет фона, когда фото нет: цвет постоянный для человека (по email/имени)
export function initials(name, email) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return String(email || "?")[0].toUpperCase();
}

export function avatarHue(key) {
  let h = 0;
  for (const ch of String(key || "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 360;
}
