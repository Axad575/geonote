"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FormError } from "@/components/auth/FormError";
import { Panel, Tag } from "@/components/ui/Panel";
import { fill } from "@/lib/i18n/fill";
import { dm, projectDescription, projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { useRecords } from "@/lib/records-store";
import { useMemberName, useWorkspace } from "@/lib/workspace-store";
import { ImportDialog } from "@/components/map/ImportDialog";
import { layerSummary } from "@/components/map/MapSidebar";
import { LAYER_COLORS, useMapLayers } from "@/lib/map-layers-store";
import { deleteFile } from "@/lib/file-store";
import { PROFILE_DEFAULTS, makeProfiles, profileLayers } from "@/lib/profiles";
import { AreaEditor } from "./AreaEditor";
import { PRIORITY_TONE, useProjectOrStatus } from "./ProjectView";

const STATUSES = ["upcoming", "active", "done"];
const noop = () => () => {};
const PRIORITIES = ["low", "medium", "high", "critical"];
const CRS = ["wgs84", "utm41", "utm42"];

const EMPTY = {
  name: "",
  description: "",
  category: "survey",
  start: "",
  end: "",
  budget: "",
  status: "upcoming",
  priority: "medium",
  crs: "wgs84",
  area: null,
  profiles: null,
  members: [],
};

// Проект, которого ещё нет: слои импортируются в него, id подставляется при создании
const NEW_ID = "__new";

// Добавить слои, импортированные в форме, когда у проекта уже есть id
function addLayers(add, layers, projectId) {
  for (const { id: _tmp, visible: _v, ...l } of layers) add({ ...l, project: l.scope === "personal" ? null : projectId });
}

// Страница «Новый проект»
export function NewProjectForm(props) {
  const { create } = useProjects();
  const { add } = useMapLayers();
  const router = useRouter();
  // Себя (владельца) сразу добавляем руководителем
  const { team } = useWorkspace();
  const me = team.find((m) => m.me);
  const initial = { ...EMPTY, members: me ? [{ id: me.id, role: "lead" }] : [] };

  return (
    <ProjectForm
      {...props}
      initial={initial}
      onSubmit={(data, layers) => {
        const id = create(data);
        addLayers(add, layers, id);
        router.push(`/${props.lang}/projects/${id}`);
      }}
    />
  );
}

// Страница «Редактирование проекта»
export function EditProjectForm({ id, ...props }) {
  const { update, remove } = useProjects();
  const { add } = useMapLayers();
  const { records } = useRecords();
  const router = useRouter();
  const { p, status } = useProjectOrStatus(id, props.t, props.lang);
  if (!p) return status;

  const back = `/${props.lang}/projects/${id}`;
  const initial = {
    ...EMPTY,
    ...p,
    // У демо-проектов название и описание берутся из словаря — подставляем их в поля
    name: projectName(p, props.tp.projectTpl),
    description: projectDescription(p, props.tp.description),
    budget: p.budget ? String(p.budget) : "",
    // Архивный проект в форме показываем как завершённый; архив — отдельной кнопкой
    status: p.status === "archived" ? "done" : p.status,
  };

  return (
    <ProjectForm
      {...props}
      key={p.id}
      initial={initial}
      editing={p}
      records={records.filter((r) => r.project === p.id)}
      onSubmit={(data, layers) => {
        addLayers(add, layers, id);
        update(id, { ...data, status: p.status === "archived" && data.status === "done" ? "archived" : data.status });
        router.push(back);
      }}
      onArchive={() => {
        update(id, { status: p.status === "archived" ? "active" : "archived" });
        router.push(back);
      }}
      onDelete={() => {
        remove(id);
        router.push(`/${props.lang}/projects`);
      }}
    />
  );
}

function ProjectForm({ lang, t, f, tp, tm, tmap, initial, editing, records, onSubmit, onArchive, onDelete }) {
  // Участников выбираем из активных участников текущего пространства
  const { team } = useWorkspace();
  const nameOf = useMemberName(tm);
  const [v, setV] = useState(initial);
  const [error, setError] = useState(null);
  const [invalid, setInvalid] = useState({});
  // Редактор района монтируется после гидратации: район есть только в браузере, а его
  // начальное состояние берётся из формы один раз
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  // ok | drawing (контур не замкнут) | invalid (стороны пересекаются)
  const [areaStatus, setAreaStatus] = useState("ok");
  // Слои, импортированные в форме: сохраняются вместе с проектом
  const [newLayers, setNewLayers] = useState([]);
  const [importing, setImporting] = useState(false);
  const mapApi = useRef(null);
  // Форму закрыли без сохранения (Отмена, переход, закрытие вкладки) — картинки
  // импортированных растров уже лежат в хранилище файлов, удаляем их
  const pending = useRef([]);
  const saved = useRef(false);
  useEffect(() => {
    pending.current = newLayers;
  }, [newLayers]);
  useEffect(() => {
    const drop = () => {
      if (saved.current) return;
      for (const l of pending.current) if (l.image) deleteFile(l.image).catch(() => {});
      pending.current = [];
    };
    window.addEventListener("pagehide", drop);
    return () => {
      window.removeEventListener("pagehide", drop);
      drop();
    };
  }, []);
  const { layers: storedLayers } = useMapLayers();
  const projectId = editing?.id ?? NEW_ID;
  const mapLayers = useMemo(
    () => [...newLayers, ...(editing ? storedLayers.filter((l) => l.project === editing.id && l.format !== "xyz") : [])],
    [newLayers, storedLayers, editing]
  );
  // Профили опробования: поля ввода — строками, расчёт — по району
  const [prof, setProf] = useState(() => {
    const p = initial.profiles ?? PROFILE_DEFAULTS;
    return { on: !!initial.profiles, azimuth: String(p.azimuth), spacing: String(p.spacing), step: String(p.step) };
  });
  const profParams = { azimuth: Number(prof.azimuth.replace(",", ".")), spacing: Number(prof.spacing.replace(",", ".")), step: Number(prof.step.replace(",", ".") || 0) };
  const profResult = useMemo(
    () => (prof.on && v.area?.geometry ? makeProfiles(v.area.geometry, profParams) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prof.on, prof.azimuth, prof.spacing, prof.step, v.area]
  );
  const profLabels = { profile: tmap.profileLabels.profile, picket: tmap.profileLabels.picket, m: tmap.profileLabels.m };
  const profShown = useMemo(
    () => (profResult?.lines ? profileLayers({ ...profParams, lines: profResult.lines }, profLabels) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profResult]
  );
  const setP = (k) => (e) => setProf((s) => ({ ...s, [k]: e.target.value.replace(/[^\d.,]/g, "") }));
  const set = (k) => (val) => {
    setV((s) => ({ ...s, [k]: val }));
    // Исправленное поле больше не подсвечиваем
    if (invalid[k]) setInvalid((s) => ({ ...s, [k]: false }));
  };

  const cancelHref = editing ? `/${lang}/projects/${editing.id}` : `/${lang}/projects`;
  const available = team.filter((m) => !v.members.some((x) => x.id === m.id));

  function submit(e) {
    e.preventDefault();
    const name = v.name.trim();
    let err = null;
    const bad = {};
    if (!name) {
      err = f.errName;
      bad.name = true;
    } else if (!v.start || !v.end) {
      err = f.errDates;
      bad.start = !v.start;
      bad.end = !v.end;
    } else if (v.end < v.start) {
      err = f.errOrder;
      bad.end = true;
    } else if (areaStatus !== "ok") {
      err = areaStatus === "drawing" ? f.errAreaDrawing : f.errAreaInvalid;
    } else if (prof.on && !v.area) {
      err = f.profiles.errNoArea;
    } else if (prof.on && profResult?.error) {
      err = f.profiles.errors[profResult.error];
    }
    setError(err);
    setInvalid(bad);
    if (err) return;

    saved.current = true;
    onSubmit({
      name,
      description: v.description.trim(),
      category: v.category,
      start: v.start,
      end: v.end,
      budget: v.budget ? Number(v.budget) : null,
      status: v.status,
      priority: v.priority,
      crs: v.crs,
      area: v.area,
      profiles: prof.on && profResult?.lines ? { ...profParams, lines: profResult.lines } : null,
      members: v.members,
    }, newLayers);
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <Link href={`/${lang}/projects`} className="text-muted">
          {tp.title}
        </Link>
        <span className="text-muted"> /</span>
        <h1 className="m-0 mt-1 text-xl font-semibold">{editing ? f.editTitle : f.newTitle}</h1>
      </div>

      <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
        <form onSubmit={submit} noValidate className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <Panel title={f.basics}>
            <div className="flex flex-col gap-3">
              <Field label={`${f.name} *`}>
                <input
                  className="gn-input"
                  value={v.name}
                  onChange={(e) => set("name")(e.target.value)}
                  placeholder={f.namePlaceholder}
                  aria-invalid={invalid.name || undefined}
                  required
                  autoFocus={!editing}
                />
              </Field>
              <Field label={f.description}>
                <textarea className="gn-input h-24 resize-y" value={v.description} onChange={(e) => set("description")(e.target.value)} placeholder={f.descriptionPlaceholder} />
              </Field>
              <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
                <legend className="mb-1 p-0 font-semibold">{f.category}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(tp.categories).map(([id, label]) => (
                    <Chip key={id} checked={v.category === id} onChange={() => set("category")(id)} name="category">
                      {label}
                    </Chip>
                  ))}
                </div>
              </fieldset>
            </div>
          </Panel>

          <Panel title={f.schedule}>
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={`${f.start} *`}>
                  <input type="date" className="gn-input" value={v.start} onChange={(e) => set("start")(e.target.value)} aria-invalid={invalid.start || undefined} required />
                </Field>
                <Field label={`${f.end} *`}>
                  <input type="date" className="gn-input" value={v.end} min={v.start || undefined} onChange={(e) => set("end")(e.target.value)} aria-invalid={invalid.end || undefined} required />
                </Field>
                <Field label={f.budget}>
                  <input className="gn-input" inputMode="numeric" value={v.budget} onChange={(e) => set("budget")(e.target.value.replace(/\D/g, ""))} placeholder={f.budgetPlaceholder} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-3">
                <Choice label={f.status} value={v.status} onChange={set("status")} items={STATUSES.map((id) => ({ id, label: tp.statuses[id] }))} />
                <Choice label={f.priority} value={v.priority} onChange={set("priority")} items={PRIORITIES.map((id) => ({ id, label: tp.priorities[id] }))} />
              </div>
              <span className="text-[12px] text-muted">{f.datesHint}</span>
            </div>
          </Panel>

          <Panel title={f.area}>
            <div className="flex flex-col gap-3">
              {hydrated ? (
                <AreaEditor
                  value={v.area}
                  onChange={(area, st) => {
                    setV((s) => ({ ...s, area }));
                    setAreaStatus(st);
                  }}
                  records={records}
                  lang={lang}
                  f={f}
                  tmap={tmap}
                  crs={v.crs}
                  onCrs={set("crs")}
                  layers={mapLayers}
                  profiles={profShown}
                  apiRef={mapApi}
                />
              ) : (
                <div className="gn-placeholder h-[320px]" />
              )}
              <Field label={f.crs} className="max-w-[360px]">
                <span className="gn-select w-full">
                  <select className="gn-btn w-full justify-start text-left" value={v.crs} onChange={(e) => set("crs")(e.target.value)}>
                    {CRS.map((c) => (
                      <option key={c} value={c}>
                        {f.crsOptions[c]}
                      </option>
                    ))}
                  </select>
                </span>
              </Field>
              <span className="text-[12px] text-muted">{f.areaHint}</span>
            </div>
          </Panel>

          <Panel title={f.layers.title}>
            <div className="flex flex-col gap-2">
              <p className="m-0 text-muted">{f.layers.text}</p>
              <div>
                <button type="button" className="gn-btn" onClick={() => setImporting(true)}>
                  ⇪ {f.layers.import}
                </button>
              </div>
              {newLayers.length > 0 && (
                <ul className="m-0 list-none p-0">
                  {newLayers.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 border-t border-divider py-2">
                      <i className="inline-block h-3 w-3 flex-none rounded-[3px]" style={{ background: l.color }} aria-hidden="true" />
                      <button type="button" className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-text" onClick={() => mapApi.current?.fitLayer(l.id)}>
                        <b className="break-words">{l.name}</b> <span className="gn-tag">{tmap.formats[l.format]}</span>
                        <br />
                        <span className="text-muted">{layerSummary(l, tmap, lang)}</span>
                      </button>
                      <button
                        type="button"
                        className="gn-btn w-8 px-0 min-[900px]:min-h-7"
                        aria-label={`${f.remove}: ${l.name}`}
                        onClick={() => {
                          setNewLayers((list) => list.filter((x) => x.id !== l.id));
                          if (l.image) deleteFile(l.image).catch(() => {});
                        }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {newLayers.length > 0 && <span className="text-[12px] text-muted">{editing ? f.layers.savedOnSave : f.layers.savedOnCreate}</span>}
            </div>
          </Panel>

          <Panel title={f.profiles.title}>
            <div className="flex flex-col gap-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={prof.on} onChange={(e) => setProf((s) => ({ ...s, on: e.target.checked }))} />
                <span>{f.profiles.enable}</span>
              </label>
              <span className="text-[12px] text-muted">{f.profiles.text}</span>
              {prof.on && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label={f.profiles.azimuth}>
                      <input className="gn-input tabular-nums" inputMode="decimal" value={prof.azimuth} onChange={setP("azimuth")} aria-invalid={profResult?.error === "azimuth" || undefined} />
                    </Field>
                    <Field label={f.profiles.spacing}>
                      <input className="gn-input tabular-nums" inputMode="decimal" value={prof.spacing} onChange={setP("spacing")} aria-invalid={profResult?.error === "spacing" || profResult?.error === "tooMany" || undefined} />
                    </Field>
                    <Field label={f.profiles.step}>
                      <input className="gn-input tabular-nums" inputMode="decimal" value={prof.step} onChange={setP("step")} aria-invalid={profResult?.error === "step" || profResult?.error === "tooManyPoints" || undefined} />
                    </Field>
                  </div>
                  <span className="text-[12px] text-muted">{f.profiles.hint}</span>
                  {!v.area ? (
                    <p className="m-0 text-muted">{f.profiles.errNoArea}</p>
                  ) : profResult?.error ? (
                    <p className="m-0 text-danger" role="alert">
                      {f.profiles.errors[profResult.error]}
                    </p>
                  ) : (
                    profResult && (
                      <p className="m-0 rounded-[6px] bg-bg px-2.5 py-1.5 text-[12px]" aria-live="polite">
                        <b>{fill(f.profiles.summary, { n: profResult.lines.length })}</b>
                        <span className="text-muted">
                          {" · "}
                          {fill(f.profiles.length, { km: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(profResult.km) })}
                          {profParams.step > 0 && ` · ${fill(f.profiles.points, { n: profResult.points })}`}
                        </span>
                      </p>
                    )
                  )}
                </>
              )}
            </div>
          </Panel>

          <Panel title={f.members}>
            <div className="flex flex-col gap-2">
              <label className="gn-select self-start">
                <span className="sr-only">{f.addMember}</span>
                <select
                  className="gn-btn"
                  value=""
                  disabled={!available.length}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) set("members")([...v.members, { id, role: v.members.length ? "member" : "lead" }]);
                  }}
                >
                  <option value="">{available.length ? `+ ${f.addMember}` : f.allAdded}</option>
                  {available.map((m) => (
                    <option key={m.id} value={m.id}>
                      {nameOf(m.id)} · {tm.roles[m.role]}
                    </option>
                  ))}
                </select>
              </label>
              {v.members.length > 0 && (
                <ul className="m-0 list-none p-0">
                  {v.members.map((m) => {
                    const person = team.find((x) => x.id === m.id);
                    const label = nameOf(m.id);
                    return (
                      <li key={m.id} className="flex items-center gap-2 border-t border-divider py-2">
                        <span aria-hidden="true" className="inline-block size-6 flex-none rounded-full bg-border" />
                        <span className="min-w-0 flex-1 truncate">
                          <b>{label}</b>
                          {person?.me && <span className="text-muted"> · {tm.you}</span>}
                        </span>
                        <label className="gn-select">
                          <span className="sr-only">
                            {f.roleLabel}: {label}
                          </span>
                          <select
                            className="gn-btn min-[900px]:min-h-7 min-[900px]:py-0.5"
                            value={m.role}
                            onChange={(e) =>
                              set("members")(
                                v.members.map((x) =>
                                  x.id === m.id
                                    ? { ...x, role: e.target.value }
                                    : // Руководитель у проекта один
                                      e.target.value === "lead" && x.role === "lead"
                                      ? { ...x, role: "member" }
                                      : x,
                                ),
                              )
                            }
                          >
                            {["lead", "member"].map((r) => (
                              <option key={r} value={r}>
                                {t.roles[r]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="gn-btn w-8 px-0 min-[900px]:min-h-7"
                          aria-label={`${f.remove}: ${label}`}
                          onClick={() => set("members")(v.members.filter((x) => x.id !== m.id))}
                        >
                          ×
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <span className="text-[12px] text-muted">{f.membersHint}</span>
            </div>
          </Panel>

          <FormError>{error}</FormError>

          <div className="gn-panel flex items-center gap-2 p-3">
            <Link href={cancelHref} className="gn-btn hover:no-underline">
              {f.cancel}
            </Link>
            <span className="flex-1" />
            <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
              {editing ? f.save : f.create}
            </button>
          </div>

          {editing && <DangerZone f={f} name={initial.name} archived={editing.status === "archived"} onArchive={onArchive} onDelete={onDelete} />}
        </form>

        {importing && (
          <ImportDialog
            t={tmap}
            lang={lang}
            projects={[editing ?? { id: NEW_ID, name: v.name.trim() || f.newTitle }]}
            projectTpl={tp.projectTpl}
            defaultProject={projectId}
            filterProject={projectId}
            onClose={() => setImporting(false)}
            onImport={(layer) => {
              const id = `new-${Date.now().toString(36)}`;
              setNewLayers((list) => [
                { weight: 3, opacity: 100, ...layer, color: layer.color ?? LAYER_COLORS[list.length % LAYER_COLORS.length], visible: layer.format !== "xyz", id },
                ...list,
              ]);
              return id;
            }}
            onShow={(id) => {
              setImporting(false);
              setTimeout(() => mapApi.current?.fitLayer(id), 50);
            }}
          />
        )}

        <aside className="flex w-full flex-none flex-col gap-3 lg:w-[320px]">
          <Panel title={f.preview}>
            <PreviewCard v={v} f={f} tp={tp} />
          </Panel>
          {!editing && (
            <Panel title={f.willCreate}>
              <ul className="m-0 list-none p-0">
                {f.willCreateItems.map((x) => (
                  <li key={x} className="border-t border-divider py-[7px]">
                    {x}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title={f.tip}>
            <p className="m-0 text-muted">{f.tipText}</p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Field({ label, className = "", children }) {
  return (
    <label className={`gn-label ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

// Выбор одного значения из нескольких кнопками (radio под капотом)
function Choice({ label, value, onChange, items }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
      <legend className="mb-1 p-0 font-semibold">{label}</legend>
      <div className="gn-seg flex-wrap">
        {items.map((it) => (
          <label key={it.id} className="gn-seg-item">
            <input type="radio" className="sr-only" name={label} checked={value === it.id} onChange={() => onChange(it.id)} />
            <span>{it.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Chip({ checked, onChange, name, children }) {
  return (
    <label className="gn-chip">
      <input type="radio" className="sr-only" name={name} checked={checked} onChange={onChange} />
      <span>{children}</span>
    </label>
  );
}

function PreviewCard({ v, f, tp }) {
  const dates = v.start || v.end ? `${dm(v.start)} — ${dm(v.end)}` : "—";
  return (
    <div className="rounded-panel border border-l-4 border-border border-l-accent p-3">
      <div className="flex items-center gap-2">
        <b className="min-w-0 flex-1 truncate">{v.name.trim() || f.previewName}</b>
        <Tag tone={PRIORITY_TONE[v.priority]}>{tp.priorities[v.priority]}</Tag>
      </div>
      <p className="m-0 mt-0.5 line-clamp-2 text-muted">{v.description.trim() || f.previewDescription}</p>
      <p className="m-0 mt-2 border-t border-divider pt-2 text-muted">
        {tp.categories[v.category]} · {dates} · {fill(tp.membersCount, { n: v.members.length })}
      </p>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="gn-btn pointer-events-none min-[900px]:min-h-7 min-[900px]:py-0.5">{f.open}</span>
        <Tag tone={v.status === "active" ? "accent" : undefined}>{tp.statuses[v.status]}</Tag>
      </div>
    </div>
  );
}

function DangerZone({ f, name, archived, onArchive, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="gn-panel border-danger p-3">
      <h2 className="m-0 mb-1.5 text-[13px] font-semibold text-danger">{f.danger}</h2>
      <div className="flex flex-wrap items-center gap-3 border-t border-divider py-2.5">
        <div className="min-w-[200px] flex-1">
          <b>{archived ? f.unarchive : f.archive}</b>
          <p className="m-0 text-muted">{archived ? f.unarchiveText : f.archiveText}</p>
        </div>
        <button type="button" className="gn-btn" onClick={onArchive}>
          {archived ? f.unarchive : f.archive}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-2.5">
        <div className="min-w-[200px] flex-1">
          <b>{f.delete}</b>
          <p className="m-0 text-muted">{confirming ? fill(f.confirmDelete, { name }) : f.deleteText}</p>
        </div>
        {confirming ? (
          <>
            <button type="button" className="gn-btn" onClick={() => setConfirming(false)}>
              {f.cancel}
            </button>
            <button type="button" className="gn-btn border-danger bg-danger font-semibold text-white hover:bg-danger hover:text-white" onClick={onDelete} autoFocus>
              {f.confirm}
            </button>
          </>
        ) : (
          <button type="button" className="gn-btn border-danger text-danger hover:text-danger" onClick={() => setConfirming(true)}>
            {f.delete}
          </button>
        )}
      </div>
    </section>
  );
}
