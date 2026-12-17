"use client";

import { fill } from "@/lib/i18n/fill";
import { API_MODE, refreshNow, useSyncStatus } from "@/lib/api/client";
import { coordText } from "@/lib/geo";
import { agoText, durationText, kmOf } from "@/lib/routes";
import { useNow } from "@/lib/use-now";
import { Panel } from "@/components/ui/Panel";

// Метка состояния live-маршрута: «● Идёт запись» / «Пауза» / «Нет связи»
export function LiveBadge({ live, t, className = "" }) {
  const lt = t.route.live;
  const tone = live.state === "live" ? "border-danger bg-danger-soft text-danger" : live.state === "paused" ? "border-warn text-warn" : "border-border text-muted";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-[1px] text-[12px] font-semibold ${tone} ${className}`}>
      {live.state === "live" ? <i className="gn-live-badge-dot" aria-hidden="true" /> : <span aria-hidden="true">{live.state === "paused" ? "⏸" : "⚠"}</span>}
      {lt.states[live.state]}
    </span>
  );
}

const Row = ({ k, children }) => (
  <div className="flex justify-between gap-2 border-t border-divider py-[7px]">
    <dt>{k}</dt>
    <dd className="m-0 text-right tabular-nums text-muted">{children ?? "—"}</dd>
  </div>
);

// Панель идущего маршрута: когда обновлялся, сколько в пути, пройдено, где сейчас.
// Данные приходят сами (lib/api/client автообновление; в демо — из других вкладок).
export function LiveRoutePanel({ r, live, points, t, lang, cf, follow, setFollow }) {
  const lt = t.route.live;
  const now = useNow(1000);
  const sync = useSyncStatus();
  const ageSec = now ? Math.max(0, (now - live.at) / 1000) : live.ageSec;
  const km = r.track?.length >= 2 ? kmOf(r.track) : r.trackKm ?? null;
  const startMs = Date.parse(r.date);
  const elapsedMin = now && Number.isFinite(startMs) && now > startMs ? Math.round((now - startMs) / 60000) : null;
  const avg = km != null && elapsedMin > 5 ? km / (elapsedMin / 60) : null;
  const num = (v, d = 1) => (lang === "en" ? v.toFixed(d) : v.toFixed(d).replace(".", ","));
  const lastPoint = points.at(-1);

  return (
    <Panel
      title={lt.title}
      action={<LiveBadge live={{ ...live, state: live.state === "live" && ageSec > 180 ? "stale" : live.state }} t={t} />}
    >
      <dl className="m-0" aria-live="polite">
        <Row k={lt.updated}>{agoText(ageSec, t)}</Row>
        <Row k={lt.elapsed}>{elapsedMin != null ? durationText(elapsedMin, t) : null}</Row>
        <Row k={lt.distance}>{km != null ? `${num(km, 2)} ${lt.kmUnit}` : null}</Row>
        <Row k={live.speedKmh != null ? lt.speed : lt.avgSpeed}>{(live.speedKmh ?? avg) != null ? `${num(live.speedKmh ?? avg)} ${lt.speedUnit}` : null}</Row>
        <Row k={lt.position}>{live.pos ? coordText(live.pos.lat, live.pos.lon, cf) : null}</Row>
        {live.pos?.acc != null && <Row k={lt.accuracy}>{`± ${Math.round(live.pos.acc)} ${lt.mUnit}`}</Row>}
        <Row k={lt.lastPoint}>{lastPoint ? `${lastPoint.id}` : null}</Row>
      </dl>
      {live.state === "stale" && <p className="m-0 mt-2 text-[12px] text-warn">{fill(lt.staleHint, { ago: agoText(ageSec, t) })}</p>}
      <label className="mt-2 flex cursor-pointer items-center gap-2">
        <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="accent-[var(--gn-accent)]" />
        <span>{lt.follow}</span>
      </label>
      <div className="mt-2 flex items-center gap-2">
        {API_MODE && (
          <button type="button" className="gn-btn gn-btn-sm" onClick={() => refreshNow()}>
            {lt.refresh}
          </button>
        )}
        <span className="text-[12px] text-muted">
          {API_MODE ? (sync.error ? lt.syncError : sync.at && now ? fill(lt.checked, { ago: agoText((now - sync.at) / 1000, t) }) : lt.auto) : lt.demoHint}
        </span>
      </div>
    </Panel>
  );
}
