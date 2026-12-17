"use client";

import Link from "next/link";
import { useMemberName } from "@/lib/workspace-store";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useState } from "react";
import { Panel, Tag } from "@/components/ui/Panel";
import { DocCover } from "@/components/library/DocCover";
import { ExportDialog } from "@/components/export/ExportDialog";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { docKey, useLibrary } from "@/lib/library-store";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { distanceToAreaM, pointInArea } from "@/lib/area";
import { completeness, distanceM, elementKind, fullDate, localText, recordRocks } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { memberName } from "@/lib/workspaces";
import { PhotoThumb, PhotoViewer } from "./Photos";
import { SketchThumb, SketchViewer } from "./Sketch";
import { Stereonet } from "./Stereonet";
import { AttitudeInfo, Lithology, MeasureStats, SamplesTable, WellInfo, samplesCaption } from "./TypeSections";
import { completenessKeys, layoutOf, needsTrueAz, samplesStats, trueAz } from "@/lib/record-types";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText, dms } from "@/lib/geo";
import { durationMin, durationText, isRoute, pointLabel, routeLabel, routeLine, routeLive, routePoints } from "@/lib/routes";
import { useAutoRefresh } from "@/lib/api/client";
import { useNow } from "@/lib/use-now";
import { LiveBadge, LiveRoutePanel } from "./LiveRoute";
import { distanceToPicket, picketText, profileLayers, profileProgress } from "@/lib/profiles";

// Расстояние для подписи: 120 м / 1,4 км
export function distanceText(m, t, lang) {
  if (m < 1000) return fill(t.meters, { n: Math.round(m) });
  const km = (m / 1000).toFixed(1);
  return fill(t.km, { n: lang === "en" ? km : km.replace(".", ",") });
}

export { memberName };
const byDateDesc = (a, b) => b.date.localeCompare(a.date);

// Название проекта записи по id из хранилища проектов
export function useProjectLabel(tp, t) {
  const { projects } = useProjects();
  return (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, tp.projectTpl) : t.noProject;
  };
}

// «Загрузка…» или «Не найдена», пока запись не нашлась в хранилище
export function useRecordOrStatus(id, t, lang) {
  const { records, ready } = useRecords();
  const r = records.find((x) => x.id === id);
  if (r) return { r };
  if (!ready) return { status: <p className="m-0 p-4 text-muted">{t.loading}</p> };
  return {
    status: (
      <div className="p-4">
        <Panel title={t.notFound}>
          <p className="m-0 mb-3 text-muted">{t.notFoundText}</p>
          <Link href={`/${lang}/records`} className="gn-btn hover:no-underline">
            {t.backToList}
          </Link>
        </Panel>
      </div>
    ),
  };
}

// Хлебные крошки в шапке: «Записи / GN-0143»
export function RecordCrumb({ id, root }) {
  return (
    <>
      <span className="font-normal text-muted">{root} / </span>
      {decodeURIComponent(id)}
    </>
  );
}

function Def({ label, children, wide }) {
  const empty = children == null || children === "" || children === false;
  return (
    <div className={wide ? "col-span-full" : ""}>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className={`m-0 ${empty ? "text-muted" : ""}`}>{empty ? "—" : children}</dd>
    </div>
  );
}

export function RecordView({ id, lang, t, tr, types, tp, tm, tmap, tlib, tx }) {
  const [cf] = useCoordFormat();
  const nameOf = useMemberName(tm);
  const { records, update } = useRecords();
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const router = useRouter();
  const projectLabel = useProjectLabel(tp, t);
  const [hoverM, setHoverM] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [viewingSketch, setViewingSketch] = useState(null);
  const [exporting, setExporting] = useState(false);
  const mapLabel = useCallback((x) => (x.routeId && x.routePoint != null ? `${x.id} · ${pointLabel(x.routePoint, t)}` : x.id), [t]);
  const { r, status } = useRecordOrStatus(id, t, lang);
  // Live: маршрут идёт сейчас — данные обновляются чаще, на карте — текущее положение
  const now = useNow(5000);
  const live = r ? routeLive(r, now) : null;
  const [follow, setFollow] = useState(true);
  useAutoRefresh(`live-${id}`, live ? 5000 : 0);
  if (!r) return status;

  const f = t.fields;
  const rocks = recordRocks(r);
  const txt = (v) => localText(v, lang);

  // Соседи по проекту (для карты и расстояния) и по журналу (для навигации)
  const sameProject = records.filter((x) => x.project === r.project).sort(byDateDesc);
  const prevInProject = sameProject.find((x) => x.date < r.date && x.coords);
  const sorted = [...records].sort(byDateDesc);
  const idx = sorted.findIndex((x) => x.id === r.id);
  const newer = sorted[idx - 1];
  const older = sorted[idx + 1];
  const done = completeness(r);

  // Маршрут: его точки; точка: её маршрут и соседние точки
  const rt = t.route;
  const route = isRoute(r);
  const points = route ? routePoints(records, r.id) : [];
  const parent = !route && r.routeId ? records.find((x) => x.id === r.routeId && isRoute(x)) ?? null : null;
  const siblings = parent ? routePoints(records, parent.id) : [];
  const at = siblings.findIndex((x) => x.id === r.id);
  const prevPoint = at > 0 ? siblings[at - 1] : null;
  const nextPoint = at >= 0 ? siblings[at + 1] ?? null : null;
  const line = route ? routeLine(r, points) : parent ? routeLine(parent, siblings) : null;
  const trackOwner = route ? r : parent;
  const tracks = line ? [{ id: trackOwner.id, line, color: "#cf222e", dashed: !(trackOwner.track?.length >= 2), label: routeLabel(trackOwner) }] : undefined;

  // Переставить точку маршрута: номера 1…n по новому порядку
  function movePoint(i, d) {
    const order = [...points];
    [order[i], order[i + d]] = [order[i + d], order[i]];
    order.forEach((x, k) => x.routePoint !== k + 1 && update(x.id, { routePoint: k + 1 }));
  }
  const area = areas.get(r.project) ?? null;
  // Профиль опробования: пикет записи, расстояние до него, профили на карте
  const pl = tmap.profileLabels;
  const profiles = projects.find((p) => p.id === r.project)?.profiles;
  const hasProfiles = !!profiles?.lines?.length;
  const onProfile = hasProfiles && r.profileNo != null;
  const toPicketM = onProfile && r.picket != null && r.coords ? distanceToPicket(profiles, r.profileNo, r.picket, r.coords.lat, r.coords.lon) : null;
  const profilesShown = hasProfiles ? profileLayers(profiles, pl, "", profileProgress(profiles, sameProject).done) : undefined;
  const outsideM = area && r.coords && !pointInArea(area.geometry, r.coords.lat, r.coords.lon) ? distanceToAreaM(area.geometry, r.coords.lat, r.coords.lon) : null;

  // ---------- Разделы по типу записи (lib/record-types LAYOUT) ----------
  const attitude = r.type === "attitude";
  const showTrue = attitude && needsTrueAz(r);
  const rockPanel = (n) => (
    <Panel title={`${n} · ${t.sections.rock}`}>
      {r.layers != null && (
        <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2 md:grid-cols-4">
          <Def label={f.layers}>{r.layers}</Def>
        </dl>
      )}
      {(rocks.length ? rocks : [{ id: "none" }]).map((d, i) => (
        <dl key={d.id} className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider py-2 md:grid-cols-4">
          <Def label={rocks.length > 1 ? fill(t.rockN, { n: i + 1 }) : f.rock} wide>
            {txt(d.name) && (
              <>
                <b>{txt(d.name)}</b>
                {d.share != null && <span className="text-muted"> · {d.share}%</span>}
              </>
            )}
          </Def>
          <Def label={f.color}>{txt(d.color)}</Def>
          <Def label={f.grain}>{d.grain && t.grains[d.grain]}</Def>
          <Def label={f.texture}>{d.texture && t.textures[d.texture]}</Def>
          <Def label={f.weathering}>{d.weathering && t.weathering[d.weathering]}</Def>
          <Def label={f.minerals}>{txt(d.minerals)}</Def>
          <Def label={f.alteration}>{txt(d.alteration)}</Def>
          <Def label={f.fossils}>{txt(d.fossils)}</Def>
        </dl>
      ))}
    </Panel>
  );

  const measurementsPanel = (n) => (
    <Panel title={`${n} · ${t.sections.measurements}`}>
      {attitude && <AttitudeInfo r={r} t={t} lang={lang} />}
      {r.measurements.length ? (
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <table className="gn-table">
              <thead>
                <tr>
                  {["n", "el", "az", ...(showTrue ? ["trueAz"] : []), "dip", "quality", "note"].map((c) => (
                    <th key={c} scope="col">
                      {c === "trueAz" ? t.attitude.trueAz : t.mCols[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.measurements.map((m, i) => (
                  <tr key={m.id} className="cursor-default" onMouseEnter={() => setHoverM(m.id)} onMouseLeave={() => setHoverM(null)}>
                    <td className="text-muted">{i + 1}</td>
                    <td className="whitespace-nowrap">
                      <b>{m.el}</b> <span className="text-muted">{t.elements[elementKind(m.el)]}</span>
                    </td>
                    <td className="tabular-nums">{m.az == null ? "—" : String(m.az).padStart(3, "0")}</td>
                    {showTrue && <td className="tabular-nums text-muted">{m.az == null ? "—" : String(Math.round(trueAz(m.az, r.declination))).padStart(3, "0")}</td>}
                    <td className="tabular-nums">{m.dip == null ? "—" : `${m.dip}°`}</td>
                    <td>{t.qualities[m.quality]}</td>
                    <td className="text-muted">{m.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {attitude && <MeasureStats measurements={r.measurements} t={t} lang={lang} />}
          </div>
          <figure className={`m-0 flex flex-col items-center gap-1 ${attitude ? "xl:w-[250px]" : "xl:w-[190px]"}`}>
            <Stereonet measurements={r.measurements} label={t.stereonet} highlight={hoverM} size={attitude ? 240 : 170} />
            <figcaption className="text-center text-[11px] text-muted">{t.stereoHint}</figcaption>
          </figure>
        </div>
      ) : (
        <p className="m-0 border-t border-divider pt-2 text-muted">{t.noMeasurements}</p>
      )}
    </Panel>
  );

  // Образцы — подробной таблицей у всех типов; у скважины ещё и глубина
  const samplesPanel = (n) => (
    <Panel title={`${n} · ${t.sections.samples}`} action={r.samples.length > 0 && <span className="text-[12px] text-muted">{samplesCaption(samplesStats(r.samples), t, lang)}</span>}>
      {r.samples.length ? <SamplesTable samples={r.samples} well={r.type === "well"} t={t} lang={lang} /> : <p className="m-0 border-t border-divider pt-2 text-muted">{t.noSamples}</p>}
    </Panel>
  );

  const photosPanel = () => (
    <Panel title={t.sections.photos}>
      {r.photos.length ? (
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4 xl:grid-cols-6">
          {r.photos.map((ph, i) => (
            <li key={ph.id} className="min-w-0">
              <button type="button" className="block w-full cursor-zoom-in border-0 bg-transparent p-0 text-left font-[inherit] text-inherit" onClick={() => setViewing(i)}>
                <PhotoThumb photo={ph} alt={txt(ph.caption) || `${t.photo} ${i + 1}`} fallback={txt(ph.caption) || i + 1} className="aspect-[4/3]" />
                {ph.file && txt(ph.caption) && <span className="mt-1 block truncate text-[12px] text-muted">{txt(ph.caption)}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 border-t border-divider pt-2 text-muted">{t.noPhotos}</p>
      )}
    </Panel>
  );

  const panels = {
    rock: rockPanel,
    measurements: measurementsPanel,
    samples: samplesPanel,
    well: (n) => (
      <Panel title={`${n} · ${t.sections.well}`}>
        <WellInfo r={r} t={t} lang={lang} />
      </Panel>
    ),
    lithology: (n) => (
      <Panel title={`${n} · ${t.sections.lithology}`} action={r.intervals?.length > 0 && <span className="text-[12px] text-muted">{fill(t.well.intervalsCount, { n: r.intervals.length })}</span>}>
        <Lithology r={r} t={t} lang={lang} />
      </Panel>
    ),
  };
  // В просмотре у образца замеры — только если они есть; у скважины — тоже (старые записи)
  const layout = layoutOf(r.type).filter((b) => !(b === "measurements" && r.type === "sample" && !r.measurements.length));
  if (r.type === "well" && r.measurements.length) layout.splice(2, 0, "measurements");
  let no = 1;
  const section = (k) => <Fragment key={k}>{k === "photos" ? photosPanel() : panels[k](++no)}</Fragment>;
  const typeSections = layout.map((b) =>
    Array.isArray(b) ? (
      <div key={b.join()} className="flex flex-col gap-3 md:flex-row md:items-start">
        {b.map(section)}
      </div>
    ) : (
      section(b)
    )
  );

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <div className="mr-auto min-w-0">
          <span className="text-muted">
            <Link href={`/${lang}/records`} className="text-muted">
              {tr.title}
            </Link>{" "}
            /{" "}
            {r.project ? (
              <Link href={`/${lang}/projects/${r.project}`} className="text-muted">
                {projectLabel(r.project)}
              </Link>
            ) : (
              t.noProject
            )}{" "}
            /
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-xl font-semibold">{r.id}</h1>
            <Tag tone="accent">{types[r.type]}</Tag>
            {route && r.routeNo && <Tag>{r.routeNo}</Tag>}
            {live && <LiveBadge live={live} t={t} />}
            {parent && (
              <Link href={`/${lang}/records/${parent.id}`} className="gn-tag hover:no-underline">
                {routeLabel(parent)} · {pointLabel(r.routePoint, t)}
              </Link>
            )}
            {r.draft && <Tag>{t.draftTag}</Tag>}
            {r.unsynced && <Tag tone="danger">{t.unsyncedTag}</Tag>}
          </div>
        </div>
        <button
          type="button"
          className="gn-btn"
          aria-pressed={Boolean(r.favorite)}
          onClick={() => update(r.id, { favorite: !r.favorite })}
        >
          <span aria-hidden="true" className={r.favorite ? "text-[#d4a72c]" : ""}>
            {r.favorite ? "★" : "☆"}
          </span>
          {r.favorite ? t.unfavorite : t.favorite}
        </button>
        <button type="button" className="gn-btn" onClick={() => setExporting(true)}>
          {tx.button} <span aria-hidden="true">▾</span>
        </button>
        {exporting && (
          <ExportDialog
            kind="record"
            lang={lang}
            tx={tx}
            target={r}
            records={[r]}
            area={area}
            ctx={{ types, nameOf, projectLabel, well: t.well }}
            title={`${r.id} · ${types[r.type]}`}
            subtitle={[r.project && projectLabel(r.project), fullDate(r.date)].filter(Boolean).join(" · ")}
            name={r.id}
            raw={{ records: [r] }}
            onClose={() => setExporting(false)}
          />
        )}
        <Link href={`/${lang}/records/${r.id}/edit`} className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
          {t.edit}
        </Link>
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <Panel title={`1 · ${route ? rt.title : t.sections.station}`}>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2 md:grid-cols-4">
              <Def label={route ? rt.start : r.type === "well" ? t.well.start : f.date}>{fullDate(r.date)}</Def>
              <Def label={f.author}>{nameOf(r.author)}</Def>
              <Def label={f.project}>{r.project && projectLabel(r.project)}</Def>
              <Def label={f.type}>{types[r.type]}</Def>
              {route && (
                <>
                  <Def label={rt.endDate}>{r.endDate && fullDate(r.endDate)}</Def>
                  <Def label={rt.durationLabel}>{durationText(durationMin(r.date, r.endDate), t)}</Def>
                  <Def label={rt.no}>{r.routeNo}</Def>
                  <Def label={rt.totalKm}>{r.trackKm != null && distanceText(r.trackKm * 1000, t, lang)}</Def>
                  <Def label={rt.crew}>{txt(r.crew)}</Def>
                  <Def label={rt.weather}>{txt(r.weather)}</Def>
                  <Def label={rt.goal} wide>
                    {txt(r.goal)}
                  </Def>
                </>
              )}
              {r.coords && !route ? (
                <>
                  {cf === "utm" ? (
                    <Def label="UTM" wide>
                      {coordText(r.coords.lat, r.coords.lon, "utm")}
                    </Def>
                  ) : (
                    <>
                      <Def label={f.lat}>{cf === "dms" ? dms(r.coords.lat, "N", "S") : r.coords.lat.toFixed(5)}</Def>
                      <Def label={f.lon}>{cf === "dms" ? dms(r.coords.lon, "E", "W") : r.coords.lon.toFixed(5)}</Def>
                    </>
                  )}
                  <Def label={f.alt}>{r.coords.alt}</Def>
                  <Def label={f.acc}>{r.coords.acc != null && `±${r.coords.acc}`}</Def>
                  <Def label={f.datum} wide={!!r.coordsSrc && (r.datum ?? "wgs84") !== "wgs84"}>
                    {t.datums[r.datum ?? "wgs84"]}
                    {r.coordsSrc && (r.datum ?? "wgs84") !== "wgs84" && (
                      <span className="block text-[12px] font-normal text-muted">
                        {fill(f.datumEntered, { c: `${r.coordsSrc.lat.toFixed(5)}, ${r.coordsSrc.lon.toFixed(5)}` })} · {f.datumConverted}
                      </span>
                    )}
                  </Def>
                </>
              ) : null}
              {!route && r.trackKm != null && <Def label={f.trackKm}>{r.trackKm}</Def>}
              <Def label={f.place} wide>
                {txt(r.place)}
              </Def>
              {onProfile && (
                <Def label={pl.profileField} wide>
                  {picketText(profiles, r.profileNo, r.picket, pl)}
                  {toPicketM != null && (
                    <span className={`block text-[12px] font-normal ${toPicketM > Math.max(25, profiles.step / 2) ? "text-danger" : "text-muted"}`}>
                      {fill(pl.fromPicket, { d: distanceText(toPicketM, t, lang) })}
                    </span>
                  )}
                </Def>
              )}
              {parent && (
                <>
                  <Def label={rt.partOf}>
                    <Link href={`/${lang}/records/${parent.id}`}>{routeLabel(parent)}</Link> <span className="text-muted">· {parent.id}</span>
                  </Def>
                  <Def label={rt.pointNo}>{pointLabel(r.routePoint, t)}</Def>
                  <Def label={r.routePoint === 1 ? rt.intervalFirst : rt.interval} wide>
                    {txt(r.interval) && <span className="whitespace-pre-line">{txt(r.interval)}</span>}
                  </Def>
                </>
              )}
            </dl>
          </Panel>

          {route && (
            <RoutePoints
              route={r}
              points={points}
              lang={lang}
              t={t}
              types={types}
              onMove={movePoint}
            />
          )}

          {typeSections}

          <Panel title={route ? `3 · ${rt.summary}` : `${no + 1} · ${t.sections.summary}`}>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2">
              {!route && <Def label={f.unit}>{txt(r.unit)}</Def>}
              {!route && <Def label={f.contacts}>{txt(r.contacts)}</Def>}
              <Def label={route ? rt.summary : f.summary} wide>
                {txt(r.summary) && <span className="whitespace-pre-line">{txt(r.summary)}</span>}
              </Def>
            </dl>
            {r.sketches?.length > 0 && (
              <>
                <h3 className="m-0 mt-3 mb-1.5 text-[12px] font-normal text-muted">{t.sketch.title}</h3>
                <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
                  {r.sketches.map((sk, i) => {
                    const name = sk.title || t.sketch.kinds[sk.kind];
                    return (
                      <li key={sk.id} className="min-w-0">
                        <button type="button" className="block w-full cursor-zoom-in border-0 bg-transparent p-0 text-left font-[inherit] text-inherit" onClick={() => setViewingSketch(i)}>
                          <SketchThumb sketch={sk} label={name} measurements={r.measurements} className="aspect-[4/3]" />
                          <span className="mt-1 block truncate text-[12px]">
                            {name}
                            {sk.title && <span className="text-muted"> · {t.sketch.kinds[sk.kind]}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Panel>

          {viewingSketch != null && (
            <SketchViewer
              sketches={r.sketches}
              index={viewingSketch}
              onIndex={setViewingSketch}
              onClose={() => setViewingSketch(null)}
              titleOf={(sk) => sk.title || t.sketch.kinds[sk.kind]}
              fileName={(sk) => `${r.id}-${(sk.title || t.sketch.kinds[sk.kind]).replace(/[\\/:*?"<>|]+/g, "_")}`}
              t={t}
              measurements={r.measurements}
            />
          )}

          {viewing != null && (
            <PhotoViewer photos={r.photos} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} captionOf={(p) => txt(p.caption)} t={t} />
          )}

          <Materials r={r} lang={lang} t={t} tlib={tlib} onDetach={(key) => update(r.id, { docs: r.docs.filter((x) => x !== key) })} />
        </div>

        <aside className="flex w-full flex-none flex-col gap-3 lg:sticky lg:top-16 lg:w-[280px]">
          <Panel title={route ? rt.track : t.position} action={r.coords && <Link href={`/${lang}/map?record=${r.id}`} className="gn-btn gn-btn-sm">{t.openOnMap}</Link>}>
            {r.coords || line ? (
              <MiniMap
                records={route ? points : sameProject}
                project={r.project}
                area={area}
                highlight={route ? null : r.id}
                tracks={tracks}
                profiles={profilesShown}
                pointLabel={mapLabel}
                live={live?.pos ? { ...live.pos, state: live.state, label: routeLabel(r) } : null}
                follow={Boolean(live) && follow}
                height={route ? (live ? 320 : 240) : 200}
                fitKey={r.id}
                labels={miniLabels(tmap, t.mapAria)}
                onSelect={(rid) => rid !== r.id && router.push(`/${lang}/records/${rid}`)}
              />
            ) : (
              <div className="gn-placeholder h-[120px]">—</div>
            )}
            {outsideM != null && <p className="m-0 mt-2 text-[12px] text-danger">{fill(t.outsideAreaShort, { d: distanceText(outsideM, t, lang) })}</p>}
            {!parent && !route && prevInProject && r.coords && (
              <p className="m-0 mt-2 text-muted">
                {/* «Предыдущая в проекте: {id} · {d}» — номер делаем ссылкой */}
                {t.previous.split("{id}")[0]}
                <Link href={`/${lang}/records/${prevInProject.id}`}>{prevInProject.id}</Link>
                {fill(t.previous.split("{id}")[1] ?? "", { d: distanceText(distanceM(prevInProject.coords, r.coords), t, lang) })}
              </p>
            )}
          </Panel>

          {live && <LiveRoutePanel r={r} live={live} points={points} t={t} lang={lang} cf={cf} follow={follow} setFollow={setFollow} />}

          {route && (
            <Panel title={rt.stats}>
              <dl className="m-0">
                {[
                  [rt.totalKm, r.trackKm != null ? distanceText(r.trackKm * 1000, t, lang) : null],
                  [rt.pointsCount, points.length],
                  [rt.durationLabel, durationText(durationMin(r.date, r.endDate), t)],
                ].map(([k, val]) => (
                  <div key={k} className="flex justify-between gap-2 border-t border-divider py-[7px]">
                    <dt>{k}</dt>
                    <dd className="m-0 tabular-nums text-muted">{val ?? "—"}</dd>
                  </div>
                ))}
              </dl>
              <Link href={`/${lang}/records/new?route=${r.id}`} className="gn-btn mt-2 w-full hover:no-underline">
                {points.length ? rt.nextPoint : rt.addPoint}
              </Link>
            </Panel>
          )}

          {parent && (
            <Panel title={`${rt.title} ${routeLabel(parent)}`} action={<span className="text-[12px] text-muted">{at + 1} / {siblings.length}</span>}>
              <div className="flex gap-2">
                {prevPoint ? (
                  <Link href={`/${lang}/records/${prevPoint.id}`} className="gn-btn flex-1 hover:no-underline" title={rt.prevPoint}>
                    ← {pointLabel(prevPoint.routePoint, t)}
                  </Link>
                ) : (
                  <span className="flex-1" />
                )}
                {nextPoint ? (
                  <Link href={`/${lang}/records/${nextPoint.id}`} className="gn-btn flex-1 hover:no-underline" title={rt.nextPointNav}>
                    {pointLabel(nextPoint.routePoint, t)} →
                  </Link>
                ) : (
                  <span className="flex-1" />
                )}
              </div>
              {prevPoint?.coords && r.coords && (
                <p className="m-0 mt-2 text-muted">
                  {rt.pointCols.dist}: {distanceText(distanceM(prevPoint.coords, r.coords), t, lang)}
                </p>
              )}
              <Link href={`/${lang}/records/new?route=${parent.id}`} className="gn-btn gn-btn-primary mt-2 w-full hover:no-underline">
                {rt.nextPoint}
              </Link>
            </Panel>
          )}

          <Panel title={t.completeness}>
            <ul className="m-0 list-none p-0">
              {completenessKeys(r.type)
                .map((k) => [k, done[k]])
                .map(([k, v]) => (
                <li key={k} className="flex justify-between border-t border-divider py-[7px]">
                  <span>{route ? (k === "station" ? rt.title : k === "summary" ? rt.summary : t.sections[k]) : t.sections[k]}</span>
                  <span className={v ? "text-muted" : "text-danger"}>{typeof v === "number" ? v : v ? t.ready : t.empty}</span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title={t.neighbours}>
            <div className="flex gap-2">
              {older ? (
                <Link href={`/${lang}/records/${older.id}`} className="gn-btn flex-1 hover:no-underline" title={t.prev}>
                  ← {older.id}
                </Link>
              ) : (
                <span className="flex-1" />
              )}
              {newer ? (
                <Link href={`/${lang}/records/${newer.id}`} className="gn-btn flex-1 hover:no-underline" title={t.next}>
                  {newer.id} →
                </Link>
              ) : (
                <span className="flex-1" />
              )}
            </div>
            {(r.createdAt || r.updatedAt) && (
              <p className="m-0 mt-2 text-[12px] text-muted">
                {r.createdAt && `${t.created}: ${fullDate(r.createdAt)}`}
                {r.createdAt && r.updatedAt && <br />}
                {r.updatedAt && `${t.updated}: ${fullDate(r.updatedAt)}`}
              </p>
            )}
          </Panel>

          <p className="gn-panel m-0 p-3 text-muted">{t.offlineNote}</p>
        </aside>
      </div>
    </div>
  );
}


// Материалы из библиотеки, прикреплённые к записи (поле docs — id документов)
function Materials({ r, lang, t, tlib, onDetach }) {
  const { docs } = useLibrary();
  const list = (r.docs ?? []).map((k) => docs.find((d) => docKey(d) === k)).filter(Boolean);
  return (
    <Panel
      title={`${t.materials}${list.length ? ` · ${list.length}` : ""}`}
      action={<Link href={`/${lang}/library`} className="gn-btn gn-btn-sm">{t.openLibrary}</Link>}
    >
      {list.length ? (
        <ul className="m-0 list-none p-0">
          {list.map((d) => (
            <li key={docKey(d)} className="flex items-center gap-3 border-t border-divider py-[7px]">
              <DocCover doc={d} formatLabel={tlib.formats[d.format]} compact className="h-10 w-8 flex-none p-1 [&>span]:text-[9px]" />
              <span className="min-w-0 flex-1">
                <Link href={`/${lang}/library/${docKey(d)}`} className="block truncate font-semibold text-text">
                  {d.title}
                </Link>
                <span className="block truncate text-muted">
                  {d.authors || "—"} · {d.year}
                </span>
              </span>
              <button type="button" className="gn-btn min-h-7 py-0.5" onClick={() => onDetach(docKey(d))}>
                {t.detach}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-muted">{t.materialsEmpty}</p>
      )}
    </Panel>
  );
}

// Точки маршрута: таблица по порядку номеров, расстояние от предыдущей точки,
// описание интервала; стрелки меняют порядок (номера пересчитываются 1…n)
function RoutePoints({ route, points, lang, t, types, onMove }) {
  const rt = t.route;
  const txt = (v) => localText(v, lang);
  return (
    <Panel
      title={`2 · ${rt.points}${points.length ? ` · ${points.length}` : ""}`}
      action={
        <Link href={`/${lang}/records/new?route=${route.id}`} className="gn-btn gn-btn-sm hover:no-underline">
          {rt.addPoint}
        </Link>
      }
    >
      {points.length ? (
        <div className="overflow-x-auto">
          <table className="gn-table min-w-[620px]">
            <thead>
              <tr>
                {["n", "record", "type", "rock", "dist", "interval"].map((c) => (
                  <th key={c} scope="col">
                    {rt.pointCols[c]}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">↑↓</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => {
                const prev = points[i - 1];
                const label = pointLabel(p.routePoint, t);
                return (
                  <tr key={p.id} className="cursor-default">
                    <td className="whitespace-nowrap font-semibold">{label}</td>
                    <td className="whitespace-nowrap">
                      <Link href={`/${lang}/records/${p.id}`}>{p.id}</Link>
                      {p.draft && <span className="text-muted"> · {t.draftTag}</span>}
                    </td>
                    <td className="whitespace-nowrap">{types[p.type]}</td>
                    <td className="max-w-[160px] truncate">{txt(p.rock) || "—"}</td>
                    <td className="whitespace-nowrap tabular-nums text-muted">{prev?.coords && p.coords ? distanceText(distanceM(prev.coords, p.coords), t, lang) : "—"}</td>
                    <td className="min-w-[180px] text-muted">
                      <span className="line-clamp-2">{txt(p.interval) || "—"}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      <button type="button" className="gn-btn gn-btn-ghost size-7 min-h-7 px-0" disabled={i === 0} aria-label={fill(rt.moveUp, { p: label })} title={fill(rt.moveUp, { p: label })} onClick={() => onMove(i, -1)}>
                        ↑
                      </button>
                      <button type="button" className="gn-btn gn-btn-ghost size-7 min-h-7 px-0" disabled={i === points.length - 1} aria-label={fill(rt.moveDown, { p: label })} title={fill(rt.moveDown, { p: label })} onClick={() => onMove(i, 1)}>
                        ↓
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 border-t border-divider pt-2 text-muted">{rt.pointsEmpty}</p>
      )}
      <p className="m-0 mt-2 text-[12px] text-muted">{rt.pointsHint}</p>
    </Panel>
  );
}
