"use client";

import Link from "next/link";
import { useMemberName } from "@/lib/workspace-store";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { FilterSelect, SearchInput, Segmented, Tabs } from "@/components/ui/controls";
import { recordOutsideArea } from "@/lib/area";
import { ExportDialog } from "@/components/export/ExportDialog";
import { fill } from "@/lib/i18n/fill";
import { useProjectAreas } from "@/lib/projects-store";
import { ME, coordsText, localText, measurementText, rockText, shortDate } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { PhotoThumb } from "./Photos";
import { useProjectLabel } from "./RecordView";
import { useCoordFormat } from "@/lib/coord-format-store";
import { isRoute, pointLabel, routeLabel, routeLive } from "@/lib/routes";
import { useNow } from "@/lib/use-now";
import { useAutoRefresh } from "@/lib/api/client";
import { LiveBadge } from "./LiveRoute";

const TAB_FILTERS = {
  all: () => true,
  mine: (r) => r.author === ME,
  drafts: (r) => r.draft,
  unsynced: (r) => r.unsynced,
  favorites: (r) => r.favorite,
};

// t — словарь records, tr — словарь record, types — названия типов,
// tp — словарь projects + projectTpl, tm — словарь команды (имена участников)
export function RecordsView({ lang, t, tr, types, tp, tm, tmap, tx }) {
  const nameOf = useMemberName(tm);
  const [exporting, setExporting] = useState(false);
  const { records: all } = useRecords();
  const records = useMemo(() => [...all].sort((a, b) => b.date.localeCompare(a.date)), [all]);
  const projectName = useProjectLabel(tp, tr);
  // Записи с точкой вне района работ своего проекта
  const areas = useProjectAreas();
  const outside = useMemo(() => new Set(records.filter((r) => recordOutsideArea(r, areas.get(r.project))).map((r) => r.id)), [records, areas]);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("");
  const [type, setType] = useState("");
  const [routeId, setRouteId] = useState("");
  const [view, setView] = useState("table");
  const [selectedId, setSelectedId] = useState(records[0]?.id);

  const projects = useMemo(() => [...new Set(records.map((r) => r.project).filter(Boolean))].sort(), [records]);
  // Маршруты (для фильтра) и подпись маршрута у записи: «М-7» / «М-7 · Т-2»
  const routes = useMemo(() => records.filter((r) => isRoute(r) && (!project || r.project === project)), [records, project]);
  const routeTag = useMemo(() => {
    const byId = new Map(records.filter(isRoute).map((r) => [r.id, r]));
    return (r) => {
      if (isRoute(r)) return r.routeNo || null;
      const parent = r.routeId && byId.get(r.routeId);
      return parent ? `${routeLabel(parent)} · ${pointLabel(r.routePoint, tr)}` : null;
    };
  }, [records, tr]);

  // Идущие маршруты: метка «Идёт запись», данные обновляются чаще
  const now = useNow(15000);
  const liveOf = (r) => (isRoute(r) ? routeLive(r, now) : null);
  useAutoRefresh("records-live", routes.some((r) => routeLive(r, now)) ? 10000 : 0);

  const counts = useMemo(
    () => Object.fromEntries(Object.entries(TAB_FILTERS).map(([k, f]) => [k, records.filter(f).length])),
    [records]
  );

  const visible = records.filter((r) => {
    if (!TAB_FILTERS[tab](r)) return false;
    if (project && r.project !== project) return false;
    if (type && r.type !== type) return false;
    // Фильтр по маршруту: сам маршрут и его точки
    if (routeId && r.id !== routeId && r.routeId !== routeId) return false;
    if (query) {
      const q = query.toLowerCase();
      const hay = `${r.id} ${rockText(r, t, lang)} ${types[r.type]} ${routeTag(r) ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const selected = visible.find((r) => r.id === selectedId) ?? visible[0];

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <PageHeader
          title={t.title}
          meta={fill(t.summary, { n: records.length, p: projects.length })}
          actions={
            <>
              <button type="button" className="gn-btn">{t.import}</button>
              <button type="button" className="gn-btn" onClick={() => setExporting(true)} disabled={visible.length === 0}>
                {t.export} <span aria-hidden="true">▾</span>
              </button>
              <Link
                href={`/${lang}/records/new`}
                className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
              >
                + {t.newRecord}
              </Link>
            </>
          }
        />
        {exporting && (
          <ExportDialog
            kind="records"
            lang={lang}
            tx={tx}
            records={visible}
            ctx={{ types, nameOf, projectLabel: projectName }}
            name={`geonote-records-${visible.length}`}
            raw={{ records: visible }}
            onClose={() => setExporting(false)}
          />
        )}
        <Tabs
          label={t.title}
          value={tab}
          onChange={setTab}
          items={Object.keys(TAB_FILTERS).map((id) => ({
            id,
            label: t.tabs[id],
            count: id === "all" ? undefined : counts[id] || undefined,
          }))}
        />
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 xl:flex-row">
        <section className="gn-panel w-full min-w-0 flex-1 p-0">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <SearchInput label={t.searchPlaceholder} value={query} onChange={setQuery} className="w-[220px]" />
            <FilterSelect
              label={t.project}
              value={project}
              onChange={setProject}
              options={[{ value: "", label: t.allProjects }, ...projects.map((p) => ({ value: p, label: projectName(p) }))]}
            />
            <FilterSelect
              label={t.type}
              value={type}
              onChange={setType}
              options={[{ value: "", label: t.allTypes }, ...Object.entries(types).map(([v, l]) => ({ value: v, label: l }))]}
            />
            {routes.length > 0 && (
              <FilterSelect
                label={tr.route.partOf}
                value={routeId}
                onChange={setRouteId}
                options={[{ value: "", label: tr.route.allRoutes }, ...routes.map((r) => ({ value: r.id, label: `${routeLabel(r)} · ${r.id}` }))]}
              />
            )}
            <span className="flex-1" />
            <Segmented
              label={t.viewLabel}
              value={view}
              onChange={setView}
              items={[
                { id: "table", label: t.views.table },
                { id: "journal", label: t.views.journal },
                { id: "map", label: t.views.map },
              ]}
            />
          </div>

          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider px-3 py-8 text-center text-muted">{t.empty}</p>
          ) : view === "table" ? (
            <RecordsTable rows={visible} selected={selected} onSelect={setSelectedId} outside={outside} routeTag={routeTag} liveOf={liveOf} tr={tr} t={t} types={types} lang={lang} tm={tm} />
          ) : view === "journal" ? (
            <RecordsJournal rows={visible} selected={selected} onSelect={setSelectedId} t={t} types={types} lang={lang} projectName={projectName} />
          ) : (
            <RecordsMap rows={visible} selected={selected} onSelect={setSelectedId} t={t} tmap={tmap} />
          )}
        </section>

        {selected && <RecordDetail r={selected} t={t} types={types} lang={lang} tmap={tmap} onMap={() => setView("map")} />}
      </div>
    </div>
  );
}

function RecordsTable({ rows, selected, onSelect, outside, routeTag, liveOf, tr, t, types, lang, tm }) {
  const [cf] = useCoordFormat();
  const nameOf = useMemberName(tm);
  return (
    <div className="overflow-x-auto">
      <table className="gn-table min-w-[860px]">
        <thead>
          <tr>
            {["id", "date", "type", "coords", "rock", "measures", "samples", "photos", "author"].map((c) => (
              <th key={c} scope="col">{t.cols[c]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              aria-selected={selected?.id === r.id}
              onClick={() => onSelect(r.id)}
            >
              <td>
                <Link href={`/${lang}/records/${r.id}`} className="font-semibold text-text" onClick={(e) => e.stopPropagation()}>
                  {r.id}
                </Link>
                {r.draft && <span className="gn-tag ml-1.5">{t.draft}</span>}
                {r.unsynced && <span className="ml-1.5 text-danger" title={t.tabs.unsynced} aria-label={t.tabs.unsynced}>●</span>}
              </td>
              <td className="whitespace-nowrap">{shortDate(r.date)}</td>
              <td className="whitespace-nowrap">
                {types[r.type]}
                {routeTag(r) && <span className="gn-tag ml-1.5">{routeTag(r)}</span>}
                {liveOf?.(r) && <LiveBadge live={liveOf(r)} t={tr} className="ml-1.5" />}
              </td>
              <td className="whitespace-nowrap tabular-nums">
                {coordsText(r, t, lang, cf)}
                {outside.has(r.id) && (
                  <span className="gn-tag ml-1.5 border-danger text-danger" title={t.outsideTitle}>
                    {t.outsideTag}
                  </span>
                )}
              </td>
              <td>{rockText(r, t, lang)}</td>
              <td className="tabular-nums">{r.measurements.length}</td>
              <td className="tabular-nums">{r.samples.length}</td>
              <td className="tabular-nums">{r.photos.length}</td>
              <td className="whitespace-nowrap text-muted">{nameOf(r.author)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordsJournal({ rows, selected, onSelect, t, types, lang, projectName }) {
  const dayFmt = new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long" });
  const groups = [];
  for (const r of rows) {
    const day = r.date.slice(0, 10);
    const g = groups.at(-1);
    if (g?.day === day) g.items.push(r);
    else groups.push({ day, items: [r] });
  }

  return (
    <div>
      {groups.map((g) => (
        <section key={g.day} className="border-t border-divider px-3 py-2">
          <h3 className="m-0 mb-1 text-[13px] font-semibold capitalize">
            {dayFmt.format(new Date(`${g.day}T12:00`))}
          </h3>
          <ul className="m-0 list-none p-0">
            {g.items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  aria-pressed={selected?.id === r.id}
                  className={`flex w-full cursor-pointer items-baseline gap-3 rounded-[6px] border-0 px-2 py-1.5 text-left font-[inherit] text-text ${
                    selected?.id === r.id ? "bg-accent-soft" : "bg-transparent hover:bg-bg"
                  }`}
                >
                  <span className="w-12 flex-none tabular-nums text-muted">{r.date.slice(11, 16)}</span>
                  <span className="font-semibold">{r.id}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {types[r.type]} · {rockText(r, t, lang)} · {projectName(r.project)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Схема точек отфильтрованных записей; клик выбирает запись
function RecordsMap({ rows, selected, onSelect, t, tmap }) {
  const pts = rows.filter((r) => r.coords);
  if (!pts.length) return <p className="m-0 border-t border-divider px-3 py-8 text-center text-muted">{t.empty}</p>;
  return (
    <div className="border-t border-divider p-3">
      <MiniMap records={pts} highlight={selected?.id ?? null} onSelect={onSelect} height={520} labels={miniLabels(tmap, t.mapPlaceholder)} />
    </div>
  );
}

function RecordDetail({ r, t, types, lang, tmap, onMap }) {
  const [cf] = useCoordFormat();
  return (
    <aside className="gn-panel flex w-full flex-none flex-col gap-2 p-3 xl:sticky xl:top-16 xl:w-[300px]">
      <h2 className="m-0 text-[13px] font-semibold">
        {r.id} · {types[r.type]}
      </h2>
      {r.coords ? (
        <MiniMap records={[r]} project={r.project} highlight={r.id} height={140} fitKey={r.id} labels={miniLabels(tmap, `${r.id}`)} />
      ) : (
        <div className="gn-placeholder h-[120px]">—</div>
      )}

      <dl className="m-0 flex flex-col gap-2">
        <div>
          <dt className="text-muted">{t.cols.rock}</dt>
          <dd className="m-0">{rockText(r, t, lang)}</dd>
        </div>
        <div>
          <dt className="text-muted">{t.cols.measures}</dt>
          <dd className="m-0">{r.measurements.length ? r.measurements.map(measurementText).join(" · ") : t.noMeasurements}</dd>
        </div>
        <div>
          <dt className="text-muted">{t.cols.coords}</dt>
          <dd className="m-0 tabular-nums">{coordsText(r, t, lang, cf)}</dd>
        </div>
      </dl>

      {r.photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {r.photos.slice(0, 3).map((ph) => (
            <PhotoThumb key={ph.id} photo={ph} alt={localText(ph.caption, lang) || t.photo} fallback={localText(ph.caption, lang) || t.photo} className="h-[60px]" />
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <Link href={`/${lang}/records/${r.id}`} className="gn-btn gn-btn-primary flex-1 hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px]">
          {t.open}
        </Link>
        <button type="button" className="gn-btn flex-1" onClick={onMap} disabled={!r.coords}>
          {t.onMap}
        </button>
      </div>
    </aside>
  );
}
