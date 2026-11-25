"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { clampView, decodeImage, drawView, renderAvatar } from "@/lib/avatar";

// Обрезка фото профиля: квадратная рамка с круглой маской, перетаскивание,
// масштаб колесом/ползунком/щипком, стрелки и +/− с клавиатуры.
// t — словарь settings.profile.photo; onSave(file) — асинхронная загрузка готового файла.

const BOX = 280; // сторона рамки, px
const MAX_ZOOM = 4;

export function AvatarEditor({ t, file, closeLabel, onClose, onSave }) {
  const canvas = useRef(null);
  const [img, setImg] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef(null);
  const pointers = useRef(new Map());

  // Декодируем снимок (с поворотом по EXIF)
  useEffect(() => {
    let alive = true;
    let bmp = null;
    decodeImage(file).then(
      (b) => {
        bmp = b;
        if (alive) setImg(b);
        else b.close();
      },
      () => alive && setError(t.errors.unsupported)
    );
    return () => {
      alive = false;
      bmp?.close?.();
    };
  }, [file, t]);

  // Перерисовка превью (с учётом плотности пикселей экрана)
  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.height = Math.round(BOX * dpr);
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    drawView(ctx, img, BOX, view, c.width);
  }, [img, view]);

  const update = (fn) => setView((v) => (img ? clampView(img, BOX, fn(v)) : v));
  const zoomTo = (z) => update((v) => ({ ...v, zoom: Math.min(MAX_ZOOM, Math.max(1, z)) }));

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { x: e.clientX, y: e.clientY, view, dist: pinchDist() };
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId) || !drag.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    if (pointers.current.size >= 2 && d.dist) {
      zoomTo((d.view.zoom * pinchDist()) / d.dist);
      return;
    }
    update(() => ({ ...d.view, x: d.view.x + e.clientX - d.x, y: d.view.y + e.clientY - d.y }));
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    drag.current = pointers.current.size ? { ...drag.current, view, dist: pinchDist() } : null;
  };
  function pinchDist() {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // Колесо мыши — масштаб (обработчик не пассивный, чтобы не прокручивать страницу)
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e) => {
      e.preventDefault();
      setView((v) => (img ? clampView(img, BOX, { ...v, zoom: Math.min(MAX_ZOOM, Math.max(1, v.zoom * Math.exp(-e.deltaY / 400))) }) : v));
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [img]);

  const onKeyDown = (e) => {
    const step = e.shiftKey ? 40 : 10;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      update((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (e.key === "+" || e.key === "=") zoomTo(view.zoom * 1.1);
    else if (e.key === "-") zoomTo(view.zoom / 1.1);
  };

  async function save() {
    setSaving(true);
    setError("");
    try {
      await onSave(await renderAvatar(img, BOX, view));
    } catch (e) {
      setError(e?.code === "unsupported" ? t.errors.unsupported : e?.status === 413 ? t.errors.tooLarge : t.errors.save);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={t.editTitle}
      closeLabel={closeLabel}
      onClose={saving ? () => {} : onClose}
      width={400}
      footer={
        <>
          <span className="flex-1" />
          <button type="button" className="gn-btn" onClick={onClose} disabled={saving}>
            {t.cancel}
          </button>
          <button type="button" className="gn-btn gn-btn-primary" onClick={save} disabled={!img || saving}>
            {saving ? t.saving : t.save}
          </button>
        </>
      }
    >
      {error && (
        <p role="alert" className="m-0 text-danger">
          {error}
        </p>
      )}
      {!error || img ? (
        <>
          <div className="relative mx-auto overflow-hidden rounded-[8px] bg-bg" style={{ width: BOX, height: BOX }}>
            <canvas
              ref={canvas}
              tabIndex={0}
              role="img"
              aria-label={t.cropHint}
              className="block size-full cursor-grab touch-none outline-none focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
            />
            {/* Затемнение вокруг круга — так фото будет выглядеть в аватаре */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_200px_rgba(0,0,0,0.45)]" />
            {!img && <span className="absolute inset-0 flex items-center justify-center text-muted">{t.loading}</span>}
          </div>
          <label className="flex items-center gap-3">
            <span className="text-muted">{t.zoom}</span>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={view.zoom}
              disabled={!img}
              onChange={(e) => zoomTo(Number(e.target.value))}
              className="flex-1 accent-accent"
            />
          </label>
          <p className="m-0 text-[12px] text-muted">{t.cropHint}</p>
        </>
      ) : null}
    </Modal>
  );
}
