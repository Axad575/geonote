"use client";

import { useMemo, useState } from "react";
import { recordOutsideArea } from "@/lib/area";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { ME, localText, measurementText } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useMemberName } from "@/lib/workspace-store";
import { TMA_TYPES, byDateDesc } from "./data";
import { ICONS, Icon, OfflineBanner, RecordRow, TmaTabs, shiftDay, useToday } from "./parts";

const haystack = (r, lang) =>
  [r.id, localText(r.rock, lang), localText(r.summary, lang), localText(r.place, lang), ...(r.measurements ?? []).map(measurementText)].join(" ").toLowerCase();

export function TmaRecords({ lang, t, types, projectTpl, tm }) {
  const { records } = useRecords();
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const memberName = useMemberName(tm);
  const today = useToday();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [type, setType] = useState("");
  const [mine, setMine] = useState(false);
  const [week, setWeek] = useState(false);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const from = week && today ? shiftDay(today, -6) : null;
    const list = records
      .filter((r) => (!project || r.project === project) && (!type || r.type === type) && (!mine || r.author === ME))
      .filter((r) => !from || r.date.slice(0, 10) >= from)
      .filter((r) => !needle || haystack(r, lang).includes(needle))
      .sort(byDateDesc);
    const out = [];
    for (const r of list) {
      const day = r.date.slice(0, 10);
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1).items.push(r);
    }
    return out;
  }, [records, q, project, type, mine, week, today, lang]);

  const dayLabel = (day) => {
    if (today && day === today) return t.today;
    if (today && day === shiftDay(today, -1)) return t.yesterday;
    return `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
  };
  // «Имя Фамилия» → «Имя Ф.»
  const short = (id) => {
    const full = memberName(id);
    const [a, b] = full.split(" ");
    return b && /^\p{L}/u.test(a) && /^\p{L}/u.test(b) ? `${a} ${b[0]}.` : full;
  };

  return (
    <>
      <main className="tma-main">
        <OfflineBanner text={t.offline} />
        <label className="relative block">
          <Icon d={ICONS.search} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" className="tma-input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} />
        </label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5">
          <select className={`tma-chip ${project ? "tma-chip--on" : ""}`} value={project} onChange={(e) => setProject(e.target.value)} aria-label={t.project}>
            <option value="">{t.allProjects}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectName(p, projectTpl)}
              </option>
            ))}
          </select>
          <select className={`tma-chip ${type ? "tma-chip--on" : ""}`} value={type} onChange={(e) => setType(e.target.value)} aria-label={t.allTypes}>
            <option value="">{t.allTypes}</option>
            {[...TMA_TYPES, "route"].map((x) => (
              <option key={x} value={x}>
                {types[x]}
              </option>
            ))}
          </select>
          <button type="button" className="tma-chip" aria-pressed={mine} onClick={() => setMine((v) => !v)}>
            {t.mine}
          </button>
          <button type="button" className="tma-chip" aria-pressed={week} onClick={() => setWeek((v) => !v)}>
            {t.week}
          </button>
        </div>

        {groups.length === 0 && <p className="m-0 py-6 text-center text-muted">{t.nothing}</p>}
        {groups.map((g) => (
          <section key={g.day} className="flex flex-col gap-2">
            <h2 className="tma-h2">
              {dayLabel(g.day)} · {g.items.length}
            </h2>
            <div className="tma-card tma-card--list">
              {g.items.map((r) => (
                <RecordRow
                  key={r.id}
                  r={r}
                  lang={lang}
                  types={types}
                  href={`/${lang}/tg/records/${encodeURIComponent(r.id)}`}
                  meta={
                    <>
                      <span className="truncate">{short(r.author)}</span>
                      {r.draft && <span className="tma-pill tma-pill--neutral">{t.draft}</span>}
                      {recordOutsideArea(r, areas.get(r.project)) && <span className="tma-pill tma-pill--danger">{t.outArea}</span>}
                    </>
                  }
                />
              ))}
            </div>
          </section>
        ))}
      </main>
      <TmaTabs lang={lang} t={t} />
    </>
  );
}
