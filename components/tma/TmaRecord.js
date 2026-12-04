"use client";

import { useRouter } from "next/navigation";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { PhotoThumb } from "@/components/records/Photos";
import { Stereonet } from "@/components/records/Stereonet";
import { recordOutsideArea } from "@/lib/area";
import { useCoordFormat } from "@/lib/coord-format-store";
import { TYPE_COLORS, coordText } from "@/lib/geo";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { fullDate, localText, measurementText, recordRocks } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useMemberName } from "@/lib/workspace-store";
import { TmaTitle, useBackButton, useMainButton, useOpenLink, useSecondaryButton } from "./TmaProvider";

// Текст для отправки точки в чат
function shareText(r, typeName, project, lang) {
  const lines = [`${r.id} · ${typeName}${project ? ` · ${project}` : ""}`];
  if (r.coords) lines.push(`${r.coords.lat.toFixed(5)}, ${r.coords.lon.toFixed(5)}${r.coords.acc != null ? ` ±${r.coords.acc} м` : ""}`);
  const rock = localText(r.rock, lang);
  if (rock) lines.push(rock);
  if (r.measurements?.length) lines.push(r.measurements.map(measurementText).join(" · "));
  const summary = localText(r.summary, lang);
  if (summary) lines.push(summary);
  return lines.join("\n");
}

export function TmaRecord({ id, lang, t, types, projectTpl, tm, tmap, tr }) {
  const router = useRouter();
  const { records, ready } = useRecords();
  const r = records.find((x) => x.id === id);
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const memberName = useMemberName(tm);
  const [fmt] = useCoordFormat();
  const openLink = useOpenLink();
  const base = `/${lang}/tg`;

  const p = r && projects.find((x) => x.id === r.project);
  const pName = p ? projectName(p, projectTpl) : "";
  const typeName = r ? types[r.type] ?? r.type : "";

  function share() {
    const url = r.coords ? `https://www.openstreetmap.org/?mlat=${r.coords.lat}&mlon=${r.coords.lon}#map=16/${r.coords.lat}/${r.coords.lon}` : "https://geonote.uz";
    openLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText(r, typeName, pName, lang))}`);
  }

  useBackButton();
  const finish = () => router.push(`${base}/new?draft=${encodeURIComponent(r.id)}`);
  useMainButton(r ? (r.draft ? { text: t.finish, onClick: finish } : { text: t.share, onClick: share }) : null);
  useSecondaryButton(
    r ? (r.draft ? { text: t.share, onClick: share } : r.coords ? { text: t.onMap, onClick: () => router.push(`${base}/map?record=${encodeURIComponent(r.id)}`) } : null) : null
  );

  if (!r) {
    return <p className="m-0 p-4 text-muted">{ready ? t.notFound : "…"}</p>;
  }

  const area = areas.get(r.project);
  const outside = recordOutsideArea(r, area);
  const rocks = recordRocks(r).filter((x) => localText(x.name, lang));
  const summary = localText(r.summary, lang);

  return (
    <main className="tma-main">
      <TmaTitle title={r.id} />
      <div className="-mt-1 truncate text-[13px] text-muted">
        {typeName}
        {pName && ` · ${pName}`}
        {r.draft && <span className="tma-pill tma-pill--neutral ml-2">{t.draft}</span>}
      </div>

      {r.coords && (
        <div className="relative">
          <MiniMap records={[r]} area={area} highlight={r.id} height={160} labels={miniLabels(tmap, t.mapLabel)} className="!rounded-[14px]" />
          {area && (
            <span className={`tma-pill pointer-events-none absolute bottom-2.5 left-2.5 z-[500] ${outside ? "tma-pill--danger" : "tma-pill--ok"}`}>
              {outside ? t.outArea : t.inArea}
            </span>
          )}
        </div>
      )}

      <section className="tma-card grid grid-cols-2 gap-x-3.5 gap-y-3">
        <div className="min-w-0">
          <span className="text-[12px] text-muted">{t.coords}</span>
          <b className="block break-words font-mono text-[14px]">{r.coords ? coordText(r.coords.lat, r.coords.lon, fmt) : "—"}</b>
        </div>
        <div>
          <span className="text-[12px] text-muted">{t.altAcc}</span>
          <b className="block">
            {r.coords?.alt != null ? `${r.coords.alt} м` : "—"} · {r.coords?.acc != null ? `±${r.coords.acc} м` : "—"}
          </b>
        </div>
        <div>
          <span className="text-[12px] text-muted">{t.time}</span>
          <b className="block">{fullDate(r.date)}</b>
        </div>
        <div className="min-w-0">
          <span className="text-[12px] text-muted">{t.author}</span>
          <b className="block truncate">{memberName(r.author)}</b>
        </div>
      </section>

      {r.measurements?.length > 0 && (
        <section className="tma-card flex items-center gap-3.5">
          <div className="shrink-0">
            <Stereonet measurements={r.measurements} size={100} label={t.stereonet} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 className="tma-h2">{t.measurements}</h2>
            {r.measurements.slice(0, 6).map((m) => (
              <div key={m.id} className="flex items-center gap-2 font-mono font-semibold">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: m.el.startsWith("J") ? TYPE_COLORS.attitude : TYPE_COLORS.outcrop }} />
                {measurementText(m)}
              </div>
            ))}
            {r.measurements.length > 6 && <span className="text-[12px] text-muted">+{r.measurements.length - 6}</span>}
          </div>
        </section>
      )}

      {rocks.length > 0 && (
        <section className="tma-card flex flex-col gap-1">
          <h2 className="tma-h2">{t.rock}</h2>
          {rocks.map((x) => (
            <div key={x.id}>
              {localText(x.name, lang)}
              {x.share != null && <span className="text-muted"> · {x.share}%</span>}
            </div>
          ))}
        </section>
      )}

      {summary && <section className="tma-card whitespace-pre-line text-[14px]">{summary}</section>}

      {r.photos?.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="tma-h2">
            {t.photos} · {r.photos.length}
          </h2>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
            {r.photos.map((ph) => (
              <div key={ph.id} className="w-[88px] shrink-0">
                <PhotoThumb photo={ph} alt={ph.caption || ""} fallback={tr.photo} className="h-[88px] rounded-[10px]" />
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
