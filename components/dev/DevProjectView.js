"use client";

import Link from "next/link";
import { useState } from "react";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { Panel, ProgressBar } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { StatusTag } from "./Status";

const TABS = ["overview", "records", "tasks", "files", "members"];
const STATUS_TONE = { active: "ok", upcoming: "warn", done: "muted", archived: "muted" };
const TASK_TONE = { done: "ok", doing: "warn", todo: "muted" };

function Empty({ children }) {
  return <p className="m-0 border-t border-divider p-6 text-center text-muted">{children}</p>;
}

// Просмотр проекта в консоли — только чтение. Данные подготовлены на сервере (DevProjectBody).
// p: { id, name, description, orgName, org, status, priority, category, start, end, budget,
//      stats, tasks, progress, updatedLabel, members[], taskList[], files[], records[], layers[], area }
export function DevProjectView({ lang, p, t, tp, tpr, td, types, tmap }) {
  const [tab, setTab] = useState("overview");
  const [highlight, setHighlight] = useState(null);
  const date = (iso) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");
  const n = new Intl.NumberFormat(lang);
  const counts = { records: p.records.length, tasks: p.taskList.length, files: p.files.length, members: p.members.length };
  const withCoords = p.records.filter((r) => r.coords);

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <Link href={`/${lang}/dev/projects`} className="text-muted">
          ← {td.backToList}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="m-0 text-xl font-semibold">{p.name}</h1>
          <StatusTag tone={STATUS_TONE[p.status]}>{tp.statuses[p.status]}</StatusTag>
          {p.priority && <span className="gn-tag">{tp.priorities[p.priority]}</span>}
          <span className="ml-auto text-muted">{td.readOnly}</span>
        </div>
        <p className="m-0 mt-1 text-muted">
          {[p.id, p.orgName, tp.categories[p.category], fill(tp.updated, { when: p.updatedLabel })].filter(Boolean).join(" · ")}
        </p>
        <Tabs
          items={TABS.map((id) => ({ id, label: tpr.tabs[id], count: counts[id] }))}
          value={tab}
          onChange={setTab}
          label={p.name}
        />
      </div>

      {tab === "overview" && (
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex min-w-[320px] flex-[1.6] flex-col gap-3">
            <Panel title={tpr.descriptionTitle}>
              <p className="m-0 whitespace-pre-line">{p.description || <span className="text-muted">{tpr.noDescription}</span>}</p>
            </Panel>
            <Panel title={fill(tpr.mapPoints, { n: withCoords.length })}>
              {withCoords.length || p.area ? (
                <MiniMap
                  records={withCoords}
                  area={p.area}
                  layers={p.layers}
                  highlight={highlight}
                  onSelect={setHighlight}
                  height={300}
                  labels={miniLabels(tmap, p.name)}
                />
              ) : (
                <p className="m-0 text-muted">{tpr.mapEmpty}</p>
              )}
            </Panel>
          </div>
          <div className="flex min-w-[260px] flex-1 flex-col gap-3">
            <Panel title={tpr.about}>
              <ul className="m-0 list-none p-0">
                <li className="flex gap-3 border-t border-divider py-[7px]">
                  <span className="flex-1 text-muted">{tpr.dates}</span>
                  {date(p.start)} — {date(p.end)}
                </li>
                <li className="flex gap-3 border-t border-divider py-[7px]">
                  <span className="flex-1 text-muted">{tpr.lead}</span>
                  {p.members.find((m) => m.role === "lead")?.name ?? "—"}
                </li>
                <li className="flex gap-3 border-t border-divider py-[7px]">
                  <span className="flex-1 text-muted">{tpr.budget}</span>
                  {p.budget ? fill(tpr.budgetValue, { n: n.format(p.budget) }) : tpr.noBudget}
                </li>
              </ul>
            </Panel>
            <Panel title={tpr.summary}>
              <div className="grid grid-cols-3 gap-2">
                {[
                  [tpr.stations, p.stats.stations],
                  [tpr.measures, p.stats.measures],
                  [tpr.samples, p.stats.samples],
                ].map(([label, v]) => (
                  <div key={label}>
                    <span className="text-muted">{label}</span>
                    <div className="text-lg font-semibold">{n.format(v)}</div>
                  </div>
                ))}
              </div>
              <p className="m-0 mt-2 text-muted">{fill(tp.tasks, p.tasks)}</p>
              <ProgressBar value={p.progress} />
            </Panel>
          </div>
        </div>
      )}

      {tab === "records" && (
        <section className="gn-panel overflow-x-auto">
          {p.records.length === 0 ? (
            <Empty>{tpr.noRecords}</Empty>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{tpr.cols.id}</th>
                  <th>{tpr.cols.date}</th>
                  <th>{tpr.cols.type}</th>
                  <th>{tpr.cols.rock}</th>
                  <th className="max-xl:hidden">{td.author}</th>
                  <th className="text-right">{td.data}</th>
                </tr>
              </thead>
              <tbody>
                {p.records.map((r) => (
                  <tr key={r.id} className="!cursor-default">
                    <td className="whitespace-nowrap">
                      <b>{r.id}</b>
                      {r.draft && <span className="gn-tag ml-1.5">{td.draft}</span>}
                    </td>
                    <td className="whitespace-nowrap">{r.dateLabel}</td>
                    <td>{types[r.type]}</td>
                    <td>
                      {r.rock}
                      {r.place && <span className="block text-muted">{r.place}</span>}
                    </td>
                    <td className="max-xl:hidden">{r.author}</td>
                    <td className="text-right text-muted tabular-nums">
                      {fill(td.recordData, { m: r.measurements.length, s: r.samples, ph: r.photos })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === "tasks" && (
        <section className="gn-panel overflow-x-auto">
          {p.taskList.length === 0 ? (
            <Empty>{tpr.noTasks}</Empty>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{td.task}</th>
                  <th>{tpr.assignee}</th>
                  <th>{td.due}</th>
                  <th>{tpr.status}</th>
                </tr>
              </thead>
              <tbody>
                {p.taskList.map((x) => (
                  <tr key={x.id} className="!cursor-default">
                    <td>{x.title}</td>
                    <td>{x.assignee}</td>
                    <td className="whitespace-nowrap">
                      {date(x.due)}
                      {x.overdue && <span className="ml-1.5 text-danger">{tpr.overdueTag}</span>}
                    </td>
                    <td>
                      <StatusTag tone={TASK_TONE[x.status]}>{tpr.taskStatuses[x.status]}</StatusTag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === "files" && (
        <section className="gn-panel overflow-x-auto">
          {p.files.length === 0 ? (
            <Empty>{tpr.noFiles}</Empty>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{tpr.fileCols.name}</th>
                  <th>{td.kind}</th>
                  <th className="text-right">{tpr.fileCols.size}</th>
                  <th>{tpr.fileCols.author}</th>
                  <th>{tpr.fileCols.date}</th>
                </tr>
              </thead>
              <tbody>
                {p.files.map((f) => (
                  <tr key={f.id} className="!cursor-default">
                    <td className="break-all">{f.name}</td>
                    <td>{tpr.fileKinds[f.kind] ?? tpr.fileKinds.other}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{f.sizeLabel}</td>
                    <td>{f.author}</td>
                    <td className="whitespace-nowrap">{date(f.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === "members" && (
        <section className="gn-panel overflow-x-auto">
          {p.members.length === 0 ? (
            <Empty>{tpr.noMembers}</Empty>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{td.user}</th>
                  <th>{td.role}</th>
                </tr>
              </thead>
              <tbody>
                {p.members.map((m) => (
                  <tr key={m.id} className="!cursor-default">
                    <td>
                      <b>{m.name}</b>
                      <span className="block text-muted">{m.email}</span>
                    </td>
                    <td>
                      <span className="gn-tag">{tpr.roles[m.role]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
