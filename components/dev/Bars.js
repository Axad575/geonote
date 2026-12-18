"use client";

import { useState } from "react";

// Простая столбчатая диаграмма. values — числа; labels — подписи столбцов (для подсказки)
export function Bars({ values, labels, label, height = 110 }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-1" style={{ height }} role="img" aria-label={label}>
      {values.map((v, i) => (
        <i
          key={i}
          className="block min-w-[2px] flex-1 rounded-t-[2px] bg-accent opacity-90 hover:opacity-100"
          style={{ height: `${Math.max(2, (v / max) * 100)}%` }}
          title={labels ? `${labels[i]}: ${v}` : String(v)}
        />
      ))}
    </div>
  );
}

// Диаграмма с переключателем периода 7 / 30 / 90 дней
export function RangeBars({ title, series, ranges = [7, 30, 90], initial = 30, rangeLabel, label, labels }) {
  const [range, setRange] = useState(initial);
  const values = series.slice(-range);
  return (
    <section className="gn-panel p-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="m-0 flex-1 text-[13px] font-semibold">{title}</h2>
        {ranges.map((r) => (
          <button
            key={r}
            type="button"
            className={`gn-btn gn-btn-sm ${r === range ? "gn-btn-primary" : ""}`}
            aria-pressed={r === range}
            onClick={() => setRange(r)}
          >
            {rangeLabel.replace("{n}", r)}
          </button>
        ))}
      </div>
      <Bars values={values} labels={labels?.slice(-range)} label={label} />
    </section>
  );
}
