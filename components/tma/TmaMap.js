"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { useRecords } from "@/lib/records-store";
import { TmaTabs } from "./parts";

// Карта точек (первая версия): проект → точки и район работ; касание точки — карточка записи.
// ?record=GN-0142 — выделить точку. Слои и подложки проекта — в следующем обновлении.
export function TmaMap({ lang, t, tmap, projectTpl }) {
  const router = useRouter();
  const params = useSearchParams();
  const highlight = params.get("record");
  const { records } = useRecords();
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const initial = highlight ? records.find((r) => r.id === highlight)?.project ?? "" : "";
  const [project, setProject] = useState(initial);

  const shown = records.filter((r) => r.coords && (!project || r.project === project));

  return (
    <>
      <main className="tma-main pb-3">
        <div className="flex items-center gap-2">
          <select className={`tma-chip ${project ? "tma-chip--on" : ""}`} value={project} onChange={(e) => setProject(e.target.value)} aria-label={t.project}>
            <option value="">{t.allProjects}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectName(p, projectTpl)}
              </option>
            ))}
          </select>
          <span className="ml-auto text-[13px] text-muted">{fill(t.pointsOnMap, { n: shown.length })}</span>
        </div>
        <MiniMap
          records={shown}
          area={project ? areas.get(project) : null}
          highlight={highlight}
          onSelect={(id) => router.push(`/${lang}/tg/records/${encodeURIComponent(id)}`)}
          height="calc(100dvh - 190px)"
          labels={miniLabels(tmap, t.mapLabel)}
          className="!rounded-[14px]"
        />
      </main>
      <TmaTabs lang={lang} t={t} />
    </>
  );
}
