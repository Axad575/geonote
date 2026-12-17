"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { useState } from "react";
import { Panel, Tag } from "@/components/ui/Panel";
import { ProjectStatus } from "./ProjectStatus";
import { ActivityTab, FilesTab, MapTab, TasksTab, UpcomingTasks } from "./ProjectTabs";
import { Tabs } from "@/components/ui/controls";
import { ExportDialog } from "@/components/export/ExportDialog";
import { fill } from "@/lib/i18n/fill";
import { dmy, projectDescription, projectName, taskCounts } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { localText, shortDate } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useMemberName, useWorkspace } from "@/lib/workspace-store";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";

export const PRIORITY_TONE = { critical: "danger", high: "accent" };
const TABS = ["overview", "records", "map", "tasks", "files", "activity", "members"];


// Бюджет с разделителями тысяч без Intl — одинаково на сервере и в браузере
const money = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// Название проекта в шапке: у созданных пользователем проектов оно есть только в браузере
export function ProjectCrumb({ id, root, tpl }) {
  const { projects } = useProjects();
  const p = projects.find((x) => x.id === id);
  return (
    <>
      <span className="font-normal text-muted">{root} / </span>
      {p ? projectName(p, tpl) : "…"}
    </>
  );
}

// Показывает «Загрузка…» или «Не найден», пока проект не нашёлся в хранилище
export function useProjectOrStatus(id, t, lang) {
  const { projects, ready } = useProjects();
  const p = projects.find((x) => x.id === id);
  if (p) return { p };
  if (!ready) return { status: <p className="m-0 p-4 text-muted">{t.loading}</p> };
  return {
    status: (
      <div className="p-4">
        <Panel title={t.notFound}>
          <p className="m-0 mb-3 text-muted">{t.notFoundText}</p>
          <Link href={`/${lang}/projects`} className="gn-btn">
            {t.backToList}
          </Link>
        </Panel>
      </div>
    ),
  };
}

export function ProjectView({ id, lang, t, tp, tm, types, tmap, tlib, tx }) {
  const nameOf = useMemberName(tm);
  const { records: allRecords } = useRecords();
  const router = useRouter();
  // ?tab=tasks — открыть нужную вкладку (ссылки из поиска)
  const params = useSearchParams();
  const [tab, setTab] = useState(() => (TABS.includes(params.get("tab")) ? params.get("tab") : "overview"));
  const [exporting, setExporting] = useState(false);
  const { update } = useProjects();
  const areas = useProjectAreas();
  const { p, status } = useProjectOrStatus(id, t, lang);
  if (!p) return status;
  const area = areas.get(p.id) ?? null;

  const setTasks = (taskList) => update(p.id, { taskList, tasks: taskCounts(taskList) });
  const setFiles = (files) => update(p.id, { files });

  const name = projectName(p, tp.projectTpl);
  const description = projectDescription(p, tp.description);
  const own = allRecords.filter((r) => r.project === p.id).sort((a, b) => b.date.localeCompare(a.date));
  const samples = own.reduce((s, r) => s + r.samples.length, 0);
  const counts = { records: own.length, tasks: p.tasks.total, files: (p.files ?? []).length, members: p.members.length };

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="m-0 text-xl font-semibold">{name}</h1>
          <ProjectStatus p={p} tp={tp} t={t} />
          <Tag tone={PRIORITY_TONE[p.priority]}>{tp.priorities[p.priority]}</Tag>
          <span className="flex-1" />
          <Link href={`/${lang}/projects/${p.id}/edit`} className="gn-btn hover:no-underline">
            {t.edit}
          </Link>
          <button type="button" className="gn-btn" onClick={() => setExporting(true)}>
            {t.export} <span aria-hidden="true">▾</span>
          </button>
          {exporting && (
            <ExportDialog
              kind="project"
              lang={lang}
              tx={tx}
              target={p}
              records={own}
              area={area}
              ctx={{ types, nameOf, projectLabel: () => name }}
              title={name}
              subtitle={[tp.categories[p.category], `${p.start ?? "—"} — ${p.end ?? "—"}`].join(" · ")}
              name={name}
              raw={{ project: p, area, records: own }}
              onClose={() => setExporting(false)}
            />
          )}
          <Link
            href={`/${lang}/records/new?project=${p.id}`}
            className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
          >
            + {t.newRecord}
          </Link>
        </div>
        <Tabs
          label={name}
          value={tab}
          onChange={setTab}
          items={TABS.map((x) => ({ id: x, label: t.tabs[x], count: counts[x] }))}
        />
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          {tab === "overview" && (
            <>
              <Panel title={t.descriptionTitle}>
                <p className={`m-0 whitespace-pre-line ${description ? "" : "text-muted"}`}>
                  {description || t.noDescription}
                </p>
              </Panel>
              <Panel
                title={t.recentRecords}
                action={
                  own.length > 0 && (
                    <button type="button" className="gn-btn gn-btn-sm" onClick={() => setTab("records")}>
                      {t.allRecords}
                    </button>
                  )
                }
              >
                {own.length ? (
                  <ul className="m-0 list-none p-0">
                    {own.slice(0, 4).map((r) => (
                      <li key={r.id} className="flex gap-3 border-t border-divider py-[7px]">
                        <Link href={`/${lang}/records/${r.id}`} className="font-semibold text-text">
                          {r.id}
                        </Link>
                        <span className="min-w-0 flex-1 truncate">
                          {types[r.type]}
                          {r.rock && <span className="text-muted"> · {localText(r.rock, lang)}</span>}
                        </span>
                        <span className="text-muted">{shortDate(r.date)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0 border-t border-divider pt-2 text-muted">{t.noRecords}</p>
                )}
              </Panel>
              <UpcomingTasks p={p} lang={lang} t={t} tp={tp} tm={tm} onShowAll={() => setTab("tasks")} />
            </>
          )}

          {tab === "records" && <RecordsTable records={own} t={t} types={types} lang={lang} />}

          {tab === "map" && <MapTab records={own} projectId={p.id} area={area} profiles={p.profiles} lang={lang} t={t} types={types} tmap={tmap} />}

          {tab === "tasks" && <TasksTab p={p} lang={lang} t={t} tm={tm} onChange={setTasks} />}

          {tab === "files" && <FilesTab p={p} records={own} lang={lang} t={t} tm={tm} tlib={tlib} onChange={setFiles} />}

          {tab === "activity" && <ActivityTab p={p} records={own} lang={lang} t={t} tp={tp} tm={tm} types={types} />}

          {tab === "members" && <MembersList members={p.members} t={t} tm={tm} />}
        </div>

        <aside className="flex w-full flex-none flex-col gap-3 lg:w-[300px]">
          <Panel title={t.about}>
            <dl className="m-0">
              <Fact label={t.dates}>
                {dmy(p.start)} — {dmy(p.end)}
              </Fact>
              <Fact label={t.category}>{tp.categories[p.category] ?? "—"}</Fact>
              <Fact label={t.budget}>{p.budget ? fill(t.budgetValue, { n: money(p.budget) }) : <span className="text-muted">{t.noBudget}</span>}</Fact>
              <Fact label={t.lead}>{leadName(p.members, nameOf) ?? "—"}</Fact>
              <Fact label={tm.member}>{p.members.length}</Fact>
            </dl>
          </Panel>
          <Panel
            title={t.mapTitle}
            action={
              <button type="button" className="gn-btn gn-btn-sm" onClick={() => setTab("map")}>
                {t.tabs.map}
              </button>
            }
          >
            {own.some((r) => r.coords) || area ? (
              <MiniMap records={own} project={p.id} area={area} height={170} labels={miniLabels(tmap, t.mapTitle)} onSelect={(rid) => router.push(`/${lang}/records/${rid}`)} />
            ) : (
              <div className="gn-placeholder h-40 px-4 text-center">{t.mapEmpty}</div>
            )}
          </Panel>
          <Panel title={t.summary}>
            <ul className="m-0 list-none p-0">
              <SummaryRow label={t.stations} value={p.stations} />
              <SummaryRow label={t.measures} value={p.measures} />
              <SummaryRow label={t.samples} value={samples} />
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function leadName(members, nameOf) {
  const lead = members.find((m) => m.role === "lead");
  return lead ? nameOf(lead.id) : null;
}

function Fact({ label, children }) {
  return (
    <div className="flex gap-3 border-t border-divider py-[7px]">
      <dt className="flex-1 text-muted">{label}</dt>
      <dd className="m-0 text-right">{children}</dd>
    </div>
  );
}

function SummaryRow({ label, value }) {
  return (
    <li className="flex justify-between border-t border-divider py-[7px]">
      <span>{label}</span>
      <span className="text-muted">{value}</span>
    </li>
  );
}

function RecordsTable({ records, t, types, lang }) {
  const [cf] = useCoordFormat();
  if (!records.length) {
    return (
      <Panel>
        <p className="m-0 py-6 text-center text-muted">{t.noRecords}</p>
      </Panel>
    );
  }
  return (
    <section className="gn-panel overflow-x-auto">
      <table className="gn-table">
        <thead>
          <tr>
            {["id", "date", "type", "rock", "coords"].map((c) => (
              <th key={c} scope="col" className="border-t-0">
                {t.cols[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.id} className="cursor-default">
              <td className="font-semibold whitespace-nowrap">
                <Link href={`/${lang}/records/${r.id}`} className="text-text">
                  {r.id}
                </Link>
              </td>
              <td className="whitespace-nowrap">{shortDate(r.date)}</td>
              <td>{types[r.type]}</td>
              <td>{localText(r.rock, lang) || "—"}</td>
              <td className="whitespace-nowrap text-muted">
                {r.coords ? coordText(r.coords.lat, r.coords.lon, cf) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function MembersList({ members, t, tm }) {
  const { team } = useWorkspace();
  const nameOf = useMemberName(tm);
  if (!members.length) {
    return (
      <Panel>
        <p className="m-0 py-6 text-center text-muted">{t.noMembers}</p>
      </Panel>
    );
  }
  return (
    <Panel>
      <ul className="m-0 list-none p-0">
        {members.map((m) => {
          const person = team.find((x) => x.id === m.id);
          return (
            <li key={m.id} className="flex items-center gap-2.5 border-t border-divider py-2 first:border-t-0">
              <span aria-hidden="true" className="inline-block size-7 flex-none rounded-full bg-border" />
              <span className="min-w-0 flex-1">
                <b>{nameOf(m.id)}</b>
                {person?.me && <span className="text-muted"> · {tm.you}</span>}
                {person && <span className="text-muted"> · {tm.roles[person.role]}</span>}
              </span>
              <Tag tone={m.role === "lead" ? "accent" : undefined}>{t.roles[m.role]}</Tag>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
