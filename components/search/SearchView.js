"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/controls";
import { distanceText } from "@/components/records/RecordView";
import { fill } from "@/lib/i18n/fill";
import { GROUPS } from "@/lib/search";
import { Highlight } from "./Highlight";
import { rememberQuery, useSearch } from "./useSearch";

// Страница «Поиск»: ?q=запрос&in=группа
export function SearchView({ lang, d, tr }) {
  const t = d.t;
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [group, setGroup] = useState(GROUPS.includes(params.get("in")) ? params.get("in") : "all");
  const { coords, groups, total } = useSearch(query, lang, d);

  // Адрес повторяет запрос, чтобы результатом можно было поделиться
  function sync(q, g) {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (g !== "all") sp.set("in", g);
    router.replace(`/${lang}/search${sp.size ? `?${sp}` : ""}`, { scroll: false });
  }

  const visible = GROUPS.filter((g) => groups[g].length && (group === "all" || group === g));
  const hl = coords ? "" : query;

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <h1 className="m-0 text-xl font-semibold">{t.title}</h1>
        <form
          role="search"
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            rememberQuery(query);
            sync(query, group);
          }}
        >
          <input
            type="search"
            className="gn-input max-w-[640px] flex-1 text-[15px]"
            aria-label={t.placeholder}
            placeholder={t.placeholder}
            value={query}
            autoFocus
            onChange={(e) => {
              setQuery(e.target.value);
              sync(e.target.value, group);
            }}
          />
          <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
            {t.submit}
          </button>
        </form>
        {query.trim() && (
          <Tabs
            label={t.title}
            value={group}
            onChange={(g) => {
              setGroup(g);
              sync(query, g);
            }}
            items={[
              { id: "all", label: t.all, count: total },
              ...GROUPS.filter((g) => groups[g].length).map((g) => ({ id: g, label: t.groups[g], count: groups[g].length })),
            ]}
          />
        )}
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          {!query.trim() ? (
            <Hints
              t={t}
              onPick={(q) => {
                setQuery(q);
                sync(q, group);
              }}
            />
          ) : total === 0 ? (
            <Panel>
              <p className="m-0 py-4 text-center text-muted">{fill(t.noResults, { q: query.trim() })}</p>
              <p className="m-0 text-center text-[12px] text-muted">{t.noResultsHint}</p>
            </Panel>
          ) : (
            <>
              {coords && <p className="m-0 text-muted">{fill(t.nearTitle, { lat: coords.lat.toFixed(5), lon: coords.lon.toFixed(5) })}</p>}
              {visible.map((g) => (
                <Panel key={g} title={t.groups[g]} action={<span className="text-muted">{groups[g].length}</span>}>
                  <ul className="m-0 list-none p-0">
                    {groups[g].map((it) => (
                      <li key={it.key} className="border-t border-divider">
                        <Link
                          href={it.href}
                          onClick={() => rememberQuery(query)}
                          className="-mx-3 flex items-baseline gap-3 px-3 py-2 text-text hover:bg-bg hover:no-underline"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="font-semibold">
                              <Highlight text={it.title} query={hl} />
                            </span>
                            <span className="block text-[12px] text-muted">
                              <Highlight text={it.subtitle} query={hl} />
                            </span>
                            {it.note && (
                            <span className="block truncate text-[12px] italic text-muted">
                              <Highlight text={it.note} query={hl} />
                            </span>
                          )}
                          </span>
                          {g === "near" && <span className="flex-none text-muted">{distanceText(it.meta, tr, lang)}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ))}
            </>
          )}
        </div>

        <aside className="flex w-full flex-none flex-col gap-3 lg:w-[280px]">
          <Panel title={t.howTitle}>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-muted">
              {t.howItems.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <p className="m-0 mt-2 border-t border-divider pt-2 text-[12px] text-muted">{t.hotkeys}</p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Hints({ t, onPick }) {
  return (
    <Panel title={t.hintsTitle}>
      <ul className="m-0 list-none p-0">
        {t.hints.map((h) => (
          <li key={h.q} className="border-t border-divider">
            <button
              type="button"
              className="-mx-3 flex w-[calc(100%+24px)] cursor-pointer items-center gap-3 border-0 bg-transparent px-3 py-2 text-left font-[inherit] text-text hover:bg-bg"
              onClick={() => onPick(h.q)}
            >
              <code className="rounded bg-bg px-1.5 text-[12px]">{h.q}</code>
              <span className="text-muted">{h.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
