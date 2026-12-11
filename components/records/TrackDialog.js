"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { MiniMap } from "@/components/map/MiniMap";
import { fill } from "@/lib/i18n/fill";
import { lineLengthM } from "@/lib/routes";
import { distanceText } from "./RecordView";

// «Нарисовать на карте» в форме маршрута: большая карта, щелчки ставят вершины трека.
// initial и результат onApply — [[lat, lon]…] в WGS 84 (пустой массив — трека нет).
export function TrackDialog({ initial, records, project, area, t, f, lang, labels, pointLabel, onApply, onClose }) {
  const [line, setLine] = useState(initial ?? []);
  const rt = t.route;
  const m = lineLengthM(line);
  const edit = useMemo(() => ({ ring: line, closed: false, line: true }), [line]);

  return (
    <Modal
      title={rt.trackDialogTitle}
      closeLabel={f.cancel}
      onClose={onClose}
      width={960}
      footer={
        <>
          <span className="mr-auto text-[13px] tabular-nums text-muted" aria-live="polite">
            {line.length >= 2 ? `${fill(rt.trackLength, { d: distanceText(m, t, lang) })} · ${fill(rt.trackVertices, { n: line.length })}` : fill(rt.trackVertices, { n: line.length })}
          </span>
          <button type="button" className="gn-btn" disabled={!line.length} onClick={() => setLine(line.slice(0, -1))}>
            {rt.trackUndo}
          </button>
          <button type="button" className="gn-btn" disabled={!line.length} onClick={() => setLine([])}>
            {rt.trackClear}
          </button>
          <button type="button" className="gn-btn" onClick={onClose}>
            {f.cancel}
          </button>
          <button type="button" className="gn-btn gn-btn-primary" disabled={line.length === 1} onClick={() => onApply(line)}>
            {rt.trackApply}
          </button>
        </>
      }
    >
      <p className="m-0 mb-2 text-[12px] text-muted">{rt.trackDialogHint}</p>
      <MiniMap
        records={records}
        project={project}
        area={area}
        tool="draw"
        edit={edit}
        onEdit={(e) => setLine(e.ring)}
        pointLabel={pointLabel}
        // Охват — один раз при открытии (по точкам, району и уже нарисованному треку)
        fitExtra={initial?.length ? initial : undefined}
        height="min(62vh, 560px)"
        fitKey="track-dialog"
        labels={labels}
      />
    </Modal>
  );
}
