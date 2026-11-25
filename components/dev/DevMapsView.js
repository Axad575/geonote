"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { FilterSelect } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { RowMenu } from "./RowMenu";

// Все точки и слои системы на одной карте + реестр импортированных слоёв и своих подложек.
// points — записи с coords (+ projectName, orgName); layers — слои с data; maps — XYZ-подложки.
// t — dict.dev.maps, tmap — dict.map
export function DevMapsView({ lang, t, tmap, points, layers: initialLayers, maps: initialMaps, projects }) {
  const router = useRouter();
  const [layers, setLayers] = useState(initialLayers.map((l) => ({ ...l, visible: true })));
  const [maps, setMaps] = useState(initialMaps);
  const [project, setProject] = useState("");
  const [selected, setSelected] = useState(null);

  const date = (iso) => new Date(iso).toLocaleDateString(lang);
  const shownPoints = useMemo(() => points.filter((r) => !project || r.project === project), [points, project]);
  const shownLayers = useMemo(() => layers.filter((l) => l.visible && (!project || l.project === project)), [layers, project]);
  const sel = points.find((r) => r.id === selected);

  return (
    <main className="flex flex-col gap-3 p-4">
      <PageHeader
        title={t.title}
        meta={fill(t.meta, { points: points.length, layers: layers.length, maps: maps.length })}
        actions={
          <FilterSelect
            label={t.anyProject}
            value={project}
            onChange={setProject}
            options={[{ value: "", label: t.anyProject }, ...Object.entries(projects).map(([value, label]) => ({ value, label }))]}
          />
        }
      />

      <Panel title={fill(t.mapTitle, { n: shownPoints.length })}>
        <MiniMap
          records={shownPoints}
          layers={shownLayers}
          highlight={selected}
          onSelect={setSelected}
          height={420}
          fitKey={`${project}|${shownPoints.length}`}
          labels={miniLabels(tmap, t.title)}
        />
        <p className="m-0 mt-2 min-h-5 text-muted" role="status">
          {sel ? (
            <>
              <b className="text-text">{sel.id}</b> · {sel.projectName} · {sel.orgName} ·{" "}
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-link" onClick={() => router.push(`/${lang}/dev/projects/${sel.project}`)}>
                {t.openProject}
              </button>
            </>
          ) : (
            t.pickHint
          )}
        </p>
      </Panel>

      <section className="gn-panel">
        <h2 className="m-0 p-3 text-[13px] font-semibold">{fill(t.layersTitle, { n: layers.length })}</h2>
        {layers.length === 0 ? (
          <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
        ) : (
          <table className="gn-table">
            <thead>
              <tr>
                <th className="w-10">
                  <span className="sr-only">{t.onMap}</span>
                </th>
                <th>{t.cols.name}</th>
                <th>{t.cols.format}</th>
                <th>{t.cols.project}</th>
                <th className="max-xl:hidden">{t.cols.author}</th>
                <th className="text-right">{t.cols.objects}</th>
                <th>{t.cols.date}</th>
                <th className="w-12">
                  <span className="sr-only">{t.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {layers.map((l) => (
                <tr key={l.id} className="!cursor-default">
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${t.onMap}: ${l.name}`}
                      checked={l.visible}
                      onChange={() => setLayers((list) => list.map((x) => (x.id === l.id ? { ...x, visible: !x.visible } : x)))}
                    />
                  </td>
                  <td>
                    <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ background: l.color }} aria-hidden="true" />
                    <b>{l.name}</b>
                  </td>
                  <td>
                    <span className="gn-tag">{tmap.formats[l.format] ?? l.format}</span>
                  </td>
                  <td>
                    {l.projectName}
                    <span className="block text-muted">{l.orgName}</span>
                  </td>
                  <td className="max-xl:hidden">{l.authorName}</td>
                  <td className="text-right tabular-nums">{l.data?.features?.length ?? 0}</td>
                  <td className="whitespace-nowrap">{date(l.createdAt)}</td>
                  <td>
                    <RowMenu
                      label={t.actions}
                      items={[{ label: t.remove, danger: true, onClick: () => setLayers((list) => list.filter((x) => x.id !== l.id)) }]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="gn-panel">
        <h2 className="m-0 p-3 text-[13px] font-semibold">{fill(t.mapsTitle, { n: maps.length })}</h2>
        {maps.length === 0 ? (
          <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
        ) : (
          <table className="gn-table">
            <thead>
              <tr>
                <th>{t.cols.name}</th>
                <th>{t.cols.source}</th>
                <th>{t.cols.access}</th>
                <th className="max-xl:hidden">{t.cols.author}</th>
                <th>{t.cols.zoom}</th>
                <th>{t.cols.date}</th>
                <th className="w-12">
                  <span className="sr-only">{t.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {maps.map((m) => (
                <tr key={m.id} className="!cursor-default">
                  <td>
                    <b>{m.name}</b>
                  </td>
                  <td className="text-muted">{m.host}</td>
                  <td>{m.scope === "personal" ? tmap.mapPersonal : fill(tmap.mapProject, { name: m.projectName })}</td>
                  <td className="max-xl:hidden">{m.authorName}</td>
                  <td className="whitespace-nowrap tabular-nums">
                    {m.minZoom}–{m.maxZoom}
                  </td>
                  <td className="whitespace-nowrap">{date(m.createdAt)}</td>
                  <td>
                    <RowMenu
                      label={t.actions}
                      items={[{ label: t.remove, danger: true, onClick: () => setMaps((list) => list.filter((x) => x.id !== m.id)) }]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
