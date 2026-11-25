"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { RowMenu } from "./RowMenu";
import { StatusTag } from "./Status";

// Общая библиотека: каталог и материалы, предложенные пользователями.
// docs — документы каталога (hidden — скрыт от пользователей); suggestions — { ..., userName, status: pending }
// t — dict.dev.library, tl — dict.library
export function DevLibraryView({ lang, t, tl, docs: initialDocs, suggestions: initialSugg }) {
  const [docs, setDocs] = useState(initialDocs);
  const [sugg, setSugg] = useState(initialSugg);
  const [tab, setTab] = useState(initialSugg.length ? "review" : "catalog");
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");

  const n = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const pending = sugg.filter((s) => s.status === "pending");
  const q = query.trim().toLowerCase();
  const visible = docs
    .filter((d) => !topic || d.topic === topic)
    .filter((d) => !q || `${d.title} ${d.authors} ${(d.tags ?? []).join(" ")}`.toLowerCase().includes(q));

  const setDoc = (id, patch) => setDocs((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const decide = (s, status) => {
    setSugg((list) => list.map((x) => (x.id === s.id ? { ...x, status } : x)));
    if (status === "approved") setDocs((list) => [{ ...s, id: s.id, tags: [], approved: true }, ...list]);
  };

  const meta = (d) => [tl.formats[d.format], tl.langNames[d.lang], d.year, fill(t.size, { n: n.format(d.sizeMb) })].filter(Boolean).join(" · ");

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader title={t.title} meta={docs.length} />
        <Tabs
          items={[
            { id: "review", label: t.tabs.review, count: pending.length },
            { id: "catalog", label: t.tabs.catalog, count: docs.length },
          ]}
          value={tab}
          onChange={setTab}
          label={t.title}
        />
      </div>

      {tab === "review" && (
        <section className="gn-panel">
          {sugg.length === 0 ? (
            <p className="m-0 p-6 text-center text-muted">{t.noSuggestions}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {sugg.map((s, i) => (
                <li key={s.id} className={`flex flex-wrap items-start gap-3 p-3 ${i ? "border-t border-divider" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <b>{s.title}</b>
                    <span className="block text-muted">
                      {s.authors} · {meta(s)}
                    </span>
                    <span className="block text-muted">
                      {fill(t.suggestedBy, { name: s.userName, date: new Date(s.at).toLocaleDateString(lang) })} · {tl.tabs[s.section]} ·{" "}
                      {tl.topics[s.topic]} · {t.sources[s.source]}
                    </span>
                  </div>
                  {s.status === "pending" ? (
                    <div className="flex gap-2">
                      <button type="button" className="gn-btn" onClick={() => decide(s, "rejected")}>
                        {t.reject}
                      </button>
                      <button type="button" className="gn-btn gn-btn-primary" onClick={() => decide(s, "approved")}>
                        {t.approve}
                      </button>
                    </div>
                  ) : (
                    <StatusTag tone={s.status === "approved" ? "ok" : "bad"}>{t.statuses[s.status]}</StatusTag>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "catalog" && (
        <section className="gn-panel">
          <div className="flex flex-wrap items-center gap-2 p-3">
            <SearchInput label={t.search} value={query} onChange={setQuery} className="w-[260px]" />
            <FilterSelect
              label={t.anyTopic}
              value={topic}
              onChange={setTopic}
              options={[{ value: "", label: t.anyTopic }, ...Object.entries(tl.topics).map(([value, label]) => ({ value, label }))]}
            />
            <span className="ml-auto text-muted">{fill(t.shown, { n: visible.length, total: docs.length })}</span>
          </div>
          {visible.length === 0 ? (
            <p className="m-0 border-t border-divider p-6 text-center text-muted">{t.empty}</p>
          ) : (
            <table className="gn-table">
              <thead>
                <tr>
                  <th>{t.cols.title}</th>
                  <th>{t.cols.section}</th>
                  <th className="max-xl:hidden">{t.cols.topic}</th>
                  <th>{t.cols.file}</th>
                  <th>{t.cols.status}</th>
                  <th className="w-12">
                    <span className="sr-only">{t.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((d) => (
                  <tr key={d.id} className="!cursor-default">
                    <td>
                      <b>{d.title}</b>
                      <span className="block text-muted">{d.authors}</span>
                    </td>
                    <td>{tl.tabs[d.section]}</td>
                    <td className="max-xl:hidden">{tl.topics[d.topic]}</td>
                    <td className="whitespace-nowrap text-muted">{meta(d)}</td>
                    <td>
                      {d.hidden ? (
                        <StatusTag tone="muted">{t.statuses.hidden}</StatusTag>
                      ) : (
                        <StatusTag tone="ok">{d.approved ? t.statuses.approved : t.statuses.published}</StatusTag>
                      )}
                    </td>
                    <td>
                      <RowMenu
                        label={t.actions}
                        items={[
                          d.hidden
                            ? { label: t.show, onClick: () => setDoc(d.id, { hidden: false }) }
                            : { label: t.hide, onClick: () => setDoc(d.id, { hidden: true }) },
                          { label: t.remove, danger: true, onClick: () => setDocs((list) => list.filter((x) => x.id !== d.id)) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
