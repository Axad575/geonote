"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  GRID,
  arrowHead,
  attitudeOf,
  attitudeSize,
  calibOf,
  formatLength,
  loadSketchDoc,
  markSize,
  northOf,
  northSize,
  polyPath,
  saveBlob,
  scalebarHeight,
  scalebarLength,
  smoothPath,
  svgMarkup,
  svgToPng,
  textSize,
  unitsPerMeter,
} from "@/lib/sketch";
import { elementKind, measurementText } from "@/lib/records";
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

const FONT = "system-ui, -apple-system, Segoe UI, sans-serif";
// Подписи поверх фото читаются за счёт белой обводки под буквами
const halo = (fs) => ({ stroke: "#fff", strokeWidth: fs * 0.2, strokeLinejoin: "round", paintOrder: "stroke" });

// Единичный вектор по азимуту на листе (градусы по часовой от верха)
const dirOf = (deg) => [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];
const at = (p, u, k) => [p[0] + u[0] * k, p[1] + u[1] * k];

// Знак залегания — условный знак по азимуту падения (у линейности — погружения) с поворотом
// по стрелке севера и подписью замера «S0 052/28» на любом виде зарисовки.
function Attitude({ s, ctx }) {
  const a = attitudeOf(s, ctx.meas);
  if (a.az == null || a.dip == null) return null;
  const L = attitudeSize(s.w);
  const fs = textSize(s.w) * 0.75;
  const kind = elementKind(a.el);
  const warn = ctx.editing && a.missing && <circle cx={s.x} cy={s.y} r={L * 0.62} fill="none" stroke="#cf222e" strokeWidth={2} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />;
  const p = [s.x, s.y];
  // Подпись продолжает направление u за точкой на расстоянии d: справа — от начала строки,
  // слева — к концу, сверху и снизу — по центру
  const label = (u, d) => {
    const [x, y] = at(p, u, d);
    const anchor = u[0] > 0.35 ? "start" : u[0] < -0.35 ? "end" : "middle";
    const dy = Math.abs(u[0]) > 0.35 ? fs * 0.35 : u[1] > 0 ? fs * 0.8 : -fs * 0.1;
    return (
      <text x={x} y={y + dy} fill={s.c} stroke="none" fontSize={fs} fontWeight={600} fontFamily={FONT} textAnchor={anchor} {...halo(fs)}>
        {measurementText(a)}
      </text>
    );
  };

  const rot = ctx.north ?? 0;
  const D = rot + a.az; // направление падения на листе
  const uD = dirOf(D);
  const uS = dirOf(D - 90); // простирание
  const half = L / 2;
  const tick = L * 0.3;
  const sw = 1.5 + s.w * 0.6;
  const line = (pts, extra = {}) => <path d={polyPath(pts)} stroke={s.c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" {...extra} />;
  const dip = Math.round(a.dip);
  const tickEnd = at(p, uD, tick);

  if (kind === "lineation") {
    // Стрелка по азимуту погружения, у острия — угол; горизонтальная — в обе стороны
    const b = at(p, uD, half);
    const a0 = at(p, uD, -half);
    return (
      <g>
        {line([a0, b])}
        <path d={arrowHead(a0, b, s.w)} stroke={s.c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {dip === 0 && <path d={arrowHead(b, a0, s.w)} stroke={s.c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
        {label(uD, half + fs * 0.4)}
        {warn}
      </g>
    );
  }

  // Горизонтальное залегание слоёв — круг с крестом
  if (dip === 0 && kind === "bedding") {
    const r = L * 0.22;
    return (
      <g>
        <circle cx={s.x} cy={s.y} r={r} stroke={s.c} strokeWidth={sw} fill="none" />
        {line([[s.x - r, s.y], [s.x + r, s.y]])}
        {line([[s.x, s.y - r], [s.x, s.y + r]])}
        {label([1, 0], r + fs * 0.4)}
        {warn}
      </g>
    );
  }

  const vertical = dip >= 90;
  const strike = [at(p, uS, -half), at(p, uS, half)];
  const ticks = vertical ? [tickEnd, at(p, uD, -tick)] : [tickEnd];
  return (
    <g>
      {kind === "vein" ? (
        <>
          {line(strike.map((q) => at(q, uD, L * 0.05)))}
          {line(strike.map((q) => at(q, uD, -L * 0.05)))}
        </>
      ) : (
        line(strike, kind === "fault" ? { strokeWidth: sw * 1.9 } : {})
      )}
      {ticks.map((e, i) => {
        if (kind === "foliation") {
          // Залитый треугольник в сторону падения
          return <path key={i} d={`${polyPath([at(p, uS, -L * 0.1), e, at(p, uS, L * 0.1)])}Z`} fill={s.c} stroke={s.c} strokeWidth={1} strokeLinejoin="round" />;
        }
        return (
          <g key={i}>
            {line([p, e])}
            {kind === "joint" && line([at(e, uS, -L * 0.09), at(e, uS, L * 0.09)])}
            {kind === "fault" && <path d={arrowHead(p, e, s.w * 0.6)} stroke={s.c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
          </g>
        );
      })}
      {vertical ? label(uS, half + fs * 0.4) : label(uD, tick + fs * 0.5)}
      {warn}
    </g>
  );
}

// ctx = { upm, w, editing, north, meas } — масштаб листа (единиц на метр), ширина листа,
// режим редактора, поворот стрелки севера, замеры записи (Map id → замер)
export function Shape({ s, ctx = {} }) {
  if (s.t === "attitude") return <Attitude s={s} ctx={ctx} />;
  if (s.t === "calib") {
    // Отрезок калибровки виден только в редакторе
    if (!ctx.editing) return null;
    const ang = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) + Math.PI / 2;
    const tick = (p) => polyPath([
      [p[0] + Math.cos(ang) * 10, p[1] + Math.sin(ang) * 10],
      [p[0] - Math.cos(ang) * 10, p[1] - Math.sin(ang) * 10],
    ]);
    return (
      <g stroke="#0969da" strokeWidth={2} fill="none">
        <path d={polyPath([s.a, s.b])} strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
        <path d={tick(s.a)} vectorEffect="non-scaling-stroke" />
        <path d={tick(s.b)} vectorEffect="non-scaling-stroke" />
      </g>
    );
  }
  if (s.t === "scalebar") {
    if (!ctx.upm) return null;
    const { m, segs } = scalebarLength(ctx.upm, ctx.w);
    const L = m * ctx.upm;
    const h = scalebarHeight(s.w);
    const fs = textSize(s.w) * 0.75;
    const seg = L / segs;
    return (
      <g>
        <rect x={s.x - 3} y={s.y - 3} width={L + 6} height={h + 6} fill="#fff" opacity={0.7} />
        {Array.from({ length: segs }, (_, i) => (
          <rect key={i} x={s.x + i * seg} y={s.y} width={seg} height={h} fill={i % 2 ? "#fff" : s.c} stroke={s.c} strokeWidth={1.5} />
        ))}
        <g fill={s.c} fontSize={fs} fontFamily={FONT} textAnchor="middle" {...halo(fs)}>
          <text x={s.x} y={s.y - fs * 0.35}>0</text>
          <text x={s.x + L} y={s.y - fs * 0.35}>
            {formatLength(m, s.u)}
          </text>
        </g>
      </g>
    );
  }
  if (s.t === "north") {
    const L = northSize(s.w);
    const hw = L * 0.22;
    const fs = textSize(s.w);
    const { x, y } = s;
    const rad = (s.rot * Math.PI) / 180;
    const off = L / 2 + fs * 0.75;
    return (
      <g>
        <g transform={`rotate(${s.rot} ${x} ${y})`} stroke={s.c} strokeWidth={1.5} strokeLinejoin="round">
          <path d={`M${x} ${y - L / 2}L${x - hw} ${y + L / 2}L${x} ${y + L * 0.28}Z`} fill={s.c} />
          <path d={`M${x} ${y - L / 2}L${x + hw} ${y + L / 2}L${x} ${y + L * 0.28}Z`} fill="#fff" />
        </g>
        <text x={x + Math.sin(rad) * off} y={y - Math.cos(rad) * off + fs * 0.35} fill={s.c} fontSize={fs} fontWeight={700} fontFamily={FONT} textAnchor="middle" {...halo(fs)}>
          N
        </text>
      </g>
    );
  }
  if (s.t === "sample") {
    const z = markSize(s.w);
    const fs = textSize(s.w) * 0.8;
    return (
      <g>
        <path d={`M${s.x} ${s.y - z}L${s.x + z * 0.87} ${s.y + z / 2}L${s.x - z * 0.87} ${s.y + z / 2}Z`} fill={s.c} stroke="#fff" strokeWidth={2} strokeLinejoin="round" />
        <text x={s.x + z} y={s.y + fs * 0.35} fill={s.c} fontSize={fs} fontWeight={600} fontFamily={FONT} {...halo(fs)}>
          {s.label}
        </text>
      </g>
    );
  }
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
// kind — вид зарисовки; measurements — замеры записи, чтобы знаки показывали их текущие значения
export function SketchSvg({ doc, shapes = doc.shapes, measurements = null, extra, overlay, viewBox, svgRef, editing = false, className = "", style, ...rest }) {
  const uid = useId().replace(/:/g, "");
  const photo = usePhotoUrl(doc.bg.type === "photo" ? doc.bg.photo : null);
  const meas = useMemo(() => (measurements ? new Map(measurements.map((m) => [m.id, m])) : null), [measurements]);
  const ctx = { upm: unitsPerMeter(calibOf(shapes)), w: doc.w, editing, north: northOf(shapes)?.rot ?? null, meas };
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
          <Shape key={s.id} s={s} ctx={ctx} />
        ))}
        {typeof extra === "function" ? extra(ctx) : extra}
      </g>
      {overlay}
    </svg>
  );
}

export function SketchThumb({ sketch, label, measurements = null, className = "" }) {
  const doc = useSketchDoc(sketch.file);
  if (!doc) return <div className={`gn-placeholder text-[11px] ${className}`}>{doc === undefined ? "…" : label}</div>;
  return <SketchSvg doc={doc} measurements={measurements} className={`block w-full rounded-[var(--radius-control)] border border-divider bg-white ${className}`} role="img" aria-label={label} />;
}

// Полноэкранный просмотр: ← → листают, Esc закрывает, выгрузка в PNG и SVG
export function SketchViewer({ sketches, index, onIndex, onClose, titleOf, fileName, t, measurements = null }) {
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
          <SketchSvg doc={doc} measurements={measurements} svgRef={svg} className="max-h-full max-w-full bg-white" style={{ aspectRatio: `${doc.w} / ${doc.h}` }} onClick={(e) => e.stopPropagation()} />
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
