"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { MiniMap } from "@/components/map/MiniMap";
import { fill } from "@/lib/i18n/fill";
import { distanceM } from "@/lib/records";
import { emptyPointRow, lineLengthM, pointLabel, rowCoords, rowsLine } from "@/lib/routes";
import { PickPointDialog } from "./PickPointDialog";
import { distanceText } from "./RecordView";

// Типы точек маршрута (сам маршрут точкой быть не может)
const POINT_TYPES = ["outcrop", "attitude", "sample", "well"];
const fix = (n) => n.toFixed(6);

// Редактор точек в форме маршрута: точки идут по порядку (Т-1, Т-2…), расстояние от
// предыдущей и длина маршрута считаются сразу. Новые точки (recId = null) создаются
// записями при сохранении маршрута; у существующих правятся координаты и интервал,
// остальное (замеры, образцы, фото) — на странице точки.
export function RoutePointsEditor({ rows, onChange, invalid, neighbours, project, area, cf, t, f, types, lang, labels, mapLabel }) {
  const rt = t.route;
  const [picking, setPicking] = useState(null); // id строки для «Указать на карте»
  const [placing, setPlacing] = useState(false); // окно «Поставить точки на карте»
  const [gps, setGps] = useState(null); // { id, text } — ошибка GPS у строки

  const setRow = (id, patch) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i, d) => {
    const list = [...rows];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    onChange(list);
  };
  const line = rowsLine(rows);
  const total = lineLengthM(line);

  function locate(id) {
    if (!("geolocation" in navigator)) return setGps({ id, text: f.gpsUnsupported });
    setGps({ id, text: f.gpsBusy });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRow(id, { lat: fix(pos.coords.latitude), lon: fix(pos.coords.longitude) });
        setGps(null);
      },
      (err) => setGps({ id, text: fill(f.gpsError, { msg: err.message }) }),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const pickRow = rows.find((r) => r.id === picking);

  return (
    <>
      <p className="m-0 mb-2.5 text-[12px] text-muted">{rt.pointsLead}</p>
      {rows.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row, i) => {
            const label = pointLabel(i + 1, t);
            const here = rowCoords(row);
            const prev = rows.slice(0, i).reverse().map(rowCoords).find(Boolean);
            const bad = invalid?.has(row.id);
            return (
              <li key={row.id} className={`rounded-[var(--radius-control)] border p-2.5 ${bad ? "border-danger" : "border-divider"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <b className="w-9 flex-none">{label}</b>
                  {row.recId ? (
                    <span className="text-[12px] text-muted">
                      <Link href={`/${lang}/records/${row.recId}`} target="_blank">
                        {row.recId}
                      </Link>{" "}
                      · {types[row.type]}
                      {row.rock && ` · ${row.rock}`}
                    </span>
                  ) : (
                    <span className="gn-select">
                      <select className="gn-btn" value={row.type} aria-label={`${rt.pointCols.type} ${label}`} onChange={(e) => setRow(row.id, { type: e.target.value })}>
                        {POINT_TYPES.map((x) => (
                          <option key={x} value={x}>
                            {types[x]}
                          </option>
                        ))}
                      </select>
                    </span>
                  )}
                  <span className="flex-1" />
                  <span className="text-[12px] tabular-nums text-muted">
                    {i === 0 ? rt.startPoint : prev && here ? `${rt.pointCols.dist}: ${distanceText(distanceM(prev, here), t, lang)}` : ""}
                  </span>
                  <button type="button" className="gn-btn gn-btn-ghost size-7 min-h-7 px-0" disabled={i === 0} aria-label={fill(rt.moveUp, { p: label })} title={fill(rt.moveUp, { p: label })} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="gn-btn gn-btn-ghost size-7 min-h-7 px-0" disabled={i === rows.length - 1} aria-label={fill(rt.moveDown, { p: label })} title={fill(rt.moveDown, { p: label })} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" className="gn-btn gn-btn-ghost size-7 min-h-7 px-0" aria-label={fill(rt.removePoint, { p: label })} title={fill(rt.removePoint, { p: label })} onClick={() => onChange(rows.filter((r) => r.id !== row.id))}>
                    ×
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                  <input
                    className="gn-input tabular-nums"
                    inputMode="decimal"
                    placeholder={t.fields.lat}
                    aria-label={`${t.fields.lat} ${label}`}
                    aria-invalid={(bad && !here) || undefined}
                    value={row.lat}
                    onChange={(e) => setRow(row.id, { lat: e.target.value })}
                  />
                  <input
                    className="gn-input tabular-nums"
                    inputMode="decimal"
                    placeholder={t.fields.lon}
                    aria-label={`${t.fields.lon} ${label}`}
                    aria-invalid={(bad && !here) || undefined}
                    value={row.lon}
                    onChange={(e) => setRow(row.id, { lon: e.target.value })}
                  />
                  <div className="col-span-2 flex flex-wrap gap-2">
                    <button type="button" className="gn-btn" onClick={() => locate(row.id)} disabled={gps?.id === row.id && gps.text === f.gpsBusy}>
                      {f.fromGps}
                    </button>
                    <button type="button" className="gn-btn" aria-haspopup="dialog" onClick={() => setPicking(row.id)}>
                      {f.pickOnMap}
                    </button>
                  </div>
                  {!row.recId && (
                    <input
                      className="gn-input col-span-full"
                      placeholder={rt.pointRockPlaceholder}
                      aria-label={`${rt.pointCols.rock} ${label}`}
                      value={row.rock}
                      onChange={(e) => setRow(row.id, { rock: e.target.value })}
                    />
                  )}
                  <textarea
                    className="gn-input col-span-full h-12 resize-y"
                    placeholder={`${i === 0 ? rt.intervalFirst : rt.interval}: ${rt.intervalPlaceholder.toLowerCase()}`}
                    aria-label={`${i === 0 ? rt.intervalFirst : rt.interval} ${label}`}
                    value={row.interval}
                    onChange={(e) => setRow(row.id, { interval: e.target.value })}
                  />
                </div>
                {gps?.id === row.id && gps.text !== f.gpsBusy && <p className="m-0 mt-1.5 text-[12px] text-danger">{gps.text}</p>}
              </li>
            );
          })}
        </ol>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" className="gn-btn" onClick={() => onChange([...rows, emptyPointRow()])}>
          {rt.addPoint}
        </button>
        <button type="button" className="gn-btn" aria-haspopup="dialog" onClick={() => setPlacing(true)}>
          {rt.pointsOnMap}
        </button>
        <span className="flex-1" />
        <span className="text-[13px] tabular-nums" aria-live="polite">
          {line.length >= 2 ? (
            <>
              {fill(rt.lengthByPoints, { d: "" })}
              <b>{distanceText(total, t, lang)}</b>
            </>
          ) : (
            <span className="text-muted">{rt.lengthNeedsPoints}</span>
          )}
        </span>
      </div>
      <p className="m-0 mt-2 text-[12px] text-muted">{rt.pointDetailsHint}</p>

      {pickRow && (
        <PickPointDialog
          initial={rowCoords(pickRow)}
          records={neighbours}
          project={project}
          area={area}
          cf={cf}
          f={f}
          labels={labels}
          onApply={({ lat, lon }) => {
            setRow(pickRow.id, { lat: fix(lat), lon: fix(lon) });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {placing && (
        <PointsMapDialog
          rows={rows}
          neighbours={neighbours}
          project={project}
          area={area}
          t={t}
          f={f}
          lang={lang}
          labels={labels}
          mapLabel={mapLabel}
          onApply={(list) => {
            onChange(list);
            setPlacing(false);
          }}
          onClose={() => setPlacing(false)}
        />
      )}
    </>
  );
}

// «Поставить точки на карте»: каждый щелчок — следующая точка маршрута. Точки можно
// перетаскивать, щелчок по середине отрезка вставляет точку между соседними, правый
// щелчок удаляет. Точки без координат остаются в конце списка.
function PointsMapDialog({ rows, neighbours, project, area, t, f, lang, labels, mapLabel, onApply, onClose }) {
  const rt = t.route;
  const [pts, setPts] = useState(() =>
    rows
      .map((r) => ({ row: r, c: rowCoords(r) }))
      .filter((x) => x.c)
      .map((x) => ({ id: x.row.id, lat: x.c.lat, lon: x.c.lon }))
  );
  const ring = useMemo(() => pts.map((p) => [p.lat, p.lon]), [pts]);
  const edit = useMemo(() => ({ ring, closed: false, line: true }), [ring]);
  const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

  // Редактор линии меняет одну вершину за раз: сверяем, что именно изменилось.
  // Щелчок по перетаскиваемому маркеру может прийти двумя событиями (dragend + click),
  // второе — со старым списком; изменение, не сводящееся к одному шагу, отбрасываем.
  function onEdit({ ring: next }) {
    setPts((cur) => {
      const at = (k) => [cur[k].lat, cur[k].lon];
      const diff = (a, b) => {
        const i = a.findIndex((p, k) => !same(p, b[k]));
        return i < 0 ? Math.min(a.length, b.length) : i;
      };
      const curRing = cur.map((_, k) => at(k));
      if (next.length === cur.length) {
        const changed = next.map((p, k) => (same(p, curRing[k]) ? -1 : k)).filter((k) => k >= 0);
        if (changed.length !== 1) return cur;
        const k = changed[0];
        return cur.map((p, j) => (j === k ? { ...p, lat: next[k][0], lon: next[k][1] } : p));
      }
      if (next.length === cur.length + 1) {
        const i = diff(curRing, next);
        // Остальные вершины должны совпасть — иначе событие устарело
        if (!next.every((p, k) => k === i || same(p, curRing[k < i ? k : k - 1]))) return cur;
        const added = { id: emptyPointRow().id, lat: next[i][0], lon: next[i][1] };
        return [...cur.slice(0, i), added, ...cur.slice(i)];
      }
      if (next.length === cur.length - 1) {
        const i = diff(next, curRing);
        if (!next.every((p, k) => same(p, curRing[k < i ? k : k + 1]))) return cur;
        return cur.filter((_, k) => k !== i);
      }
      return cur;
    });
  }

  function apply() {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const placed = pts.map((p) => ({ ...(byId.get(p.id) ?? emptyPointRow({ id: p.id })), lat: fix(p.lat), lon: fix(p.lon) }));
    const ids = new Set(pts.map((p) => p.id));
    // Строки без координат не были на карте — оставляем их в конце
    const rest = rows.filter((r) => !ids.has(r.id) && !rowCoords(r));
    onApply([...placed, ...rest]);
  }

  return (
    <Modal
      title={rt.pointsMapTitle}
      closeLabel={f.cancel}
      onClose={onClose}
      width={960}
      footer={
        <>
          <span className="mr-auto text-[13px] tabular-nums text-muted" aria-live="polite">
            {fill(rt.pointsPlaced, { n: pts.length })}
            {ring.length >= 2 && ` · ${fill(rt.lengthByPoints, { d: distanceText(lineLengthM(ring), t, lang) })}`}
          </span>
          <button type="button" className="gn-btn" disabled={!pts.length} onClick={() => setPts(pts.slice(0, -1))}>
            {rt.trackUndo}
          </button>
          <button type="button" className="gn-btn" onClick={onClose}>
            {f.cancel}
          </button>
          <button type="button" className="gn-btn gn-btn-primary" onClick={apply}>
            {rt.trackApply}
          </button>
        </>
      }
    >
      <p className="m-0 mb-2 text-[12px] text-muted">{rt.pointsMapHint}</p>
      <MiniMap
        records={neighbours}
        project={project}
        area={area}
        tool="draw"
        edit={edit}
        onEdit={onEdit}
        pointLabel={mapLabel}
        fitExtra={ring.length ? ring : undefined}
        height="min(62vh, 560px)"
        fitKey="points-dialog"
        labels={labels}
      />
    </Modal>
  );
}
