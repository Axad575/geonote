"use client";

import { fill } from "@/lib/i18n/fill";
import { progressOf, projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { useRecords } from "@/lib/records-store";
import { ICONS, Icon, TmaTabs } from "./parts";
import { useOpenLink } from "./TmaProvider";

// Проекты (первая версия): список с прогрессом задач и числом точек.
// Страница проекта (обзор, задачи) — в следующем обновлении мини-приложения.
export function TmaProjects({ lang, t, projectTpl, statuses }) {
  const { projects } = useProjects();
  const { records } = useRecords();
  const openLink = useOpenLink();
  const count = (id) => records.filter((r) => r.project === id).length;

  return (
    <>
      <main className="tma-main">
        {projects.length === 0 ? (
          <p className="m-0 py-6 text-center text-muted">{t.projectsEmpty}</p>
        ) : (
          <section className="tma-card tma-card--list">
            {projects.map((p) => (
              <div key={p.id} className="tma-li flex-col !items-stretch gap-1.5">
                <div className="flex items-center gap-2">
                  <b className="min-w-0 flex-1 truncate">{projectName(p, projectTpl)}</b>
                  {statuses?.[p.status] && <span className="tma-pill tma-pill--neutral">{statuses[p.status]}</span>}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-divider">
                  <i className="block h-full bg-accent" style={{ width: `${progressOf(p)}%` }} />
                </div>
                <div className="flex gap-3 text-[12px] text-muted">
                  <span>{fill(t.tasks, { done: p.tasks.done, total: p.tasks.total })}</span>
                  <span>{fill(t.stations, { n: count(p.id) })}</span>
                </div>
              </div>
            ))}
          </section>
        )}
        <p className="m-0 text-[13px] text-muted">{t.soon}</p>
        <button type="button" className="tma-btn" onClick={() => openLink(`${window.location.origin}/${lang}/projects`)}>
          <Icon d={ICONS.external} />
          {t.openFull}
        </button>
      </main>
      <TmaTabs lang={lang} t={t} />
    </>
  );
}
