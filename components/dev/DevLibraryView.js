"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Tabs } from "@/components/ui/controls";
import { openFile } from "@/lib/file-store";
import { fill } from "@/lib/i18n/fill";
import { docUrl } from "@/lib/library-store";
import { RowMenu } from "./RowMenu";
import { StatusTag } from "./Status";

// Общая библиотека: каталог и материалы, предложенные пользователями.
// docs — документы каталога (hidden — скрыт от пользователей);
// suggestions — { ..., userName, createdAt, status: review | published | rejected, note }.
// onAction(kind, doc): approve | reject — для предложений; add | edit | show | hide | remove — для каталога.
// canEdit — можно добавлять и править документы (режим сервера). t — dict.dev.library, tl — dict.library
export function DevLibraryView({ lang, t, tl, docs, suggestions: sugg, canEdit, onAction }) {
  const [tab, setTab] = useState(sugg.some((s) => s.status === "review") ? "review" : "catalog");
  const [fileError, setFileError] = useState(false);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");

  const n = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const pending = sugg.filter((s) => s.status === "review");
  const q = query.trim().toLowerCase();
  const visible = docs
    .filter((d) => !topic || d.topic === topic)
    .filter((d) => !q || `${d.title} ${d.authors} ${(d.tags ?? []).join(" ")}`.toLowerCase().includes(q));

  const open = async (d) => setFileError(!(await openFile(d.fileId, d.fileName).catch(() => false)));

  const meta = (d) => [tl.formats[d.format], tl.langNames[d.lang], d.year, d.sizeMb && fill(t.size, { n: n.format(d.sizeMb) })].filter(Boolean).join(" · ");

  return (
    <main className="flex flex-col gap-3 p-4">
      <div>
        <PageHeader
          title={t.title}
          meta={docs.length}
          actions={
            canEdit && (
              <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" onClick={() => onAction("add")}>
                {t.add}
              </button>
            )
          }
        />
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

      {fileError && (
        <p role="alert" className="m-0 text-danger">
          {tl.fileMissing}
        </p>
      )}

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
                      {[s.authors, meta(s)].filter(Boolean).join(" · ")}
                    </span>
                    <span className="block text-muted">
                      {fill(t.suggestedBy, { name: s.userName, date: new Date(s.createdAt).toLocaleDateString(lang) })} ·{" "}
                      {[tl.tabs[s.section], tl.topics[s.topic], s.source && t.sources[s.source]].filter(Boolean).join(" · ")}
                    </span>
                    {docUrl(s) && (
                      <a href={docUrl(s)} target="_blank" rel="noopener noreferrer" className="block break-all">
                        {s.url}
                      </a>
                    )}
                    {s.fileId && (
                      <button type="button" className="gn-btn gn-btn-sm mt-1 max-w-full" onClick={() => open(s)}>
                        <span className="truncate">{s.fileName}</span>
                      </button>
                    )}
                    {s.comment && <p className="m-0 mt-1 break-words whitespace-pre-line">{s.comment}</p>}
                    {s.status === "rejected" && s.note && <p className="m-0 mt-1 text-muted">{fill(tl.rejectReason, { reason: s.note })}</p>}
                  </div>
                  {s.status === "review" ? (
                    <div className="flex gap-2">
                      <button type="button" className="gn-btn" onClick={() => onAction("reject", s)}>
                        {t.reject}
                      </button>
                      <button type="button" className="gn-btn gn-btn-primary" onClick={() => onAction("approve", s)}>
                        {t.approve}
                      </button>
                    </div>
                  ) : (
                    <StatusTag tone={s.status === "published" ? "ok" : "bad"}>{s.status === "published" ? t.statuses.approved : t.statuses.rejected}</StatusTag>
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
            <p className="m-0 border-t border-divider p-6 text-center text-muted">{docs.length ? t.empty : t.emptyCatalog}</p>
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
                      {docUrl(d) && (
                        <a href={docUrl(d)} target="_blank" rel="noopener noreferrer" className="block break-all">
                          {d.url}
                        </a>
                      )}
                    </td>
                    <td>{tl.tabs[d.section]}</td>
                    <td className="max-xl:hidden">{tl.topics[d.topic]}</td>
                    <td className="whitespace-nowrap text-muted">{meta(d)}</td>
                    <td>
                      {d.hidden ? (
                        <StatusTag tone="muted">{t.statuses.hidden}</StatusTag>
                      ) : (
                        <StatusTag tone="ok">{d.suggestedBy ? t.statuses.approved : t.statuses.published}</StatusTag>
                      )}
                    </td>
                    <td>
                      <RowMenu
                        label={t.actions}
                        items={[
                          d.fileId && { label: t.openFile, onClick: () => open(d) },
                          canEdit && { label: t.edit, onClick: () => onAction("edit", d) },
                          d.hidden ? { label: t.show, onClick: () => onAction("show", d) } : { label: t.hide, onClick: () => onAction("hide", d) },
                          { label: t.remove, danger: true, onClick: () => onAction("remove", d) },
                        ].filter(Boolean)}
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

// Демо-режим: изменения живут в памяти страницы
export function DevLibraryDemo({ docs: initialDocs, suggestions: initialSugg, ...props }) {
  const [docs, setDocs] = useState(initialDocs);
  const [sugg, setSugg] = useState(initialSugg);

  const onAction = (kind, d) => {
    if (kind === "remove") return setDocs((list) => list.filter((x) => x.id !== d.id));
    if (kind === "show" || kind === "hide") return setDocs((list) => list.map((x) => (x.id === d.id ? { ...x, hidden: kind === "hide" } : x)));
    setSugg((list) => list.map((x) => (x.id === d.id ? { ...x, status: kind === "approve" ? "published" : "rejected" } : x)));
    if (kind === "approve") setDocs((list) => [{ ...d, tags: [], suggestedBy: d.userName }, ...list]);
  };

  return <DevLibraryView {...props} docs={docs} suggestions={sugg} onAction={onAction} />;
}
