"use client";

import { useEffect, useId, useRef, useState } from "react";
import { GRID, arrowHead, loadSketchDoc, polyPath, saveBlob, smoothPath, svgMarkup, svgToPng } from "@/lib/sketch";
import { usePhotoUrl } from "./Photos";

// Просмотр зарисовок: SVG-рисунок, миниатюра и полноэкранный просмотр с выгрузкой.
// Редактор — в SketchEditor.js.

export function useSketchDoc(file) {
  const [state, setState] = useState({ file: null, doc: null });
  useEffect(() => {
    if (!file) return;
    let alive = true;
    loadSketchDoc(file).then((doc) => alive && setState({ file, doc }));
    return () => {
      alive = false;
    };
  }, [file]);
  // undefined — грузится, null — файла нет
  return !file ? null : state.file === file ? state.doc : undefined;
}

// Нажим пера: у мыши всегда 0.5 — рисуем ровной линией
const hasPressure = (pts) => pts.some((p) => p[2] != null && Math.abs(p[2] - 0.5) > 0.01);

export function Shape({ s }) {
  const common = { stroke: s.c, strokeWidth: s.w, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" };
  if (s.t === "pen") {
    if (s.pts.length === 1) return <circle cx={s.pts[0][0]} cy={s.pts[0][1]} r={s.w / 2} fill={s.c} />;
    if (!hasPressure(s.pts)) return <path d={smoothPath(s.pts)} {...common} />;
    // Переменная толщина: отрезок за отрезком
    return (
      <g stroke={s.c} strokeLinecap="round">
        {s.pts.slice(1).map((p, i) => {
          const q = s.pts[i];
          return <line key={i} x1={q[0]} y1={q[1]} x2={p[0]} y2={p[1]} strokeWidth={s.w * (0.3 + ((q[2] + p[2]) / 2) * 1.4)} />;
        })}
      </g>
    );
  }
  if (s.t === "poly") return <path d={polyPath(s.pts)} {...common} />;
  if (s.t === "line") return <path d={polyPath([s.a, s.b])} {...common} />;
  if (s.t === "arrow")
    return (
      <g {...common}>
        <path d={polyPath([s.a, s.b])} />
        <path d={arrowHead(s.a, s.b, s.w)} />
      </g>
    );
  if (s.t === "text")
    return (
      <text x={s.x} y={s.y} fill={s.c} fontSize={s.size} fontFamily="system-ui, -apple-system, Segoe UI, sans-serif" style={{ whiteSpace: "pre" }}>
        {s.text.split("\n").map((line, i) => (
          <tspan key={i} x={s.x} dy={i ? s.size * 1.25 : 0}>
            {line || " "}
          </tspan>
        ))}
      </text>
    );
  return null;
}

// Лист: белый фон, сетка или фото; фигуры обрезаются по краю листа
export function SketchSvg({ doc, shapes = doc.shapes, extra, overlay, viewBox, svgRef, className = "", style, ...rest }) {
  const uid = useId().replace(/:/g, "");
  const photo = usePhotoUrl(doc.bg.type === "photo" ? doc.bg.photo : null);
  return (
    <svg
      ref={svgRef}
      viewBox={viewBox ?? `0 0 ${doc.w} ${doc.h}`}
      className={className}
      style={style}
      preserveAspectRatio="xMidYMid meet"
      xmlns="http://www.w3.org/2000/svg"
      {...rest}
    >
      <defs>
        <clipPath id={`${uid}c`}>
          <rect width={doc.w} height={doc.h} />
        </clipPath>
        {doc.bg.type === "grid" && (
          <pattern id={`${uid}g`} width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
            <path d={Array.from({ length: 5 }, (_, i) => `M${i * GRID} 0V${GRID * 5}M0 ${i * GRID}H${GRID * 5}`).join("")} stroke="#c9d6e3" strokeWidth="1" fill="none" />
            <path d={`M0 0V${GRID * 5}M0 0H${GRID * 5}`} stroke="#9fb3c8" strokeWidth="2" fill="none" />
          </pattern>
        )}
      </defs>
      <rect width={doc.w} height={doc.h} fill="#fff" />
      {doc.bg.type === "grid" && <rect width={doc.w} height={doc.h} fill={`url(#${uid}g)`} />}
      {doc.bg.type === "photo" && photo && <image href={photo} width={doc.w} height={doc.h} preserveAspectRatio="xMidYMid slice" />}
      <g clipPath={`url(#${uid}c)`}>
        {shapes.map((s) => (
          <Shape key={s.id} s={s} />
        ))}
        {extra}
      </g>
      {overlay}
    </svg>
  );
}

export function SketchThumb({ sketch, label, className = "" }) {
  const doc = useSketchDoc(sketch.file);
  if (!doc) return <div className={`gn-placeholder text-[11px] ${className}`}>{doc === undefined ? "…" : label}</div>;
  return <SketchSvg doc={doc} className={`block w-full rounded-[var(--radius-control)] border border-divider bg-white ${className}`} role="img" aria-label={label} />;
}

// Полноэкранный просмотр: ← → листают, Esc закрывает, выгрузка в PNG и SVG
export function SketchViewer({ sketches, index, onIndex, onClose, titleOf, fileName, t }) {
  const s = sketches[index];
  const doc = useSketchDoc(s?.file);
  const svg = useRef(null);
  const n = sketches.length;
  const ts = t.sketch;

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

  async function exportAs(kind) {
    if (!doc || !svg.current) return;
    const markup = await svgMarkup(svg.current, doc);
    if (kind === "svg") saveBlob(new Blob([markup], { type: "image/svg+xml" }), `${fileName(s)}.svg`);
    else saveBlob(await svgToPng(markup, doc, 1.5), `${fileName(s)}.png`);
  }

  if (!s) return null;
  const light = "gn-btn border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white";
  return (
    <div role="dialog" aria-modal="true" aria-label={titleOf(s)} className="fixed inset-0 z-50 flex flex-col bg-black/85 p-4" onClick={onClose}>
      <div className="flex flex-wrap items-center gap-2 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="tabular-nums text-white/70">
          {index + 1} / {n}
        </span>
        <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
        <button type="button" className={light} onClick={() => exportAs("png")} disabled={!doc}>
          PNG
        </button>
        <button type="button" className={light} onClick={() => exportAs("svg")} disabled={!doc}>
          SVG
        </button>
        <button type="button" className={light} onClick={onClose} autoFocus>
          {t.photoClose}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center py-3">
        {doc ? (
          <SketchSvg doc={doc} svgRef={svg} className="max-h-full max-w-full bg-white" style={{ aspectRatio: `${doc.w} / ${doc.h}` }} onClick={(e) => e.stopPropagation()} />
        ) : (
          <p className="m-0 text-white/70">{doc === undefined ? "…" : ts.missing}</p>
        )}
        {n > 1 && (
          <>
            <button type="button" aria-label={ts.prev} className={`${light} absolute top-1/2 left-0 -translate-y-1/2 bg-black/50`} onClick={(e) => (e.stopPropagation(), onIndex((index - 1 + n) % n))}>
              ←
            </button>
            <button type="button" aria-label={ts.next} className={`${light} absolute top-1/2 right-0 -translate-y-1/2 bg-black/50`} onClick={(e) => (e.stopPropagation(), onIndex((index + 1) % n))}>
              →
            </button>
          </>
        )}
      </div>
    </div>
  );
}
