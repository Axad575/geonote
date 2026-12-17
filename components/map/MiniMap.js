"use client";

import { useMemo, useRef } from "react";
import { STANDARD_BASEMAPS, customOf, useBasemap } from "@/lib/basemap-store";
import { areaLatLngs } from "@/lib/area";
import { recordPoint } from "@/lib/geo";
import { LeafletMap } from "./LeafletMap";

// Небольшая карта внутри страницы (проект, запись, форма, главная).
// records — записи с coords; highlight — id выделенной; onSelect(id) — щелчок по точке;
// onHover(id|null) не нужен: выделение приходит снаружи через highlight.
// Режим выбора места (форма записи): pick — текущая точка { lat, lon },
//   onPick({ lat, lon }) — щелчок по карте.
// fitKey — при его смене карта заново охватывает все точки (по умолчанию — набор id).
// project — в переключателе подложек показывать свои карты этого проекта (null — все).
// Подложка общая с большой картой (lib/basemap-store).
// labels: miniLabels(dict.map, aria)

// area — район работ проекта (project.area): контур на карте, входит в охват.
// Редактор района (форма проекта): tool "draw" | "rect" | "cursor", edit, onEdit, fitExtra —
//   дополнительные точки [lat, lon] для охвата, apiRef — управление картой снаружи.
// profiles — профили опробования (lib/profiles.js profileLayers).
// tracks — треки маршрутов (см. LeafletMap), входят в охват; pointLabel(r) — подпись точки.
// live — текущее положение идущего маршрута, follow — держать его в центре.
export function MiniMap({ records, project = null, area = null, highlight = null, onSelect, pick = null, onPick, live = null, follow = false, tool, edit, onEdit, fitExtra, apiRef, layers, tracks, profiles, pointLabel, height = 180, fitKey, labels, className = "", children }) {
  const own = useRef(null);
  const api = apiRef ?? own;
  const { basemap, setBasemap, custom } = useBasemap(project);
  const points = useMemo(() => records.filter((r) => r.coords).map((r) => ({ ...recordPoint(r), label: pointLabel?.(r) })), [records, pointLabel]);
  const areas = useMemo(() => (area?.geometry ? [{ id: "area", geometry: area.geometry, label: labels.area }] : []), [area, labels.area]);
  const fitPoints = useMemo(() => {
    const out = points.map((p) => [p.lat, p.lon]);
    if (pick) out.push([pick.lat, pick.lon]);
    if (area?.geometry) out.push(...areaLatLngs(area.geometry));
    if (fitExtra) out.push(...fitExtra);
    for (const tr of tracks ?? []) if (tr.line) out.push(...tr.line);
    return out;
  }, [points, pick, area, fitExtra, tracks]);
  const key = fitKey ?? `${points.map((p) => p.id).join(",")}|${area?.km2 ?? ""}`;

  return (
    <div className={`relative isolate overflow-hidden rounded-[6px] border border-border ${className}`} style={{ height }}>
      <LeafletMap
        embed
        basemap={basemap}
        customBase={customOf(basemap, custom)}
        apiRef={api}
        points={points}
        layers={layers}
        areas={areas}
        tracks={tracks}
        profiles={profiles}
        edit={edit}
        onEdit={onEdit}
        selected={highlight ? { kind: "record", id: highlight } : null}
        tool={tool ?? (onPick ? "point" : "cursor")}
        pick={pick}
        live={live}
        follow={follow}
        fitKey={key}
        fitPoints={fitPoints}
        labels={{ aria: labels.aria }}
        onSelect={(s) => s?.kind === "record" && onSelect?.(s.id)}
        onPick={onPick}
      />
      <div className="absolute top-2 right-2 z-[500] flex flex-col overflow-hidden rounded-[6px] border border-border bg-surface shadow-sm">
        <button type="button" className="h-7 w-7 cursor-pointer border-0 bg-surface p-0 text-[15px] text-text hover:bg-bg" aria-label={labels.zoomIn} title={labels.zoomIn} onClick={() => api.current?.zoomIn()}>
          +
        </button>
        <button type="button" className="h-7 w-7 cursor-pointer border-0 border-t border-border bg-surface p-0 text-[15px] text-text hover:bg-bg" aria-label={labels.zoomOut} title={labels.zoomOut} onClick={() => api.current?.zoomOut()}>
          −
        </button>
      </div>
      <label className="absolute top-2 left-2 z-[500]">
        <span className="sr-only">{labels.basemapLabel}</span>
        <select
          className="h-7 max-w-[140px] cursor-pointer rounded-[6px] border border-border bg-surface px-1.5 text-[12px] text-text shadow-sm"
          value={basemap}
          onChange={(e) => setBasemap(e.target.value)}
        >
          {STANDARD_BASEMAPS.map((id) => (
            <option key={id} value={id}>
              {labels.basemaps[id]}
            </option>
          ))}
          {custom.map((l) => (
            <option key={l.id} value={`xyz:${l.id}`}>
              ◆ {String(l.name)}
            </option>
          ))}
        </select>
      </label>
      {children}
    </div>
  );
}

// Подписи для MiniMap из словаря: dict.map + своя подпись области
export const miniLabels = (tmap, aria) => ({ aria, zoomIn: tmap.zoomIn, zoomOut: tmap.zoomOut, basemapLabel: tmap.basemapLabel, basemaps: tmap.basemaps, area: tmap.areaLabel });
