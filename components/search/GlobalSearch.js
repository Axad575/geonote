"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { GROUPS } from "@/lib/search";
import { distanceText } from "@/components/records/RecordView";
import { Highlight } from "./Highlight";
import { clearRecent, readRecent, rememberQuery, useSearch } from "./useSearch";

const PER_GROUP = 4;

// Поиск в шапке: подсказки при вводе, переход по стрелкам и Enter.
// «/» или Ctrl+K — фокус в поле из любого места страницы.
export function GlobalSearch({ lang, d, tr }) {
  const t = d.t;
  const router = useRouter();
  const listId = useId();
  const box = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState([]);

  const { coords, groups, total } = useSearch(query, lang, d);
  // Группы с порядковыми номерами элементов — для выбора стрелками
  const shown = [];
  let count = 0;
  for (const g of GROUPS) {
    const items = groups[g].slice(0, PER_GROUP).map((it) => ({ ...it, i: count++ }));
    if (items.length) shown.push({ g, items });
  }
  const allIndex = count;
  const allHref = `/${lang}/search?q=${encodeURIComponent(query.trim())}`;
  // Плоский список для клавиатуры: найденное + «Все результаты»
  const flat = query.trim() ? [...shown.flatMap((x) => x.items.map((it) => it.href)), allHref] : recent.map((r) => r);

  useEffect(() => {
    const onKey = (e) => {
      const el = document.activeElement;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        input.current?.focus();
        setRecent(readRecent());
        setOpen(true);
      }
    };
    const onDown = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, []);

  function go(href) {
    rememberQuery(query);
    setOpen(false);
    setActive(-1);
    input.current?.blur();
    router.push(href);
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      if (query) setQuery("");
      else input.current?.blur();
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!flat.length) return;
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % flat.length : (i - 1 + flat.length) % flat.length));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (!query.trim()) {
        if (active >= 0 && recent[active]) setQuery(recent[active]);
        return;
      }
      go(active >= 0 ? flat[active] : allHref);
    }
  }

  const optId = (i) => `${listId}-o${i}`;

  return (
    <div ref={box} className="relative hidden lg:block">
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? optId(active) : undefined}
        className="gn-input w-[340px] pr-8"
        aria-label={t.placeholder}
        placeholder={t.placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          setRecent(readRecent());
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {!query && (
        <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border px-1.5 text-[11px] text-muted">/</kbd>
      )}

      {open && (
        <div id={listId} role="listbox" aria-label={t.placeholder} className="gn-panel gn-popover left-0 right-auto max-h-[70vh] w-[460px] overflow-y-auto p-1.5">
          {!query.trim() ? (
            <>
              {recent.length > 0 && (
                <section className="mb-1">
                  <div className="flex items-center px-2 pt-1 pb-0.5">
                    <h3 className="m-0 flex-1 text-[12px] font-semibold text-muted">{t.recent}</h3>
                    <button
                      type="button"
                      className="border-0 bg-transparent p-0 font-[inherit] text-[12px] text-link hover:underline"
                      onClick={() => {
                        clearRecent();
                        setRecent([]);
                        setActive(-1);
                      }}
                    >
                      {t.clearRecent}
                    </button>
                  </div>
                  {recent.map((r, i) => (
                    <button
                      key={r}
                      id={optId(i)}
                      role="option"
                      aria-selected={active === i}
                      type="button"
                      className={`gn-menu-item ${active === i ? "bg-bg" : ""}`}
                      onClick={() => {
                        setQuery(r);
                        input.current?.focus();
                      }}
                    >
                      <span aria-hidden="true" className="text-muted">↺</span>
                      {r}
                    </button>
                  ))}
                </section>
              )}
              <section>
                <h3 className="m-0 px-2 pt-1 pb-0.5 text-[12px] font-semibold text-muted">{t.hintsTitle}</h3>
                <ul className="m-0 list-none p-0">
                  {t.hints.map((h) => (
                    <li key={h.q}>
                      <button
                        type="button"
                        className="gn-menu-item"
                        onClick={() => {
                          setQuery(h.q);
                          input.current?.focus();
                        }}
                      >
                        <code className="rounded bg-bg px-1.5 text-[12px]">{h.q}</code>
                        <span className="text-muted">{h.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            <>
              {coords && (
                <p className="m-0 px-2 pt-1 pb-1.5 text-[12px] text-muted">
                  {fill(t.nearTitle, { lat: coords.lat.toFixed(5), lon: coords.lon.toFixed(5) })}
                </p>
              )}
              {total === 0 && <p className="m-0 px-2 py-3 text-center text-muted">{fill(t.noResults, { q: query.trim() })}</p>}
              {shown.map(({ g, items }) => (
                <section key={g} className="mb-1">
                  <h3 className="m-0 flex px-2 pt-1 pb-0.5 text-[12px] font-semibold text-muted">
                    <span className="flex-1">{t.groups[g]}</span>
                    <span className="font-normal">{groups[g].length}</span>
                  </h3>
                  {items.map((it) => {
                    const { i } = it;
                    return (
                      <Link
                        key={it.key}
                        id={optId(i)}
                        role="option"
                        aria-selected={active === i}
                        href={it.href}
                        onClick={(e) => {
                          e.preventDefault();
                          go(it.href);
                        }}
                        onMouseEnter={() => setActive(i)}
                        className={`gn-menu-item items-baseline ${active === i ? "bg-bg" : ""}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">
                            <Highlight text={it.title} query={coords ? "" : query} />
                          </span>
                          <span className="block truncate text-[12px] text-muted">
                            <Highlight text={it.subtitle} query={coords ? "" : query} />
                          </span>
                          {it.note && (
                            <span className="block truncate text-[12px] italic text-muted">
                              <Highlight text={it.note} query={query} />
                            </span>
                          )}
                        </span>
                        {g === "near" && <span className="flex-none text-[12px] text-muted">{distanceText(it.meta, tr, lang)}</span>}
                      </Link>
                    );
                  })}
                </section>
              ))}
              <Link
                id={optId(allIndex)}
                role="option"
                aria-selected={active === allIndex}
                href={allHref}
                onClick={(e) => {
                  e.preventDefault();
                  go(allHref);
                }}
                onMouseEnter={() => setActive(allIndex)}
                className={`gn-menu-item border-t border-divider font-semibold text-link ${active === allIndex ? "bg-bg" : ""}`}
              >
                {fill(t.showAll, { q: query.trim() })}
                {total > 0 && <span className="font-normal text-muted">· {total}</span>}
              </Link>
              <p className="m-0 px-2 pt-1 text-[11px] text-muted">{t.navHint}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
