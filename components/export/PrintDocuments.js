"use client";

import { useSearchParams } from "next/navigation";
import { Stereonet } from "@/components/records/Stereonet";
import { useProjectLabel } from "@/components/records/RecordView";
import { areaLatLngs } from "@/lib/area";
import { fill } from "@/lib/i18n/fill";
import { coordText, ddText, docNumber, extentOf, isoDateTime, isoDay, readPrintOptions } from "@/lib/export";
import { projectDescription, projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { localText } from "@/lib/records";
import { sampleDetails } from "@/lib/record-types";
import { useRecords } from "@/lib/records-store";
import { useMemberName, useWorkspace } from "@/lib/workspace-store";
import { Empty, KeyValues, PrintScheme, PrintShell, usePrintBase, PrintStatus, Section, Signatures, TitleBlock } from "./PrintKit";
import { RecordSheet } from "./RecordSheet";

// Страницы печати: /print/records/[id] и /print/projects/[id].
// Параметры документа (разделы, лист, титульный блок) — в адресе, см. readPrintOptions.
// d = { tx: export, t: record, tp: projects + projectTpl, tproj: project, tm: settings.team, types }

const byDate = (a, b) => a.date.localeCompare(b.date);

// Общие помощники обоих документов
function useDocContext(lang, d) {
  const nameOf = useMemberName(d.tm);
  const projectLabel = useProjectLabel(d.tp, d.t);
  const { current, account } = useWorkspace();
  const owner = localText(current?.name, lang) || (current?.kind === "personal" ? account?.name || d.tx.personal : d.tx.personal);
  const unit = (m) => (m >= 1000 ? fill(d.t.km, { n: m / 1000 }) : fill(d.t.meters, { n: m }));
  return { lang, t: d.t, tx: d.tx, types: d.types, nameOf, projectLabel, unit, owner };
}

function footerText(number, opts, tx) {
  return `Geo-Note · ${number} · ${tx.revision} ${opts.rev} · ${opts.date}`;
}

function Colophon({ tx, opts }) {
  return (
    <p className="m-0 mt-6 border-t border-[#d0d7de] pt-1.5 text-[7pt] text-muted">
      {tx.generated} · {opts.date} · {tx.standards}
    </p>
  );
}

// ---------- Полевое описание точки ----------

export function RecordPrint({ id, lang, d }) {
  const sp = useSearchParams();
  const { records, ready } = useRecords();
  const areas = useProjectAreas();
  const ctx = useDocContext(lang, d);
  const r = records.find((x) => x.id === id);
  const base = usePrintBase(readPrintOptions(sp, "record").map, r?.project ?? null);
  if (!r) return <PrintStatus>{ready ? d.tx.notFound : d.tx.loading}</PrintStatus>;

  const opts = readPrintOptions(sp, "record");
  if (!opts.date) opts.date = isoDay(r.date);
  const { tx } = ctx;
  const number = docNumber("record", r.id, opts.date);
  const neighbours = records.filter((x) => x.project === r.project);

  return (
    <PrintShell opts={opts} footer={footerText(number, opts, tx)} docTitle={number} tx={tx}>
      <TitleBlock
        tx={tx}
        owner={ctx.owner}
        docType={tx.docTypes.record}
        title={`${r.id} · ${d.types[r.type]}`}
        subtitle={[r.project && ctx.projectLabel(r.project), isoDateTime(r.date), r.coords && coordText(r.coords, opts.coord)].filter(Boolean).join(" · ")}
        number={number}
        rev={opts.rev}
        date={opts.date}
        lang={lang}
        by={opts.by}
        chk={opts.chk}
        appr={opts.appr}
        status={opts.status}
      />
      <RecordSheet r={r} sections={opts.sections} opts={opts} ctx={ctx} neighbours={neighbours} area={areas.get(r.project) ?? null} base={base} />
      <Colophon tx={tx} opts={opts} />
    </PrintShell>
  );
}

// ---------- Отчёт по проекту ----------

const RECORD_SECTIONS = ["station", "rock", "structure", "sampleList", "photos", "sketches", "summary"];

export function ProjectPrint({ id, lang, d }) {
  const sp = useSearchParams();
  const { projects, ready } = useProjects();
  const { records: all } = useRecords();
  const areas = useProjectAreas();
  const ctx = useDocContext(lang, d);
  const p = projects.find((x) => x.id === id);
  const base = usePrintBase(readPrintOptions(sp, "project").map, id);
  if (!p) return <PrintStatus>{ready ? d.tx.notFound : d.tx.loading}</PrintStatus>;

  const { tx, t, nameOf } = ctx;
  const tp = d.tp;
  const tproj = d.tproj;
  const opts = readPrintOptions(sp, "project");
  if (!opts.date) opts.date = p.end ?? p.start ?? "";
  const on = (s) => opts.sections.includes(s);
  const number = docNumber("project", p.id, opts.date);
  const name = projectName(p, tp.projectTpl);
  const records = all.filter((r) => r.project === p.id).sort(byDate);
  const area = areas.get(p.id) ?? null;
  const measurements = records.flatMap((r) => r.measurements.map((m) => ({ ...m, record: r.id, key: `${r.id}-${m.id}` })));
  const samples = records.flatMap((r) => r.samples.map((s) => ({ ...s, record: r.id })));
  const tasks = p.taskList ?? [];
  const lead = p.members.find((m) => m.role === "lead");
  const points = records.filter((r) => r.coords).map((r) => ({ id: r.id, lat: r.coords.lat, lon: r.coords.lon }));
  const ext = extentOf([...points.map((x) => [x.lat, x.lon]), ...(area ? areaLatLngs(area.geometry) : [])]);
  const fmt2 = (v) => (v == null ? "" : lang === "en" ? v.toFixed(2) : v.toFixed(2).replace(".", ","));
  const sizeText = (kb) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} ${tproj.units.mb}` : `${kb} ${tproj.units.kb}`);

  let n = 0;
  const num = () => ++n;

  return (
    <PrintShell opts={opts} footer={footerText(number, opts, tx)} docTitle={number} tx={tx}>
      <TitleBlock
        tx={tx}
        owner={ctx.owner}
        docType={tx.docTypes.project}
        title={name}
        subtitle={[tp.categories[p.category], `${p.start ?? "—"} — ${p.end ?? "—"}`, tp.statuses[p.status]].filter(Boolean).join(" · ")}
        number={number}
        rev={opts.rev}
        date={opts.date}
        lang={lang}
        by={opts.by}
        chk={opts.chk}
        appr={opts.appr}
        status={opts.status}
      />

      {on("passport") && (
        <Section n={num()} title={tx.sections.passport}>
          <KeyValues
            rows={[
              [tx.docTitle, name],
              [tproj.status, tp.statuses[p.status]],
              [tproj.category, tp.categories[p.category]],
              [tproj.priority, tp.priorities[p.priority]],
              [tproj.dates, `${p.start ?? "—"} — ${p.end ?? "—"}`],
              [tproj.lead, lead && nameOf(lead.id)],
              [tproj.budget, p.budget ? fill(tproj.budgetValue, { n: String(p.budget).replace(/\B(?=(\d{3})+(?!\d))/g, " ") }) : tproj.noBudget],
              [tproj.stations, records.length],
              [tproj.measures, measurements.length],
              [tproj.samples, samples.length],
              [tproj.tasks, fill(tproj.tasksValue, { done: tasks.filter((x) => x.status === "done").length, total: tasks.length })],
              [tproj.descriptionTitle, projectDescription(p, tp.description) && <span className="whitespace-pre-line">{projectDescription(p, tp.description)}</span>],
            ]}
          />
        </Section>
      )}

      {on("area") && (
        <Section n={num()} title={tx.sections.area}>
          {area ? (
            <KeyValues
              className="mb-3"
              rows={[
                [tx.area.km2, fmt2(area.km2)],
                [tx.area.perimeter, fmt2(area.perimeterKm)],
                [tx.area.center, area.center && coordText(area.center, opts.coord)],
                [tx.area.source, [tx.area.sources[area.source], area.fileName].filter(Boolean).join(" · ")],
                [tx.crs, "WGS 84 (EPSG:4326)"],
              ]}
            />
          ) : (
            <p className="m-0 mb-2 text-muted">{tx.area.none}</p>
          )}
          {ext && (
            <figure className="m-0">
              <PrintScheme points={points} area={area} base={base} tx={tx} unit={ctx.unit} aspect={opts.orient === "landscape" ? 0.5 : 0.62} />
              <figcaption className="mt-1 text-[7.5pt] text-muted">
                {tx.scheme}. {base ? tx.schemeNoteBase : tx.schemeNote}
              </figcaption>
            </figure>
          )}
        </Section>
      )}

      {on("register") && (
        <Section n={num()} title={tx.sections.register}>
          {records.length ? (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "7mm" }}>{tx.cols.n}</th>
                  <th>{tx.cols.id}</th>
                  <th>{tx.cols.date}</th>
                  <th>{tx.cols.type}</th>
                  <th>{tx.cols.coords}</th>
                  <th>{tx.cols.alt}</th>
                  <th>{tx.cols.rock}</th>
                  <th>{tx.cols.meas}</th>
                  <th>{tx.cols.samples}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r, i) => (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td className="whitespace-nowrap font-semibold">{r.id}</td>
                    <td className="whitespace-nowrap">{isoDateTime(r.date)}</td>
                    <td>{d.types[r.type]}</td>
                    <td className="whitespace-nowrap">{r.coords ? coordText(r.coords, opts.coord) : "—"}</td>
                    <td>{r.coords?.alt ?? "—"}</td>
                    <td>{localText(r.rock, lang) || "—"}</td>
                    <td>{r.measurements.length}</td>
                    <td>{r.samples.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("measurements") && (
        <Section n={num()} title={tx.sections.measurements}>
          {measurements.length ? (
            <div className="flex items-start gap-4">
              <table className="flex-1">
                <thead>
                  <tr>
                    <th>{tx.cols.record}</th>
                    <th>{tx.cols.element}</th>
                    <th>{tx.cols.az}</th>
                    <th>{tx.cols.dip}</th>
                    <th>{tx.cols.quality}</th>
                    <th>{tx.cols.note}</th>
                  </tr>
                </thead>
                <tbody>
                  {measurements.map((m) => (
                    <tr key={m.key}>
                      <td className="whitespace-nowrap">{m.record}</td>
                      <td className="font-semibold">{m.el}</td>
                      <td className="tabular-nums">{m.az == null ? "—" : `${String(m.az).padStart(3, "0")}°`}</td>
                      <td className="tabular-nums">{m.dip == null ? "—" : `${m.dip}°`}</td>
                      <td>{t.qualities[m.quality] ?? "—"}</td>
                      <td>{m.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <figure className="m-0 flex w-[52mm] flex-none flex-col items-center">
                <Stereonet measurements={measurements.map((m) => ({ ...m, id: m.key }))} size={190} label={t.stereonet} />
                <figcaption className="text-center text-[7pt] text-muted">
                  {t.stereoHint} {fill(tx.total, { n: measurements.length })}
                </figcaption>
              </figure>
            </div>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("samples") && (
        <Section n={num()} title={tx.sections.samples}>
          {samples.length ? (
            <table>
              <thead>
                <tr>
                  <th>{tx.cols.id}</th>
                  <th>{tx.cols.record}</th>
                  <th>{tx.cols.kind}</th>
                  <th>{tx.cols.analysis}</th>
                  <th>{tx.cols.note}</th>
                </tr>
              </thead>
              <tbody>
                {samples.map((s) => (
                  <tr key={`${s.record}-${s.id}`}>
                    <td className="font-semibold">{s.id}</td>
                    <td>{s.record}</td>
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

      {on("tasks") && (
        <Section n={num()} title={tx.sections.tasks}>
          {tasks.length ? (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "7mm" }}>{tx.cols.n}</th>
                  <th>{tx.cols.title}</th>
                  <th>{tx.cols.assignee}</th>
                  <th>{tx.cols.due}</th>
                  <th>{tx.cols.status}</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((x, i) => (
                  <tr key={x.id}>
                    <td>{i + 1}</td>
                    <td>{localText(x.title, lang)}</td>
                    <td>{x.assignee != null ? nameOf(x.assignee) : tproj.noAssignee}</td>
                    <td className="whitespace-nowrap">{x.due ?? "—"}</td>
                    <td>{tproj.taskStatuses[x.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("members") && (
        <Section n={num()} title={tx.sections.members}>
          {p.members.length ? (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "7mm" }}>{tx.cols.n}</th>
                  <th>{tx.cols.name}</th>
                  <th>{tx.cols.role}</th>
                </tr>
              </thead>
              <tbody>
                {p.members.map((m, i) => (
                  <tr key={m.id}>
                    <td>{i + 1}</td>
                    <td>{nameOf(m.id)}</td>
                    <td>{tproj.roles[m.role] ?? m.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("files") && (
        <Section n={num()} title={tx.sections.files}>
          {p.files?.length ? (
            <table>
              <thead>
                <tr>
                  <th>{tproj.fileCols.name}</th>
                  <th>{tx.cols.kind}</th>
                  <th>{tproj.fileCols.size}</th>
                  <th>{tproj.fileCols.author}</th>
                  <th>{tproj.fileCols.date}</th>
                </tr>
              </thead>
              <tbody>
                {p.files.map((x) => (
                  <tr key={x.id}>
                    <td>{x.name}</td>
                    <td>{tproj.fileKinds[x.kind] ?? x.kind}</td>
                    <td className="whitespace-nowrap">{x.sizeKb != null ? sizeText(x.sizeKb) : "—"}</td>
                    <td>{x.author != null ? nameOf(x.author) : "—"}</td>
                    <td className="whitespace-nowrap">{isoDateTime(x.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty tx={tx} />
          )}
        </Section>
      )}

      {on("metadata") && (
        <Section n={num()} title={tx.sections.metadata}>
          <KeyValues
            rows={[
              [tx.meta.title, `${name} — ${tx.docTypes.project}`],
              [tx.meta.date, opts.date],
              [tx.meta.party, ctx.owner],
              [tx.meta.language, lang],
              [tx.meta.topic, tx.meta.topicValue],
              [tx.meta.extent, ext && `${ext.w.toFixed(5)}, ${ext.e.toFixed(5)}, ${ext.s.toFixed(5)}, ${ext.n.toFixed(5)}`],
              [tx.meta.crs, "WGS 84 (EPSG:4326)"],
              [tx.meta.lineage, tx.meta.lineageText],
              [tx.meta.features, fill(tx.meta.featuresValue, { r: records.length, m: measurements.length, s: samples.length })],
            ]}
          />
          {ext && <p className="m-0 mt-1 text-[7.5pt] text-muted">{ddText(ext.n, ext.w)} — {ddText(ext.s, ext.e)}</p>}
        </Section>
      )}

      {on("signatures") && (
        <Section n={num()} title={tx.sections.signatures}>
          <Signatures tx={tx} by={opts.by} chk={opts.chk} appr={opts.appr} />
        </Section>
      )}

      <Colophon tx={tx} opts={opts} />

      {on("records") &&
        records.map((r) => (
          <RecordSheet
            key={r.id}
            r={r}
            sections={RECORD_SECTIONS}
            opts={opts}
            ctx={ctx}
            neighbours={records}
            area={area}
            base={base}
            breakBefore
            heading={
              <h2 className="!mt-0 !text-[12pt]">
                {r.id} · {d.types[r.type]} <span className="font-normal text-muted">· {isoDateTime(r.date)}</span>
              </h2>
            }
          />
        ))}
    </PrintShell>
  );
}
