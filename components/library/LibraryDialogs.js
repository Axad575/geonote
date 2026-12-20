"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fill } from "@/lib/i18n/fill";
import { API_MODE } from "@/lib/api/client";
import { MAX_UPLOAD_MB, docKey, libraryFormat, useLibrary } from "@/lib/library-store";
import { projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { localText, shortDate } from "@/lib/records";
import { useRecords } from "@/lib/records-store";

// Диалоги библиотеки: свой файл (загрузка и правка), предложение материала,
// прикрепление документа к записям. t — словарь library.

const LANGS = ["ru", "uz", "en"];
const FORMATS = ["pdf", "map", "table"];

export function Modal({ title, closeLabel, onClose, children, footer, width = 640 }) {
  const box = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    // Поле с autoFocus внутри диалога уже получило фокус — не отбираем
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="gn-panel flex max-h-full w-full flex-col outline-none" style={{ maxWidth: width }}>
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <b className="flex-1 text-[16px]">{title}</b>
          <button type="button" className="gn-btn h-8 w-8 p-0" aria-label={closeLabel} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">{children}</div>
        <div className="flex items-center gap-2 border-t border-border px-4 py-3">{footer}</div>
      </div>
    </div>
  );
}

const Field = ({ label, children, className = "" }) => (
  <label className={`gn-label ${className}`}>
    <span>{label}</span>
    {children}
  </label>
);

const Select = ({ children, ...p }) => (
  <span className="gn-select">
    <select className="gn-btn w-full justify-start" {...p}>
      {children}
    </select>
  </span>
);

const sizeText = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// ---------- Свой файл: загрузка и правка ----------

// doc — правка своего документа (файл можно заменить), иначе загрузка нового
export function UploadDialog({ t, lang, doc, onClose, onDone }) {
  const { addDoc, updateDoc } = useLibrary();
  const tu = t.upload_;
  return (
    <DocDialog
      t={t}
      lang={lang}
      doc={doc}
      title={doc ? tu.editTitle : tu.title}
      submitLabel={doc ? tu.save : tu.submit}
      note={tu.privacy}
      onSave={async (meta, file) => onDone(doc ? (await updateDoc(doc.id, meta, file), doc.id) : await addDoc(meta, file))}
      onClose={onClose}
    />
  );
}

// Форма документа: файл и описание. onSave(meta, file) — промис; при ошибке диалог остаётся.
// catalog — словарь dev.library: документ общего каталога (есть раздел и ссылка; вместо
// файла достаточно ссылки). Без него — свой файл пользователя.
export function DocDialog({ t, lang, doc, catalog, title, submitLabel, note, onSave, onClose }) {
  const tu = t.upload_;
  const [file, setFile] = useState(null);
  const [v, setV] = useState(() => ({
    title: doc?.title ?? "",
    authors: doc?.authors ?? "",
    year: String(doc?.year ?? new Date().getFullYear()),
    topic: doc?.topic ?? "methods",
    format: doc?.format ?? (doc?.fileName ? libraryFormat({ name: doc.fileName }) : "pdf"),
    lang: doc?.lang ?? lang,
    pages: doc?.pages ? String(doc.pages) : "",
    tags: (doc?.tags ?? []).join(", "),
    description: doc?.description ?? "",
    section: doc?.section ?? "literature",
    url: doc?.url ?? "",
  }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const hasFile = catalog ? Boolean(doc?.fileName) : Boolean(doc);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));

  const pick = (f) => {
    if (!f) return;
    if (f.size > MAX_UPLOAD_MB * 1024 * 1024) return setError(fill(tu.tooBig, { mb: MAX_UPLOAD_MB }));
    setError(null);
    setFile(f);
    // Название и формат подставляем из файла, если пользователь их ещё не менял
    setV((s) => ({ ...s, title: s.title || f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), format: doc?.format ? s.format : libraryFormat(f) }));
  };

  const submit = async () => {
    const year = Number(v.year);
    const url = v.url.trim();
    if (catalog) {
      if (url && !/^https?:\/\/\S+$/i.test(url)) return setError(catalog.badUrl);
      if (!hasFile && !file && !url) return setError(catalog.noSource);
    } else if (!hasFile && !file) return setError(tu.noFile);
    if (!v.title.trim()) return setError(tu.noTitle);
    if (!(year >= 1800 && year <= 2100)) return setError(tu.badYear);
    const meta = {
      title: v.title.trim(),
      authors: v.authors.trim(),
      year,
      topic: v.topic,
      format: v.format,
      lang: v.lang,
      pages: Number(v.pages) > 0 ? Math.round(Number(v.pages)) : null,
      tags: v.tags.split(",").map((x) => x.trim()).filter(Boolean),
      description: v.description.trim(),
      ...(catalog && { section: v.section, url }),
    };
    setError(null);
    setBusy(true);
    try {
      await onSave(meta, file);
    } catch (e) {
      setError(catalog ? fill(catalog.saveFailed, { code: e.code ?? "error" }) : tu.saveFailed);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      closeLabel={t.close}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="gn-btn" onClick={onClose}>
            {t.cancel}
          </button>
          <span className="flex-1" />
          <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={busy} onClick={submit}>
            {busy ? tu.saving : submitLabel}
          </button>
        </>
      }
    >
      <div
        className="rounded-[8px] border border-dashed border-muted p-4 text-center text-muted"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files?.[0]);
        }}
      >
        {file ? (
          <span>
            <b className="break-all text-text">{file.name}</b> · {sizeText(file.size)}
          </span>
        ) : hasFile ? (
          <span>
            <b className="break-all text-text">{doc.fileName}</b> · {doc.sizeMb} MB
          </span>
        ) : (
          <b className="text-text">{tu.drop}</b>
        )}
        <br />
        <button type="button" className="gn-btn mt-2" onClick={() => input.current?.click()}>
          {file || hasFile ? tu.replace : tu.choose}
        </button>
        <input ref={input} type="file" className="sr-only" tabIndex={-1} onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
        <br />
        <span className="text-[11px]">{fill(tu.limit, { mb: MAX_UPLOAD_MB })}</span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={`${tu.fTitle} *`} className="sm:col-span-2">
          <input className="gn-input" value={v.title} onChange={set("title")} />
        </Field>
        <Field label={tu.fAuthors}>
          <input className="gn-input" value={v.authors} onChange={set("authors")} />
        </Field>
        <Field label={`${tu.fYear} *`}>
          <input className="gn-input tabular-nums" inputMode="numeric" value={v.year} onChange={set("year")} />
        </Field>
        {catalog && (
          <>
            <Field label={catalog.fSection}>
              <Select value={v.section} onChange={set("section")}>
                {["literature", "papers"].map((k) => (
                  <option key={k} value={k}>
                    {t.tabs[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={catalog.fUrl}>
              <input className="gn-input" inputMode="url" placeholder="https://" value={v.url} onChange={set("url")} />
            </Field>
          </>
        )}
        <Field label={t.topic}>
          <Select value={v.topic} onChange={set("topic")}>
            {Object.entries(t.topics).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.format}>
          <Select value={v.format} onChange={set("format")}>
            {FORMATS.map((k) => (
              <option key={k} value={k}>
                {t.formats[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.language}>
          <Select value={v.lang} onChange={set("lang")}>
            {LANGS.map((k) => (
              <option key={k} value={k}>
                {t.langNames[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tu.fPages}>
          <input className="gn-input tabular-nums" inputMode="numeric" value={v.pages} onChange={set("pages")} />
        </Field>
        <Field label={tu.fTags} className="sm:col-span-2">
          <input className="gn-input" placeholder={tu.tagsHint} value={v.tags} onChange={set("tags")} />
        </Field>
        <Field label={tu.fDescription} className="sm:col-span-2">
          <textarea className="gn-input h-20 resize-y" value={v.description} onChange={set("description")} />
        </Field>
      </div>
      {error && (
        <p className="m-0 rounded-[6px] border border-danger bg-danger-soft px-3 py-2 text-danger" role="alert">
          {error}
        </p>
      )}
      <p className="m-0 text-[12px] text-muted">{note}</p>
    </Modal>
  );
}

// ---------- Предложить материал ----------

export function SuggestDialog({ t, onClose, onDone }) {
  const { suggest } = useLibrary();
  const ts = t.suggest_;
  const [v, setV] = useState({ title: "", authors: "", url: "", section: "literature", comment: "" });
  const [error, setError] = useState(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));

  const submit = async () => {
    if (!v.title.trim()) return setError(ts.noTitle);
    if (v.url.trim() && !/^https?:\/\/\S+$/.test(v.url.trim())) return setError(ts.badUrl);
    if (API_MODE && !file && !v.url.trim()) return setError(ts.noSource);
    if (file && file.size > MAX_UPLOAD_MB * 1024 * 1024) return setError(fill(t.upload_.tooBig, { mb: MAX_UPLOAD_MB }));
    setError(null);
    setBusy(true);
    try {
      await suggest({ title: v.title.trim(), authors: v.authors.trim(), url: v.url.trim(), section: v.section, comment: v.comment.trim() }, file);
    } catch {
      setError(ts.failed);
      setBusy(false);
      return;
    }
    onDone();
  };

  return (
    <Modal
      title={ts.title}
      closeLabel={t.close}
      onClose={onClose}
      width={560}
      footer={
        <>
          <button type="button" className="gn-btn" onClick={onClose}>
            {t.cancel}
          </button>
          <span className="flex-1" />
          <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" disabled={busy} onClick={submit}>
            {busy ? ts.sending : ts.submit}
          </button>
        </>
      }
    >
      <p className="m-0 text-muted">{ts.intro}</p>
      <Field label={`${ts.fTitle} *`}>
        <input className="gn-input" value={v.title} onChange={set("title")} />
      </Field>
      <Field label={ts.fAuthors}>
        <input className="gn-input" value={v.authors} onChange={set("authors")} />
      </Field>
      <Field label={ts.fUrl}>
        <input className="gn-input" inputMode="url" placeholder="https://" value={v.url} onChange={set("url")} />
      </Field>
      {API_MODE && (
        <Field label={ts.fFile}>
          <input type="file" className="gn-input py-1.5 text-muted" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="text-[12px] font-normal text-muted">{ts.sourceHint}</span>
        </Field>
      )}
      <Field label={ts.fSection}>
        <Select value={v.section} onChange={set("section")}>
          {["literature", "papers"].map((k) => (
            <option key={k} value={k}>
              {t.tabs[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={ts.fComment}>
        <textarea className="gn-input h-20 resize-y" placeholder={ts.commentHint} value={v.comment} onChange={set("comment")} />
      </Field>
      {error && (
        <p className="m-0 rounded-[6px] border border-danger bg-danger-soft px-3 py-2 text-danger" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}

// ---------- Прикрепить к записи ----------

// Отмеченные записи и проекты получают id документа в поле docs; снятие отметки — открепляет.
// К проекту прикрепляют материал, который относится ко всему проекту, а не к одной точке.
export function AttachDialog({ t, lang, doc, types, projectTpl, onClose }) {
  const { records, update } = useRecords();
  const { projects, update: updateProject } = useProjects();
  const ta = t.attach_;
  const [q, setQ] = useState("");
  const key = docKey(doc);
  const pName = (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, projectTpl) : "—";
  };
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...records]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((r) => !s || `${r.id} ${types[r.type]} ${localText(r.rock, lang)} ${pName(r.project)}`.toLowerCase().includes(s));
    // pName зависит только от projects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, q, projects, lang, types]);
  const count = records.filter((r) => r.docs?.includes(key)).length + projects.filter((p) => p.docs?.includes(key)).length;
  const shownProjects = projects.filter((p) => !q.trim() || projectName(p, projectTpl).toLowerCase().includes(q.trim().toLowerCase()));
  const toggleProject = (p) => {
    const docs = p.docs ?? [];
    updateProject(p.id, { docs: docs.includes(key) ? docs.filter((x) => x !== key) : [...docs, key] });
  };

  const toggle = (r) => {
    const docs = r.docs ?? [];
    update(r.id, { docs: docs.includes(key) ? docs.filter((x) => x !== key) : [...docs, key] });
  };

  return (
    <Modal
      title={ta.title}
      closeLabel={t.close}
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className="text-muted">{fill(ta.count, { n: count })}</span>
          <span className="flex-1" />
          <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" onClick={onClose}>
            {ta.done}
          </button>
        </>
      }
    >
      <p className="m-0">
        <b>{doc.title}</b>
      </p>
      <input type="search" className="gn-input" placeholder={ta.search} aria-label={ta.search} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {shownProjects.length > 0 && (
        <>
          <h3 className="m-0 text-[13px] font-semibold">{ta.toProject}</h3>
          <ul className="m-0 list-none p-0">
            {shownProjects.map((p) => (
              <li key={p.id} className="border-t border-divider first:border-t-0">
                <label className="flex cursor-pointer items-center gap-3 py-2">
                  <input type="checkbox" checked={Boolean(p.docs?.includes(key))} onChange={() => toggleProject(p)} />
                  <b className="min-w-0 flex-1">{projectName(p, projectTpl)}</b>
                  <span className="text-muted">{ta.wholeProject}</span>
                </label>
              </li>
            ))}
          </ul>
          <h3 className="m-0 text-[13px] font-semibold">{ta.toRecords}</h3>
        </>
      )}
      {list.length ? (
        <ul className="m-0 list-none p-0">
          {list.map((r) => (
            <li key={r.id} className="border-t border-divider first:border-t-0">
              <label className="flex cursor-pointer items-center gap-3 py-2">
                <input type="checkbox" checked={Boolean(r.docs?.includes(key))} onChange={() => toggle(r)} />
                <span className="min-w-0 flex-1">
                  <b>{r.id}</b> · {types[r.type]} · <span className="text-muted">{pName(r.project)}</span>
                  <br />
                  <span className="text-muted">
                    {shortDate(r.date)} · {localText(r.rock, lang) || "—"}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-muted">{ta.empty}</p>
      )}
    </Modal>
  );
}
