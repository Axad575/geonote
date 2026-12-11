"use client";

// Разделы, свои у типа записи: замер (прибор, склонение, средние по элементам),
// образец (подробная таблица образцов), скважина (бурение, разрез, колонка).
// Формы — *Editor / *Setup, просмотр — остальные.

import { useState } from "react";
import { Tag } from "@/components/ui/Panel";
import { fill } from "@/lib/i18n/fill";
import { ANALYSES, SAMPLE_KINDS, elementKind, localText } from "@/lib/records";
import {
  AZ_REFS,
  DRILL_METHODS,
  INSTRUMENTS,
  SAMPLE_METHODS,
  SAMPLE_STATUSES,
  dec,
  meanRecovery,
  rockColor,
  trueAz,
  sortedIntervals,
  statsByElement,
  wellDepth,
} from "@/lib/record-types";
import { Field, RemoveButton, Select, SuggestInput } from "./FormBits";

const pad3 = (n) => String(Math.round(n) % 360).padStart(3, "0");

function Def({ label, children, wide }) {
  const empty = children == null || children === "" || children === false;
  return (
    <div className={wide ? "col-span-full" : ""}>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className={`m-0 ${empty ? "text-muted" : ""}`}>{empty ? "—" : children}</dd>
    </div>
  );
}

const opts = (list, labels, empty) => [
  ...(empty ? [<option key="" value="">{empty}</option>] : []),
  ...list.map((x) => (
    <option key={x} value={x}>
      {labels[x]}
    </option>
  )),
];

// ---------- Замер ----------

// Форма: прибор, какие азимуты записаны, склонение.
// Склонение нужно для магнитных азимутов; при истинных — только для справки.
export function AttitudeSetup({ v, bind, set, t, f, invalid, remembered }) {
  const a = t.attitude;
  const magnetic = v.azRef === "magnetic";
  const n = (s) => (s === "" ? null : Number(String(s).replace(",", ".").replace("−", "-")));
  const d = n(v.declination);
  const sample = v.measurements.map((m) => n(m.az)).find((x) => x != null && x >= 0 && x <= 360) ?? 45;
  const ok = d != null && Number.isFinite(d) && Math.abs(d) <= 30;
  const hint = !magnetic ? a.hintTrue : ok && d !== 0 ? fill(a.hintExample, { m: pad3(sample), t: pad3(trueAz(sample, d)) }) : a.declinationHint;
  return (
    <div className="mb-2.5 grid grid-cols-2 gap-2.5 md:grid-cols-3">
      <Field label={a.instrument}>
        <Select value={v.instrument} onChange={set("instrument")}>
          {opts(INSTRUMENTS, a.instruments, f.choose)}
        </Select>
      </Field>
      <Field label={a.azRef}>
        <Select value={v.azRef} onChange={set("azRef")}>
          {opts(AZ_REFS, a.azRefs)}
        </Select>
      </Field>
      <Field label={magnetic ? a.declination : a.declinationRef} className="col-span-2 md:col-span-1">
        <input className="gn-input tabular-nums" inputMode="decimal" placeholder={a.declinationPlaceholder} aria-invalid={invalid || undefined} {...bind("declination")} />
      </Field>
      <p className="col-span-full m-0 text-[12px] text-muted" aria-live="polite">
        {hint}
        {remembered && <span className="block">{a.remembered}</span>}
      </p>
    </div>
  );
}

// Просмотр: строка с прибором и склонением
export function AttitudeInfo({ r, t, lang }) {
  const a = t.attitude;
  if (!r.instrument && r.declination == null && !r.azRef) return null;
  const d = r.declination;
  return (
    <dl className="m-0 mb-2 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2 md:grid-cols-4">
      <Def label={a.instrument}>{r.instrument && a.instruments[r.instrument]}</Def>
      <Def label={a.azRef}>{r.azRef && a.azRefs[r.azRef]}</Def>
      <Def label={a.declination}>{d != null && `${d > 0 ? "+" : d < 0 ? "−" : ""}${dec(Math.abs(d), lang)}°`}</Def>
    </dl>
  );
}

// Средние по элементам (Фишер)
export function MeasureStats({ measurements, t, lang }) {
  const a = t.attitude;
  const rows = statsByElement(measurements).filter((x) => x.n);
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <h3 className="m-0 mb-1 text-[12px] font-normal text-muted">{a.stats}</h3>
      <div className="overflow-x-auto">
        <table className="gn-table">
          <thead>
            <tr>
              {["el", "n", "mean", "k"].map((c) => (
                <th key={c} scope="col">
                  {a.statsCols[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.el} className="cursor-default">
                <td className="whitespace-nowrap">
                  <b>{x.el}</b> <span className="text-muted">{t.elements[elementKind(x.el)]}</span>
                </td>
                <td className="tabular-nums">{x.n}</td>
                <td className="tabular-nums">
                  {pad3(x.az)}/{Math.round(x.dip)}
                </td>
                <td className="tabular-nums text-muted">{x.k == null ? "—" : x.k >= 1000 ? "> 999" : dec(Math.round(x.k), lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 mt-1 text-[11px] text-muted">{a.statsHint}</p>
    </div>
  );
}

// ---------- Образцы ----------

// Подпись над таблицей: «4 шт. · 6,2 кг · в лаборатории: 2»
export function samplesCaption(stats, t, lang) {
  const s = t.sampling;
  return [
    fill(s.count, { n: stats.n }),
    stats.kg > 0 && fill(s.kg, { n: dec(stats.kg, lang) }),
    stats.sent > 0 && fill(s.sentN, { n: stats.sent }),
    stats.done > 0 && fill(s.doneN, { n: stats.done }),
  ]
    .filter(Boolean)
    .join(" · ");
}

// Форма: подробные образцы (у записей «Образец» и «Скважина»)
export function SamplesEditor({ rows, setRow, removeRow, onAdd, well, t, f }) {
  const s = t.sampling;
  return (
    <>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {rows.map((x) => {
          const bind = (k) => ({ value: x[k], onChange: (e) => setRow(x.id, { [k]: e.target.value }) });
          return (
            <li key={x.id} className="rounded-[var(--radius-control)] border border-divider p-2.5">
              <div className="mb-2 flex items-center gap-2">
                <b>{x.id}</b>
                <span className="flex-1" />
                <RemoveButton label={fill(f.removeRow, { what: x.id })} onClick={() => removeRow(x.id)} />
              </div>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <Field label={s.cols.kind}>
                  <Select value={x.kind} onChange={(val) => setRow(x.id, { kind: val })}>
                    {opts(SAMPLE_KINDS, t.sampleKinds)}
                  </Select>
                </Field>
                <Field label={s.cols.method}>
                  <Select value={x.method} onChange={(val) => setRow(x.id, { method: val })}>
                    {opts(SAMPLE_METHODS, s.methods, f.choose)}
                  </Select>
                </Field>
                <Field label={s.cols.analysis}>
                  <Select value={x.analysis} onChange={(val) => setRow(x.id, { analysis: val })}>
                    {opts(ANALYSES, t.analyses)}
                  </Select>
                </Field>
                <Field label={s.cols.status}>
                  <Select value={x.status} onChange={(val) => setRow(x.id, { status: val })}>
                    {opts(SAMPLE_STATUSES, s.statuses)}
                  </Select>
                </Field>
                {well && (
                  <>
                    <Field label={s.cols.from}>
                      <input className="gn-input tabular-nums" inputMode="decimal" {...bind("from")} />
                    </Field>
                    <Field label={s.cols.to}>
                      <input className="gn-input tabular-nums" inputMode="decimal" {...bind("to")} />
                    </Field>
                  </>
                )}
                <Field label={s.cols.weight}>
                  <input className="gn-input tabular-nums" inputMode="decimal" placeholder="1,5" {...bind("weight")} />
                </Field>
                <Field label={s.cols.length}>
                  <input className="gn-input tabular-nums" inputMode="decimal" placeholder={x.method === "channel" ? "1,0" : ""} {...bind("length")} />
                </Field>
                <Field label={s.cols.lab} className="col-span-2">
                  <input className="gn-input" placeholder={s.labPlaceholder} {...bind("lab")} />
                </Field>
                <Field label={s.cols.result} className="col-span-2">
                  <input className="gn-input" placeholder={s.resultPlaceholder} {...bind("result")} />
                </Field>
                <Field label={t.sampleCols.note} className="col-span-full">
                  <input className="gn-input" {...bind("note")} />
                </Field>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" className="gn-btn mt-2" onClick={onAdd}>
        {f.addSample}
      </button>
    </>
  );
}

// Просмотр: таблица образцов со всеми полями
export function SamplesTable({ samples, well, t, lang }) {
  const s = t.sampling;
  const tone = { taken: undefined, sent: "accent", done: "accent" };
  const cols = ["id", "kind", "method", ...(well ? ["depth"] : []), "weight", "analysis", "lab", "status"];
  return (
    <div className="overflow-x-auto">
      <table className="gn-table min-w-[640px]">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c} scope="col">
                {s.cols[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {samples.map((x) => (
            <tr key={x.id} className="cursor-default align-top">
              <td className="whitespace-nowrap font-semibold">{x.id}</td>
              <td className="whitespace-nowrap">{t.sampleKinds[x.kind]}</td>
              <td className="whitespace-nowrap">
                {x.method ? s.methods[x.method] : "—"}
                {x.length != null && <span className="text-muted"> · {fill(s.lengthM, { n: dec(x.length, lang) })}</span>}
              </td>
              {well && (
                <td className="whitespace-nowrap tabular-nums">{x.from != null && x.to != null ? `${dec(x.from, lang)}–${dec(x.to, lang)}` : "—"}</td>
              )}
              <td className="tabular-nums">{x.weight != null ? dec(x.weight, lang) : "—"}</td>
              <td className="whitespace-nowrap">{t.analyses[x.analysis]}</td>
              <td className="max-w-[160px]">{localText(x.lab, lang) || "—"}</td>
              <td className="min-w-[140px]">
                <Tag tone={tone[x.status ?? "taken"]}>{s.statuses[x.status ?? "taken"]}</Tag>
                {localText(x.result, lang) && <span className="mt-0.5 block text-[12px]">{localText(x.result, lang)}</span>}
                {localText(x.note, lang) && <span className="mt-0.5 block text-[12px] text-muted">{localText(x.note, lang)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Скважина ----------

// Форма: сведения о бурении
export function WellSetup({ v, bind, set, t, f }) {
  const w = t.well;
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      <Field label={w.no}>
        <input className="gn-input" placeholder={w.noPlaceholder} {...bind("wellNo")} />
      </Field>
      <Field label={w.method}>
        <Select value={v.drillMethod} onChange={set("drillMethod")}>
          {opts(DRILL_METHODS, w.methods, f.choose)}
        </Select>
      </Field>
      <Field label={w.rig} className="col-span-2">
        <input className="gn-input" placeholder={w.rigPlaceholder} {...bind("rig")} />
      </Field>
      <Field label={w.end}>
        <input type="datetime-local" className="gn-input" min={v.date} {...bind("endDate")} />
      </Field>
      <Field label={w.diameter}>
        <input className="gn-input tabular-nums" inputMode="numeric" placeholder="76" {...bind("diameter")} />
      </Field>
      <Field label={w.incl}>
        <input className="gn-input tabular-nums" inputMode="numeric" placeholder={w.inclPlaceholder} {...bind("incl")} />
      </Field>
      <Field label={w.az}>
        <input className="gn-input tabular-nums" inputMode="numeric" disabled={v.incl === "" || Number(v.incl) === 90} {...bind("wellAz")} />
      </Field>
      <Field label={w.depthPlan}>
        <input className="gn-input tabular-nums" inputMode="decimal" {...bind("depthPlan")} />
      </Field>
      <Field label={w.depth}>
        <input className="gn-input tabular-nums" inputMode="decimal" placeholder={w.depthPlaceholder} {...bind("depth")} />
      </Field>
      <Field label={w.waterFound}>
        <input className="gn-input tabular-nums" inputMode="decimal" {...bind("waterFound")} />
      </Field>
      <Field label={w.waterLevel}>
        <input className="gn-input tabular-nums" inputMode="decimal" {...bind("waterLevel")} />
      </Field>
    </div>
  );
}

// Форма: интервалы разреза сверху вниз
export function IntervalsEditor({ rows, onChange, invalid, newId, t, f }) {
  const w = t.well;
  const setRow = (id, patch) => onChange(rows.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const n = (s) => (s === "" ? null : Number(String(s).replace(",", ".")));
  // Сначала рыхлые отложения (типичные для верха скважины), затем коренные породы
  const wellRocks = [...new Set([...f.wellRockSuggestions, ...f.rockSuggestions])];
  function add() {
    const last = rows[rows.length - 1];
    onChange([...rows, { id: newId(), from: last?.to ?? (rows.length ? "" : "0"), to: "", rock: "", desc: "", recovery: "" }]);
  }
  return (
    <>
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="gn-table min-w-[680px]">
            <thead>
              <tr>
                {["n", "from", "to", "thick", "rock", "desc", "recovery"].map((c) => (
                  <th key={c} scope="col" className="px-1.5">
                    {w.cols[c]}
                  </th>
                ))}
                <th scope="col" className="px-1.5">
                  <span className="sr-only">×</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x, i) => {
                const bad = invalid?.has?.(x.id);
                const label = `${w.cols.n}${i + 1}`;
                const thick = n(x.to) != null && n(x.from) != null && n(x.to) > n(x.from) ? Math.round((n(x.to) - n(x.from)) * 100) / 100 : null;
                const cell = (k, cls, extra) => (
                  <input
                    className={`gn-input tabular-nums ${cls}`}
                    inputMode="decimal"
                    aria-label={`${w.cols[k]} ${label}`}
                    value={x[k]}
                    onChange={(e) => setRow(x.id, { [k]: e.target.value })}
                    {...extra}
                  />
                );
                return (
                  <tr key={x.id} className="cursor-default align-top hover:bg-transparent">
                    <td className="px-1.5 pt-3 text-muted">{i + 1}</td>
                    <td className="px-1.5">{cell("from", "w-[70px]", { "aria-invalid": bad || undefined })}</td>
                    <td className="px-1.5">{cell("to", "w-[70px]", { "aria-invalid": bad || undefined })}</td>
                    <td className="px-1.5 pt-3 tabular-nums text-muted">{thick ?? "—"}</td>
                    <td className="px-1.5">
                      <SuggestInput className="min-w-[150px]" label={`${w.cols.rock} ${label}`} value={x.rock} onChange={(val) => setRow(x.id, { rock: val })} options={wellRocks} openLabel={f.rockList} />
                    </td>
                    <td className="px-1.5">
                      <input className="gn-input min-w-[160px]" aria-label={`${w.cols.desc} ${label}`} placeholder={w.descPlaceholder} value={x.desc} onChange={(e) => setRow(x.id, { desc: e.target.value })} />
                    </td>
                    <td className="px-1.5">{cell("recovery", "w-[64px]", { inputMode: "numeric" })}</td>
                    <td className="px-1.5">
                      <RemoveButton label={fill(f.removeRow, { what: label })} onClick={() => onChange(rows.filter((y) => y.id !== x.id))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 border-t border-divider pt-2 text-muted">{w.intervalsEmpty}</p>
      )}
      <button type="button" className="gn-btn mt-2" onClick={add}>
        {w.addInterval}
      </button>
      <p className="m-0 mt-2 text-[12px] text-muted">{w.intervalsHint}</p>
    </>
  );
}

// Просмотр: сведения о бурении
export function WellInfo({ r, t, lang }) {
  const w = t.well;
  const m = (x) => (x == null ? null : fill(w.m, { n: dec(x, lang) }));
  const depth = wellDepth(r);
  const rec = meanRecovery(r);
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2 md:grid-cols-4">
      <Def label={w.no}>{r.wellNo}</Def>
      <Def label={w.method}>{r.drillMethod && w.methods[r.drillMethod]}</Def>
      <Def label={w.rig}>{localText(r.rig, lang)}</Def>
      <Def label={w.diameter}>{r.diameter}</Def>
      <Def label={w.incl}>{r.incl != null && (r.incl === 90 ? `90° · ${w.vertical}` : `${r.incl}°${r.wellAz != null ? ` · ${w.azShort} ${pad3(r.wellAz)}` : ""}`)}</Def>
      <Def label={w.depthPlan}>{m(r.depthPlan)}</Def>
      <Def label={w.depth}>{m(depth)}</Def>
      <Def label={w.end}>{r.endDate && `${r.endDate.slice(8, 10)}.${r.endDate.slice(5, 7)}.${r.endDate.slice(0, 4)} ${r.endDate.slice(11, 16)}`}</Def>
      <Def label={w.waterFound}>{m(r.waterFound)}</Def>
      <Def label={w.waterLevel}>{m(r.waterLevel)}</Def>
      <Def label={w.recoveryMean}>{rec != null && `${rec}%`}</Def>
      <Def label={w.intervalsN}>{sortedIntervals(r).length || r.layers}</Def>
    </dl>
  );
}

// Просмотр: литологическая колонка и таблица интервалов; наведение связывает их
export function Lithology({ r, t, lang }) {
  const w = t.well;
  const [hover, setHover] = useState(null);
  const list = sortedIntervals(r);
  const txt = (x) => localText(x, lang);
  if (!list.length)
    return <p className="m-0 border-t border-divider pt-2 text-muted">{r.layers ? fill(w.layersOld, { n: r.layers }) : w.intervalsEmpty}</p>;
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-start">
      <WellLog r={r} list={list} hover={hover} onHover={setHover} t={t} lang={lang} />
      <div className="min-w-0 flex-1 overflow-x-auto">
        <table className="gn-table">
          <thead>
            <tr>
              {["from", "to", "thick", "rock", "recovery"].map((c) => (
                <th key={c} scope="col">
                  {w.cols[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr
                key={x.id}
                className={`cursor-default align-top ${hover === x.id ? "bg-accent-soft" : ""}`}
                onMouseEnter={() => setHover(x.id)}
                onMouseLeave={() => setHover(null)}
              >
                <td className="tabular-nums">{dec(x.from, lang)}</td>
                <td className="tabular-nums">{dec(x.to, lang)}</td>
                <td className="tabular-nums text-muted">{dec(Math.round((x.to - x.from) * 100) / 100, lang)}</td>
                <td>
                  <span className="mr-1.5 inline-block size-2.5 rounded-[2px] border border-border align-middle" style={{ background: rockColor(txt(x.rock)) }} aria-hidden="true" />
                  <b>{txt(x.rock) || "—"}</b>
                  {txt(x.desc) && <span className="block text-[12px] text-muted">{txt(x.desc)}</span>}
                </td>
                <td className="tabular-nums">{x.recovery != null ? `${x.recovery}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Шаг шкалы глубин: 1, 2, 5, 10, 20…
function niceStep(depth) {
  const raw = depth / 8;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? 10 * p;
}

// Литологическая колонка: шкала глубин, слои по цвету породы, выход керна, образцы, вода
export function WellLog({ r, list, hover, onHover, t, lang }) {
  const w = t.well;
  const txt = (x) => localText(x, lang);
  const depth = Math.max(wellDepth(r) ?? 0, ...list.map((x) => x.to));
  const H = 420;
  const top = 18;
  const k = H / depth;
  const y = (d) => top + d * k;
  const step = niceStep(depth);
  const ticks = Array.from({ length: Math.floor(depth / step) + 1 }, (_, i) => i * step);
  const samples = (r.samples ?? []).filter((s) => s.from != null && s.to != null);
  const X = { axis: 34, col: 40, colW: 46, rec: 90, smp: 100, text: 110 };
  return (
    <svg viewBox={`0 0 236 ${H + top + 24}`} width="236" role="img" aria-label={fill(w.logAria, { id: r.wellNo || r.id })} className="flex-none self-center md:self-start">
      <text x={X.axis} y={10} textAnchor="end" fontSize="10" className="fill-muted">
        {w.mShort}
      </text>
      {ticks.map((d) => (
        <g key={d}>
          <line x1={X.axis} x2={X.col} y1={y(d)} y2={y(d)} className="stroke-border" />
          <text x={X.axis - 3} y={y(d) + 3.5} textAnchor="end" fontSize="10" className="fill-muted tabular-nums">
            {dec(Math.round(d * 100) / 100, lang)}
          </text>
        </g>
      ))}
      <line x1={X.axis} x2={X.axis} y1={top} y2={y(depth)} className="stroke-border" />
      {list.map((x) => {
        const h = Math.max(1, (x.to - x.from) * k);
        const on = hover === x.id;
        return (
          <g key={x.id} onMouseEnter={() => onHover(x.id)} onMouseLeave={() => onHover(null)}>
            <title>{`${dec(x.from, lang)}–${dec(x.to, lang)} ${w.mShort} · ${txt(x.rock)}`}</title>
            <rect x={X.col} y={y(x.from)} width={X.colW} height={h} fill={rockColor(txt(x.rock))} className={on ? "stroke-text" : "stroke-border"} strokeWidth={on ? 2 : 1} />
            {x.recovery != null && <rect x={X.rec} y={y(x.from)} width={6} height={h * Math.min(1, x.recovery / 100)} className="fill-accent" opacity="0.7" />}
            {h >= 11 && (
              <text x={X.text} y={y(x.from) + h / 2 + 3.5} fontSize="10.5" className={on ? "fill-text font-semibold" : "fill-text"}>
                {(txt(x.rock) || "—").slice(0, 22)}
              </text>
            )}
          </g>
        );
      })}
      <rect x={X.rec} y={top} width={6} height={depth * k} className="fill-none stroke-divider" />
      {samples.map((s) => (
        <g key={s.id}>
          <title>{`${s.id}: ${dec(s.from, lang)}–${dec(s.to, lang)} ${w.mShort}`}</title>
          <rect x={X.smp} y={y(s.from)} width={5} height={Math.max(2, (s.to - s.from) * k)} className="fill-text" />
        </g>
      ))}
      {r.waterLevel != null && r.waterLevel <= depth && (
        <g>
          <title>{`${w.waterLevel}: ${dec(r.waterLevel, lang)}`}</title>
          <line x1={X.col - 4} x2={X.col + X.colW + 4} y1={y(r.waterLevel)} y2={y(r.waterLevel)} stroke="#0969da" strokeWidth="1.5" strokeDasharray="4 2" />
          <path d={`M${X.col - 12} ${y(r.waterLevel) - 7} h8 l-4 7 z`} fill="#0969da" />
        </g>
      )}
      <text x={X.col} y={y(depth) + 15} fontSize="10" className="fill-muted">
        {fill(w.bottom, { n: dec(Math.round(depth * 100) / 100, lang) })}
      </text>
    </svg>
  );
}
