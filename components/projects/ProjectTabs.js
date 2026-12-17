"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { DocCover } from "@/components/library/DocCover";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { AREA_COLOR } from "@/lib/area";
import { deleteFile, openFile, putFile } from "@/lib/file-store";
import { docKey, useLibrary } from "@/lib/library-store";
import { useProjects } from "@/lib/projects-store";
import { useMapLayers } from "@/lib/map-layers-store";
import { useMemberName } from "@/lib/workspace-store";
import { Panel, ProgressBar, Tag } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { DEMO_TODAY, dm, dmy, progressOf } from "@/lib/projects";
import { ME, nowIso } from "@/lib/records";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";
import { PROFILE_COLOR, picketText, profileLayers, profileProgress } from "@/lib/profiles";

// Вкладки страницы проекта: Задачи, Карта, Файлы, Активность.
// Изменения (задачи, файлы) передаются наверх через onChange → хранилище проектов.


const taskTitle = (task, lang) => (typeof task.title === "string" ? task.title : task.title[lang]);
// "2026-10-24T14:32" → "24.10.2026 14:32"
const dateTime = (iso) => `${dmy(iso.slice(0, 10))} ${iso.slice(11, 16)}`;

const isOverdue = (task) => task.status !== "done" && task.due && task.due < DEMO_TODAY;
const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999");

function Avatar({ size = 24 }) {
  return <span aria-hidden="true" className="inline-block flex-none rounded-full bg-border" style={{ width: size, height: size }} />;
}

function Empty({ children }) {
  return (
    <Panel>
      <p className="m-0 py-6 text-center text-muted">{children}</p>
    </Panel>
  );
}

// ---------- Обзор: ближайшие задачи ----------

export function UpcomingTasks({ p, lang, t, tp, tm, onShowAll }) {
  const nameOf = useMemberName(tm);
  const open = (p.taskList ?? []).filter((x) => x.status !== "done").sort(byDue);
  return (
    <Panel
      title={t.upcomingTasks}
      action={
        <button type="button" className="gn-btn gn-btn-sm" onClick={onShowAll}>
          {t.allTasks}
        </button>
      }
    >
      <ProgressBar value={progressOf(p)} />
      <span className="text-muted">
        {fill(tp.tasks, p.tasks)}
        {p.tasks.overdue > 0 && <span className="text-danger"> · {fill(tp.overdue, { n: p.tasks.overdue })}</span>}
      </span>
      {open.length ? (
        <ul className="m-0 mt-2 list-none p-0">
          {open.slice(0, 3).map((task) => (
            <li key={task.id} className="flex gap-3 border-t border-divider py-[7px]">
              <span className="min-w-0 flex-1 truncate">{taskTitle(task, lang)}</span>
              <span className="text-muted">{nameOf(task.assignee)}</span>
              <span className={isOverdue(task) ? "text-danger" : "text-muted"}>{dm(task.due)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 mt-2 border-t border-divider pt-2 text-muted">{t.noOpenTasks}</p>
      )}
    </Panel>
  );
}

// ---------- Задачи ----------

export function TasksTab({ p, lang, t, tm, onChange }) {
  const nameOf = useMemberName(tm);
  const [filter, setFilter] = useState("open");
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const list = p.taskList ?? [];

  const visible = list
    .filter((x) => (filter === "all" ? true : filter === "done" ? x.status === "done" : x.status !== "done"))
    .sort((a, b) => (filter === "done" ? (b.doneAt || "").localeCompare(a.doneAt || "") : byDue(a, b)));
  const counts = {
    open: list.filter((x) => x.status !== "done").length,
    done: list.filter((x) => x.status === "done").length,
    all: list.length,
  };

  function add(e) {
    e.preventDefault();
    if (!title.trim()) return;
    onChange([
      ...list,
      { id: `${p.id}-t${Date.now().toString(36)}`, title: title.trim(), assignee: assignee ? Number(assignee) : null, due: due || null, status: "todo" },
    ]);
    setTitle("");
    setDue("");
  }

  function toggle(task) {
    onChange(
      list.map((x) =>
        x.id !== task.id ? x : x.status === "done" ? { ...x, status: "todo", doneAt: undefined } : { ...x, status: "done", doneAt: nowIso() }
      )
    );
  }

  return (
    <>
      <Panel title={t.newTask}>
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <input
            className="gn-input min-w-[200px] flex-1"
            aria-label={t.taskTitle}
            placeholder={t.taskTitle}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="gn-select">
            <span className="sr-only">{t.assignee}</span>
            <select className="gn-btn" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">{t.noAssignee}</option>
              {p.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {nameOf(m.id)}
                </option>
              ))}
            </select>
          </label>
          <input type="date" className="gn-input w-auto" aria-label={t.due} value={due} onChange={(e) => setDue(e.target.value)} />
          <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3" disabled={!title.trim()}>
            {t.addTask}
          </button>
        </form>
      </Panel>

      <section className="gn-panel">
        <div className="px-3 py-2.5">
          <Segmented
            label={t.tabs.tasks}
            value={filter}
            onChange={setFilter}
            items={["open", "done", "all"].map((id) => ({ id, label: `${t.taskTabs[id]} ${counts[id]}` }))}
          />
        </div>
        {visible.length === 0 ? (
          <p className="m-0 border-t border-divider px-3 py-6 text-center text-muted">{t.noTasks}</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {visible.map((task) => {
              const name = taskTitle(task, lang);
              const done = task.status === "done";
              return (
                <li key={task.id} className="flex items-start gap-3 border-t border-divider px-3 py-2">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 flex-none accent-accent"
                    checked={done}
                    onChange={() => toggle(task)}
                    aria-label={fill(t.markDone, { title: name })}
                  />
                  <div className="min-w-0 flex-1">
                    <span className={done ? "text-muted line-through" : ""}>{name}</span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted">
                      {task.status === "doing" && <Tag tone="accent">{t.taskStatuses.doing}</Tag>}
                      {isOverdue(task) && <Tag tone="danger">{t.overdueTag}</Tag>}
                      <span className="inline-flex items-center gap-1.5">
                        {task.assignee && <Avatar size={16} />}
                        {task.assignee ? nameOf(task.assignee) : t.noAssignee}
                      </span>
                      {task.due && (
                        <span className={isOverdue(task) ? "text-danger" : ""}>{fill(t.dueOn, { date: dmy(task.due) })}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="gn-btn gn-btn-ghost w-8 flex-none px-0 min-[900px]:min-h-7"
                    aria-label={fill(t.deleteTask, { title: name })}
                    onClick={() => onChange(list.filter((x) => x.id !== task.id))}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

// ---------- Карта ----------

export function MapTab({ records, projectId, area, profiles, lang, t, types, tmap }) {
  const [cf] = useCoordFormat();
  const [selected, setSelected] = useState(null);
  // Слои, импортированные на большой карте в этот проект
  const { layers } = useMapLayers();
  const own = layers.filter((l) => l.project === projectId);
  const pts = records.filter((r) => r.coords);
  // Профили опробования: отобранные пикеты — зелёные, следующий свободный — для новой пробы
  // (мемоизирует React Compiler)
  const progress = profiles?.lines?.length ? profileProgress(profiles, records) : null;
  const profLines = profileLayers(profiles, tmap.profileLabels, "", progress?.done);
  let nextPk = null;
  for (const p of profiles?.lines ?? []) {
    const k = (p.points ?? []).findIndex((_, i) => !progress?.done.has(`${p.no}:${i}`));
    if (k >= 0) {
      nextPk = { no: p.no, k };
      break;
    }
  }
  if (!pts.length && !area) return <Empty>{t.mapEmpty}</Empty>;

  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
      <section className="min-w-0 flex-1">
        <MiniMap records={pts} project={projectId} area={area} layers={own} profiles={profLines} highlight={selected} onSelect={setSelected} height={460} labels={miniLabels(tmap, fill(t.mapPoints, { n: pts.length }))} />
      </section>

      <Panel
        title={fill(t.mapPoints, { n: pts.length })}
        action={<Link href={`/${lang}/map?project=${projectId}`} className="gn-btn gn-btn-sm">{t.openFullMap}</Link>}
        className="xl:w-[280px] xl:flex-none"
      >
        <ul className="m-0 list-none p-0">
          {pts.map((r) => (
            <li
              key={r.id}
              onMouseEnter={() => setSelected(r.id)}
              onMouseLeave={() => setSelected(null)}
              className={`-mx-3 border-t border-divider px-3 py-[7px] ${selected === r.id ? "bg-accent-soft" : ""}`}
            >
              <div className="flex gap-2">
                <Link href={`/${lang}/records/${r.id}`} className="flex-1 font-semibold text-text">
                  {r.id}
                </Link>
                <span className="text-muted">{types[r.type]}</span>
              </div>
              <span className="text-[12px] text-muted">
                {coordText(r.coords.lat, r.coords.lon, cf)}{r.coords.acc != null && ` ±${r.coords.acc}`}
              </span>
            </li>
          ))}
        </ul>
        {!pts.length && <p className="m-0 text-muted">{t.mapEmpty}</p>}
        {progress && progress.total > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-divider pt-2">
            <span className="flex items-center gap-2 text-[12px]">
              <span className="inline-block w-5 flex-none border-t-2" style={{ borderColor: PROFILE_COLOR }} aria-hidden="true" />
              <b>{fill(tmap.profileLabels.progress, { n: progress.count, total: progress.total })}</b>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.count}>
              <span className="block h-full bg-[#1e9650]" style={{ width: `${(progress.count / progress.total) * 100}%` }} />
            </span>
            {nextPk && (
              <Link href={`/${lang}/records/new?project=${projectId}&type=sample&profile=${nextPk.no}&picket=${nextPk.k}`} className="gn-btn gn-btn-sm self-start hover:no-underline">
                + {fill(tmap.profileLabels.next, { p: picketText(profiles, nextPk.no, nextPk.k, tmap.profileLabels) })}
              </Link>
            )}
          </div>
        )}
        {area && (
          <p className="m-0 flex items-center gap-2 border-t border-divider pt-2 text-[12px] text-muted">
            <span className="inline-block w-5 flex-none border-t-2 border-dashed" style={{ borderColor: AREA_COLOR }} aria-hidden="true" />
            {fill(t.mapAreaSize, { n: new Intl.NumberFormat(lang, { maximumFractionDigits: area.km2 < 10 ? 2 : 1 }).format(area.km2) })}
          </p>
        )}
      </Panel>
    </div>
  );
}

// ---------- Файлы ----------

const KIND_BY_EXT = { pdf: "pdf", kml: "kml", kmz: "kml", csv: "csv", zip: "zip", rar: "zip", "7z": "zip", xlsx: "xlsx", xls: "xlsx", png: "image", jpg: "image", jpeg: "image", tif: "image", tiff: "image" };

function fileSize(kb, t, lang) {
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} ${t.units.kb}`;
  const mb = (kb / 1024).toFixed(1);
  return `${lang === "en" ? mb : mb.replace(".", ",")} ${t.units.mb}`;
}

export function FilesTab({ p, records, lang, t, tm, tlib, onChange }) {
  const nameOf = useMemberName(tm);
  const input = useRef(null);
  const files = p.files ?? [];

  // Содержимое — в хранилище файлов (сервер или IndexedDB), в проекте — описание.
  // stored: true — файл можно открыть (у демо-файлов содержимого нет)
  const [busy, setBusy] = useState(false);
  async function upload(e) {
    const list = [...e.target.files];
    e.target.value = "";
    if (!list.length) return;
    setBusy(true);
    try {
      const picked = [];
      for (const [i, f] of list.entries()) {
        const id = `${p.id}-f${Date.now().toString(36)}${i}`;
        await putFile(id, f);
        picked.push({
          id,
          name: f.name,
          kind: KIND_BY_EXT[f.name.split(".").pop().toLowerCase()] ?? "other",
          sizeKb: f.size / 1024,
          author: ME,
          at: nowIso(),
          stored: true,
        });
      }
      onChange([...picked, ...files]);
    } catch (err) {
      console.error(err);
    } finally {
      setBusy(false);
    }
  }

  const sorted = [...files].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="flex flex-col gap-3">
    <section className="gn-panel">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <h2 className="m-0 flex-1 text-[13px] font-semibold">{fill(t.filesTitle, { n: files.length })}</h2>
        <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} onChange={upload} />
        <button type="button" className="gn-btn" disabled={busy} onClick={() => input.current?.click()}>
          {t.upload}
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="m-0 border-t border-divider px-3 py-6 text-center text-muted">{t.noFiles}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="gn-table">
            <thead>
              <tr>
                {["name", "size", "author", "date"].map((c) => (
                  <th key={c} scope="col">
                    {t.fileCols[c]}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">{t.deleteFile.replace(": {name}", "")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => (
                <tr key={f.id} className="cursor-default">
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="gn-tag w-[78px] text-center">{t.fileKinds[f.kind] ?? t.fileKinds.other}</span>
                      {f.stored ? (
                        <button type="button" className="cursor-pointer break-all border-0 bg-transparent p-0 text-left text-link hover:underline" onClick={() => openFile(f.id)}>
                          {f.name}
                        </button>
                      ) : (
                        <span className="break-all">{f.name}</span>
                      )}
                    </span>
                  </td>
                  <td className="whitespace-nowrap text-muted">{fileSize(f.sizeKb, t, lang)}</td>
                  <td className="whitespace-nowrap">{nameOf(f.author)}</td>
                  <td className="whitespace-nowrap text-muted">{dateTime(f.at)}</td>
                  <td className="w-10 py-1 text-right">
                    <button
                      type="button"
                      className="gn-btn gn-btn-ghost w-8 px-0 min-[900px]:min-h-7"
                      aria-label={fill(t.deleteFile, { name: f.name })}
                      onClick={() => {
                        if (f.stored) deleteFile(f.id).catch(() => {});
                        onChange(files.filter((x) => x.id !== f.id));
                      }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="m-0 border-t border-divider px-3 py-2 text-[12px] text-muted">{t.filesHint}</p>
    </section>
    <ProjectMaterials p={p} records={records} lang={lang} t={t} tlib={tlib} />
    </div>
  );
}

// Материалы из библиотеки: прикреплённые к проекту целиком и к его точкам (поле docs).
// Документ показывается один раз, рядом — к чему он прикреплён.
function ProjectMaterials({ p, records, lang, t, tlib }) {
  const { docs } = useLibrary();
  const { update } = useProjects();
  const keys = new Map(); // id документа → { project: bool, records: [id] }
  for (const k of p.docs ?? []) keys.set(k, { project: true, records: [] });
  for (const r of records)
    for (const k of r.docs ?? []) {
      const e = keys.get(k) ?? { project: false, records: [] };
      e.records.push(r.id);
      keys.set(k, e);
    }
  const list = [...keys].map(([k, e]) => ({ doc: docs.find((d) => docKey(d) === k), ...e })).filter((x) => x.doc);
  const detach = (k) => update(p.id, { docs: (p.docs ?? []).filter((x) => x !== k) });

  return (
    <section className="gn-panel">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <h2 className="m-0 flex-1 text-[13px] font-semibold">{fill(t.materialsTitle, { n: list.length })}</h2>
        <Link href={`/${lang}/library`} className="gn-btn hover:no-underline">
          {t.openLibrary}
        </Link>
      </div>
      {list.length ? (
        <ul className="m-0 list-none p-0">
          {list.map(({ doc, project, records: ids }) => (
            <li key={docKey(doc)} className="flex items-center gap-3 border-t border-divider px-3 py-2">
              <DocCover doc={doc} formatLabel={tlib.formats[doc.format]} compact className="h-10 w-8 flex-none p-1 [&>span]:text-[9px]" />
              <span className="min-w-0 flex-1">
                <Link href={`/${lang}/library/${docKey(doc)}`} className="block truncate font-semibold text-text">
                  {doc.title}
                </Link>
                <span className="block truncate text-muted">
                  {doc.authors || "—"} · {doc.year}
                </span>
              </span>
              <span className="flex max-w-[45%] flex-wrap items-center justify-end gap-1.5">
                {project && <Tag tone="accent">{t.wholeProject}</Tag>}
                {ids.map((id) => (
                  <Link key={id} href={`/${lang}/records/${id}`} className="gn-tag hover:no-underline">
                    {id}
                  </Link>
                ))}
              </span>
              {project && (
                <button type="button" className="gn-btn h-7 w-7 flex-none p-0" aria-label={fill(t.detachFromProject, { name: doc.title })} title={fill(t.detachFromProject, { name: doc.title })} onClick={() => detach(docKey(doc))}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 border-t border-divider px-3 py-6 text-center text-muted">{t.noMaterials}</p>
      )}
    </section>
  );
}

// ---------- Активность ----------

// Журнал собирается из данных проекта: участники, записи, задачи, файлы, статус
function buildActivity(p, records, lang, t, tp, nameOf, types) {
  const e = t.events;
  const lead = p.members.find((m) => m.role === "lead")?.id ?? null;
  const firstFile = (p.files ?? []).map((f) => f.at.slice(0, 10)).sort()[0];
  const createdAt = p.createdAt ?? `${firstFile && firstFile < p.start ? firstFile : p.start}T09:00`;
  const nth = (i) => p.members[i % (p.members.length || 1)]?.id ?? lead;

  const events = [
    { id: "created", at: createdAt, who: lead, text: e.created },
    ...p.members
      .filter((m) => m.id !== lead)
      .map((m) => ({ id: `m${m.id}`, at: createdAt, who: lead, text: fill(e.member, { who: nameOf(m.id) }) })),
    ...records.map((r, i) => ({ id: r.id, at: r.date, who: r.author ?? nth(i + 1), text: fill(e.record, { id: r.id, type: types[r.type] }) })),
    ...(p.taskList ?? [])
      .filter((x) => x.status === "done" && x.doneAt)
      .map((x) => ({ id: x.id, at: x.doneAt, who: x.assignee, text: fill(e.taskDone, { title: taskTitle(x, lang) }) })),
    ...(p.files ?? []).map((f) => ({ id: f.id, at: f.at, who: f.author, text: fill(e.file, { name: f.name }) })),
  ];
  if (p.status === "active" && p.start <= DEMO_TODAY) {
    events.push({ id: "st-active", at: `${p.start}T08:30`, who: lead, text: fill(e.status, { status: tp.statuses.active }) });
  }
  if (p.status === "done" || p.status === "archived") {
    events.push({ id: "st-done", at: `${p.end}T18:00`, who: lead, text: fill(e.status, { status: tp.statuses.done }) });
  }
  if (p.status === "archived") {
    events.push({ id: "st-arch", at: `${p.end}T18:05`, who: lead, text: fill(e.status, { status: tp.statuses.archived }) });
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export function ActivityTab({ p, records, lang, t, tp, tm, types }) {
  const nameOf = useMemberName(tm);
  const events = buildActivity(p, records, lang, t, tp, nameOf, types);
  if (!events.length) return <Empty>{t.noActivity}</Empty>;

  // Группируем по дням
  const days = [];
  for (const ev of events) {
    const day = ev.at.slice(0, 10);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1).items.push(ev);
  }

  return (
    <Panel title={t.activityTitle}>
      {days.map(({ day, items }) => (
        <section key={day} className="border-t border-divider pt-2 pb-1">
          <h3 className="m-0 mb-1 text-[12px] font-semibold text-muted">{dmy(day)}</h3>
          <ul className="m-0 list-none p-0">
            {items.map((ev) => (
              <li key={ev.id} className="flex items-start gap-2.5 py-1.5">
                <Avatar size={22} />
                <span className="min-w-0 flex-1">
                  {ev.text}
                  <br />
                  <span className="text-[12px] text-muted">
                    {nameOf(ev.who)} · {ev.at.slice(11, 16)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Panel>
  );
}
