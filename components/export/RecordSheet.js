"use client";

import { PhotoThumb } from "@/components/records/Photos";
import { SketchThumb } from "@/components/records/Sketch";
import { Stereonet } from "@/components/records/Stereonet";
import { fill } from "@/lib/i18n/fill";
import { EPSG, coordText, isoDateTime } from "@/lib/export";
import { elementKind, localText, recordRocks } from "@/lib/records";
import { dec, sampleDetails, sortedIntervals } from "@/lib/record-types";
import { wellLogSvg } from "@/lib/well-log-svg";
import { Empty, KeyValues, PrintScheme, Section, Signatures } from "./PrintKit";

// Полевое описание точки наблюдения — тело документа (без титульного блока).
// Используется отдельно (печать записи) и в отчёте по проекту (каждая точка с нового листа).
// ctx = { lang, t (dict.record), tx (dict.export), types, nameOf, projectLabel, unit }

// Координаты в документе всегда WGS 84; если геолог вводил в другом датуме — исходные числа рядом
export const datumText = (r, t) => {
  const base = `${t.datums.wgs84} (EPSG:${EPSG.wgs84})`;
  const d = r.datum ?? "wgs84";
  if (d === "wgs84" || !r.coordsSrc) return base;
  const c = `${r.coordsSrc.lat.toFixed(5)}, ${r.coordsSrc.lon.toFixed(5)}`;
  return `${base} · ${fill(t.fields.datumEntered, { c })} ${t.datums[d]} (EPSG:${EPSG[d]})`;
};

export function RecordSheet({ r, sections, opts, ctx, neighbours = [], area = null, base = null, heading = null, breakBefore = false }) {
  const { lang, t, tx, types } = ctx;
  const f = t.fields;
  const txt = (v) => localText(v, lang);
  const rocks = recordRocks(r);
  const intervals = sortedIntervals(r);
  const on = (s) => sections.includes(s);
  let n = 0;
  const num = () => ++n;

  const rockProps = (d) =>
    [
      [f.color, txt(d.color)],
      [f.grain, d.grain && t.grains[d.grain]],
      [f.texture, d.texture && t.textures[d.texture]],
      [f.weathering, d.weathering && t.weathering[d.weathering]],
      [f.minerals, txt(d.minerals)],
      [f.alteration, txt(d.alteration)],
      [f.fossils, txt(d.fossils)],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ");

  const points = neighbours.filter((x) => x.coords).map((x) => ({ id: x.id, lat: x.coords.lat, lon: x.coords.lon }));

  return (
    <div className={breakBefore ? "gn-page-break" : ""}>
      {heading}

      {on("station") && (
        <Section n={num()} title={tx.sections.station}>
          <div className="flex items-start gap-4">
            <KeyValues
              className="flex-1"
              rows={[
                [f.date, isoDateTime(r.date)],
                [f.author, ctx.nameOf(r.author)],
                [f.project, r.project && ctx.projectLabel(r.project)],
                [f.type, types[r.type]],
                [tx.coordinates, r.coords ? coordText(r.coords, opts.coord) : tx.noCoords],
                [tx.crs, r.coords && datumText(r, t)],
                [tx.altitude, r.coords?.alt],
                [tx.accuracy, r.coords?.acc != null && `±${r.coords.acc}`],
                ...(r.trackKm != null ? [[f.trackKm, r.trackKm]] : []),
                [f.place, txt(r.place)],
              ]}
            />
            {r.coords && points.length > 0 && (
              <figure className="m-0 w-[62mm] flex-none">
                <PrintScheme points={points} area={area} base={base} highlight={r.id} tx={tx} unit={ctx.unit} aspect={0.8} labels={points.length <= 12} k={1.8} />
                <figcaption className="mt-1 text-[7.5pt] text-muted">
                  {tx.scheme}. {base ? tx.schemeNoteBase : tx.schemeNote}
                </figcaption>
              </figure>
            )}
          </div>
        </Section>
      )}

      {on("rock") && (
        <Section n={num()} title={tx.sections.rock}>
          {r.layers != null && !intervals.length && (
            <p className="m-0 mb-1.5">
              {f.layers}: <b>{r.layers}</b>
            </p>
          )}
          {/* Скважина: колонка и разрез по интервалам */}
          {intervals.length ? (
            <div className="flex items-start gap-4">
              <figure className="m-0 w-[30mm] flex-none">
                {/* eslint-disable-next-line @next/next/no-img-element -- SVG собран в браузере, оптимизатор не нужен */}
                <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(wellLogSvg(r, { lang, w: t.well, labels: false }))}`} alt={fill(t.well.logAria, { id: r.wellNo || r.id })} className="block w-full" />
              </figure>
              <table className="flex-1">
                <thead>
                  <tr>
                    <th style={{ width: "14mm" }}>{t.well.cols.from}</th>
                    <th style={{ width: "14mm" }}>{t.well.cols.to}</th>
                    <th style={{ width: "30%" }}>{tx.cols.rock}</th>
                    <th>{t.well.cols.desc}</th>
                    <th style={{ width: "16mm" }}>{t.well.cols.recovery}</th>
                  </tr>
                </thead>
                <tbody>
                  {intervals.map((x) => (
                    <tr key={x.id}>
                      <td className="tabular-nums">{dec(x.from, lang)}</td>
                      <td className="tabular-nums">{dec(x.to, lang)}</td>
                      <td className="font-semibold">{txt(x.rock) || "—"}</td>
                      <td>{txt(x.desc) || "—"}</td>
                      <td className="tabular-nums">{x.recovery ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : rocks.length ? (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "7mm" }}>{tx.cols.n}</th>
                  <th style={{ width: "30%" }}>{tx.cols.rock}</th>
                  <th style={{ width: "16mm" }}>{tx.cols.share}</th>
                  <th>{tx.cols.props}</th>
                </tr>
              </thead>
              <tbody>
                {rocks.map((d, i) => (
                  <tr key={d.id}>
                    <td>{i + 1}</td>
                    <td className="font-semibold">{txt(d.name) || "—"}</td>
                    <td>{d.share ?? "—"}</td>
                    <td>{rockProps(d) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("structure") && (
        <Section n={num()} title={tx.sections.structure}>
          {r.measurements.length ? (
            <div className="flex items-start gap-4">
              <table className="flex-1">
                <thead>
                  <tr>
                    <th style={{ width: "7mm" }}>{tx.cols.n}</th>
                    <th>{tx.cols.element}</th>
                    <th>{tx.cols.az}</th>
                    <th>{tx.cols.dip}</th>
                    <th>{tx.cols.quality}</th>
                    <th>{tx.cols.note}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.measurements.map((m, i) => (
                    <tr key={m.id}>
                      <td>{i + 1}</td>
                      <td>
                        <b>{m.el}</b> <span className="text-muted">{t.elements[elementKind(m.el)]}</span>
                      </td>
                      <td className="tabular-nums">{m.az == null ? "—" : `${String(m.az).padStart(3, "0")}°`}</td>
                      <td className="tabular-nums">{m.dip == null ? "—" : `${m.dip}°`}</td>
                      <td>{t.qualities[m.quality] ?? "—"}</td>
                      <td>{m.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <figure className="m-0 flex w-[46mm] flex-none flex-col items-center">
                <Stereonet measurements={r.measurements} size={170} label={t.stereonet} />
                <figcaption className="text-center text-[7pt] text-muted">{t.stereoHint}</figcaption>
              </figure>
            </div>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("sampleList") && (
        <Section n={num()} title={tx.sections.sampleList}>
          {r.samples.length ? (
            <table>
              <thead>
                <tr>
                  <th>{tx.cols.id}</th>
                  <th>{tx.cols.kind}</th>
                  <th>{tx.cols.analysis}</th>
                  <th>{tx.cols.note}</th>
                </tr>
              </thead>
              <tbody>
                {r.samples.map((s) => (
                  <tr key={s.id}>
                    <td className="font-semibold">{s.id}</td>
                    <td>{t.sampleKinds[s.kind]}</td>
                    <td>{t.analyses[s.analysis]}</td>
                    <td>{sampleDetails(s, t, lang) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("photos") && (
        <Section n={num()} title={tx.sections.photos}>
          {r.photos.length ? (
            <div className="grid grid-cols-3 gap-3">
              {r.photos.map((ph, i) => (
                <figure key={ph.id} className="m-0">
                  <PhotoThumb photo={ph} alt={txt(ph.caption) || fill(tx.photoN, { n: i + 1 })} fallback={tx.photoMissing} className="aspect-[4/3] border border-[#d0d7de]" />
                  <figcaption className="mt-1 text-[8pt]">
                    <b>{fill(tx.photoN, { n: i + 1 })}.</b> {txt(ph.caption)}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("sketches") && (
        <Section n={num()} title={tx.sections.sketches}>
          {r.sketches?.length ? (
            <div className="grid grid-cols-2 gap-3">
              {r.sketches.map((sk, i) => (
                <figure key={sk.id} className="m-0">
                  <SketchThumb sketch={sk} label={sk.title || t.sketch.kinds[sk.kind]} measurements={r.measurements} className="aspect-[4/3]" />
                  <figcaption className="mt-1 text-[8pt]">
                    <b>{fill(tx.sketchN, { n: i + 1 })}.</b> {sk.title || t.sketch.kinds[sk.kind]}
                    {sk.title && <span className="text-muted"> · {t.sketch.kinds[sk.kind]}</span>}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("summary") && (
        <Section n={num()} title={tx.sections.summary}>
          <KeyValues
            rows={[
              [f.unit, txt(r.unit)],
              [f.contacts, txt(r.contacts)],
              [f.summary, txt(r.summary) && <span className="whitespace-pre-line">{txt(r.summary)}</span>],
            ]}
          />
        </Section>
      )}

      {on("signatures") && (
        <Section n={num()} title={tx.sections.signatures}>
          <Signatures tx={tx} by={opts.by} chk={opts.chk} appr={opts.appr} />
        </Section>
      )}
    </div>
  );
}
