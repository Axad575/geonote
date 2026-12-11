"use client";

import { useEffect, useId, useRef, useState } from "react";

// Мелкие элементы формы записи: поле с подписью, выпадающий список, кнопка «×», поле с подсказками

export function Field({ label, className = "", children }) {
  return (
    <label className={`gn-label min-w-0 ${className}`}>
      <span className="text-[12px] font-normal text-muted">{label}</span>
      {children}
    </label>
  );
}

export function Select({ value, onChange, children, invalid, label, className = "" }) {
  return (
    <span className={`gn-select w-full ${className}`}>
      <select
        className={`gn-btn w-full justify-start text-left ${invalid ? "border-danger" : ""}`}
        value={value}
        aria-label={label}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </span>
  );
}

export function RemoveButton({ label, onClick, small }) {
  return (
    <button
      type="button"
      className={`gn-btn gn-btn-ghost px-0 ${small ? "size-6 min-h-6 bg-surface/80 min-[900px]:min-h-6" : "w-8 min-[900px]:min-h-7"}`}
      aria-label={label}
      onClick={onClick}
    >
      ×
    </button>
  );
}

// Поле со списком подсказок: печатать можно что угодно, стрелка ▾ открывает весь список,
// при вводе список фильтруется. Список — position: fixed, чтобы его не обрезала
// прокручиваемая таблица. Клавиши: ↓/↑ — выбор, Enter — подставить, Esc — закрыть.
export function SuggestInput({ value, onChange, options, placeholder, label, className = "", openLabel = "▾" }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false); // открыто стрелкой — весь список без фильтра
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState(null);
  const wrap = useRef(null);
  const listId = useId();

  const q = value.trim().toLowerCase();
  const items = all || !q ? options : options.filter((x) => x.toLowerCase().includes(q) && x.toLowerCase() !== q);

  function place() {
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 220 && r.top > below;
    setBox({ left: r.left, width: Math.max(r.width, 200), ...(up ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }) });
  }
  function show(full) {
    place();
    setAll(full);
    setActive(-1);
    setOpen(true);
  }
  function pick(x) {
    onChange(x);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const close = (e) => !wrap.current?.contains(e.target) && !e.target.closest?.("[data-suggest-list]") && setOpen(false);
    const hide = (e) => !e.target.closest?.("[data-suggest-list]") && setOpen(false);
    document.addEventListener("pointerdown", close);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  const visible = open && items.length > 0 && box;
  return (
    <span ref={wrap} className={`relative flex min-w-0 ${className}`}>
      <input
        className="gn-input w-full pr-8"
        role="combobox"
        aria-expanded={Boolean(visible)}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          if (!open) show(false);
          else {
            setAll(false);
            setActive(-1);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) return show(true);
            setActive((i) => Math.min(items.length - 1, i + 1));
          } else if (e.key === "ArrowUp" && open) {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && visible && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        className="absolute top-0 right-0 flex h-full w-8 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-muted hover:text-text"
        aria-label={openLabel}
        title={openLabel}
        onClick={() => (open ? setOpen(false) : show(true))}
      >
        <span aria-hidden="true">▾</span>
      </button>
      {visible && (
        <ul
          id={listId}
          role="listbox"
          data-suggest-list=""
          className="gn-panel fixed z-50 m-0 max-h-[220px] list-none overflow-y-auto p-1 shadow-lg"
          style={box}
        >
          {items.map((x, i) => (
            <li
              key={x}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer rounded-[4px] px-2 py-1 ${i === active ? "bg-accent-soft" : "hover:bg-accent-soft"}`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(x)}
              onMouseEnter={() => setActive(i)}
            >
              {x}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
