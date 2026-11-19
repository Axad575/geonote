"use client";

// Интерактивные элементы управления, общие для страниц-списков.

// Вкладки под заголовком страницы.
// items: [{ id, label, count? }]
export function Tabs({ items, value, onChange, label }) {
  return (
    <div className="gn-tabs mt-2 overflow-x-auto overflow-y-hidden" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          className="gn-tab whitespace-nowrap"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
        >
          {it.label}
          {it.count != null && (
            <span className="ml-1.5 rounded-full bg-divider px-1.5 text-[11px] font-normal text-muted">
              {it.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// Переключатель вида (Таблица / Журнал / Карта и т. п.)
// items: [{ id, label }]
export function Segmented({ items, value, onChange, label }) {
  return (
    <div className="gn-seg" role="group" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          aria-pressed={value === it.id}
          onClick={() => onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

// Выпадающий фильтр на основе нативного <select>.
// options: [{ value, label }]
export function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="gn-select">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="gn-btn">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SearchInput({ label, value, onChange, className = "" }) {
  return (
    <input
      type="search"
      className={`gn-input ${className}`}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

