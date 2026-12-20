"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel, Tag } from "@/components/ui/Panel";
import { downloadFile, openFile } from "@/lib/file-store";
import { localeShort } from "@/lib/i18n/config";
import { fill } from "@/lib/i18n/fill";
import { docFile, docKey, docUrl, isOwn, useLibrary } from "@/lib/library-store";
import { projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { localText, shortDate } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { DocCover } from "./DocCover";
import { AttachDialog, UploadDialog } from "./LibraryDialogs";

// Страница документа библиотеки. Файл свой (IndexedDB или сервер) или из общего каталога
// (сервер); у демо-документов файла нет, у документа каталога может быть только ссылка.

export function DocumentCrumb({ id, root }) {
  const { docs } = useLibrary();
  const d = docs.find((x) => docKey(x) === id);
  return (
    <>
      <span className="font-normal text-muted">{root} / </span>
      {d ? d.title : "…"}
    </>
  );
}

export function DocumentView({ id, lang, t, types, projectTpl }) {
  const lib = useLibrary();
  const { records } = useRecords();
  const { projects } = useProjects();
  const router = useRouter();
  const [dialog, setDialog] = useState(null); // "attach" | "edit"
  const [error, setError] = useState(null);
  const d = lib.docs.find((x) => docKey(x) === id);

  if (!d) {
    if (!lib.ready) return <p className="m-0 p-4 text-muted">{t.loading}</p>;
    return (
      <div className="p-4">
        <Panel title={t.notFound}>
          <p className="m-0 mb-3 text-muted">{t.notFoundText}</p>
          <Link href={`/${lang}/library`} className="gn-btn hover:no-underline">
            {t.backToLibrary}
          </Link>
        </Panel>
      </div>
    );
  }

  const key = docKey(d);
  const own = isOwn(d);
  const file = docFile(d);
  const url = docUrl(d);
  const attached = records.filter((r) => r.docs?.includes(key));
  const attachedProjects = projects.filter((p) => p.docs?.includes(key));
  const pName = (pid) => {
    const p = projects.find((x) => x.id === pid);
    return p ? projectName(p, projectTpl) : "—";
  };

  const open = async () => {
    setError(null);
    if (!(await openFile(file, d.fileName).catch(() => false))) setError(t.fileMissing);
  };
  const download = async () => {
    setError(null);
    if (!(await downloadFile(file, d.fileName).catch(() => false))) setError(t.fileMissing);
  };

  return (
    <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
      <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
        <section className="gn-panel flex flex-col gap-4 p-4 sm:flex-row">
          <DocCover doc={d} formatLabel={t.formats[d.format]} className="h-[220px] w-full flex-none sm:w-[160px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h1 className="m-0 text-xl font-semibold">{d.title}</h1>
            <span className="text-muted">
              {d.authors || "—"} · {d.year}
            </span>
            <div className="flex flex-wrap gap-1">
              <Tag>{t.tabs[d.section]}</Tag>
              <Tag>{t.topics[d.topic]}</Tag>
              {(d.tags ?? []).map((x) => (
                <Tag key={x}>{x}</Tag>
              ))}
            </div>
            {d.description ? <p className="m-0 whitespace-pre-line">{d.description}</p> : <p className="m-0 text-muted">{t.noDescription}</p>}
            <dl className="m-0 mt-1 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-divider pt-2 md:grid-cols-4">
              {[
                [t.format, t.formats[d.format]],
                [t.language, localeShort[d.lang]],
                [t.pages, d.pages ?? "—"],
                [t.size, d.sizeMb ? `${d.sizeMb} MB` : "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-muted">{k}</dt>
                  <dd className="m-0">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <Panel title={t.reader}>
          {file ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 break-all text-muted">
                {d.fileName}
                {own && ` · ${fill(t.uploadedAt, { date: shortDate(d.createdAt) })}`}
              </span>
              <button type="button" className="gn-btn gn-btn-primary min-h-8 py-[5px]" onClick={open}>
                {t.openFile}
              </button>
              <button type="button" className="gn-btn" onClick={download}>
                {t.downloadFile}
              </button>
            </div>
          ) : (
            <div className={`gn-placeholder flex-col gap-1 px-4 text-center ${url ? "py-5" : "py-10"}`}>
              <b className="text-text">{t.noFileTitle}</b>
              <span>{t.noFileText}</span>
            </div>
          )}
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer" className="gn-btn mt-2 hover:no-underline">
              {t.openLink}
            </a>
          )}
          {error && (
            <p className="m-0 mt-2 text-danger" role="alert">
              {error}
            </p>
          )}
        </Panel>

        <Panel
          title={fill(t.attachedTo, { n: attached.length + attachedProjects.length })}
          action={
            <button type="button" className="gn-btn gn-btn-sm" onClick={() => setDialog("attach")}>
              {t.attach}
            </button>
          }
        >
          {attached.length || attachedProjects.length ? (
            <ul className="m-0 list-none p-0">
              {attachedProjects.map((p) => (
                <li key={p.id} className="flex gap-3 border-t border-divider py-[7px]">
                  <Link href={`/${lang}/projects/${p.id}?tab=files`} className="font-semibold">
                    {projectName(p, projectTpl)}
                  </Link>
                  <span className="min-w-0 flex-1 text-muted">{t.attach_.wholeProject}</span>
                </li>
              ))}
              {attached.map((r) => (
                <li key={r.id} className="flex gap-3 border-t border-divider py-[7px]">
                  <Link href={`/${lang}/records/${r.id}`} className="font-semibold">
                    {r.id}
                  </Link>
                  <span className="min-w-0 flex-1 truncate">
                    {types[r.type]} · {localText(r.rock, lang) || "—"}
                  </span>
                  <span className="text-muted">{pName(r.project)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-muted">{t.notAttached}</p>
          )}
        </Panel>
      </div>

      <aside className="flex w-full flex-none flex-col gap-2 lg:sticky lg:top-16 lg:w-[260px]">
        <div className="gn-panel flex flex-col gap-2 p-3">
          {lib.canOffline(d) && (
            <button
              type="button"
              className="gn-btn"
              aria-pressed={lib.offline.has(key)}
              onClick={() => lib.toggleOffline(d).catch(() => setError(t.offlineFailed))}
            >
              {lib.offline.has(key) ? `✓ ${t.offlineReady}` : t.download}
            </button>
          )}
          <button type="button" className="gn-btn" aria-pressed={lib.saved.has(key)} onClick={() => lib.toggleSaved(d)}>
            {lib.saved.has(key) ? `✓ ${t.saved}` : t.save}
          </button>
          <button type="button" className="gn-btn" onClick={() => setDialog("attach")}>
            {t.attach}
          </button>
          {own && (
            <>
              <button type="button" className="gn-btn" onClick={() => setDialog("edit")}>
                {t.edit}
              </button>
              <button
                type="button"
                className="gn-btn border-danger text-danger hover:text-danger"
                onClick={async () => {
                  if (!window.confirm(fill(t.deleteConfirm, { name: d.title }))) return;
                  await lib.removeDoc(d.id);
                  router.push(`/${lang}/library`);
                }}
              >
                {t.delete}
              </button>
            </>
          )}
          <Link href={`/${lang}/library?doc=${key}`} className="gn-btn hover:no-underline">
            {t.backToLibrary}
          </Link>
        </div>
        <p className="m-0 text-[12px] text-muted">{own ? t.ownNote : t.demoNote}</p>
      </aside>

      {dialog === "attach" && <AttachDialog t={t} lang={lang} doc={d} types={types} projectTpl={projectTpl} onClose={() => setDialog(null)} />}
      {dialog === "edit" && <UploadDialog t={t} lang={lang} doc={d} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
    </div>
  );
}
