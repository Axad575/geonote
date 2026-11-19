"use client";

import { useEffect, useRef, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { ImportError, MAX_FILE_MB, SUPPORTED, formatOf, guessLabelField, parseFile, stats } from "@/lib/geo";
import { projectName } from "@/lib/projects";
import { layerSummary } from "./MapSidebar";

// Импорт на карту в три шага: файл → параметры → готово.
// Читаются GeoJSON, KML, GPX и CSV; остальные форматы из макета показаны как «скоро».

const VECTOR = ["geojson", "kml", "gpx", "shp", "csv", "dxf"];
const RASTER = ["tif", "img", "mbtiles"];

const sizeText = (b, lang) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} ${lang === "en" ? "MB" : lang === "uz" ? "MB" : "МБ"}` : `${Math.max(1, Math.round(b / 1024))} ${lang === "en" || lang === "uz" ? "KB" : "КБ"}`);

// filterProject — проект из фильтра карты (null — «Все проекты»): от него зависит, кто по умолчанию видит карту по ссылке
export function ImportDialog({ t, lang, initialFile, projects, projectTpl, defaultProject, filterProject = null, onClose, onImport, onShow }) {
  const ti = t.imp;
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null); // { name, size, format, text }
  const [parsed, setParsed] = useState(null); // { data, columns?, latCol?, lonCol? }
  const [error, setError] = useState(null);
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

  // Escape закрывает, фокус — внутрь окна
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const errorText = (e) =>
    e instanceof ImportError ? fill(ti.errors[e.code] ?? ti.errors.badFile, { ext: e.params.ext, mb: MAX_FILE_MB }) : ti.errors.badFile;

  const load = async (f) => {
    setError(null);
    const format = formatOf(f.name);
    try {
      if (!SUPPORTED.includes(format)) throw new ImportError("unsupported", { ext: f.name.split(".").pop().toUpperCase() });
      if (f.size > MAX_FILE_MB * 1024 * 1024) throw new ImportError("tooBig");
      const text = await f.text();
      const p = parseFile(text, format);
      const s = stats(p.data);
      if (s.total === s.empty && format !== "csv") throw new ImportError("empty");
      setFile({ name: f.name, size: f.size, format, text });
      setParsed(p);
      setOpts((o) => ({ ...o, name: f.name.replace(/\.[^.]+$/, ""), labelField: guessLabelField(s.fields) }));
      setStep(2);
    } catch (e) {
      setFile(null);
      setParsed(null);
      setError(errorText(e));
    }
  };

  useEffect(() => {
    if (initialFile) load(initialFile);
    // только файл, брошенный на карту при открытии
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // CSV: смена столбцов координат — разбираем заново
  const setCsvCol = (key, col) => {
    const p = parseFile(file.text, "csv", { latCol: parsed.latCol, lonCol: parsed.lonCol, [key]: col });
    setParsed(p);
  };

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
    setParsed(null);
    setStep(3);
  };

  const s = parsed ? stats(parsed.data) : null;
  const valid = s ? s.total - s.empty : 0;

  const submit = () => {
    if (!opts.name.trim() || !valid) return;
    const data = { type: "FeatureCollection", features: parsed.data.features.filter((f) => f.geometry) };
    const id = onImport({ name: opts.name.trim(), format: file.format, project: opts.project, labelField: opts.labelField, data });
    setDoneId(id);
    setStep(3);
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
      {!SUPPORTED.includes(f) && <span className="gn-tag flex-none">{ti.soon}</span>}
    </li>
  );

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4 sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className="gn-panel flex max-h-full w-[840px] max-w-full flex-col outline-none" role="dialog" aria-modal="true" aria-labelledby="imp-title">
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
                  const f = e.dataTransfer.files?.[0];
                  if (f) load(f);
                }}
              >
                <b className="text-[15px] text-text">{ti.drop}</b>
                <br />
                {ti.or}{" "}
                <button type="button" className="gn-btn my-1" onClick={() => input.current?.click()}>
                  {ti.choose}
                </button>
                <input
                  ref={input}
                  type="file"
                  className="sr-only"
                  tabIndex={-1}
                  accept=".geojson,.json,.kml,.gpx,.csv,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) load(f);
                  }}
                />
                <br />
                <span className="text-[11px]">{fill(ti.limit, { mb: MAX_FILE_MB })}</span>
              </div>
              {error && (
                <p className="m-0 rounded-[6px] border border-danger bg-danger-soft px-3 py-2 text-danger" role="alert">
                  {error}
                </p>
              )}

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

          {step === 2 && file && s && (
            <>
              <div className="flex items-center gap-3 rounded-[8px] border border-border p-3">
                <span className="gn-tag">.{file.name.split(".").pop()}</span>
                <span className="min-w-0 flex-1">
                  <b className="break-all">{file.name}</b>
                  <br />
                  <span className="text-muted">
                    {sizeText(file.size, lang)} · {t.formats[file.format]} · {fill(t.objects, { n: s.total })}
                  </span>
                </span>
                <button type="button" className="gn-btn" onClick={() => setStep(1)}>
                  {ti.replace}
                </button>
              </div>

              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex flex-1 flex-col gap-2.5">
                  <h3 className="m-0 text-[13px] font-semibold">{ti.params}</h3>
                  <div className="gn-label">
                    <span>{ti.crs}</span>
                    <span className="text-muted">{ti.crsValue}</span>
                  </div>
                  {file.format === "csv" && (
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        ["latCol", ti.latCol],
                        ["lonCol", ti.lonCol],
                      ].map(([k, label]) => (
                        <label key={k} className="gn-label">
                          <span>{label}</span>
                          <span className="gn-select">
                            <select className="gn-btn w-full justify-start" value={parsed[k]} onChange={(e) => setCsvCol(k, e.target.value)}>
                              <option value="">—</option>
                              {parsed.columns.map((c) => (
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
                </div>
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
              </div>

              <h3 className="m-0 text-[13px] font-semibold">
                {ti.preview} <span className="font-normal text-muted">{layerSummary({ format: file.format, data: parsed.data }, t, lang)}</span>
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
                      {parsed.data.features.slice(0, 3).map((f, i) => (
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
                {s.empty > 0 ? <li className={valid ? "" : "text-danger"}>{fill(file.format === "csv" ? ti.skippedCsv : ti.skipped, { n: s.empty })}</li> : <li>{ti.allOk}</li>}
              </ul>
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
          {step === 2 && <span className="text-muted">{fill(ti.willAdd, { n: valid })}</span>}
          {step === 1 && (
            <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={!parsed} onClick={() => setStep(2)}>
              {ti.next} →
            </button>
          )}
          {step === 2 && (
            <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={!valid || !opts.name.trim()} onClick={submit}>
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
