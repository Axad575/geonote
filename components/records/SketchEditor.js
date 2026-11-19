"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { PAPER, SKETCH_COLORS, SKETCH_KINDS, SKETCH_WIDTHS, emptySketchDoc, hitShape, saveSketchDoc, sketchUid, snapAngle, textSize } from "@/lib/sketch";
import { PhotoThumb, photoSize } from "./Photos";
import { Shape, SketchSvg, useSketchDoc } from "./Sketch";

// Редактор зарисовки на весь экран.
// Мышь и перо рисуют; на планшете с пером пальцы только двигают и масштабируют лист
// (защита от касаний ладонью). Колесо — масштаб, пробел или средняя кнопка — сдвиг.

const TOOLS = [
  { id: "pen", key: "p", icon: "✎" },
  { id: "line", key: "l", icon: "╱" },
  { id: "poly", key: "m", icon: "⌇" },
  { id: "arrow", key: "a", icon: "→" },
  { id: "text", key: "t", icon: "T" },
  { id: "eraser", key: "e", icon: "⌫" },
  { id: "hand", key: "h", icon: "✋" },
];

export function SketchEditor({ sketch, ...props }) {
  const doc = useSketchDoc(sketch?.file);
  if (sketch && !doc) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg" role="dialog" aria-modal="true">
        <div className="flex flex-col items-center gap-3">
          <p className="m-0 text-muted">{doc === undefined ? "…" : props.t.sketch.missing}</p>
          {doc === null && (
            <button type="button" className="gn-btn" onClick={props.onClose}>
              {props.t.photoClose}
            </button>
          )}
        </div>
      </div>
    );
  }
  return <Editor {...props} sketch={sketch} initialDoc={doc ?? emptySketchDoc()} />;
}

function Editor({ sketch, initialDoc, photos, t, onSave, onClose }) {
  const ts = t.sketch;
  const [paper, setPaper] = useState({ w: initialDoc.w, h: initialDoc.h, bg: initialDoc.bg });
  const [hist, setHist] = useState({ shapes: initialDoc.shapes, past: [], future: [] });
  const [kind, setKind] = useState(sketch?.kind ?? "outcrop");
  const [title, setTitle] = useState(sketch?.title ?? "");
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState(SKETCH_COLORS[0]);
  const [width, setWidth] = useState(SKETCH_WIDTHS[1]);
  const [draft, setDraftState] = useState(null);
  // Черновик фигуры дублируем в ref: обработчики читают его сразу, а не через
  // функцию-обновитель (её StrictMode вызывает дважды — фигура сохранялась бы два раза)
  const draftRef = useRef(null);
  const setDraft = useCallback((next) => {
    const v = typeof next === "function" ? next(draftRef.current) : next;
    draftRef.current = v;
    setDraftState(v);
  }, []);
  const [textEdit, setTextEdit] = useState(null); // { x, y, value } в координатах листа
  const [hover, setHover] = useState(null); // точка под курсором (для ластика)
  const [box, setBox] = useState({ w: 0, h: 0 }); // размер области рисования, px
  const [view, setView] = useState(null); // { x, y, w } — видимая часть листа
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [bgMenu, setBgMenu] = useState(false);
  const [saving, setSaving] = useState(false);

  const area = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const penSeen = useRef(false);
  const space = useRef(false);
  const textRef = useRef(null); // открытое поле подписи — чтобы не сохранить его дважды

  const shapes = hist.shapes;
  const photoChoices = photos.filter((p) => p.file);

  // ---------- Вид: масштаб и сдвиг ----------

  useLayoutEffect(() => {
    const el = area.current;
    // Сразу замеряем: ResizeObserver в фоновой вкладке может прийти не скоро
    const r = el.getBoundingClientRect();
    setBox({ w: r.width, h: r.height });
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitView = useCallback(
    (p = paper) => {
      if (!box.w || !box.h) return null;
      const m = 40;
      const k = Math.min((box.w - m * 2) / p.w, (box.h - m * 2) / p.h); // px на единицу листа
      const w = box.w / k;
      return { x: p.w / 2 - w / 2, y: p.h / 2 - (box.h / k) / 2, w };
    },
    [box, paper]
  );

  // Пока пользователь сам не двигал лист, он вписан в окно — и при изменении размера окна
  const [auto, setAuto] = useState(true);
  const [fitBox, setFitBox] = useState(null);
  if (box.w && box.h && (!view || (auto && (fitBox?.w !== box.w || fitBox?.h !== box.h)))) {
    setFitBox(box);
    setView(fitView());
  }

  const vh = view && box.w ? (view.w * box.h) / box.w : 0;
  const scale = view ? box.w / view.w : 1; // px на единицу листа

  function toDoc(e) {
    const r = area.current.getBoundingClientRect();
    return [view.x + ((e.clientX - r.left) / r.width) * view.w, view.y + ((e.clientY - r.top) / r.height) * vh];
  }

  const zoomAt = useCallback(
    (factor, cx, cy) => {
      setAuto(false);
      setView((v) => {
        if (!v) return v;
        const r = area.current.getBoundingClientRect();
        const w = Math.min(Math.max(v.w / factor, paper.w / 25), paper.w * 5);
        const k = w / v.w;
        const fx = (cx - r.left) / r.width;
        const fy = (cy - r.top) / r.height;
        const h = (v.w * r.height) / r.width;
        return { x: v.x + fx * v.w * (1 - k), y: v.y + fy * h * (1 - k), w };
      });
    },
    [paper.w, setAuto]
  );

  const zoomCenter = (factor) => {
    const r = area.current.getBoundingClientRect();
    zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2);
  };

  // Колесо — только через addEventListener: у onWheel в React нельзя отменить прокрутку
  useEffect(() => {
    const el = area.current;
    const onWheel = (e) => {
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // ---------- История ----------

  const commit = useCallback((next) => {
    setHist((h) => ({ shapes: typeof next === "function" ? next(h.shapes) : next, past: [...h.past, h.shapes].slice(-200), future: [] }));
    setDirty(true);
  }, []);
  const undo = useCallback(() => setHist((h) => (h.past.length ? { shapes: h.past.at(-1), past: h.past.slice(0, -1), future: [h.shapes, ...h.future] } : h)), []);
  const redo = useCallback(() => setHist((h) => (h.future.length ? { shapes: h.future[0], past: [...h.past, h.shapes], future: h.future.slice(1) } : h)), []);

  // ---------- Фигуры ----------

  const base = () => ({ id: sketchUid(), c: color, w: width });

  const finishPoly = useCallback(() => {
    const d = draftRef.current;
    if (!d || d.t !== "poly") return;
    // Последняя точка — «резинка» за курсором; двойной щелчок добавляет ещё и дубль
    const pts = d.pts.slice(0, -1).filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 2);
    if (pts.length >= 2) commit((s) => [...s, { ...d, pts }]);
    setDraft(null);
  }, [commit, setDraft]);

  function openText(te) {
    textRef.current = te;
    setTextEdit(te);
  }

  function commitText(key) {
    const te = textRef.current;
    if (!te || (key && te.key !== key)) return;
    textRef.current = null;
    if (te.value.trim()) commit((s) => [...s, { id: sketchUid(), t: "text", c: te.c, w: te.w, size: textSize(te.w), x: te.x, y: te.y, text: te.value.replace(/\s+$/, "") }]);
    setTextEdit(null);
  }

  function eraseAt(p) {
    const r = 12 / scale;
    setHist((h) => {
      const left = h.shapes.filter((s) => !hitShape(s, p, r));
      return left.length === h.shapes.length ? h : { ...h, shapes: left };
    });
  }

  // ---------- Указатель ----------

  function onPointerDown(e) {
    // Без этого браузер уводит фокус и выделяет текст; поле подписи закрываем сами
    e.preventDefault();
    commitText();
    if (e.pointerType === "pen") penSeen.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    const p = toDoc(e);
    const touches = [...pointers.current.values()].filter((x) => x.type === "touch");

    // Два пальца — масштаб и сдвиг; начатый штрих пальцем отменяем
    if (touches.length === 2) {
      if (gesture.current?.mode === "draw") setDraft(null);
      const [a, b] = touches;
      setAuto(false);
      gesture.current = { mode: "pinch", dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, view };
      return;
    }
    if (tool === "hand" || e.button === 1 || space.current || (e.pointerType === "touch" && penSeen.current)) {
      setAuto(false);
      gesture.current = { mode: "pan", sx: e.clientX, sy: e.clientY, view };
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const pr = e.pointerType === "pen" ? e.pressure || 0.5 : 0.5;
    if (tool === "pen") {
      gesture.current = { mode: "draw" };
      setDraft({ ...base(), t: "pen", pts: [[p[0], p[1], pr]] });
    } else if (tool === "line" || tool === "arrow") {
      gesture.current = { mode: "draw" };
      setDraft({ ...base(), t: tool, a: p, b: p });
    } else if (tool === "poly") {
      gesture.current = { mode: "poly" };
      setDraft((d) => (d?.t === "poly" ? { ...d, pts: [...d.pts.slice(0, -1), p, p] } : { ...base(), t: "poly", pts: [p, p] }));
    } else if (tool === "text") {
      gesture.current = null;
      openText({ key: sketchUid("tx"), x: p[0], y: p[1], value: "", c: color, w: width });
    } else if (tool === "eraser") {
      gesture.current = { mode: "erase", before: shapes };
      eraseAt(p);
    }
  }

  function onPointerMove(e) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (!view) return;
    const g = gesture.current;
    const p = toDoc(e);
    if (tool === "eraser") setHover(p);

    if (g?.mode === "pinch") {
      const touches = [...pointers.current.values()].filter((x) => x.type === "touch");
      if (touches.length < 2) return;
      const [a, b] = touches;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const r = area.current.getBoundingClientRect();
      const k = g.dist / dist;
      const w = Math.min(Math.max(g.view.w * k, paper.w / 25), paper.w * 5);
      const kk = w / g.view.w;
      const h0 = (g.view.w * r.height) / r.width;
      // Точка листа под начальным центром остаётся под текущим центром пальцев
      const docX = g.view.x + ((g.cx - r.left) / r.width) * g.view.w;
      const docY = g.view.y + ((g.cy - r.top) / r.height) * h0;
      setView({ x: docX - ((cx - r.left) / r.width) * w, y: docY - ((cy - r.top) / r.height) * h0 * kk, w });
    } else if (g?.mode === "pan") {
      const r = area.current.getBoundingClientRect();
      const k = g.view.w / r.width;
      setView({ ...g.view, x: g.view.x - (e.clientX - g.sx) * k, y: g.view.y - (e.clientY - g.sy) * k });
    } else if (g?.mode === "draw") {
      setDraft((d) => {
        if (!d) return d;
        if (d.t === "pen") {
          const last = d.pts.at(-1);
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 1.5 / scale) return d;
          const pr = e.pointerType === "pen" ? e.pressure || 0.5 : 0.5;
          return { ...d, pts: [...d.pts, [p[0], p[1], pr]] };
        }
        return { ...d, b: e.shiftKey ? snapAngle(d.a, p) : p };
      });
    } else if (g?.mode === "erase") {
      eraseAt(p);
    }
    // Ломаная: последняя точка тянется за курсором и без нажатия
    if (tool === "poly" && g?.mode !== "pan" && g?.mode !== "pinch") {
      setDraft((d) => {
        if (d?.t !== "poly") return d;
        const prev = d.pts.at(-2);
        return { ...d, pts: [...d.pts.slice(0, -1), e.shiftKey ? snapAngle(prev, p) : p] };
      });
    }
  }

  function onPointerUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.mode === "pinch") {
      // Остался один палец — продолжаем сдвигом
      const rest = [...pointers.current.values()].find((x) => x.type === "touch");
      gesture.current = rest ? { mode: "pan", sx: rest.x, sy: rest.y, view } : null;
      return;
    }
    gesture.current = null;
    if (g?.mode === "draw") {
      const d = draftRef.current;
      if (d && (d.t === "pen" || Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) > 3)) commit((s) => [...s, d]);
      setDraft(null);
    } else if (g?.mode === "erase") {
      // Весь проход ластика — один шаг отмены
      setHist((h) => (h.shapes === g.before ? h : { shapes: h.shapes, past: [...h.past, g.before], future: [] }));
      setDirty(true);
    }
  }

  // ---------- Клавиатура ----------

  const requestClose = useCallback(() => (dirty ? setConfirmClose(true) : onClose()), [dirty, onClose]);

  useEffect(() => {
    const typing = (e) => e.target.closest?.("input, textarea, select");
    const onDown = (e) => {
      if (typing(e)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && (k === "z" || k === "я")) {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (mod && (k === "y" || k === "н")) {
        e.preventDefault();
        redo();
      } else if (e.key === "Enter") finishPoly();
      else if (e.key === "Escape") {
        if (draft) setDraft(null);
        else if (confirmClose) setConfirmClose(false);
        else requestClose();
      } else if (e.key === " ") {
        space.current = true;
        e.preventDefault();
      } else if (!mod && !e.altKey) {
        const tl = TOOLS.find((x) => x.key === e.code.replace("Key", "").toLowerCase());
        if (tl) {
          finishPoly();
          setTool(tl.id);
        }
      }
    };
    const onUp = (e) => e.key === " " && (space.current = false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      document.body.style.overflow = overflow;
    };
  }, [undo, redo, finishPoly, draft, setDraft, confirmClose, requestClose]);

  // ---------- Фон ----------

  async function chooseBg(bg) {
    setBgMenu(false);
    let size = PAPER;
    if (bg.type === "photo") {
      const s = await photoSize(bg.photo);
      // Лист повторяет пропорции фото, длинная сторона — 1600
      if (s) size = s.w >= s.h ? { w: 1600, h: Math.round((1600 * s.h) / s.w) } : { w: Math.round((1600 * s.w) / s.h), h: 1600 };
    } else if (paper.bg.type !== "photo") size = { w: paper.w, h: paper.h };
    const next = { ...size, bg };
    setPaper(next);
    setAuto(true);
    setView(fitView(next));
    setDirty(true);
  }

  async function save() {
    finishPoly();
    setSaving(true);
    try {
      const file = await saveSketchDoc({ v: 1, w: paper.w, h: paper.h, bg: paper.bg, shapes: hist.shapes });
      onSave({ id: sketch?.id ?? sketchUid("sk"), kind, title: title.trim(), file, photo: paper.bg.type === "photo" ? paper.bg.photo : null });
    } catch {
      setSaving(false);
    }
  }

  // ---------- Разметка ----------

  const doc = { w: paper.w, h: paper.h, bg: paper.bg, shapes };
  const cursor = tool === "hand" ? "grab" : tool === "text" ? "text" : tool === "eraser" ? "none" : "crosshair";
  const btn = (active) => `gn-btn min-w-8 px-2 ${active ? "border-accent bg-accent-soft text-text" : ""}`;
  const bgLabel = paper.bg.type === "photo" ? ts.bg.photo : ts.bg[paper.bg.type];

  return (
    <div role="dialog" aria-modal="true" aria-label={ts.editorTitle} className="fixed inset-0 z-50 flex flex-col bg-bg">
      {/* Верхняя панель: что за зарисовка и сохранение */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <span className="gn-select">
          <select className="gn-btn" value={kind} onChange={(e) => (setKind(e.target.value), setDirty(true))} aria-label={ts.kind}>
            {SKETCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {ts.kinds[k]}
              </option>
            ))}
          </select>
        </span>
        <input className="gn-input max-w-[320px] min-w-[140px] flex-1" placeholder={ts.titlePlaceholder} aria-label={ts.titleLabel} value={title} onChange={(e) => (setTitle(e.target.value), setDirty(true))} />
        <span className="flex-1" />
        <button type="button" className="gn-btn" onClick={undo} disabled={!hist.past.length} title={`${ts.undo} (Ctrl+Z)`}>
          ↶ <span className="max-sm:hidden">{ts.undo}</span>
        </button>
        <button type="button" className="gn-btn" onClick={redo} disabled={!hist.future.length} title={`${ts.redo} (Ctrl+Y)`}>
          ↷ <span className="max-sm:hidden">{ts.redo}</span>
        </button>
        <button type="button" className="gn-btn" onClick={() => commit([])} disabled={!shapes.length}>
          {ts.clear}
        </button>
        <span className="mx-1 h-6 w-px bg-border" />
        <button type="button" className="gn-btn" onClick={requestClose}>
          {ts.cancel}
        </button>
        <button type="button" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:px-3 min-[900px]:py-[5px]" onClick={save} disabled={saving}>
          {saving ? ts.saving : ts.save}
        </button>
      </div>

      {/* Инструменты */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-surface px-3 py-1.5" role="toolbar" aria-label={ts.tools}>
        {TOOLS.map((x) => (
          <button
            key={x.id}
            type="button"
            className={btn(tool === x.id)}
            aria-pressed={tool === x.id}
            title={`${ts.tool[x.id]} (${x.key.toUpperCase()})`}
            onClick={() => {
              finishPoly();
              setTool(x.id);
            }}
          >
            <span aria-hidden="true" className="w-4 text-center">
              {x.icon}
            </span>
            <span className="max-lg:hidden">{ts.tool[x.id]}</span>
          </button>
        ))}
        <span className="mx-1 h-6 w-px bg-border" />
        {SKETCH_COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            className={`size-7 cursor-pointer rounded-full border-2 p-0 ${color === c ? "border-accent ring-2 ring-accent-soft" : "border-surface"}`}
            style={{ background: c }}
            aria-label={ts.colors[i]}
            aria-pressed={color === c}
            title={ts.colors[i]}
            onClick={() => setColor(c)}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-border" />
        {SKETCH_WIDTHS.map((w, i) => (
          <button key={w} type="button" className={btn(width === w)} aria-pressed={width === w} title={ts.widths[i]} aria-label={ts.widths[i]} onClick={() => setWidth(w)}>
            <span className="block rounded-full bg-current" style={{ width: 16, height: Math.max(2, w * 0.9) }} />
          </button>
        ))}
        <span className="mx-1 h-6 w-px bg-border" />
        <div className="relative">
          <button type="button" className="gn-btn" aria-expanded={bgMenu} onClick={() => setBgMenu((x) => !x)}>
            {ts.background}: {bgLabel} ▾
          </button>
          {bgMenu && (
            <div className="gn-panel absolute top-full left-0 z-10 mt-1 flex w-[280px] flex-col gap-1 p-2 shadow-lg">
              {["blank", "grid"].map((b) => (
                <button key={b} type="button" className={`${btn(paper.bg.type === b)} justify-start`} onClick={() => chooseBg({ type: b })}>
                  {ts.bg[b]}
                </button>
              ))}
              <p className="m-0 mt-1 text-[12px] text-muted">{ts.bgPhoto}</p>
              {photoChoices.length ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {photoChoices.map((ph, i) => (
                    <button
                      key={ph.id}
                      type="button"
                      className={`cursor-pointer rounded-[var(--radius-control)] border-2 bg-transparent p-0 ${paper.bg.photo === ph.file ? "border-accent" : "border-transparent"}`}
                      onClick={() => chooseBg({ type: "photo", photo: ph.file })}
                      aria-label={fill(ts.bgPhotoN, { n: i + 1 })}
                    >
                      <PhotoThumb photo={ph} alt="" fallback={i + 1} className="aspect-[4/3]" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="m-0 text-[12px] text-muted">{ts.noPhotos}</p>
              )}
            </div>
          )}
        </div>
        <span className="flex-1" />
        <button type="button" className="gn-btn min-w-8 px-2" onClick={() => zoomCenter(1 / 1.25)} aria-label={ts.zoomOut}>
          −
        </button>
        <button type="button" className="gn-btn min-w-14 px-2 tabular-nums" onClick={() => (setAuto(true), setView(fitView()))} title={ts.fit}>
          {Math.round(scale * 100)}%
        </button>
        <button type="button" className="gn-btn min-w-8 px-2" onClick={() => zoomCenter(1.25)} aria-label={ts.zoomIn}>
          +
        </button>
      </div>

      {/* Лист */}
      <div ref={area} className="relative min-h-0 flex-1 overflow-hidden" onPointerLeave={() => setHover(null)}>
        {view && (
          <SketchSvg
            doc={doc}
            viewBox={`${view.x} ${view.y} ${view.w} ${vh}`}
            className="absolute inset-0 size-full select-none"
            style={{ touchAction: "none", cursor }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={finishPoly}
            onContextMenu={(e) => e.preventDefault()}
            extra={draft && <Shape s={draft} />}
            overlay={
              <>
                <rect width={paper.w} height={paper.h} fill="none" stroke="#8c959f" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                {tool === "eraser" && hover && <circle cx={hover[0]} cy={hover[1]} r={12 / scale} fill="rgba(255,255,255,.4)" stroke="#57606a" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              </>
            }
          />
        )}
        {textEdit && view && (
          <TextBox
            key={textEdit.key}
            edit={textEdit}
            left={(textEdit.x - view.x) * scale}
            top={(textEdit.y - view.y) * scale}
            fontPx={textSize(textEdit.w) * scale}
            onChange={(value) => openText({ ...textEdit, value })}
            onCommit={() => commitText(textEdit.key)}
            onCancel={() => {
              textRef.current = null;
              setTextEdit(null);
            }}
          />
        )}
        <p className="pointer-events-none absolute bottom-2 left-3 m-0 rounded-[var(--radius-control)] bg-surface/90 px-2 py-1 text-[12px] text-muted">
          {tool === "poly" ? ts.hintPoly : tool === "text" ? ts.hintText : tool === "line" || tool === "arrow" ? ts.hintLine : ts.hintNav}
        </p>

        {confirmClose && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 p-4">
            <div className="gn-panel flex max-w-[360px] flex-col gap-3 p-4 shadow-lg">
              <b>{ts.discardTitle}</b>
              <p className="m-0 text-muted">{ts.discardText}</p>
              <div className="flex justify-end gap-2">
                <button type="button" className="gn-btn" onClick={() => setConfirmClose(false)} autoFocus>
                  {ts.keepEditing}
                </button>
                <button type="button" className="gn-btn border-danger text-danger hover:text-danger" onClick={onClose}>
                  {ts.discard}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Поле ввода подписи прямо на листе: Enter — готово, Shift+Enter — новая строка, Esc — отмена
function TextBox({ edit, left, top, fontPx, onChange, onCommit, onCancel }) {
  const ref = useRef(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => ref.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const lines = edit.value.split("\n");
  return (
    <textarea
      ref={ref}
      value={edit.value}
      rows={lines.length}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          onCommit();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      className="absolute resize-none overflow-hidden border border-dashed border-accent bg-white/70 p-0 leading-[1.25] outline-none"
      style={{
        left,
        top: top - fontPx * 0.95,
        fontSize: fontPx,
        color: edit.c,
        fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
        width: `${Math.max(4, ...lines.map((l) => l.length + 2))}ch`,
      }}
    />
  );
}
