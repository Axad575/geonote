"use client";

import { useMemo, useRef, useState } from "react";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import {
  AREA_WARN_KM2,
  allCoords,
  filePolygons,
  hullPolygon,
  makeArea,
  mergePolygons,
  parseVertices,
  polygonToRing,
  ringError,
  ringToPolygon,
  suggestCrs,
  verticesText,
} from "@/lib/area";
import { ImportError, MAX_FILE_MB, VECTOR_FORMATS, coordText, formatOf, fromUtm, guessLabelField, stats, toUtm } from "@/lib/geo";
import { fill } from "@/lib/i18n/fill";

// Редактор района работ в форме проекта.
// value — project.area или null; onChange(area | null, status): status "ok" — можно
// сохранять, "drawing" — контур не замкнут, "invalid" — стороны пересекаются.
// records — записи проекта (кнопка «По точкам проекта»), crs / onCrs — система координат
// проекта: по центру района предлагается зона UTM.

// Охват Узбекистана — с него начинается пустая карта
const UZ = [
  [37.1, 55.9],
  [45.6, 73.2],
];
const POINTS_BUFFER_M = 500;
const FILE_BUFFER_M = 200;
const ACCEPT = ".geojson,.json,.kml,.kmz,.gpx,.csv,.txt,.xlsx,.zip,.shp,.shx,.dbf,.prj,.cpg,.dxf";

// Состояние редактора: ring/closed/holes — одиночный контур (вершины правятся),
// geometry — несколько участков (только просмотр)
function fromArea(area) {
  if (!area) return { ring: null, closed: false, holes: [], geometry: null, source: null, fileName: null };
  const ring = polygonToRing(area.geometry);
  return ring
    ? { ring, closed: true, holes: area.geometry.coordinates.slice(1), geometry: null, source: area.source, fileName: area.fileName ?? null }
    : { ring: null, closed: false, holes: [], geometry: area.geometry, source: area.source, fileName: area.fileName ?? null };
}

// layers — слои карты проекта (в том числе ещё не сохранённые), profiles — профили опробования
// для показа; apiRef — управление картой снаружи (fitLayer после импорта).
export function AreaEditor({ value, onChange, records = [], lang, f, tmap, crs, onCrs, layers, profiles, apiRef }) {
  const fa = f.areaEditor;
  const [ed, setEd] = useState(() => fromArea(value));
  const [mode, setMode] = useState("cursor"); // cursor | draw | rect
  const [fit, setFit] = useState(0); // смена — карта заново охватывает район
  const [choice, setChoice] = useState(null); // { fileName, polys } — в файле несколько контуров
  const [note, setNote] = useState(null);
  const [fileError, setFileError] = useState(null);
  // Ввод вершин координатами: null — закрыто, иначе { text, error }
  const [typed, setTyped] = useState(null);
  const backup = useRef(null);
  const input = useRef(null);
  const ownApi = useRef(null);
  const api = apiRef ?? ownApi;

  const located = records.filter((r) => r.coords);
  const error = ed.ring && ed.closed ? ringError(ed.ring) : null;

  // Новое состояние → наверх: готовый район, null или статус незаконченной правки
  function commit(next) {
    setEd(next);
    if (next.geometry) return onChange(makeArea(next.geometry, next.source, next.fileName), "ok");
    if (!next.ring?.length) return onChange(null, "ok");
    if (!next.closed) return onChange(value, "drawing");
    if (ringError(next.ring)) return onChange(value, "invalid");
    onChange(makeArea(ringToPolygon(next.ring, next.holes), next.source, next.fileName), "ok");
  }

  function setGeometry(g, source, fileName = null) {
    setChoice(null);
    setFileError(null);
    setMode("cursor");
    const ring = polygonToRing(g);
    commit(ring ? { ring, closed: true, holes: g.coordinates.slice(1), geometry: null, source, fileName } : { ring: null, closed: false, holes: [], geometry: g, source, fileName });
    setFit((n) => n + 1);
  }

  function startDraw(tool) {
    backup.current = { ed, value };
    setChoice(null);
    setTyped(null);
    setNote(null);
    setFileError(null);
    setEd({ ring: [], closed: false, holes: [], geometry: null, source: "drawn", fileName: null });
    setMode(tool);
  }

  function cancelDraw() {
    const b = backup.current;
    setMode("cursor");
    if (!b) return;
    setEd(b.ed);
    onChange(b.value, "ok");
    backup.current = null;
  }

  // Все вершины убраны — район остаётся прежним, пока не начнут ставить новые
  function undoVertex() {
    const ring = ed.ring.slice(0, -1);
    if (ring.length) return commit({ ...ed, ring });
    setEd({ ...ed, ring });
    onChange(backup.current?.value ?? value, "ok");
  }

  function onEdit({ ring, closed }) {
    const next = { ...ed, ring, closed };
    if (closed) setMode("cursor");
    commit(next);
  }

  async function loadFile(picked) {
    setFileError(null);
    setNote(null);
    setChoice(null);
    try {
      const files = Array.isArray(picked) ? picked : [picked];
      const format = formatOf(files[0].name);
      if (!VECTOR_FORMATS.includes(format) && !files.some((f) => VECTOR_FORMATS.includes(formatOf(f.name)))) throw new ImportError("unsupported", { ext: files[0].name.split(".").pop().toUpperCase() });
      // Любой векторный формат; система координат — из файла или угаданная (UTM, СК-42…)
      const { readImport } = await import("@/lib/import-file");
      const res = await readImport(files, { lon: located[0]?.coords.lon ?? null });
      if (res.kind !== "vector") throw new ImportError("unsupported", { ext: files[0].name.split(".").pop().toUpperCase() });
      const { crsFromEpsg, reprojectFc } = await import("@/lib/crs");
      const data = reprojectFc(res.raw, typeof res.crs === "object" ? res.crs : crsFromEpsg(res.crs));
      const file = files[0];
      const polys = filePolygons(data, guessLabelField(stats(data).fields));
      if (polys.length === 1) return setGeometry(polys[0].geometry, "file", file.name);
      if (polys.length > 1) return setChoice({ fileName: file.name, polys });
      // Контуров нет — охват вокруг точек и линий файла
      const coords = data.features.flatMap((x) => allCoords(x.geometry));
      if (!coords.length) throw new ImportError("empty");
      setGeometry(hullPolygon(coords, FILE_BUFFER_M), "file", file.name);
      setNote(fill(fa.fileHull, { m: FILE_BUFFER_M }));
    } catch (e) {
      setFileError(e instanceof ImportError ? fill(tmap.imp.errors[e.code] ?? tmap.imp.errors.badFile, { ext: e.params.ext, mb: e.params.mb ?? MAX_FILE_MB }) : tmap.imp.errors.badFile);
    }
  }

  function openTyped() {
    setChoice(null);
    setFileError(null);
    setTyped({ text: ed.ring?.length ? verticesText(ed.ring, crs, toUtm) : "", error: null });
  }

  function applyTyped() {
    const res = parseVertices(typed.text, crs, fromUtm);
    const err = res.line ? fill(fa.typedBadLine, { n: res.line }) : res.ring.length < 3 ? fa.errors.few : ringError(res.ring) ? fa.errors[ringError(res.ring)] : null;
    if (err) return setTyped({ ...typed, error: err });
    setTyped(null);
    setNote(null);
    setGeometry(ringToPolygon(res.ring), "coords");
  }

  function fromPoints() {
    setNote(null);
    setGeometry(
      hullPolygon(
        located.map((r) => [r.coords.lon, r.coords.lat]),
        POINTS_BUFFER_M
      ),
      "points"
    );
    setNote(fill(fa.pointsNote, { n: located.length, m: POINTS_BUFFER_M }));
  }

  // Карта: одиночный контур — в редакторе (вершины), несколько участков — просто контуром
  const edit = useMemo(() => (ed.ring ? { ring: ed.ring, closed: ed.closed } : null), [ed.ring, ed.closed]);
  const shown = ed.geometry ? value : null;
  const fitExtra = useMemo(() => {
    if (ed.ring?.length) return ed.ring;
    if (value || located.length) return undefined;
    return UZ;
  }, [ed.ring, value, located.length]);

  const drawing = mode === "draw" || mode === "rect";
  const hasArea = !!(ed.geometry || (ed.ring && ed.closed));
  const nf = (n, d) => new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(n);
  const suggested = value && !drawing && !error ? suggestCrs(value.center) : null;
  const parts = ed.geometry?.type === "MultiPolygon" ? ed.geometry.coordinates.length : 1;

  return (
    <div className="flex flex-col gap-2">
      <MiniMap
        records={located}
        area={shown}
        tool={mode}
        edit={edit}
        onEdit={onEdit}
        fitExtra={fitExtra}
        fitKey={`area-${fit}`}
        apiRef={api}
        layers={layers}
        profiles={profiles}
        height={320}
        labels={miniLabels(tmap, f.area)}
      >
        {!hasArea && !drawing && !ed.ring?.length && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 z-[500] flex justify-center px-2">
            <span className="rounded-[6px] border border-border bg-surface px-2 py-1 text-center text-[12px] text-muted shadow-sm">{f.areaPlaceholder}</span>
          </div>
        )}
      </MiniMap>

      {/* Подсказка к текущему действию */}
      <p className="m-0 text-[12px] text-muted" aria-live="polite">
        {mode === "draw" ? fa.drawHint : mode === "rect" ? fa.rectHint : ed.geometry ? fill(fa.multiHint, { n: parts }) : hasArea ? fa.editHint : null}
      </p>

      {error && (
        <p className="m-0 text-[12px] text-danger" role="alert">
          {fa.errors[error]}
        </p>
      )}
      {fileError && (
        <p className="m-0 text-[12px] text-danger" role="alert">
          {fileError}
        </p>
      )}

      {/* В файле несколько контуров */}
      {choice && (
        <div className="rounded-[6px] border border-border p-2">
          <p className="m-0 mb-1.5 font-semibold">{fill(fa.chooseTitle, { n: choice.polys.length, name: choice.fileName })}</p>
          <div className="flex flex-wrap gap-1.5">
            {choice.polys.slice(0, 20).map((p, i) => (
              <button key={i} type="button" className="gn-btn gn-btn-sm" onClick={() => setGeometry(p.geometry, "file", choice.fileName)}>
                {p.name ? String(p.name) : fill(fa.polygonN, { n: i + 1 })} · {fill(fa.km2, { n: nf(makeArea(p.geometry).km2, 2) })}
              </button>
            ))}
            <button type="button" className="gn-btn gn-btn-sm gn-btn-primary" onClick={() => setGeometry(mergePolygons(choice.polys), "file", choice.fileName)}>
              {fa.useAll}
            </button>
            <button type="button" className="gn-btn gn-btn-sm" onClick={() => setChoice(null)}>
              {fa.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Ввод вершин координатами */}
      {typed && !drawing && (
        <div className="flex flex-col gap-1.5 rounded-[6px] border border-border p-2">
          <label className="gn-label">
            <span>{fill(fa.typedLabel, { crs: f.crsOptions[crs] })}</span>
            <textarea
              className="gn-input h-32 resize-y font-mono text-[12px] tabular-nums"
              value={typed.text}
              onChange={(e) => setTyped({ text: e.target.value, error: null })}
              placeholder={crs === "wgs84" ? "41.312340, 69.240120\n41.305100, 69.252300\n41.296800, 69.238900" : "520099 4573459\n521150 4572680\n520010 4571720"}
              spellCheck={false}
              aria-invalid={typed.error ? true : undefined}
              autoFocus
            />
          </label>
          <span className="text-[12px] text-muted">{crs === "wgs84" ? fa.typedHintDeg : fa.typedHintUtm}</span>
          {typed.error && (
            <p className="m-0 text-[12px] text-danger" role="alert">
              {typed.error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className="gn-btn gn-btn-sm gn-btn-primary" onClick={applyTyped}>
              {fa.typedApply}
            </button>
            <button type="button" className="gn-btn gn-btn-sm" onClick={() => setTyped(null)}>
              {fa.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Сводка */}
      {value && !drawing && !error && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[6px] bg-bg px-2.5 py-1.5 text-[12px]">
          <b>{value.km2 < 1 ? fill(fa.ha, { n: nf(value.km2 * 100, 1) }) : fill(fa.km2, { n: nf(value.km2, value.km2 < 10 ? 2 : 1) })}</b>
          <span className="text-muted">{fill(fa.perimeter, { n: nf(value.perimeterKm, 1) })}</span>
          {value.center && <span className="text-muted">{fill(fa.center, { c: coordText(value.center.lat, value.center.lon, crs === "wgs84" ? "dd" : "utm") })}</span>}
          <span className="text-muted">{value.source === "file" ? fill(fa.sources.file, { name: value.fileName ?? "" }) : fa.sources[value.source] ?? ""}</span>
        </div>
      )}
      {value && value.km2 > AREA_WARN_KM2 && !drawing && !error && <p className="m-0 text-[12px] text-danger">{fill(fa.tooBig, { n: nf(AREA_WARN_KM2, 0) })}</p>}
      {note && !drawing && <p className="m-0 text-[12px] text-muted">{note}</p>}

      {/* Кнопки */}
      <div className="flex flex-wrap items-center gap-2">
        {drawing ? (
          <>
            {mode === "draw" && (
              <>
                <button type="button" className="gn-btn" disabled={!ed.ring?.length} onClick={undoVertex}>
                  {fa.undoVertex}
                </button>
                <button type="button" className="gn-btn gn-btn-primary" disabled={(ed.ring?.length ?? 0) < 3} onClick={() => onEdit({ ring: ed.ring, closed: true })}>
                  {fa.close}
                </button>
              </>
            )}
            <button type="button" className="gn-btn" onClick={cancelDraw}>
              {fa.cancel}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="gn-btn" onClick={() => startDraw("draw")}>
              {hasArea ? fa.redraw : f.drawArea}
            </button>
            <button type="button" className="gn-btn" onClick={() => startDraw("rect")}>
              {fa.rect}
            </button>
            <button type="button" className="gn-btn" onClick={openTyped} aria-expanded={!!typed}>
              {fa.typed}
            </button>
            <button type="button" className="gn-btn" onClick={() => input.current?.click()} title={fa.formats}>
              {f.uploadArea}
            </button>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (files.length) loadFile(files);
              }}
            />
            {located.length > 0 && (
              <button type="button" className="gn-btn" onClick={fromPoints} title={fill(fa.fromPointsTitle, { m: POINTS_BUFFER_M })}>
                {fill(fa.fromPoints, { n: located.length })}
              </button>
            )}
            {(hasArea || ed.ring?.length > 0) && (
              <>
                <span className="flex-1" />
                <button
                  type="button"
                  className="gn-btn text-danger hover:text-danger"
                  onClick={() => {
                    setNote(null);
                    commit(fromArea(null));
                  }}
                >
                  {fa.clear}
                </button>
              </>
            )}
          </>
        )}
      </div>

      {suggested && suggested !== crs && (
        <p className="m-0 text-[12px] text-muted">
          {fill(fa.crsSuggest, { zone: f.crsOptions[suggested] })}{" "}
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-link underline" onClick={() => onCrs(suggested)}>
            {fa.useCrs}
          </button>
        </p>
      )}
    </div>
  );
}
