"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { Panel, Row } from "@/components/ui/Panel";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { ME, RECORD_TYPES, completeness, localText, nowIso, shortDate } from "@/lib/records";
import { completenessKeys } from "@/lib/record-types";
import { useRecords } from "@/lib/records-store";

// Виджеты главной страницы, работающие с хранилищами проектов и записей.
// t — словарь home, tp — словарь projects + projectTpl.

const byDateDesc = (a, b) => b.date.localeCompare(a.date);

// Сколько разделов записи заполнено (набор разделов зависит от типа)
function filledCount(r) {
  const c = completeness(r);
  return completenessKeys(r.type).filter((k) => c[k]).length;
}

function useProjectLabel(tp) {
  const { projects } = useProjects();
  return (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, tp.projectTpl) : "—";
  };
}

// ---------- Быстрая запись ----------

export function QuickRecord({ lang, t, tp, greeting }) {
  const { projects } = useProjects();
  const { create } = useRecords();
  const router = useRouter();
  const area = useRef(null);

  const active = projects.filter((p) => p.status === "active" || p.status === "upcoming");
  const [text, setText] = useState("");
  const [type, setType] = useState("outcrop");
  const [project, setProject] = useState("");
  const [coords, setCoords] = useState(null);
  const [gps, setGps] = useState("idle"); // idle | busy | ok | failed
  const [photos, setPhotos] = useState(0);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);

  // Проект по умолчанию — первый рабочий; выбор пользователя важнее
  const projectId = project || active[0]?.id || "";

  function locate() {
    if (!("geolocation" in navigator)) return setGps("failed");
    setGps("busy");
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        setCoords({
          lat: Number(c.latitude.toFixed(5)),
          lon: Number(c.longitude.toFixed(5)),
          acc: Math.round(c.accuracy),
          alt: c.altitude != null ? Math.round(c.altitude) : null,
        });
        setGps("ok");
      },
      () => setGps("failed"),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  // detailed — сразу открыть полную форму, чтобы продолжить заполнение
  function save(detailed) {
    if (!projectId) return setError(t.errProject);
    if (!text.trim() && !detailed) {
      setError(t.errEmpty);
      area.current?.focus();
      return;
    }
    const id = create({
      date: nowIso(),
      type,
      project: projectId,
      author: ME,
      coords,
      datum: "wgs84",
      place: "",
      rock: null,
      details: {},
      measurements: [],
      samples: [],
      photos: Array.from({ length: photos }, (_, i) => ({ id: `ph${i + 1}`, caption: "" })),
      unit: "",
      contacts: "",
      summary: text.trim(),
      draft: true,
    });
    if (detailed) {
      router.push(`/${lang}/records/${id}/edit`);
      return;
    }
    setCreated(id);
    setText("");
    setCoords(null);
    setGps("idle");
    setPhotos(0);
    setError(null);
  }

  const gpsLabel = gps === "busy" ? t.gpsBusy : gps === "ok" ? fill(t.gpsOk, { acc: coords.acc }) : gps === "failed" ? t.gpsFailed : t.gpsIdle;

  return (
    <>
      <Panel>
        {greeting}
        <textarea
          ref={area}
          className="gn-input block h-[76px] resize-y"
          aria-label={t.quickLabel}
          placeholder={t.quickPlaceholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            setCreated(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save(false);
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="gn-select">
            <span className="sr-only">{t.project}</span>
            <select className="gn-btn" value={projectId} onChange={(e) => setProject(e.target.value)}>
              {!active.length && <option value="">{t.noProjects}</option>}
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectName(p, tp.projectTpl)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`gn-btn ${gps === "ok" ? "border-accent text-accent" : gps === "failed" ? "text-danger" : ""}`}
            onClick={locate}
            disabled={gps === "busy"}
          >
            {gpsLabel}
          </button>
          <button type="button" className={`gn-btn ${photos ? "border-accent text-accent" : ""}`} onClick={() => setPhotos((n) => n + 1)}>
            {photos ? fill(t.photoCount, { n: photos }) : t.photo}
          </button>
          <span className="flex-1" />
          <button type="button" className="gn-btn" onClick={() => save(true)}>
            {t.fillDetailed}
          </button>
          <button
            type="button"
            className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
            onClick={() => save(false)}
            title={t.hotkey}
          >
            {t.createRecord}
          </button>
        </div>
        {error && (
          <div className="mt-2">
            <FormError>{error}</FormError>
          </div>
        )}
        {created && (
          <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-[6px] border border-accent bg-accent-soft px-2.5 py-1.5">
            <span className="flex-1">{fill(t.created, { id: created })}</span>
            <Link href={`/${lang}/records/${created}`}>{t.openRecord}</Link>
            <Link href={`/${lang}/records/${created}/edit`} className="font-semibold">
              {t.continueFilling} →
            </Link>
          </div>
        )}
      </Panel>

      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={t.quickTypes}>
        {RECORD_TYPES.map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={type === x}
            className={`gn-btn ${type === x ? "border-accent bg-accent-soft font-semibold text-text" : ""}`}
            onClick={() => {
              setType(x);
              area.current?.focus();
            }}
          >
            {t.recordTypes[x]}
          </button>
        ))}
      </div>
    </>
  );
}

// ---------- Незавершённые записи ----------

export function DraftRecords({ lang, t, tp }) {
  const { records } = useRecords();
  const label = useProjectLabel(tp);
  const drafts = records.filter((r) => r.draft && r.author === ME).sort(byDateDesc);

  return (
    <Panel title={t.drafts} action={drafts.length > 0 && <span className="text-muted">{drafts.length}</span>}>
      {drafts.length ? (
        <ul className="m-0 list-none p-0">
          {drafts.slice(0, 4).map((r) => {
            const n = filledCount(r);
            const total = completenessKeys(r.type).length;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-divider py-[7px]">
                <span className="min-w-0 flex-1">
                  <Link href={`/${lang}/records/${r.id}`} className="font-semibold text-text">
                    {r.id}
                  </Link>{" "}
                  · {t.recordTypesShort[r.type]} · {label(r.project)}
                  <span className="mt-1 flex items-center gap-2 text-[12px] text-muted">
                    <span className="h-1 w-16 overflow-hidden rounded-full bg-divider" aria-hidden="true">
                      <span className="block h-full bg-accent" style={{ width: `${(n / total) * 100}%` }} />
                    </span>
                    {fill(t.filled, { n, total })}
                  </span>
                </span>
                <Link href={`/${lang}/records/${r.id}/edit`} className="gn-btn hover:no-underline min-[900px]:min-h-7 min-[900px]:py-0.5">
                  {t.continue}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-muted">{t.noDrafts}</p>
      )}
    </Panel>
  );
}

// ---------- Последние записи ----------

export function RecentRecords({ lang, t, tp }) {
  const { records } = useRecords();
  const label = useProjectLabel(tp);
  const recent = [...records].sort(byDateDesc).slice(0, 5);

  return (
    <Panel title={t.recentRecords} action={<Link href={`/${lang}/records`} className="gn-btn gn-btn-sm">{t.allRecords}</Link>}>
      <ul className="m-0 list-none p-0">
        {recent.map((r) => {
          const what = localText(r.rock, lang) || localText(r.summary, lang);
          return (
            <Row key={r.id} aside={shortDate(r.date)}>
              <Link href={`/${lang}/records/${r.id}`} className="font-semibold text-text">
                {r.id}
              </Link>
              {` · ${t.recordTypesShort[r.type]}${what ? ` · ${what}` : ""} · ${label(r.project)}`}
            </Row>
          );
        })}
      </ul>
    </Panel>
  );
}

// ---------- Недавние проекты ----------

export function RecentProjects({ lang, t, tp }) {
  const { projects } = useProjects();
  const { records } = useRecords();
  const [query, setQuery] = useState("");

  const list = projects
    .filter((p) => p.status !== "archived")
    .map((p) => ({ p, name: projectName(p, tp.projectTpl), n: records.filter((r) => r.project === p.id).length }))
    .filter((x) => !query || x.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <Panel title={t.recentProjects}>
      <input
        type="search"
        className="gn-input mb-1.5"
        aria-label={t.findProject}
        placeholder={t.findProject}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="m-0 list-none p-0">
        {list.slice(0, 6).map(({ p, name, n }) => (
          <Row key={p.id} aside={n}>
            <Link href={`/${lang}/projects/${p.id}`} className="text-text">
              {name}
            </Link>
          </Row>
        ))}
      </ul>
    </Panel>
  );
}

// «Мои точки»: записи текущего пользователя с координатами на мини-карте.
// Щелчок по точке открывает запись.
export function MyPoints({ lang, t, tmap }) {
  const { records } = useRecords();
  const router = useRouter();
  const mine = records.filter((r) => r.author === ME && r.coords);
  if (!mine.length) return <div className="gn-placeholder h-[170px] px-4 text-center">{t.noPoints}</div>;
  return (
    <>
      <MiniMap
        records={mine}
        height={200}
        labels={miniLabels(tmap, t.myPoints)}
        onSelect={(id) => router.push(`/${lang}/records/${id}`)}
      />
      <p className="m-0 mt-1.5 text-muted">{fill(t.myPointsCount, { n: mine.length })}</p>
    </>
  );
}
