"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { ACCEPT, ImportError, MAX_FILE_MB, guessLabelField, stats } from "@/lib/geo";
import { RASTER_MAX_MB } from "@/lib/import-file";
import { crsFromEpsg, crsName, crsOptions, needsSwap, reprojectFc, sampleCoords } from "@/lib/crs";
import { putFile } from "@/lib/file-store";
import { projectName } from "@/lib/projects";
import { layerSummary } from "./MapSidebar";
import { MiniMap, miniLabels } from "./MiniMap";
import { affineFromGcps, affineFromWorld, boundsOf } from "@/lib/raster";

// Импорт на карту в три шага: файл → параметры → готово.
// Векторные: GeoJSON, KML / KMZ, GPX, CSV, Excel, Shapefile, DXF — с выбором системы координат
// (UTM, СК-42 и др. пересчитываются в WGS 84). Растровые: GeoTIFF, MBTiles, наложения KMZ,
// сканы JPG / PNG / PDF — с привязкой по GeoPDF, world-файлу или по 3+ точкам.
// Растр перепроецируется в браузере, картинка — в хранилище файлов.

const VECTOR = ["geojson", "kml", "kmz", "gpx", "csv", "xlsx", "shp", "dxf"];
const RASTER = ["tif", "img", "mbtiles"];

const fmtNum = (v, lang) => (Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(3))).toLocaleString(lang === "uz" ? "uz-Latn" : lang);

const sizeText = (b, lang) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} ${lang === "en" ? "MB" : lang === "uz" ? "MB" : "МБ"}` : `${Math.max(1, Math.round(b / 1024))} ${lang === "en" || lang === "uz" ? "KB" : "КБ"}`);

const numIn = (s) => {
  const n = Number(String(s).trim().replace(",", "."));
  return String(s).trim() !== "" && Number.isFinite(n) ? n : null;
};

// Охват объектов: [[s, w], [n, e]] или null
function extentOfFc(fc) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [lon, lat] of sampleCoords(fc, 20000)) {
    s = Math.min(s, lat);
    n = Math.max(n, lat);
    w = Math.min(w, lon);
    e = Math.max(e, lon);
  }
  return s <= n ? [[s, w], [n, e]] : null;
}

// Id картинки растра в хранилище файлов
const newImageId = () => `map-${Date.now().toString(36)}`;

// Система координат: код EPSG или объект CRS из .prj
const crsObj = (c) => (c == null ? null : typeof c === "object" ? c : crsFromEpsg(c));

// filterProject — проект из фильтра карты (null — «Все проекты»): от него зависит, кто по умолчанию видит карту по ссылке
// center — [lat, lon] района (для зоны UTM / ГК по умолчанию)
export function ImportDialog({ t, lang, initialFile, projects, projectTpl, defaultProject, filterProject = null, center = null, onClose, onImport, onShow }) {
  const ti = t.imp;
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null); // { name, size, files: [имена] }
  const [imp, setImp] = useState(null); // результат lib/import-file readImport
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [crs, setCrs] = useState(null); // выбранная система (код или объект)
  const [epsgText, setEpsgText] = useState("");
  const [cols, setCols] = useState(null); // { latCol, lonCol } для таблиц
  const [gcps, setGcps] = useState([]); // [{ c, r, x: "", y: "" }]
  const [active, setActive] = useState(0);
  const [gcpCrs, setGcpCrs] = useState(4326);
  const [opts, setOpts] = useState({ name: "", project: defaultProject ?? "", labelField: "" });
  const [url, setUrl] = useState("");
  const [urlName, setUrlName] = useState("");
  // Кто видит свою карту: "personal" — только я во всех проектах, иначе id проекта
  const [urlScope, setUrlScope] = useState(filterProject ?? "personal");
  const [urlError, setUrlError] = useState(false);
  const [over, setOver] = useState(false);
  const [doneId, setDoneId] = useState(null);
  const input = useRef(null);
  const box = useRef(null);
  const lon0 = center?.[1] ?? 66;

  // Escape закрывает, фокус — внутрь окна
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const errorText = (e) =>
    e instanceof ImportError ? fill(ti.errors[e.code] ?? ti.errors.badFile, { ext: e.params.ext, code: e.params.code, mb: e.params.mb ?? MAX_FILE_MB }) : ti.errors.badFile;

  // Предпросмотр растра / скана — ссылка blob:, освободить при замене
  const preview = useMemo(() => {
    const b = imp?.kind === "raster" ? imp.raster.blob : imp?.kind === "scan" ? imp.preview : null;
    return b ? URL.createObjectURL(b) : null;
  }, [imp]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const load = async (list) => {
    const files = [...list];
    if (!files.length) return;
    setError(null);
    setBusy(true);
    try {
      const { readImport } = await import("@/lib/import-file");
      const res = await readImport(files, { lon: lon0 });
      const main = files.find((f) => f.name.replace(/\.[^.]+$/, "") === res.name) ?? files[0];
      setFile({ name: main.name, size: files.reduce((s, f) => s + f.size, 0), files: files.map((f) => f.name) });
      setImp(res);
      setCrs(res.kind === "vector" ? res.crs : res.kind === "scan" && res.world ? res.world.crs : null);
      setCols(res.table ? { latCol: res.table.latCol, lonCol: res.table.lonCol } : null);
      setGcps([]);
      setActive(0);
      const fields = res.kind === "vector" ? stats(res.raw).fields : [];
      setOpts((o) => ({ ...o, name: res.name, labelField: guessLabelField(fields) }));
      setStep(2);
    } catch (e) {
      if (!(e instanceof ImportError)) console.error("Geo-Note: импорт", e);
      setFile(null);
      setImp(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    // после эффекта, а не внутри него (load сразу меняет состояние)
    if (initialFile) Promise.resolve().then(() => load(Array.isArray(initialFile) ? initialFile : [initialFile]));
    // только файл, брошенный на карту при открытии
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Векторные: пересчёт ----------

  const table = imp?.table ?? null;
  const [tableFc, setTableFc] = useState(null); // объекты таблицы после смены листа / столбцов
  const raw = imp?.kind === "vector" ? tableFc ?? imp.raw : null;
  const crsSel = crsObj(crs);
  const swap = Boolean(table && crsSel && needsSwap(sampleCoords(raw, 300), crsSel));
  const data = useMemo(() => (raw ? reprojectFc(raw, crsSel, swap) : null), [raw, crsSel, swap]);
  const s = data ? stats(data) : null;
  const extent = data ? extentOfFc(data) : null;

  // Смена листа или столбцов: объекты заново; угаданную систему — угадать заново
  const reTable = async (patch) => {
    const { tableToFc } = await import("@/lib/geo");
    const { guessCrs } = await import("@/lib/crs");
    const reguess = (fc) => imp.guessed && setCrs(guessCrs(sampleCoords(fc, 300), lon0));
    if (patch.sheet != null && patch.sheet !== table.sheet) {
      const { tableImport } = await import("@/lib/import-file");
      const next = tableImport(table.all, patch.sheet, imp);
      setImp({ ...imp, table: next.table, raw: next.raw });
      setTableFc(null);
      setCols({ latCol: next.table.latCol, lonCol: next.table.lonCol });
      reguess(next.raw);
      return;
    }
    const c = { ...cols, ...patch };
    setCols(c);
    const fc = tableToFc(table.columns, table.rows, c).data;
    setTableFc(fc);
    reguess(fc);
  };

  const crsChoices = useMemo(() => {
    const list = crsOptions(lon0);
    if (typeof crs === "number" && !list.includes(crs)) list.unshift(crs);
    return list;
  }, [crs, lon0]);

  const applyEpsg = () => {
    const c = crsFromEpsg(epsgText.replace(/\D/g, ""));
    if (c) {
      setCrs(c.code);
      setEpsgText("");
    } else setError(fill(ti.errors.crs, { code: `EPSG:${epsgText}` }));
  };

  // ---------- Скан: привязка ----------

  const gcpLatLon = (p) => {
    const x = numIn(p.x);
    const y = numIn(p.y);
    if (x == null || y == null) return null;
    const g = crsObj(gcpCrs);
    const [lat, lon] = g.geographic ? [x, y] : g.toWgs(x, y);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  };

  // Привязка: GeoPDF, world-файл в выбранной системе или точки
  let georef = null;
  if (imp?.kind === "scan") {
    let g = null;
    if (imp.georef) g = { ...imp.georef, how: "geopdf" };
    else if (imp.world && crsSel) g = affineFromWorld(imp.world.text, crsSel, imp.world.scale);
    else {
      const pts = gcps.map((p) => (p.c != null && gcpLatLon(p) ? { c: p.c, r: p.r, ...gcpLatLon(p) } : null)).filter(Boolean);
      g = pts.length >= 3 ? affineFromGcps(pts) : null;
      if (g) g.how = "gcps";
    }
    if (g && !g.how) g.how = "world";
    if (g) {
      try {
        georef = { ...g, bounds: boundsOf(g.toGeo, imp.src.width, imp.src.height) };
      } catch {
        georef = null;
      }
    }
  }

  const img = useRef(null);
  // Щелчок по скану: точка в текущую строку, если у неё ещё нет места на скане, иначе — новая
  const clickScan = (e) => {
    const el = img.current;
    if (!el || imp?.kind !== "scan") return;
    const rect = el.getBoundingClientRect();
    const c = ((e.clientX - rect.left) / rect.width) * imp.src.width;
    const r = ((e.clientY - rect.top) / rect.height) * imp.src.height;
    const i = gcps[active] && gcps[active].c == null ? active : gcps[active] && !gcpLatLon(gcps[active]) ? active : gcps.length;
    const next = [...gcps];
    next[i] = { x: "", y: "", ...(gcps[i] ?? {}), c, r };
    setGcps(next);
    setActive(i);
  };
  // Щелчок по карте: координаты текущей строки; если у неё уже есть место на скане — дальше новая
  const pickMap = (p) => {
    const g = crsObj(gcpCrs);
    const [x, y] = g.geographic ? [p.lat, p.lon] : g.toSrc(p.lat, p.lon);
    const digits = g.geographic ? 6 : 1;
    const i = gcps[active] ? active : gcps.length;
    const next = [...gcps];
    next[i] = { c: null, r: null, ...(gcps[i] ?? {}), x: x.toFixed(digits), y: y.toFixed(digits) };
    setGcps(next);
    if (next[i].c != null) setActive(next.length);
  };
  const gcpRecords = gcps.map((p, i) => ({ p, i, ll: gcpLatLon(p) })).filter((x) => x.ll).map(({ i, ll }) => ({ id: String(i + 1), type: "sample", coords: ll }));
  const ready = gcps.filter((p) => p.c != null && gcpLatLon(p)).length;

  // ---------- Своя карта по ссылке ----------

  const connectUrl = () => {
    const ok = /^https:\/\/.+/.test(url) && url.includes("{z}") && url.includes("{x}") && url.includes("{y}");
    setUrlError(!ok);
    if (!ok) return;
    const host = new URL(url.replace(/[{}]/g, "")).hostname;
    const name = urlName.trim() || host;
    const scope = urlScope === "personal" ? { scope: "personal", project: null } : { scope: "project", project: urlScope };
    const id = onImport({ name, format: "xyz", url, ...scope, opacity: 100 });
    setDoneId(id);
    setOpts((o) => ({ ...o, name }));
    setFile({ name, format: "xyz" });
    setImp(null);
    setStep(3);
  };

  // ---------- Добавление ----------

  const isRaster = imp?.kind === "raster";
  const isScan = imp?.kind === "scan";
  const valid = isRaster ? 1 : isScan ? (georef ? 1 : 0) : s ? s.total - s.empty : 0;

  // Картинка — в хранилище файлов (IndexedDB или сервер), в слое — ссылка и границы
  const addRaster = async (image, raster, source) => {
    try {
      await putFile(image, raster.blob);
    } catch {
      setError(ti.errors.saveFailed);
      return;
    }
    const id = onImport({
      name: opts.name.trim(),
      format: "tif",
      source,
      project: opts.project,
      image,
      bounds: raster.bounds,
      crs: raster.crs,
      px: [raster.width, raster.height],
      bands: raster.bands ?? 4,
      kind: raster.kind ?? "rgb",
      range: raster.kind === "values" ? [raster.min, raster.max] : null,
      color: "#8b949e",
    });
    setDoneId(id);
    setStep(3);
  };

  const submit = async () => {
    if (!opts.name.trim() || !valid || busy) return;
    setError(null);
    setBusy(true);
    try {
      const image = newImageId();
      if (isRaster) return await addRaster(image, imp.raster, imp.format === "tif" ? undefined : imp.format);
      if (isScan) {
        const { warpToMercator } = await import("@/lib/raster");
        const out = await warpToMercator(imp.src, { toPix: georef.toPix, bounds: georef.bounds });
        const label = georef.how === "gcps" ? crsName(gcpCrs, ti) : georef.how === "world" ? crsSel?.label ?? "" : "GeoPDF";
        return await addRaster(image, { ...out, crs: label, kind: "rgb", width: imp.src.width, height: imp.src.height }, file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "img");
      }
      const out = { type: "FeatureCollection", features: data.features.filter((f) => f.geometry) };
      const id = onImport({ name: opts.name.trim(), format: imp.format, project: opts.project, labelField: opts.labelField, data: out, ...(crsSel && crsSel.code !== 4326 ? { crs: crsSel.label } : {}) });
      setDoneId(id);
      setStep(3);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const stepEl = (n, label) => (
    <span key={n} className="flex items-center gap-1.5">
      <i
        className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border text-[11px] not-italic ${
          step >= n ? "border-accent bg-accent text-on-accent" : "border-border"
        }`}
      >
        {step > n ? "✓" : n}
      </i>
      <span className={step === n ? "font-semibold" : "text-muted"}>{label}</span>
    </span>
  );

  const fmtRow = (f) => (
    <li key={f} className="flex items-baseline gap-2 border-t border-divider py-[7px]">
      <b className="flex-none">{ti.formats[f].name}</b>
      <span className="min-w-0 flex-1 text-muted">{ti.formats[f].note}</span>
    </li>
  );

  const fileCard = (summary) => (
    <div className="flex items-center gap-3 rounded-[8px] border border-border p-3">
      <span className="gn-tag">.{file.name.split(".").pop()}</span>
      <span className="min-w-0 flex-1">
        <b className="break-all">{file.name}</b>
        {file.files?.length > 1 && <span className="text-muted"> + {file.files.length - 1}</span>}
        <br />
        <span className="text-muted">
          {sizeText(file.size, lang)} · {summary}
        </span>
      </span>
      <button type="button" className="gn-btn" onClick={() => setStep(1)}>
        {ti.replace}
      </button>
    </div>
  );

  const whereBlock = (
    <div className="flex flex-1 flex-col gap-2.5">
      <h3 className="m-0 text-[13px] font-semibold">{ti.where}</h3>
      <label className="gn-label">
        <span>{ti.layerName}</span>
        <input className="gn-input" value={opts.name} aria-invalid={!opts.name.trim() || undefined} onChange={(e) => setOpts({ ...opts, name: e.target.value })} />
      </label>
      <label className="gn-label">
        <span>{ti.project}</span>
        <span className="gn-select">
          <select className="gn-btn w-full justify-start" value={opts.project} onChange={(e) => setOpts({ ...opts, project: e.target.value })}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectName(p, projectTpl)}
              </option>
            ))}
          </select>
        </span>
      </label>
      <div className="gn-label">
        <span>{ti.visibility}</span>
        <span className="text-muted">{ti.visibilityValue}</span>
      </div>
    </div>
  );

  const extentText = (b) => `${b[0][0].toFixed(4)}…${b[1][0].toFixed(4)}° N · ${b[0][1].toFixed(4)}…${b[1][1].toFixed(4)}° E`;

  // Выбор системы координат (векторные и world-файл)
  const crsBlock = (guessed) => (
    <div className="gn-label">
      <span>{ti.crs}</span>
      <span className="gn-select">
        <select
          className="gn-btn w-full justify-start"
          value={typeof crs === "object" && crs ? "file" : String(crs ?? 4326)}
          onChange={(e) => e.target.value !== "file" && setCrs(Number(e.target.value))}
        >
          {typeof crs === "object" && crs && <option value="file">{fill(ti.crsFromFile, { name: crs.label })}</option>}
          {crsChoices.map((c) => (
            <option key={c} value={c}>
              {crsName(c, ti)}
            </option>
          ))}
        </select>
      </span>
      <span className={`text-[12px] ${guessed ? "text-warn" : "text-muted"}`}>{guessed ? ti.crsGuessed : ti.crsDetected}</span>
      <span className="flex gap-1.5">
        <input className="gn-input min-w-0 flex-1" inputMode="numeric" placeholder={ti.epsgPlaceholder} aria-label={ti.epsgPlaceholder} value={epsgText} onChange={(e) => setEpsgText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyEpsg()} />
        <button type="button" className="gn-btn" disabled={!epsgText.trim()} onClick={applyEpsg}>
          {ti.epsgApply}
        </button>
      </span>
    </div>
  );

  const errorBox = error && (
    <p className="m-0 rounded-[6px] border border-danger bg-danger-soft px-3 py-2 text-danger" role="alert">
      {error}
    </p>
  );

  const gc = crsObj(gcpCrs);

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4 sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className={`gn-panel flex max-h-full ${isScan && step === 2 && !imp.georef && !imp.world ? "w-[1100px]" : "w-[840px]"} max-w-full flex-col outline-none`} role="dialog" aria-modal="true" aria-labelledby="imp-title">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3.5">
          <b id="imp-title" className="text-[16px]">
            {ti.title}
          </b>
          <span className="flex-1" />
          <div className="hidden items-center gap-1.5 sm:flex">
            {stepEl(1, ti.steps.file)}
            <span className="mx-1 text-muted">—</span>
            {stepEl(2, ti.steps.params)}
            <span className="mx-1 text-muted">—</span>
            {stepEl(3, ti.steps.done)}
          </div>
          <span className="flex-1" />
          <button type="button" className="gn-btn h-8 w-8 p-0" aria-label={t.close} onClick={onClose}>
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {step === 1 && (
            <>
              <div
                className={`rounded-[8px] border border-dashed p-7 text-center text-muted ${over ? "border-accent bg-accent-soft" : "border-muted"}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  if (e.dataTransfer.files?.length) load(e.dataTransfer.files);
                }}
              >
                <b className="text-[15px] text-text">{ti.drop}</b>
                <br />
                {ti.or}{" "}
                <button type="button" className="gn-btn my-1" disabled={busy} onClick={() => input.current?.click()}>
                  {ti.choose}
                </button>
                <input
                  ref={input}
                  type="file"
                  multiple
                  className="sr-only"
                  tabIndex={-1}
                  accept={ACCEPT}
                  onChange={(e) => {
                    const f = [...(e.target.files ?? [])];
                    e.target.value = "";
                    if (f.length) load(f);
                  }}
                />
                <br />
                <span className="text-[11px]">{fill(ti.limitTif, { mb: MAX_FILE_MB, tif: RASTER_MAX_MB })}</span>
                <br />
                <span className="text-[11px]">{ti.multiHint}</span>
              </div>
              {busy && (
                <p className="m-0 text-muted" role="status">
                  {ti.reading}
                </p>
              )}
              {errorBox}

              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex-1">
                  <h3 className="m-0 mb-1.5 text-[13px] font-semibold">{ti.vector}</h3>
                  <ul className="m-0 list-none p-0">{VECTOR.map(fmtRow)}</ul>
                </div>
                <div className="flex-1">
                  <h3 className="m-0 mb-1.5 text-[13px] font-semibold">{ti.raster}</h3>
                  <ul className="m-0 list-none p-0">{RASTER.map(fmtRow)}</ul>
                  <h3 className="m-0 mt-3 mb-1.5 text-[13px] font-semibold">{ti.byUrl}</h3>
                  <input className="gn-input mb-2" aria-label={ti.urlName} placeholder={ti.urlName} value={urlName} onChange={(e) => setUrlName(e.target.value)} />
                  <label className="mb-2 flex items-center gap-2">
                    <span className="flex-none text-muted">{ti.visibility}</span>
                    <span className="gn-select min-w-0 flex-1">
                      <select className="gn-btn w-full justify-start" value={urlScope} onChange={(e) => setUrlScope(e.target.value)}>
                        <option value="personal">{ti.scopePersonal}</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {fill(ti.scopeProject, { name: projectName(p, projectTpl) })}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      className="gn-input min-w-0 flex-1"
                      aria-label={ti.urlLabel}
                      placeholder="https://…/{z}/{x}/{y}.png"
                      value={url}
                      aria-invalid={urlError || undefined}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setUrlError(false);
                      }}
                    />
                    <button type="button" className="gn-btn" onClick={connectUrl}>
                      {ti.connect}
                    </button>
                  </div>
                  {urlError && <p className="m-0 mt-1 text-danger">{ti.urlBad}</p>}
                </div>
              </div>
              <p className="m-0 text-muted">
                {urlScope === "personal"
                  ? ti.privacyPersonal
                  : fill(ti.privacyProject, { name: projectName(projects.find((p) => p.id === urlScope) ?? { letter: "" }, projectTpl) })}
              </p>
            </>
          )}

          {step === 2 && isRaster && (
            <>
              {fileCard(`${ti.formats[imp.format]?.name ?? imp.format} · ${fill(t.rasterSummary, { w: imp.raster.width, h: imp.raster.height })}`)}
              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex flex-1 flex-col gap-2.5">
                  <h3 className="m-0 text-[13px] font-semibold">{ti.params}</h3>
                  <div className="gn-label">
                    <span>{ti.crs}</span>
                    <span className="text-muted">{fill(ti.crsRaster, { crs: imp.raster.crs })}</span>
                  </div>
                  <div className="gn-label">
                    <span>{ti.rasterKind}</span>
                    <span className="text-muted">
                      {ti.rasterKinds[imp.raster.kind ?? "rgb"]}
                      {imp.raster.kind === "values" && ` · ${fmtNum(imp.raster.min, lang)} … ${fmtNum(imp.raster.max, lang)}`}
                    </span>
                  </div>
                  <div className="gn-label">
                    <span>{ti.extent}</span>
                    <span className="text-muted tabular-nums">{extentText(imp.raster.bounds)}</span>
                  </div>
                  {imp.raster.zoom != null && <p className="m-0 text-[12px] text-muted">{fill(ti.mbtilesZoom, { z: imp.raster.zoom })}</p>}
                </div>
                {whereBlock}
              </div>
              <h3 className="m-0 text-[13px] font-semibold">{ti.preview}</h3>
              {/* eslint-disable-next-line @next/next/no-img-element -- локальная ссылка blob: */}
              <img src={preview} alt="" className="max-h-[260px] self-start rounded-[8px] border border-border bg-[repeating-conic-gradient(var(--gn-divider)_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain" />
              <p className="m-0 text-muted">{ti.rasterNote}</p>
              {errorBox}
            </>
          )}

          {step === 2 && isScan && (
            <>
              {fileCard(`${ti.formats.img.name} · ${fill(t.rasterSummary, { w: imp.src.width, h: imp.src.height })}`)}
              {imp.georef || imp.world ? (
                <div className="flex flex-col gap-4 md:flex-row">
                  <div className="flex flex-1 flex-col gap-2.5">
                    <h3 className="m-0 text-[13px] font-semibold">{ti.georefTitle}</h3>
                    <p className="m-0 text-muted">{imp.georef ? ti.georefGeoPdf : fill(ti.georefWorld, { file: file.files.find((n) => /\.(\w+w|wld)$/i.test(n)) ?? "" })}</p>
                    {imp.world && crsBlock(imp.world.guessed)}
                    {georef ? (
                      <div className="gn-label">
                        <span>{ti.extent}</span>
                        <span className="text-muted tabular-nums">{extentText(georef.bounds)}</span>
                      </div>
                    ) : (
                      <p className="m-0 text-danger">{ti.errors.georef}</p>
                    )}
                  </div>
                  {whereBlock}
                </div>
              ) : (
                <>
                  <p className="m-0 text-muted">{ti.georefHelp}</p>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <div className="relative self-start overflow-hidden rounded-[8px] border border-border bg-bg">
                      {/* eslint-disable-next-line @next/next/no-img-element -- локальная ссылка blob:, точки ставятся щелчком */}
                      <img ref={img} src={preview} alt={ti.georefScanAlt} className="block max-h-[420px] w-full cursor-crosshair object-contain object-left-top" onClick={clickScan} draggable={false} />
                      {gcps.map(
                        (p, i) =>
                          p.c != null && (
                            <span
                              key={i}
                              className={`pointer-events-none absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white shadow ${i === active ? "bg-danger" : "bg-accent"}`}
                              style={{ left: `${(p.c / imp.src.width) * 100}%`, top: `${(p.r / imp.src.height) * 100}%` }}
                            >
                              {i + 1}
                            </span>
                          )
                      )}
                    </div>
                    <MiniMap
                      records={gcpRecords}
                      pick={gcps[active] ? gcpLatLon(gcps[active]) : null}
                      onPick={pickMap}
                      pointLabel={(r) => r.id}
                      height={420}
                      fitKey={`gcp-${gcpRecords.length}`}
                      fitExtra={center ? [center] : undefined}
                      labels={miniLabels(t, ti.georefMapAlt)}
                    />
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="gn-label min-w-[220px]">
                      <span>{ti.gcpCrs}</span>
                      <span className="gn-select">
                        <select className="gn-btn w-full justify-start" value={gcpCrs} onChange={(e) => setGcpCrs(Number(e.target.value))}>
                          {crsOptions(lon0).map((c) => (
                            <option key={c} value={c}>
                              {crsName(c, ti)}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                    <span className="flex-1" />
                    {gcps.length > 0 && (
                      <button
                        type="button"
                        className="gn-btn"
                        onClick={() => {
                          setGcps([]);
                          setActive(0);
                        }}
                      >
                        {ti.gcpClear}
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto rounded-[8px] border border-border">
                    <table className="gn-table">
                      <thead>
                        <tr>
                          <th>№</th>
                          <th>{ti.gcpPixel}</th>
                          <th>{gc.geographic ? ti.gcpLat : ti.gcpX}</th>
                          <th>{gc.geographic ? ti.gcpLon : ti.gcpY}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {[...gcps, null].map((p, i) => (
                          <tr key={i} className={`!cursor-default ${i === active ? "bg-accent-soft" : ""}`} onClick={() => setActive(i)}>
                            <td>{i + 1}</td>
                            <td className="tabular-nums text-muted">{p?.c != null ? `${Math.round(p.c)}, ${Math.round(p.r)}` : ti.gcpClickScan}</td>
                            {["x", "y"].map((k) => (
                              <td key={k}>
                                <input
                                  className="gn-input h-7 w-[130px]"
                                  inputMode="decimal"
                                  aria-label={`${i + 1} ${k === "x" ? (gc.geographic ? ti.gcpLat : ti.gcpX) : gc.geographic ? ti.gcpLon : ti.gcpY}`}
                                  value={p?.[k] ?? ""}
                                  onFocus={() => setActive(i)}
                                  onChange={(e) =>
                                    setGcps((list) => {
                                      const next = [...list];
                                      next[i] = { c: null, r: null, x: "", y: "", ...(list[i] ?? {}), [k]: e.target.value };
                                      return next;
                                    })
                                  }
                                />
                              </td>
                            ))}
                            <td>
                              {p && (
                                <button
                                  type="button"
                                  className="gn-btn gn-btn-sm"
                                  aria-label={ti.gcpRemove}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setGcps((list) => list.filter((_, k) => k !== i));
                                    setActive(Math.max(0, i - 1));
                                  }}
                                >
                                  ×
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="m-0 text-muted" aria-live="polite">
                    {ready < 3
                      ? fill(ti.gcpNeed, { n: 3 - ready })
                      : georef
                        ? [fill(ti.gcpOk, { n: ready }), georef.rmsM != null && fill(ti.gcpRms, { m: georef.rmsM < 10 ? georef.rmsM.toFixed(1) : Math.round(georef.rmsM) })].filter(Boolean).join(" · ")
                        : ti.errors.georef}
                  </p>
                  <div className="flex flex-col gap-4 md:flex-row">{whereBlock}</div>
                </>
              )}
              {errorBox}
            </>
          )}

          {step === 2 && imp?.kind === "vector" && s && (
            <>
              {fileCard(`${ti.formats[imp.format]?.name ?? t.formats[imp.format] ?? imp.format} · ${fill(t.objects, { n: s.total })}`)}

              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex flex-1 flex-col gap-2.5">
                  <h3 className="m-0 text-[13px] font-semibold">{ti.params}</h3>
                  {imp.crs === 4326 && !imp.guessed && !table && imp.format !== "geojson" ? (
                    <div className="gn-label">
                      <span>{ti.crs}</span>
                      <span className="text-muted">{ti.crsValue}</span>
                    </div>
                  ) : (
                    crsBlock(imp.guessed)
                  )}
                  {swap && <p className="m-0 text-[12px] text-muted">{ti.swapped}</p>}
                  {table?.sheets?.length > 1 && (
                    <label className="gn-label">
                      <span>{ti.sheet}</span>
                      <span className="gn-select">
                        <select className="gn-btn w-full justify-start" value={table.sheet} onChange={(e) => reTable({ sheet: Number(e.target.value) })}>
                          {table.sheets.map((n, i) => (
                            <option key={i} value={i}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                  )}
                  {table && (
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        ["latCol", crsSel?.geographic === false ? ti.yCol : ti.latCol],
                        ["lonCol", crsSel?.geographic === false ? ti.xCol : ti.lonCol],
                      ].map(([k, label]) => (
                        <label key={k} className="gn-label">
                          <span>{label}</span>
                          <span className="gn-select">
                            <select className="gn-btn w-full justify-start" value={cols?.[k] ?? ""} onChange={(e) => reTable({ [k]: e.target.value })}>
                              <option value="">—</option>
                              {table.columns.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  {s.fields.length > 0 && (
                    <label className="gn-label">
                      <span>{ti.labelField}</span>
                      <span className="gn-select">
                        <select className="gn-btn w-full justify-start" value={opts.labelField} onChange={(e) => setOpts({ ...opts, labelField: e.target.value })}>
                          <option value="">{t.layer.labelNone}</option>
                          {s.fields.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                  )}
                  {extent && (
                    <div className="gn-label">
                      <span>{ti.extent}</span>
                      <span className="text-muted tabular-nums">{extentText(extent)}</span>
                    </div>
                  )}
                </div>
                {whereBlock}
              </div>

              <h3 className="m-0 text-[13px] font-semibold">
                {ti.preview} <span className="font-normal text-muted">{layerSummary({ format: imp.format, data }, t, lang)}</span>
              </h3>
              {s.fields.length > 0 && (
                <div className="overflow-x-auto rounded-[8px] border border-border">
                  <table className="gn-table">
                    <thead>
                      <tr>
                        {s.fields.slice(0, 8).map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.features.slice(0, 3).map((f, i) => (
                        <tr key={i} className="!cursor-default">
                          {s.fields.slice(0, 8).map((x) => (
                            <td key={x}>{String(f.properties?.[x] ?? "")}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="m-0 border-t border-divider px-3 py-1.5 text-muted">{fill(ti.previewShown, { n: Math.min(3, s.total), total: s.total })}</p>
                </div>
              )}

              <h3 className="m-0 text-[13px] font-semibold">{ti.check}</h3>
              <ul className="m-0 list-disc pl-5">
                {s.empty > 0 ? <li className={valid ? "" : "text-danger"}>{fill(table ? ti.skippedCsv : ti.skipped, { n: s.empty })}</li> : <li>{ti.allOk}</li>}
              </ul>
              {errorBox}
            </>
          )}

          {step === 3 && (
            <div className="py-6 text-center">
              <p className="m-0 text-[16px] font-semibold">✓ {ti.doneTitle}</p>
              <p className="m-0 mt-1 text-muted">{fill(ti.doneText, { name: opts.name || file?.name })}</p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-border px-4 py-3">
          {step === 2 && (
            <button type="button" className="gn-btn" onClick={() => setStep(1)}>
              ← {ti.back}
            </button>
          )}
          {step < 3 && (
            <button type="button" className="gn-btn" onClick={onClose}>
              {ti.cancel}
            </button>
          )}
          <span className="flex-1" />
          {step === 2 && busy && <span className="text-muted">{ti.saving}</span>}
          {step === 2 && !busy && <span className="text-muted">{isRaster ? ti.willAddRaster : isScan ? (georef ? ti.willAddScan : "") : fill(ti.willAdd, { n: valid })}</span>}
          {step === 1 && (
            <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={!imp} onClick={() => setStep(2)}>
              {ti.next} →
            </button>
          )}
          {step === 2 && (
            <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={!valid || !opts.name.trim() || busy} onClick={submit}>
              {ti.doImport}
            </button>
          )}
          {step === 3 && (
            <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" onClick={() => onShow(doneId)}>
              {ti.show}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
