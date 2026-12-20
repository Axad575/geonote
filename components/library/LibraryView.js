"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader, Panel, Tag } from "@/components/ui/Panel";
import { FilterSelect, SearchInput, Segmented, Tabs } from "@/components/ui/controls";
import { refreshLibrary } from "@/lib/api/client";
import { localeShort } from "@/lib/i18n/config";
import { fill } from "@/lib/i18n/fill";
import { docKey, docUrl, isOwn, useLibrary } from "@/lib/library-store";
import { shortDate } from "@/lib/records";
import { DocCover } from "./DocCover";
import { AttachDialog, SuggestDialog, UploadDialog } from "./LibraryDialogs";

const TABS = ["literature", "papers", "mine", "saved", "offline"];
const FORMATS = ["pdf", "map", "table"];
const LANGS = ["ru", "uz", "en"];

function toggleIn(set, value) {
  const next = new Set(set);
  next.has(value) ? next.delete(value) : next.add(value);
  return next;
}

function CheckList({ title, options, selected, onToggle, allLabel, onAll, inline }) {
  return (
    <Panel title={title}>
      <div className={inline ? "flex flex-wrap gap-x-3 gap-y-1" : "flex flex-col gap-1"}>
        {allLabel && (
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={selected.size === 0} onChange={onAll} className="accent-accent" />
            {allLabel}
          </label>
        )}
        {options.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={selected.has(o.value)} onChange={() => onToggle(o.value)} className="accent-accent" />
            <span className="flex-1">{o.label}</span>
            {o.count != null && <span className="text-[12px] text-muted tabular-nums">{o.count}</span>}
          </label>
        ))}
      </div>
    </Panel>
  );
}

// Текст для поиска по документу: название, авторы, теги, описание, тема
export const docText = (d, t) => [d.title, d.authors, ...(d.tags ?? []), d.description, t.topics[d.topic]].join(" ").toLowerCase();

export function LibraryView({ t, lang, types, projectTpl }) {
  const lib = useLibrary();
  const { docs, saved, offline } = lib;
  const router = useRouter();
  // ?doc=3 — выделить документ (ссылки из поиска): выбрать его и нужный раздел
  const params = useSearchParams();
  const linked = docs.find((d) => docKey(d) === params.get("doc"));
  const [tab, setTab] = useState(linked?.section ?? "literature");
  const [topics, setTopics] = useState(new Set());
  const [formats, setFormats] = useState(new Set());
  const [langs, setLangs] = useState(new Set());
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [layout, setLayout] = useState("grid");
  const [selectedId, setSelectedId] = useState(linked ? docKey(linked) : null);
  const [dialog, setDialog] = useState(null); // { kind: "upload" | "edit" | "suggest" | "attach", doc? }
  const [notice, setNotice] = useState(null);

  // Новые документы каталога и решения по предложениям
  useEffect(() => {
    refreshLibrary().catch(() => {});
  }, []);

  const inTab = (d, id) => (id === "saved" ? saved.has(docKey(d)) : id === "offline" ? offline.has(docKey(d)) : d.section === id);
  const inThisTab = docs.filter((d) => inTab(d, tab));
  const q = query.trim().toLowerCase();

  const visible = inThisTab
    .filter((d) => !topics.size || topics.has(d.topic))
    .filter((d) => !formats.size || formats.has(d.format))
    .filter((d) => !langs.size || langs.has(d.lang))
    .filter((d) => !q || q.split(/\s+/).every((w) => docText(d, t).includes(w)))
    .sort((a, b) =>
      sort === "oldest" ? a.year - b.year : sort === "title" ? a.title.localeCompare(b.title, lang) : b.year - a.year || String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
    );

  const selected = visible.find((d) => docKey(d) === selectedId) ?? visible[0];
  // Счётчики в фильтрах — по документам текущего раздела
  const countBy = (field, value) => inThisTab.filter((d) => d[field] === value).length;

  const flash = (text) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
  };

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <PageHeader
          title={t.title}
          meta={fill(t.count, { n: docs.length })}
          actions={
            <>
              <button type="button" className="gn-btn" onClick={() => setDialog({ kind: "suggest" })}>
                {t.suggest}
              </button>
              <button
                type="button"
                className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
                onClick={() => setDialog({ kind: "upload" })}
              >
                {t.upload}
              </button>
            </>
          }
        />
        <Tabs
          label={t.title}
          value={tab}
          onChange={setTab}
          items={TABS.map((id) => ({ id, label: t.tabs[id], count: docs.filter((d) => inTab(d, id)).length }))}
        />
      </div>

      {notice && (
        <p className="mx-4 mt-3 mb-0 rounded-[6px] border border-accent bg-accent-soft px-3 py-2" role="status">
          {notice}
        </p>
      )}

      <div className="grid flex-1 items-start gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[210px_minmax(0,1fr)_300px]">
        {/* Фильтры */}
        <aside className="grid gap-3 sm:grid-cols-3 lg:col-span-2 xl:col-span-1 xl:flex xl:flex-col">
          <CheckList
            title={t.topic}
            allLabel={t.allTopics}
            onAll={() => setTopics(new Set())}
            options={Object.entries(t.topics).map(([value, label]) => ({ value, label, count: countBy("topic", value) }))}
            selected={topics}
            onToggle={(v) => setTopics((s) => toggleIn(s, v))}
          />
          <CheckList
            title={t.format}
            options={FORMATS.map((value) => ({ value, label: t.formats[value], count: countBy("format", value) }))}
            selected={formats}
            onToggle={(v) => setFormats((s) => toggleIn(s, v))}
          />
          <CheckList
            title={t.language}
            inline
            options={LANGS.map((value) => ({ value, label: localeShort[value] }))}
            selected={langs}
            onToggle={(v) => setLangs((s) => toggleIn(s, v))}
          />
        </aside>

        {/* Список документов */}
        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label={t.searchPlaceholder} value={query} onChange={setQuery} className="min-w-[200px] flex-1" />
            <FilterSelect
              label={t.sort}
              value={sort}
              onChange={setSort}
              options={Object.entries(t.sortOptions).map(([value, label]) => ({ value, label }))}
            />
            <Segmented
              label={t.layoutLabel}
              value={layout}
              onChange={setLayout}
              items={[
                { id: "grid", label: t.grid },
                { id: "list", label: t.list },
              ]}
            />
          </div>

          {visible.length === 0 ? (
            <div className="gn-panel px-3 py-8 text-center text-muted">
              <p className="m-0">{inThisTab.length ? t.empty : t.emptyTab[tab]}</p>
              {tab === "mine" && !inThisTab.length && (
                <button type="button" className="gn-btn mt-3" onClick={() => setDialog({ kind: "upload" })}>
                  {t.upload}
                </button>
              )}
            </div>
          ) : layout === "grid" ? (
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 p-0">
              {visible.map((d) => {
                const on = selected && docKey(selected) === docKey(d);
                return (
                  <li key={docKey(d)}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(docKey(d))}
                      onDoubleClick={() => router.push(`/${lang}/library/${docKey(d)}`)}
                      aria-pressed={on}
                      className={`gn-panel flex h-full w-full cursor-pointer flex-col gap-1 p-3 text-left font-[inherit] text-text ${on ? "!border-accent" : "hover:border-muted"}`}
                    >
                      <DocCover doc={d} formatLabel={t.formats[d.format]} className="mb-1 h-[110px] w-full" />
                      <b className="line-clamp-2">{d.title}</b>
                      <span className="truncate text-muted">
                        {d.authors || "—"} · {d.year}
                      </span>
                      <span className="mt-auto flex flex-wrap gap-1 pt-1">
                        <Tag>{t.topics[d.topic]}</Tag>
                        {(d.tags ?? []).slice(0, 2).map((x) => (
                          <Tag key={x}>{x}</Tag>
                        ))}
                        {offline.has(docKey(d)) && <Tag tone="accent">{t.offlineTag}</Tag>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="gn-panel m-0 list-none p-0">
              {visible.map((d, i) => {
                const on = selected && docKey(selected) === docKey(d);
                return (
                  <li key={docKey(d)} className={i ? "border-t border-divider" : ""}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(docKey(d))}
                      onDoubleClick={() => router.push(`/${lang}/library/${docKey(d)}`)}
                      aria-pressed={on}
                      className={`flex w-full cursor-pointer items-center gap-3 border-0 px-3 py-2 text-left font-[inherit] text-text ${on ? "bg-accent-soft" : "bg-transparent hover:bg-bg"}`}
                    >
                      <span className="min-w-0 flex-1">
                        <b className="block truncate">{d.title}</b>
                        <span className="block truncate text-muted">{d.authors || "—"}</span>
                      </span>
                      <span className="hidden text-muted sm:inline">{t.topics[d.topic]}</span>
                      <span className="w-10 text-muted tabular-nums">{d.year}</span>
                      <Tag>{t.formats[d.format]}</Tag>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {tab === "mine" && <Suggestions t={t} lang={lang} />}
        </section>

        {/* Предпросмотр */}
        {selected && (
          <aside className="gn-panel flex flex-col gap-2 p-3 lg:sticky lg:top-16">
            <DocCover doc={selected} formatLabel={t.formats[selected.format]} className="h-[150px]" />
            <b className="text-[15px]">{selected.title}</b>
            <span className="text-muted">
              {selected.authors || "—"} · {selected.year}
            </span>
            {selected.description && <p className="m-0 line-clamp-4">{selected.description}</p>}
            <span className="text-muted">
              {[selected.pages && fill(t.pagesN, { n: selected.pages }), [t.formats[selected.format], selected.sizeMb && `${selected.sizeMb} MB`].filter(Boolean).join(" "), localeShort[selected.lang]].filter(Boolean).join(" · ")}
            </span>
            <div className="flex flex-wrap gap-1">
              <Tag>{t.topics[selected.topic]}</Tag>
              {(selected.tags ?? []).map((x) => (
                <Tag key={x}>{x}</Tag>
              ))}
              {isOwn(selected) && <Tag tone="accent">{fill(t.uploadedAt, { date: shortDate(selected.createdAt).slice(0, 5) })}</Tag>}
            </div>
            <Link href={`/${lang}/library/${docKey(selected)}`} className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px]">
              {t.open}
            </Link>
            {lib.canOffline(selected) && (
              <button
                type="button"
                className="gn-btn"
                aria-pressed={offline.has(docKey(selected))}
                onClick={() => lib.toggleOffline(selected).catch(() => flash(t.offlineFailed))}
              >
                {offline.has(docKey(selected)) ? `✓ ${t.offlineReady}` : t.download}
              </button>
            )}
            <button type="button" className="gn-btn" aria-pressed={saved.has(docKey(selected))} onClick={() => lib.toggleSaved(selected)}>
              {saved.has(docKey(selected)) ? `✓ ${t.saved}` : t.save}
            </button>
            <button type="button" className="gn-btn" onClick={() => setDialog({ kind: "attach", doc: selected })}>
              {t.attach}
            </button>
            {isOwn(selected) && (
              <button type="button" className="gn-btn" onClick={() => setDialog({ kind: "edit", doc: selected })}>
                {t.edit}
              </button>
            )}
          </aside>
        )}
      </div>

      {(dialog?.kind === "upload" || dialog?.kind === "edit") && (
        <UploadDialog
          t={t}
          lang={lang}
          doc={dialog.doc}
          onClose={() => setDialog(null)}
          onDone={(id) => {
            setDialog(null);
            if (dialog.kind === "upload") {
              setTab("mine");
              setSelectedId(id);
              flash(t.uploaded);
            }
          }}
        />
      )}
      {dialog?.kind === "suggest" && (
        <SuggestDialog
          t={t}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setTab("mine");
            flash(t.suggested);
          }}
        />
      )}
      {dialog?.kind === "attach" && <AttachDialog t={t} lang={lang} doc={dialog.doc} types={types} projectTpl={projectTpl} onClose={() => setDialog(null)} />}
    </div>
  );
}

// Предложенные материалы — во вкладке «Мои файлы»
const STATUS = { review: ["statusReview"], published: ["statusPublished", "accent"], rejected: ["statusRejected", "danger"] };

function Suggestions({ t, lang }) {
  const { suggestions, withdraw } = useLibrary();
  if (!suggestions.length) return null;
  return (
    <Panel title={fill(t.mySuggestions, { n: suggestions.length })}>
      <ul className="m-0 list-none p-0">
        {suggestions.map((s) => (
          <li key={s.id} className="flex items-start gap-3 border-t border-divider py-2">
            <span className="min-w-0 flex-1">
              <b>{s.title}</b>
              {s.authors && <span className="text-muted"> · {s.authors}</span>}
              <br />
              <span className="text-muted">
                {t.tabs[s.section]} · {shortDate(s.createdAt)}
                {s.fileName && ` · ${s.fileName}`}
                {docUrl(s) && (
                  <>
                    {" · "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="break-all">
                      {s.url}
                    </a>
                  </>
                )}
              </span>
              {s.comment && <span className="mt-1 block">{s.comment}</span>}
              {s.status === "rejected" && s.note && <span className="mt-1 block text-danger">{fill(t.rejectReason, { reason: s.note })}</span>}
              {s.status === "published" && s.catalogId && (
                <Link href={`/${lang}/library/${s.catalogId}`} className="mt-1 block">
                  {t.openInCatalog}
                </Link>
              )}
            </span>
            <Tag tone={STATUS[s.status]?.[1]}>{t[STATUS[s.status]?.[0]] ?? s.status}</Tag>
            <button type="button" className="gn-btn min-h-7 py-0.5" onClick={() => withdraw(s.id)}>
              {s.status === "review" ? t.withdraw : t.removeSuggestion}
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
