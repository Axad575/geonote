"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FilterSelect, Segmented } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { TYPE_COLORS, coordText, recordPoint, scaleDenominator } from "@/lib/geo";
import { STANDARD_BASEMAPS, customOf, useBasemap } from "@/lib/basemap-store";
import { isPersonal, useMapLayers } from "@/lib/map-layers-store";
import { deleteFile } from "@/lib/file-store";
import { profileLayers } from "@/lib/profiles";
import { areaLatLngs } from "@/lib/area";
import { projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { localText } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { routeLabel, routeLine, routePoints } from "@/lib/routes";
import { ImportDialog } from "./ImportDialog";
import { LeafletMap } from "./LeafletMap";
import { LayerDetails, PickCard, RecordCard } from "./MapDetails";
import { MapSidebar } from "./MapSidebar";
import { COORD_FORMATS, useCoordFormat } from "@/lib/coord-format-store";

const COORD_MODES = COORD_FORMATS;
const NONE = [];
// Длинные названия своих карт в переключателе подложек укорачиваем
const shortName = (s) => (s.length > 16 ? `${s.slice(0, 15)}…` : s);
const noop = () => () => {};


export function MapView({ lang, t, tr, types, tp, tm }) {
  const params = useSearchParams();
  const router = useRouter();
  // Карта внутри Suspense гидратируется позже провайдеров, когда те уже читают
  // localStorage. Пока эта часть не гидратирована — показываем пустые данные,
  // как на сервере, иначе счётчики и списки не совпадут с HTML сервера.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const store = { projects: useProjects().projects, records: useRecords().records };
  const { layers: storedLayers, add, update, remove } = useMapLayers();
  const projects = hydrated ? store.projects : NONE;
  const records = hydrated ? store.records : NONE;
  const layers = hydrated ? storedLayers : NONE;

  const [project, setProject] = useState(() => params.get("project") || "all");
  const [hidden, setHidden] = useState(() => new Set());
  const [selected, setSelected] = useState(() => (params.get("record") ? { kind: "record", id: params.get("record") } : null));
  const [tool, setTool] = useState("cursor");
  const [pick, setPick] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [coordMode, setCoordMode] = useCoordFormat(); // общий с настройками
  const [view, setView] = useState(null);
  const [measure, setMeasure] = useState(null);
  const [notice, setNotice] = useState(null);
  const [importing, setImporting] = useState(null); // null | { file? }
  const [dragging, setDragging] = useState(false);
  const [sideOpen, setSideOpen] = useState(false); // левая панель на узких экранах
  const api = useRef(null);

  // Проект из ссылки может быть из другого пространства — тогда показываем все
  const projectId = project !== "all" && projects.some((p) => p.id === project) ? project : "all";
  const inProject = (x) => projectId === "all" || x.project === projectId;
  // Подложка общая для всех карт; свои карты — только текущего проекта (или все)
  const { basemap, setBasemap, custom } = useBasemap(projectId === "all" ? null : projectId);
  const customBase = customOf(basemap, custom);

  const own = useMemo(() => records.filter(inProject), [records, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const located = useMemo(() => own.filter((r) => r.coords), [own]);
  const points = useMemo(
    () =>
      located
        .filter((r) => !hidden.has(r.type))
        .map(recordPoint),
    [located, hidden]
  );
  // Треки маршрутов: свой трек или линия по точкам маршрута (пунктиром)
  const tracks = useMemo(
    () =>
      hidden.has("route")
        ? NONE
        : own
            .filter((r) => r.type === "route")
            .map((r) => ({ id: r.id, line: routeLine(r, routePoints(own, r.id)), dashed: !(r.track?.length >= 2), color: TYPE_COLORS.route, label: `${routeLabel(r)} · ${r.id}` }))
            .filter((x) => x.line),
    [own, hidden]
  );
  const shownLayers = useMemo(() => layers.filter((l) => isPersonal(l) || inProject(l)), [layers, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Районы работ: выбранного проекта или всех видимых
  const areas = useMemo(
    () =>
      projects
        .filter((p) => p.area?.geometry && (projectId === "all" || p.id === projectId))
        .map((p) => ({ id: p.id, geometry: p.area.geometry, label: `${projectName(p, tp.projectTpl)} · ${t.areaLabel}` })),
    [projects, projectId, tp.projectTpl, t.areaLabel]
  );

  // Профили опробования: выбранного проекта или всех видимых (у нескольких — с названием проекта)
  const profiles = useMemo(
    () =>
      projects
        .filter((p) => p.profiles?.lines?.length && (projectId === "all" || p.id === projectId))
        .flatMap((p) => profileLayers(p.profiles, t.profileLabels, projectId === "all" ? projectName(p, tp.projectTpl) : "")),
    [projects, projectId, tp.projectTpl, t.profileLabels]
  );

  // Охват при открытии и смене проекта: точки записей, векторные слои и районы работ
  const fitTo = useMemo(() => {
    const out = located.map((r) => [r.coords.lat, r.coords.lon]);
    for (const tr of tracks) out.push(...tr.line);
    for (const a of areas) out.push(...areaLatLngs(a.geometry));
    for (const l of shownLayers) {
      if (l.bounds) out.push(...l.bounds); // растр GeoTIFF
      if (!l.data) continue;
      for (const f of l.data.features) {
        const g = f.geometry;
        if (g?.type === "Point") out.push([g.coordinates[1], g.coordinates[0]]);
        if (g?.type === "LineString") g.coordinates.forEach((c) => out.push([c[1], c[0]]));
      }
    }
    return out;
  }, [located, shownLayers, areas, tracks]);
  const focusRecord = selected?.kind === "record" ? located.find((r) => r.id === selected.id) : null;
  // Запись из ссылки (?record=) — сразу к ней, иначе охват всех данных
  const [fitKey] = useState(() => (params.get("record") ? "record" : "all"));
  const fitPoints = fitKey === "record" && focusRecord ? [[focusRecord.coords.lat, focusRecord.coords.lon]] : fitTo;

  const pName = (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, tp.projectTpl) : "—";
  };

  const choose = (id) => {
    setProject(id);
    setSelected(null);
    const q = id === "all" ? "" : `?project=${id}`;
    router.replace(`/${lang}/map${q}`, { scroll: false });
  };

  const switchTool = (next) => {
    setTool((cur) => (cur === next ? "cursor" : next));
    setPick(null);
    setMeasure(null);
  };

  const flash = (text) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 5000);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    // Несколько файлов сразу: шейпфайл по частям, скан с world-файлом
    const files = [...(e.dataTransfer.files ?? [])];
    if (files.length) setImporting({ file: files });
  };

  const selRecord = selected?.kind === "record" ? located.find((r) => r.id === selected.id) : null;
  const selLayer = selected?.kind === "layer" ? shownLayers.find((l) => l.id === selected.id) : null;
  const detailsOpen = Boolean(selRecord || selLayer || pick);

  const scale = view ? scaleDenominator(view.lat, view.zoom) : null;
  const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2).replace(".", lang === "en" ? "." : ",")} ${t.km}` : `${Math.round(m)} ${t.m}`);

  return (
    <div className="flex h-[calc(100dvh-48px)] min-h-[520px] flex-col">
      {/* Панель над картой */}
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2">
        <button type="button" className="gn-btn lg:hidden" aria-expanded={sideOpen} onClick={() => setSideOpen((v) => !v)}>
          {t.layersBtn}
        </button>
        <FilterSelect
          label={t.projectLabel}
          value={projectId}
          onChange={choose}
          options={[{ value: "all", label: t.allProjects }, ...projects.map((p) => ({ value: p.id, label: projectName(p, tp.projectTpl) }))]}
        />
        <Segmented
          label={t.basemapLabel}
          value={basemap}
          onChange={setBasemap}
          items={[
            ...STANDARD_BASEMAPS.map((id) => ({ id, label: t.basemaps[id] })),
            ...custom.map((l) => ({ id: `xyz:${l.id}`, label: `◆ ${shortName(localText(l.name, lang))}` })),
          ]}
        />
        <span className="flex-1" />
        <button type="button" className="gn-btn hidden xl:inline-flex" onClick={() => flash(t.offlineNote)}>
          {t.offline}
        </button>
        <button type="button" className="gn-btn" onClick={() => setImporting({})}>
          ⇪ {t.import}
        </button>
        <button
          type="button"
          className="gn-btn gn-btn-primary min-h-8 py-[5px]"
          aria-pressed={tool === "point"}
          onClick={() => switchTool("point")}
        >
          + {t.addPoint}
        </button>
      </div>

      {/* isolate: панели карты (z 500–900) не перекрывают меню шапки */}
      <div className="relative isolate flex min-h-0 flex-1">
        <MapSidebar
          open={sideOpen}
          onClose={() => setSideOpen(false)}
          t={t}
          types={types}
          lang={lang}
          located={located}
          own={own}
          layers={shownLayers}
          hidden={hidden}
          setHidden={setHidden}
          updateLayer={update}
          selected={selected}
          basemap={basemap}
          setBasemap={setBasemap}
          custom={custom}
          projectLabel={pName}
          onImport={() => setImporting({})}
          onSelectRecord={(r) => {
            setSelected({ kind: "record", id: r.id });
            api.current?.flyTo(r.coords.lat, r.coords.lon);
          }}
          onSelectLayer={(l) => {
            setSelected({ kind: "layer", id: l.id });
            if (l.data || l.bounds) api.current?.fitLayer(l.id);
          }}
        />

        {/* Карта */}
        <div
          className="relative min-w-0 flex-1 bg-bg"
          onDragOver={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <LeafletMap
            apiRef={api}
            basemap={basemap}
            customBase={customBase}
            points={points}
            layers={shownLayers}
            areas={areas}
            tracks={tracks}
            profiles={profiles}
            selected={selected}
            tool={tool}
            pick={pick}
            fitKey={`${fitKey}-${projectId}`}
            fitPoints={fitPoints}
            labels={{ aria: t.aria }}
            onSelect={(s) => {
              setSelected(s);
              if (s) setSideOpen(false);
            }}
            onPick={(p) => {
              setPick(p);
              setSelected(null);
            }}
            onMove={setCursor}
            onView={setView}
            onMeasure={setMeasure}
            onLocateError={(code) => flash(t.locateErrors[code])}
          />

          {/* Инструменты */}
          <div className="gn-panel absolute top-3 left-3 z-[500] flex gap-1 p-1.5 shadow-sm" role="toolbar" aria-label={t.tools.label}>
            {["cursor", "measure", "point"].map((id) => (
              <button
                key={id}
                type="button"
                className={`gn-btn ${tool === id ? "border-accent bg-accent-soft text-text" : ""}`}
                aria-pressed={tool === id}
                onClick={() => (id === "cursor" ? switchTool("cursor") : switchTool(id))}
              >
                {t.tools[id]}
              </button>
            ))}
          </div>

          {/* Подсказка инструмента / замер */}
          {tool !== "cursor" && (
            <div className="gn-panel absolute top-[62px] left-3 z-[500] flex max-w-[calc(100%-24px)] items-center gap-3 px-3 py-1.5 shadow-sm" role="status">
              {tool === "measure" && measure ? (
                <>
                  <b className="tabular-nums">{fill(t.measureTotal, { d: km(measure.meters) })}</b>
                  <span className="text-muted">{fill(t.measurePoints, { n: measure.count })}</span>
                  <button type="button" className="gn-btn min-h-7 py-0.5" onClick={() => api.current?.clearMeasure()}>
                    {t.measureClear}
                  </button>
                </>
              ) : (
                <span className="text-muted">{tool === "measure" ? t.measureHint : t.pointHint}</span>
              )}
            </div>
          )}

          {notice && (
            <div className="gn-panel absolute top-3 left-1/2 z-[700] max-w-[min(420px,calc(100%-24px))] -translate-x-1/2 px-3 py-2 shadow-md" role="status">
              {notice}
            </div>
          )}

          {/* Масштаб и местоположение */}
          <div className="gn-panel absolute top-3 right-3 z-[500] flex flex-col gap-1.5 p-1.5 shadow-sm">
            {[
              ["zoomIn", "+", () => api.current?.zoomIn()],
              ["zoomOut", "−", () => api.current?.zoomOut()],
              ["locate", "◎", () => api.current?.locate()],
              ["fitAll", "⤢", () => api.current?.fit(fitTo)],
            ].map(([k, sym, fn]) => (
              <button key={k} type="button" className="gn-btn h-9 w-9 p-0 text-[16px]" aria-label={t[k]} title={t[k]} onClick={fn}>
                {sym}
              </button>
            ))}
          </div>

          {/* Координаты курсора */}
          <div className="gn-panel absolute bottom-3 left-3 z-[500] flex items-center gap-2 px-2.5 py-1 shadow-sm">
            <span className="min-w-[150px] tabular-nums" aria-live="off">
              {cursor ? coordText(cursor.lat, cursor.lon, coordMode) : t.cursorHint}
            </span>
            <div className="gn-seg" role="group" aria-label={t.coordsLabel}>
              {COORD_MODES.map((m) => (
                <button key={m} type="button" className="!min-h-6 !px-1.5 !py-0 text-[11px]" aria-pressed={coordMode === m} onClick={() => setCoordMode(m)}>
                  {t.coordModes[m]}
                </button>
              ))}
            </div>
            <span className="text-muted">WGS 84</span>
          </div>
          {scale && (
            <div className="gn-panel absolute right-3 bottom-7 z-[500] px-2.5 py-1 tabular-nums shadow-sm">1:{scale.toLocaleString("ru").replace(/ /g, " ")}</div>
          )}

          {dragging && (
            <div className="pointer-events-none absolute inset-3 z-[800] flex items-center justify-center rounded-[8px] border-2 border-dashed border-accent bg-accent-soft/80 text-[15px] font-semibold">
              {t.dropOverlay}
            </div>
          )}
        </div>

        {/* Карточка выбранного */}
        {detailsOpen && (
          <aside className="absolute inset-y-0 right-0 z-[900] flex w-[300px] max-w-full flex-none flex-col gap-2 overflow-y-auto border-l border-border bg-surface p-3 shadow-lg xl:static xl:shadow-none">
            {pick && (
              <PickCard
                t={t}
                lang={lang}
                pick={pick}
                onCreate={() => {
                  const q = new URLSearchParams({ lat: pick.lat.toFixed(5), lon: pick.lon.toFixed(5) });
                  if (projectId !== "all") q.set("project", projectId);
                  router.push(`/${lang}/records/new?${q}`);
                }}
                onCancel={() => setPick(null)}
              />
            )}
            {selRecord && <RecordCard r={selRecord} t={t} tr={tr} types={types} tm={tm} lang={lang} projectName={pName(selRecord.project)} color={TYPE_COLORS[selRecord.type]} onClose={() => setSelected(null)} />}
            {selLayer && (
              <LayerDetails
                key={selLayer.id}
                layer={selLayer}
                projectOptions={projects.map((p) => ({ value: p.id, label: projectName(p, tp.projectTpl) }))}
                basemap={basemap}
                setBasemap={setBasemap}
                feature={selected.feature}
                t={t}
                tm={tm}
                lang={lang}
                projectName={pName(selLayer.project)}
                update={update}
                onSelectFeature={(i) => setSelected({ kind: "layer", id: selLayer.id, feature: i })}
                onZoom={() => api.current?.fitLayer(selLayer.id)}
                onDelete={() => {
                  remove(selLayer.id);
                  if (selLayer.image) deleteFile(selLayer.image).catch(() => {});
                  setSelected(null);
                }}
                onClose={() => setSelected(null)}
                flash={flash}
              />
            )}
          </aside>
        )}
      </div>

      {importing && (
        <ImportDialog
          t={t}
          lang={lang}
          initialFile={importing.file}
          projects={projects}
          projectTpl={tp.projectTpl}
          defaultProject={projectId !== "all" ? projectId : projects[0]?.id}
          filterProject={projectId !== "all" ? projectId : null}
          center={located[0] ? [located[0].coords.lat, located[0].coords.lon] : null}
          onClose={() => setImporting(null)}
          onImport={(layer) => {
            const { id, persisted } = add(layer);
            if (!persisted) flash(t.storageFull);
            // Своя карта по ссылке сразу становится подложкой
            if (layer.format === "xyz") setBasemap(`xyz:${id}`);
            if (projectId !== "all" && layer.project && layer.project !== projectId) choose(layer.project);
            setSelected({ kind: "layer", id });
            return id;
          }}
          onShow={(id) => {
            setImporting(null);
            // Слой появится на карте после следующего рендера
            setTimeout(() => api.current?.fitLayer(id), 50);
          }}
        />
      )}
    </div>
  );
}
