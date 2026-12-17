"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { fill } from "@/lib/i18n/fill";
import { DATA_FORMATS, DOC_STATUSES, PAPERS, PAPER_LABELS, PRINT_SECTIONS, defaultSections, docNumber, downloadText, fileSafe, isoDay, printQuery } from "@/lib/export";
import { STANDARD_BASEMAPS, useBasemap } from "@/lib/basemap-store";
import { localText, nowIso } from "@/lib/records";
import { useWorkspace } from "@/lib/workspace-store";
import { TitleBlock } from "./PrintKit";

// Форма «Экспорт и печать».
// kind: "record" | "project" — документ для печати + данные; "records" — только данные.
// target — запись или проект; records — что выгружать; ctx = { types, projectLabel, nameOf }
// title, subtitle — для предпросмотра шапки; name — имя файлов

// Образцы, разрез и колонка скважины — только когда в выгрузке есть что выгружать (DATA_FORMATS[x].when)
const DATA = ["csv", "csvMeasurements", "csvSamples", "csvIntervals", "xlsx", "svgLog", "geojson", "kml", "kmz", "gpx", "shp", "dxf", "json"];

function Field({ label, children, className = "" }) {
  return (
    <label className={`gn-label ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function Select({ value, onChange, options }) {
  return (
    <span className="gn-select">
      <select className="gn-btn w-full justify-start" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </span>
  );
}

export function ExportDialog({ kind, lang, tx, target, records, area = null, ctx, title, subtitle, name, raw, onClose }) {
  const router = useRouter();
  const { account, current } = useWorkspace();
  const printable = kind !== "records";
  const [format, setFormat] = useState(printable ? "pdf" : "csv");
  const [sections, setSections] = useState(() => (printable ? defaultSections(kind) : []));
  const [paper, setPaper] = useState("a4");
  const [orient, setOrient] = useState("portrait");
  const [coord, setCoord] = useState("dd");
  // Подложка схемы — по умолчанию та, что выбрана на картах
  const { basemap, custom } = useBasemap(kind === "project" ? target.id : kind === "record" ? target.project ?? null : null);
  const [map, setMap] = useState(null);
  const mapValue = map ?? basemap;
  const mapOptions = [["none", tx.basemapNone], ...STANDARD_BASEMAPS.map((b) => [b, tx.basemaps[b]]), ...custom.map((l) => [`xyz:${l.id}`, l.name])];
  const [rev, setRev] = useState("A");
  const [status, setStatus] = useState("draft");
  const [by, setBy] = useState(account?.name ?? "");
  const [chk, setChk] = useState("");
  const [appr, setAppr] = useState("");
  const [error, setError] = useState("");
  const [crs, setCrs] = useState("wgs84"); // система для Shapefile / DXF: wgs84 | utm | gk
  const [busy, setBusy] = useState(false);

  const data = DATA.filter((x) => !DATA_FORMATS[x].when || DATA_FORMATS[x].when(records, kind));
  const formats = printable ? ["pdf", ...data] : data;
  const owner = localText(current?.name, lang) || account?.name || tx.personal;
  // Дата выпуска считается в момент открытия формы — это обработчик, не рендер сервера
  const [today] = useState(() => isoDay(nowIso()));

  const toggle = (s) => setSections((list) => (list.includes(s) ? list.filter((x) => x !== s) : PRINT_SECTIONS[kind].filter((x) => x === s || list.includes(x))));

  async function submit() {
    setError("");
    if (format === "pdf") {
      const q = printQuery({ sections, paper, orient, coord, map: mapValue, rev, status, date: today, by, chk, appr });
      const url = `/${lang}/print/${kind === "record" ? "records" : "projects"}/${encodeURIComponent(target.id)}?${q}`;
      // Документ — в новой вкладке, чтобы форма и страница остались на месте
      if (!window.open(url, "_blank")) router.push(url);
      onClose();
      return;
    }
    const f = DATA_FORMATS[format];
    if (f.geo && !records.some((r) => r.coords)) {
      setError(tx.nothing);
      return;
    }
    const payload = { records, ctx: { lang, ...ctx }, area, name, raw, at: nowIso(), file: fileSafe(name), crs: f.crs?.includes(crs) ? crs : f.crs?.[0] };
    if (f.buildBlob) {
      setBusy(true);
      try {
        const { saveBlob } = await import("@/lib/vector-export");
        const out = await f.buildBlob(payload);
        saveBlob(out.blob, out.filename);
      } catch (e) {
        console.error(e);
        setError(tx.failed);
        return;
      } finally {
        setBusy(false);
      }
      onClose();
      return;
    }
    const text = f.build(payload);
    downloadText(text, `${fileSafe(name)}.${f.ext}`, f.mime);
    onClose();
  }

  const heading =
    kind === "record" ? fill(tx.titleRecord, { id: target.id }) : kind === "project" ? fill(tx.titleProject, { name: title }) : fill(tx.titleRecords, { n: records.length });

  return (
    <Modal
      title={heading}
      closeLabel={tx.close}
      onClose={onClose}
      width={format === "pdf" ? 820 : 560}
      footer={
        <>
          {error ? <span className="mr-auto text-danger">{error}</span> : <span className="mr-auto" />}
          <button type="button" className="gn-btn" onClick={onClose}>
            {tx.close}
          </button>
          <button type="button" className="gn-btn gn-btn-primary" onClick={submit} disabled={busy || (format === "pdf" && sections.length === 0)}>
            {format === "pdf" ? tx.open : tx.download}
          </button>
        </>
      }
    >
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 p-0 text-[12px] text-muted">{tx.format}</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup">
          {formats.map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={format === x}
              className={`gn-btn gn-btn-sm ${format === x ? "gn-btn-primary" : ""}`}
              onClick={() => {
                setFormat(x);
                setError("");
              }}
            >
              {tx.formats[x]}
            </button>
          ))}
        </div>
        <p className="m-0 mt-2 text-[12px] text-muted">{tx.formatHints[format]}</p>
        {DATA_FORMATS[format]?.crs && (
          <Field label={tx.crs} className="mt-2 max-w-[360px]">
            <Select value={DATA_FORMATS[format].crs.includes(crs) ? crs : DATA_FORMATS[format].crs[0]} onChange={setCrs} options={DATA_FORMATS[format].crs.map((k) => [k, tx.crsKinds[k]])} />
          </Field>
        )}
      </fieldset>

      {format === "pdf" && (
        <div className="grid gap-4 border-t border-divider pt-3 md:grid-cols-[1fr_1.15fr]">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="mb-1.5 p-0 text-[12px] text-muted">{tx.contents}</legend>
            <ul className="m-0 list-none p-0">
              {PRINT_SECTIONS[kind].map((s) => (
                <li key={s}>
                  <label className="flex cursor-pointer items-center gap-2 py-[3px]">
                    <input type="checkbox" checked={sections.includes(s)} onChange={() => toggle(s)} className="accent-[var(--gn-accent)]" />
                    <span>{tx.sections[s]}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <div className="flex min-w-0 flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label={tx.paper}>
                <Select value={paper} onChange={setPaper} options={Object.keys(PAPERS).map((p) => [p, PAPER_LABELS[p]])} />
              </Field>
              <Field label={tx.orientation}>
                <Select value={orient} onChange={setOrient} options={["portrait", "landscape"].map((o) => [o, tx.orientations[o]])} />
              </Field>
              <Field label={tx.coords} className="col-span-2">
                <Select value={coord} onChange={setCoord} options={["dd", "dms"].map((c) => [c, tx.coordFormats[c]])} />
              </Field>
              <Field label={tx.basemap} className="col-span-2">
                <Select value={mapValue} onChange={setMap} options={mapOptions} />
              </Field>
            </div>

            <div>
              <h3 className="m-0 mb-1.5 text-[12px] font-normal text-muted">{tx.docInfo}</h3>
              <div className="grid grid-cols-2 gap-2">
                <Field label={tx.revision}>
                  <input className="gn-input" value={rev} maxLength={8} onChange={(e) => setRev(e.target.value)} />
                </Field>
                <Field label={tx.status}>
                  <Select value={status} onChange={setStatus} options={DOC_STATUSES.map((s) => [s, tx.statuses[s]])} />
                </Field>
                <Field label={tx.preparedBy} className="col-span-2">
                  <input className="gn-input" value={by} maxLength={80} onChange={(e) => setBy(e.target.value)} />
                </Field>
                <Field label={tx.checkedBy}>
                  <input className="gn-input" value={chk} maxLength={80} onChange={(e) => setChk(e.target.value)} />
                </Field>
                <Field label={tx.approvedBy}>
                  <input className="gn-input" value={appr} maxLength={80} onChange={(e) => setAppr(e.target.value)} />
                </Field>
              </div>
              <p className="m-0 mt-1 text-[11px] text-muted">{tx.signHint}</p>
            </div>
          </div>

          <div className="md:col-span-2">
            <h3 className="m-0 mb-1.5 text-[12px] font-normal text-muted">{tx.preview}</h3>
            <div className="gn-print-preview border border-border">
              <TitleBlock
                tx={tx}
                owner={owner}
                docType={tx.docTypes[kind]}
                title={title}
                subtitle={subtitle}
                number={docNumber(kind, target.id, today)}
                rev={rev}
                date={today}
                lang={lang}
                by={by}
                chk={chk}
                appr={appr}
                status={status}
              />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
