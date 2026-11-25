"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader, Panel, ProgressBar, Tag } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Segmented, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { dm, progressOf as progress, projectDescription, projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { AreaShape } from "./AreaShape";

// Подпись силуэта района: «Район работ · 2,4 км²»
const areaTitle = (area, t, lang) => fill(t.areaShape, { n: new Intl.NumberFormat(lang, { maximumFractionDigits: area.km2 < 10 ? 2 : 1 }).format(area.km2) });

const STATUSES = ["active", "upcoming", "done", "archived"];
const PRIORITIES = ["low", "medium", "high", "critical"];
const PRIORITY_TONE = { critical: "danger", high: "accent" };
const TABS = ["all", "active", "upcoming", "done", "archived"];


// Порядок для сортировки «по обновлению»: чем меньше, тем свежее
const UNIT_HOURS = { minute: 1 / 60, hour: 1, day: 24, month: 720, year: 8760 };
const age = (p) => Math.abs(p.updated.value) * UNIT_HOURS[p.updated.unit];

function Avatars({ n, label }) {
  if (!n) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex" aria-label={label}>
      {Array.from({ length: Math.min(n, 4) }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`inline-block size-[22px] rounded-full border-2 border-surface bg-border ${i ? "-ml-1.5" : ""}`}
        />
      ))}
    </span>
  );
}

// Проекты берём из хранилища; подписи updatedLabel посчитаны заранее
export function ProjectsView({ lang, t, projectTpl }) {
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const [tab, setTab] = useState("all");
  const [view, setView] = useState("list");
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("updated");

  const name = (p) => projectName(p, projectTpl);
  const desc = (p) => projectDescription(p, t.description);

  const counts = useMemo(() => {
    const c = { all: projects.filter((p) => p.status !== "archived").length };
    for (const s of STATUSES) c[s] = projects.filter((p) => p.status === s).length;
    return c;
  }, [projects]);

  const visible = projects
    .filter((p) => (tab === "all" ? p.status !== "archived" : p.status === tab))
    .filter((p) => !priority || p.priority === priority)
    .filter((p) => !category || p.category === category)
    .filter((p) => {
      if (!query) return true;
      const q = query.toLowerCase();
      return `${name(p)} ${desc(p)}`.toLowerCase().includes(q);
    })
    .sort((a, b) =>
      sort === "name"
        ? name(a).localeCompare(name(b))
        : sort === "progress"
          ? progress(b) - progress(a)
          : age(a) - age(b)
    );

  const overdue = projects.reduce((s, p) => s + p.tasks.overdue, 0);
  const critical = projects.filter((p) => p.priority === "critical" && p.status !== "archived").length;
  const noMembers = projects.filter((p) => !p.members.length && p.status !== "archived").length;

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <PageHeader
          title={t.title}
          meta={counts.all}
          actions={
            <>
              <Segmented
                label={t.viewLabel}
                value={view}
                onChange={setView}
                items={["list", "kanban", "timeline"].map((id) => ({ id, label: t.views[id] }))}
              />
              <Link
                href={`/${lang}/projects/new`}
                className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
              >
                + {t.newProject}
              </Link>
            </>
          }
        />
        <Tabs
          label={t.title}
          value={tab}
          onChange={setTab}
          items={TABS.map((id) => ({ id, label: t.tabs[id], count: counts[id] }))}
        />
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 xl:flex-row">
        <section className="gn-panel w-full min-w-0 flex-1 p-0">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <SearchInput label={t.searchPlaceholder} value={query} onChange={setQuery} className="w-[260px]" />
            <FilterSelect
              label={t.priority}
              value={priority}
              onChange={setPriority}
              options={[{ value: "", label: t.allPriorities }, ...PRIORITIES.map((v) => ({ value: v, label: t.priorities[v] }))]}
            />
            <FilterSelect
              label={t.category}
              value={category}
              onChange={setCategory}
              options={[
                { value: "", label: t.allCategories },
                ...Object.entries(t.categories).map(([v, l]) => ({ value: v, label: l })),
              ]}
            />
            <span className="flex-1" />
            <FilterSelect
              label={t.sort}
              value={sort}
              onChange={setSort}
              options={Object.entries(t.sortOptions).map(([v, l]) => ({ value: v, label: l }))}
            />
          </div>

          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider px-3 py-8 text-center text-muted">{t.empty}</p>
          ) : view === "list" ? (
            <ul className="m-0 list-none p-0">
              {visible.map((p) => (
                <ProjectRow key={p.id} p={p} area={areas.get(p.id)} t={t} lang={lang} name={name(p)} desc={desc(p)} href={`/${lang}/projects/${p.id}`} />
              ))}
            </ul>
          ) : view === "kanban" ? (
            <Kanban projects={visible} areas={areas} t={t} name={name} lang={lang} />
          ) : (
            <Timeline projects={visible} t={t} name={name} lang={lang} />
          )}
        </section>

        <aside className="flex w-full flex-none flex-col gap-3 xl:w-[280px]">
          <Panel title={t.summary}>
            <ul className="m-0 list-none p-0">
              {["active", "upcoming", "done"].map((s) => (
                <SummaryRow key={s} label={t.tabs[s]} value={counts[s]} />
              ))}
            </ul>
          </Panel>
          <Panel title={t.attention}>
            <ul className="m-0 list-none p-0">
              <SummaryRow label={t.overdueTasks} value={overdue} warn />
              <SummaryRow label={t.criticalPriority} value={critical} warn />
              <SummaryRow label={t.noMembers} value={noMembers} warn />
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function SummaryRow({ label, value, warn }) {
  return (
    <li className="flex justify-between border-t border-divider py-[7px]">
      <span>{label}</span>
      <span className={warn && value ? "font-semibold text-danger" : "text-muted"}>{value}</span>
    </li>
  );
}

function dates(p, t) {
  if (p.status === "upcoming") return fill(t.startsOn, { date: dm(p.start) });
  return `${dm(p.start)} — ${dm(p.end)}`;
}

function ProjectRow({ p, area, t, lang, name, desc, href }) {
  return (
    <li className="grid gap-4 border-t border-divider px-4 py-3.5 md:grid-cols-[1fr_150px_110px_130px]">
      <div className="flex min-w-0 gap-3">
        {area && (
          <Link href={`${href}?tab=map`} className="flex-none self-start" tabIndex={-1}>
            <AreaShape geometry={area.geometry} size={44} title={areaTitle(area, t, lang)} />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href={href} className="font-semibold text-text">{name}</Link>
            <Tag tone={p.status === "active" ? "accent" : undefined}>{t.statuses[p.status]}</Tag>
            <Tag tone={PRIORITY_TONE[p.priority]}>{t.priorities[p.priority]}</Tag>
          </div>
          {desc && <p className="m-0 mt-0.5 line-clamp-2 text-muted">{desc}</p>}
          <p className="m-0 text-muted">
            {t.district} · {t.categories[p.category]} · {dates(p, t)}
          </p>
        </div>
      </div>

      <div>
        <span className="text-muted">{t.progress}</span>
        <ProgressBar value={progress(p)} />
        <span className="text-muted">
          {fill(t.tasks, p.tasks)}
          {p.tasks.overdue > 0 && (
            <span className="text-danger"> · {fill(t.overdue, { n: p.tasks.overdue })}</span>
          )}
        </span>
      </div>

      <div>
        <span className="text-muted">{t.data}</span>
        {p.stations ? (
          <>
            <br />
            {fill(t.stations, { n: p.stations })}
            <br />
            {fill(t.measures, { n: p.measures })}
          </>
        ) : (
          <>
            <br />—
          </>
        )}
      </div>

      <div>
        <Avatars n={p.members.length} label={fill(t.membersCount, { n: p.members.length })} />
        <br />
        <span className="text-muted">
          {p.status === "done" ? fill(t.closed, { date: dm(p.end) }) : fill(t.updated, { when: p.updatedLabel })}
        </span>
      </div>
    </li>
  );
}

function Kanban({ projects, areas, t, name, lang }) {
  const columns = STATUSES.filter((s) => projects.some((p) => p.status === s));
  return (
    <div className="flex gap-3 overflow-x-auto border-t border-divider p-3">
      {columns.map((s) => (
        <section key={s} className="flex w-[240px] flex-none flex-col gap-2 rounded-panel bg-bg p-2">
          <h3 className="m-0 px-1 text-[13px] font-semibold">
            {t.statuses[s]} <span className="font-normal text-muted">{projects.filter((p) => p.status === s).length}</span>
          </h3>
          {projects
            .filter((p) => p.status === s)
            .map((p) => (
              <article key={p.id} className="gn-panel p-3">
                <div className="flex items-center gap-1.5">
                  <Link href={`/${lang}/projects/${p.id}`} className="flex-1 font-semibold text-text">{name(p)}</Link>
                  {areas.has(p.id) && <AreaShape geometry={areas.get(p.id).geometry} size={28} title={areaTitle(areas.get(p.id), t, lang)} />}
                  <Tag tone={PRIORITY_TONE[p.priority]}>{t.priorities[p.priority]}</Tag>
                </div>
                <p className="m-0 mt-0.5 text-muted">{t.categories[p.category]} · {dates(p, t)}</p>
                <ProgressBar value={progress(p)} />
                <div className="flex items-center justify-between">
                  <span className="text-muted">{fill(t.tasks, p.tasks)}</span>
                  <Avatars n={p.members.length} label={fill(t.membersCount, { n: p.members.length })} />
                </div>
              </article>
            ))}
        </section>
      ))}
    </div>
  );
}

function Timeline({ projects, t, name, lang }) {
  const day = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const min = Math.min(...projects.map((p) => day(p.start)));
  const max = Math.max(...projects.map((p) => day(p.end)));

  // Подписи месяцев по оси
  const months = [];
  const d = new Date(min);
  d.setUTCDate(1);
  while (d.getTime() <= max) {
    months.push({ t: d.getTime(), label: `${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCFullYear()).slice(2)}` });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  const pos = (ms) => ((ms - min) / (max - min || 1)) * 100;

  return (
    <div className="overflow-x-auto border-t border-divider">
      <div className="min-w-[640px] p-3">
        <div className="relative ml-[120px] h-5 text-[11px] text-muted">
          {months.map((m) =>
            m.t >= min ? (
              <span key={m.t} className="absolute -translate-x-1/2" style={{ left: `${pos(m.t)}%` }}>
                {m.label}
              </span>
            ) : null
          )}
        </div>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {projects.map((p) => {
            const left = pos(day(p.start));
            const width = Math.max(pos(day(p.end)) - left, 1);
            return (
              <li key={p.id} className="flex items-center">
                <Link href={`/${lang}/projects/${p.id}`} className="w-[120px] flex-none truncate pr-2 font-semibold text-text">
                  {name(p)}
                </Link>
                <div className="relative h-6 flex-1 rounded-[4px] bg-bg">
                  {/* Полоса тоже ведёт в проект; для клавиатуры достаточно ссылки-названия */}
                  <Link
                    href={`/${lang}/projects/${p.id}`}
                    tabIndex={-1}
                    aria-hidden="true"
                    className={`absolute top-0 block h-full overflow-hidden rounded-[4px] hover:brightness-110 hover:outline-2 hover:outline-accent ${
                      p.status === "active" ? "bg-accent" : "bg-border"
                    }`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${name(p)}: ${dm(p.start)} — ${dm(p.end)}`}
                  >
                    <div className="h-full bg-black/15" style={{ width: `${progress(p)}%` }} />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
