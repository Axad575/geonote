"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { coordText, downloadGeoJSON, featureLengthKm, featurePoint, stats } from "@/lib/geo";
import { LAYER_COLORS, isPersonal } from "@/lib/map-layers-store";
import { ME, coordsText, fullDate, localText, measurementText, nowIso, shortDate } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useMemberName } from "@/lib/workspace-store";
import { PhotoThumb } from "@/components/records/Photos";
import { layerSummary } from "./MapSidebar";
import { useCoordFormat } from "@/lib/coord-format-store";

const Swatch = ({ color, size = 12 }) => <i className="inline-block flex-none rounded-[3px]" style={{ background: color, width: size, height: size }} aria-hidden="true" />;

function Head({ color, title, onClose, close }) {
  return (
    <div className="flex items-center gap-2">
      {color && <Swatch color={color} />}
      <h2 className="m-0 min-w-0 flex-1 text-[14px] font-semibold break-words">{title}</h2>
      <button type="button" className="gn-btn h-8 w-8 flex-none p-0" aria-label={close} onClick={onClose}>
        ×
      </button>
    </div>
  );
}

const Attr = ({ k, children }) => (
  <div className="flex gap-3 border-t border-divider py-[5px] first:border-t-0">
    <span className="w-[96px] flex-none text-muted">{k}</span>
    <span className="min-w-0 flex-1 break-words">{children}</span>
  </div>
);

// ---------- Новая точка ----------

export function PickCard({ t, pick, onCreate, onCancel }) {
  return (
    <>
      <Head title={t.pick.title} onClose={onCancel} close={t.close} />
      <div className="gn-panel px-2.5 py-1.5">
        <Attr k="DD">{coordText(pick.lat, pick.lon, "dd")}</Attr>
        <Attr k="DMS">{coordText(pick.lat, pick.lon, "dms")}</Attr>
        <Attr k="UTM">{coordText(pick.lat, pick.lon, "utm")}</Attr>
      </div>
      <p className="m-0 text-muted">{t.pick.hint}</p>
      <button type="button" className="gn-btn gn-btn-primary" onClick={onCreate}>
        {t.pick.create}
      </button>
      <button type="button" className="gn-btn" onClick={onCancel}>
        {t.pick.cancel}
      </button>
    </>
  );
}

// ---------- Запись ----------

export function RecordCard({ r, t, tr, types, tm, lang, projectName, color, onClose }) {
  const [cf] = useCoordFormat();
  const name = useMemberName(tm);
  const rock = localText(r.rock, lang);
  const place = localText(r.place, lang);
  return (
    <>
      <Head color={color} title={r.id} onClose={onClose} close={t.close} />
      <div className="flex flex-wrap gap-1.5">
        <span className="gn-tag">{types[r.type]}</span>
        <span className="gn-tag">{projectName}</span>
        {r.draft && <span className="gn-tag border-accent text-accent">{tr.draftTag}</span>}
      </div>
      <div className="gn-panel px-2.5 py-1.5">
        <Attr k={t.card.date}>{fullDate(r.date)}</Attr>
        <Attr k={t.card.author}>{name(r.author)}</Attr>
        <Attr k={t.card.coords}>
          <span className="tabular-nums">{coordsText(r, tr, lang, cf)}</span>
        </Attr>
        {r.coords?.alt != null && <Attr k={t.card.alt}>{fill(t.card.altValue, { m: r.coords.alt })}</Attr>}
        {rock && <Attr k={t.card.rock}>{rock}</Attr>}
        {place && <Attr k={t.card.place}>{place}</Attr>}
      </div>
      {r.measurements.length > 0 && (
        <>
          <h3 className="m-0 mt-1 text-[13px] font-semibold">{fill(t.card.measurements, { n: r.measurements.length })}</h3>
          <div className="flex flex-wrap gap-1.5">
            {r.measurements.slice(0, 8).map((m) => (
              <span key={m.id} className="gn-tag tabular-nums">
                {measurementText(m)}
              </span>
            ))}
          </div>
        </>
      )}
      <p className="m-0 text-muted">
        {fill(t.card.counts, { s: r.samples.length, p: r.photos.length })}
      </p>
      {r.photos.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
          {r.photos.slice(0, 3).map((p) => (
            <PhotoThumb key={p.id} photo={p} alt="" fallback={t.card.photo} className="aspect-square" />
          ))}
        </div>
      )}
      <Link href={`/${lang}/records/${r.id}`} className="gn-btn gn-btn-primary hover:no-underline">
        {t.card.open}
      </Link>
      <Link href={`/${lang}/records/${r.id}/edit`} className="gn-btn hover:no-underline">
        {t.card.edit}
      </Link>
    </>
  );
}

// ---------- Импортированный слой ----------

export function LayerDetails({ layer, feature, t, tm, lang, projectName, projectOptions, update, basemap, setBasemap, onSelectFeature, onZoom, onDelete, onClose, flash }) {
  const name = useMemberName(tm);
  const { create } = useRecords();
  const [table, setTable] = useState(false);
  const isXyz = layer.format === "xyz";
  const s = isXyz ? null : stats(layer.data);
  const f = feature != null && !isXyz ? layer.data.features[feature] : null;
  const title = localText(layer.name, lang);

  const createRecords = () => {
    const pts = layer.data.features.map((x) => ({ x, p: featurePoint(x) })).filter((v) => v.p && v.x.geometry?.type === "Point");
    if (!pts.length) return flash(t.layer.createNone);
    const date = nowIso();
    pts.slice(0, 200).forEach(({ x, p }) =>
      create({
        date, type: "outcrop", project: layer.project, author: ME, draft: true,
        coords: { lat: Number(p.lat.toFixed(6)), lon: Number(p.lon.toFixed(6)), acc: null, alt: null }, datum: "wgs84",
        place: String((layer.labelField && x.properties?.[layer.labelField]) ?? ""),
        rock: null, details: {}, measurements: [], samples: [], photos: [], unit: "", contacts: "",
        summary: fill(t.layer.createdFrom, { name: title }),
      })
    );
    flash(fill(t.layer.createDone, { n: Math.min(pts.length, 200) }));
  };

  return (
    <>
      <Head color={isXyz ? "#8b949e" : layer.color} title={fill(t.layer.title, { name: title })} onClose={onClose} close={t.close} />
      <div className="flex flex-wrap gap-1.5">
        <span className="gn-tag">{t.formats[layer.format]}</span>
        <span className="gn-tag">EPSG:{isXyz ? "3857" : "4326"}</span>
        {s && <span className="gn-tag">{fill(t.objects, { n: s.total })}</span>}
        <span className="gn-tag">{isPersonal(layer) ? t.layer.personalTag : projectName}</span>
      </div>
      <p className="m-0 border-t border-divider pt-[7px] text-muted">
        {fill(t.layer.uploaded, { date: shortDate(layer.createdAt).slice(0, 5), who: name(layer.author) })} ·{" "}
        {isPersonal(layer) ? t.layer.visibleMe : t.layer.visibleTo}
      </p>
      {/* Своя карта: личная (только я, во всех проектах) или проектная (участники проекта) */}
      {isXyz && (
        <label className="flex items-center gap-2">
          <span className="w-[80px] flex-none text-muted">{t.imp.visibility}</span>
          <span className="gn-select min-w-0 flex-1">
            <select
              className="gn-btn w-full justify-start"
              value={isPersonal(layer) ? "personal" : layer.project}
              onChange={(e) =>
                update(layer.id, e.target.value === "personal" ? { scope: "personal", project: null } : { scope: "project", project: e.target.value })
              }
            >
              <option value="personal">{t.imp.scopePersonal}</option>
              {projectOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {fill(t.imp.scopeProject, { name: o.label })}
                </option>
              ))}
            </select>
          </span>
        </label>
      )}

      <h3 className="m-0 mt-1 text-[13px] font-semibold">{t.layer.style}</h3>
      {!isXyz && (
        <div className="flex items-center gap-2">
          <span className="w-[80px] text-muted">{t.layer.color}</span>
          {LAYER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`h-6 w-6 cursor-pointer rounded-[4px] border-2 p-0 ${layer.color === c ? "border-text" : "border-transparent"}`}
              style={{ background: c }}
              aria-label={c}
              aria-pressed={layer.color === c}
              onClick={() => update(layer.id, { color: c })}
            />
          ))}
        </div>
      )}
      {!isXyz && (
        <label className="flex items-center gap-2">
          <span className="w-[80px] text-muted">{t.layer.weight}</span>
          <input type="range" min="1" max="8" value={layer.weight} onChange={(e) => update(layer.id, { weight: Number(e.target.value) })} className="min-w-0 flex-1 accent-[var(--gn-accent)]" />
        </label>
      )}
      <label className="flex items-center gap-2">
        <span className="w-[80px] text-muted">{t.opacity}</span>
        <input type="range" min="10" max="100" step="5" value={layer.opacity} onChange={(e) => update(layer.id, { opacity: Number(e.target.value) })} className="min-w-0 flex-1 accent-[var(--gn-accent)]" />
      </label>
      {s && s.fields.length > 0 && (
        <label className="flex items-center gap-2">
          <span className="w-[80px] text-muted">{t.layer.label}</span>
          <span className="gn-select min-w-0 flex-1">
            <select className="gn-btn w-full justify-start" value={layer.labelField ?? ""} onChange={(e) => update(layer.id, { labelField: e.target.value })}>
              <option value="">{t.layer.labelNone}</option>
              {s.fields.map((x) => (
                <option key={x} value={x}>
                  {fill(t.layer.field, { name: x })}
                </option>
              ))}
            </select>
          </span>
        </label>
      )}

      {!isXyz && (
        <>
          <h3 className="m-0 mt-1 text-[13px] font-semibold">{t.layer.selected}</h3>
          {f ? (
            <div className="gn-panel px-2.5 py-1.5">
              {Object.entries(f.properties ?? {}).map(([k, v]) => (
                <Attr key={k} k={k}>
                  {String(v)}
                </Attr>
              ))}
              {featureLengthKm(f) != null && <Attr k={t.layer.length}>{`${featureLengthKm(f).toFixed(2)} ${t.km}`}</Attr>}
              {!Object.keys(f.properties ?? {}).length && <p className="m-0 text-muted">{t.layer.noAttrs}</p>}
            </div>
          ) : (
            <p className="m-0 text-muted">{t.layer.pickFeature}</p>
          )}
          <button type="button" className="gn-btn" onClick={() => setTable(true)}>
            {fill(t.layer.attrTable, { n: s.total })}
          </button>
          {s.points > 0 && (
            <button type="button" className="gn-btn gn-btn-primary" onClick={createRecords}>
              {t.layer.createRecords}
            </button>
          )}
          <button type="button" className="gn-btn" onClick={() => downloadGeoJSON(title, layer.data)}>
            {t.layer.export}
          </button>
        </>
      )}
      {isXyz ? (
        <>
          <button
            type="button"
            className="gn-btn gn-btn-primary"
            disabled={basemap === `xyz:${layer.id}`}
            onClick={() => setBasemap(`xyz:${layer.id}`)}
          >
            {basemap === `xyz:${layer.id}` ? t.layer.isBasemap : t.layer.useAsBasemap}
          </button>
          <p className="m-0 break-all text-[12px] text-muted">{layer.url}</p>
        </>
      ) : (
        <button type="button" className="gn-btn" onClick={onZoom}>
          {t.layer.zoomTo}
        </button>
      )}
      <button
        type="button"
        className="gn-btn border-danger text-danger hover:text-danger"
        onClick={() => {
          if (window.confirm(fill(t.layer.deleteConfirm, { name: title }))) onDelete();
        }}
      >
        {t.layer.delete}
      </button>
      <p className="m-0 text-[12px] text-muted">{t.layer.recordsHint}</p>

      {table && <AttrTable layer={layer} title={title} t={t} fields={s.fields} selected={feature} onSelect={onSelectFeature} onClose={() => setTable(false)} summary={layerSummary(layer, t, lang)} />}
    </>
  );
}

// Таблица атрибутов в модальном окне
function AttrTable({ layer, title, t, fields, selected, onSelect, onClose, summary }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rows = layer.data.features.slice(0, 500);
  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gn-panel flex max-h-full w-[900px] max-w-full flex-col" role="dialog" aria-modal="true" aria-label={fill(t.layer.attrTable, { n: layer.data.features.length })}>
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <b className="flex-1 text-[15px]">{title}</b>
          <span className="text-muted">{summary}</span>
          <button type="button" className="gn-btn h-8 w-8 p-0" aria-label={t.close} onClick={onClose} autoFocus>
            ×
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="gn-table">
            <thead>
              <tr>
                <th>#</th>
                {fields.map((x) => (
                  <th key={x}>{x}</th>
                ))}
                <th>{t.layer.geometry}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f, i) => (
                <tr
                  key={i}
                  aria-selected={selected === i}
                  onClick={() => {
                    onSelect(i);
                    onClose();
                  }}
                >
                  <td className="text-muted">{i + 1}</td>
                  {fields.map((x) => (
                    <td key={x}>{String(f.properties?.[x] ?? "")}</td>
                  ))}
                  <td className="text-muted">{f.geometry?.type ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {layer.data.features.length > rows.length && <p className="m-0 border-t border-border px-4 py-2 text-muted">{fill(t.layer.tableLimit, { n: rows.length, total: layer.data.features.length })}</p>}
      </div>
    </div>
  );
}
