"use client";
/* eslint-disable @next/next/no-img-element -- картинки из IndexedDB (blob:), next/image для них не нужен */

import { useEffect, useState } from "react";
import { deleteFile, getFile, putFile } from "@/lib/file-store";

// Фото записей: сами файлы лежат в IndexedDB (lib/file-store.js), в записи —
// только { id, caption, file, name, size, type }. У демо-фото file нет — рисуем заглушку.

const MAX_SIDE = 2560; // длинная сторона после сжатия, px
const SHRINK_FROM = 1.5 * 1024 * 1024; // меньшие файлы сохраняем как есть

let seq = 0;
export const photoFileId = () => `ph-${Date.now().toString(36)}-${(seq++).toString(36)}`;

// Ссылки на картинки: одна на файл на всё приложение
const urls = new Map();
function photoUrl(fileId) {
  if (!urls.has(fileId)) {
    urls.set(
      fileId,
      getFile(fileId)
        .then((blob) => (blob ? URL.createObjectURL(blob) : null))
        .catch(() => null)
    );
  }
  return urls.get(fileId);
}

export function usePhotoUrl(fileId) {
  const [state, setState] = useState({ fileId: null, url: null });
  useEffect(() => {
    if (!fileId) return;
    let alive = true;
    photoUrl(fileId).then((url) => alive && setState({ fileId, url }));
    return () => {
      alive = false;
    };
  }, [fileId]);
  // Пока грузится — undefined, файла нет — null
  return !fileId ? null : state.fileId === fileId ? state.url : undefined;
}

// Сжатие больших снимков с телефона: 12 Мп → ~2560 px по длинной стороне.
// Если браузер не умеет декодировать формат (например, HEIC) — сохраняем оригинал.
async function shrink(file) {
  if (file.size < SHRINK_FROM || file.type === "image/gif" || file.type === "image/svg+xml") return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

// Сохранить выбранный файл; возвращает описание фото для записи
export async function savePhoto(file) {
  const blob = await shrink(file);
  const fileId = photoFileId();
  await putFile(fileId, blob);
  return { file: fileId, name: file.name, size: blob.size, type: blob.type || file.type };
}

export async function removePhotoFiles(photos) {
  for (const p of photos) {
    if (!p.file) continue;
    const url = await urls.get(p.file);
    if (url) URL.revokeObjectURL(url);
    urls.delete(p.file);
    await deleteFile(p.file).catch(() => {});
  }
}

export const isImage = (file) => file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i.test(file.name);

export function sizeText(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Миниатюра: картинка из IndexedDB или заглушка с текстом
export function PhotoThumb({ photo, alt, fallback, className = "" }) {
  const url = usePhotoUrl(photo.file);
  if (url) return <img src={url} alt={alt} className={`block w-full rounded-[var(--radius-control)] bg-bg object-cover ${className}`} draggable={false} />;
  return (
    <div className={`gn-placeholder px-1 text-center text-[11px] ${className}`}>
      {url === undefined ? "…" : fallback}
    </div>
  );
}

// Просмотр фото на весь экран: ← → листают, Esc закрывает
export function PhotoViewer({ photos, index, onIndex, onClose, captionOf, t }) {
  const photo = photos[index];
  const url = usePhotoUrl(photo?.file);
  const n = photos.length;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && n > 1) onIndex((index - 1 + n) % n);
      else if (e.key === "ArrowRight" && n > 1) onIndex((index + 1) % n);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [index, n, onIndex, onClose]);

  if (!photo) return null;
  const caption = captionOf(photo);
  const navBtn = "gn-btn absolute top-1/2 -translate-y-1/2 border-white/30 bg-black/50 text-white hover:bg-black/70 hover:text-white";

  return (
    <div role="dialog" aria-modal="true" aria-label={caption || t.photo} className="fixed inset-0 z-50 flex flex-col bg-black/85 p-4" onClick={onClose}>
      <div className="flex items-center gap-3 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="tabular-nums text-white/70">
          {index + 1} / {n}
        </span>
        <span className="min-w-0 flex-1 truncate">{caption}</span>
        {url && (
          <a href={url} download={photo.name || `${photo.id}.jpg`} className="gn-btn border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white hover:no-underline">
            {t.photoDownload}
          </a>
        )}
        <button type="button" className="gn-btn border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={onClose} autoFocus>
          {t.photoClose}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center py-3">
        {url ? (
          <img src={url} alt={caption || t.photo} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
        ) : (
          <p className="m-0 text-white/70">{url === undefined ? "…" : t.photoNoFile}</p>
        )}
        {n > 1 && (
          <>
            <button type="button" aria-label={t.photoPrev} className={`${navBtn} left-0`} onClick={(e) => (e.stopPropagation(), onIndex((index - 1 + n) % n))}>
              ←
            </button>
            <button type="button" aria-label={t.photoNext} className={`${navBtn} right-0`} onClick={(e) => (e.stopPropagation(), onIndex((index + 1) % n))}>
              →
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// Размер снимка в пикселях — для листа зарисовки поверх фото
export async function photoSize(fileId) {
  const blob = await getFile(fileId);
  if (!blob) return null;
  try {
    const bmp = await createImageBitmap(blob);
    const size = { w: bmp.width, h: bmp.height };
    bmp.close();
    return size;
  } catch {
    return null;
  }
}
