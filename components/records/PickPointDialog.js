"use client";

import { useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { MiniMap } from "@/components/map/MiniMap";
import { coordText } from "@/lib/geo";

// «Указать на карте» в форме записи: большая карта в модальном окне.
// Щелчок ставит точку, «Применить» отдаёт её в форму, «Отмена»/Esc — без изменений.
// initial и результат onApply — в WGS 84 ({ lat, lon }).
export function PickPointDialog({ initial, records, project, area, cf, f, labels, onApply, onClose }) {
  const [point, setPoint] = useState(initial);

  return (
    <Modal
      title={f.pickTitle}
      closeLabel={f.cancel}
      onClose={onClose}
      width={960}
      footer={
        <>
          <span className="mr-auto text-[13px] tabular-nums text-muted" aria-live="polite">
            {point ? coordText(point.lat, point.lon, cf) : f.pickHint}
          </span>
          <button type="button" className="gn-btn" onClick={onClose}>
            {f.cancel}
          </button>
          <button type="button" className="gn-btn gn-btn-primary" disabled={!point} onClick={() => onApply(point)}>
            {f.pickApply}
          </button>
        </>
      }
    >
      <MiniMap
        records={records}
        project={project}
        area={area}
        pick={point}
        onPick={setPoint}
        height="min(62vh, 560px)"
        // Охват — один раз при открытии: щелчки не должны двигать карту
        fitKey="pick-dialog"
        labels={labels}
      />
    </Modal>
  );
}
