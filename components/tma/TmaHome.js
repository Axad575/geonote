"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { savePhoto, isImage } from "@/components/records/Photos";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjects } from "@/lib/projects-store";
import { ME, localText } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useWorkspace } from "@/lib/workspace-store";
import { workspaceName } from "@/lib/workspaces";
import { TMA_TYPES, byDateDesc, defaultProject, tmaRecord } from "./data";
import { ICONS, Icon, OfflineBanner, RecordRow, TmaTabs, TypeBadge, timeOf } from "./parts";
import { useHaptic, useLocate, useTma, useTmaAlert } from "./TmaProvider";

function partOfDay() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "day";
  if (h >= 17 && h < 23) return "evening";
  return "night";
}
const noop = () => () => {};

export function TmaHome({ lang, t, types, projectTpl, tw }) {
  const router = useRouter();
  const { records, create } = useRecords();
  const { projects } = useProjects();
  const { account, current } = useWorkspace();
  const { user } = useTma();
  const locate = useLocate();
  const haptic = useHaptic();
  const alert = useTmaAlert();
  const [busy, setBusy] = useState(null); // "point" | "photo"
  const [notice, setNotice] = useState(null);
  const fileRef = useRef(null);

  const part = useSyncExternalStore(noop, partOfDay, () => "default");
  // Имя: из аккаунта Geo-Note, иначе из Telegram
  const first = account?.name?.split(" ")[0] || user?.first_name || "";
  const greeting = first ? `${t.greeting[part]}, ${first}` : t.greeting[part];

  const projectId = defaultProject(records, projects);
  const project = projects.find((p) => p.id === projectId);
  const base = `/${lang}/tg`;

  const sorted = useMemo(() => [...records].sort(byDateDesc), [records]);
  const drafts = sorted.filter((r) => r.draft && r.author === ME).slice(0, 3);
  const recent = sorted.filter((r) => !r.draft).slice(0, 5);
  const queued = records.filter((r) => r.unsynced).length;
  const name = (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, projectTpl) : "";
  };

  // «Только точка»: координаты → черновик, описание — потом
  async function pointOnly() {
    if (!projectId) return alert(t.needProject);
    setBusy("point");
    setNotice(null);
    try {
      const coords = await locate();
      const id = create(tmaRecord({ project: projectId, coords }));
      haptic("success");
      setNotice(fill(t.pointSaved, { id }));
    } catch (e) {
      haptic("error");
      alert(e.message === "denied" ? t.locationDenied : t.locationFailed);
    } finally {
      setBusy(null);
    }
  }

  // «Фото»: снимок → черновик с координатами (если получится) → дописать
  async function photo(file) {
    if (!file || !projectId) return;
    if (!isImage(file)) return alert(t.photoFailed);
    setBusy("photo");
    try {
      const [meta, coords] = await Promise.all([savePhoto(file), locate().catch(() => null)]);
      const id = create(tmaRecord({ project: projectId, coords, photos: [{ id: "ph1", caption: "", ...meta }] }));
      haptic("success");
      router.push(`${base}/new?draft=${encodeURIComponent(id)}`);
    } catch {
      alert(t.photoFailed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <main className="tma-main">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[20px] font-semibold">{greeting}</div>
            <div className="truncate text-[13px] text-muted">
              {[project && name(project.id), workspaceName(current, tw, lang)].filter(Boolean).join(" · ")}
            </div>
          </div>
          {queued > 0 && (
            <span className="tma-pill tma-pill--warn">
              <Icon d={ICONS.clock} />
              {fill(t.queue, { n: queued })}
            </span>
          )}
        </div>

        <OfflineBanner text={t.offline} />

        <section className="tma-card flex flex-col gap-2.5">
          <h2 className="tma-h2">{t.quickHere}</h2>
          <div className="grid grid-cols-2 gap-2">
            {TMA_TYPES.map((type) => (
              <Link key={type} href={`${base}/new?type=${type}`} className="tma-btn min-h-14 justify-start">
                <TypeBadge type={type} size={32} />
                <span className="truncate">{types[type]}</span>
              </Link>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" className="tma-btn tma-btn--soft flex-1" onClick={pointOnly} disabled={busy != null}>
              <Icon d={ICONS.pin} />
              {busy === "point" ? "…" : t.pointOnly}
            </button>
            <button type="button" className="tma-btn tma-btn--soft flex-1" onClick={() => fileRef.current?.click()} disabled={busy != null}>
              <Icon d={ICONS.camera} />
              {busy === "photo" ? "…" : t.photo}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                photo(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {notice && (
            <p className="m-0 text-[13px] text-muted" role="status">
              {notice}
            </p>
          )}
        </section>

        {drafts.length > 0 && (
          <section className="tma-card tma-card--list">
            {drafts.map((r) => (
              <div key={r.id} className="tma-li">
                <TypeBadge type={r.type} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate">{fill(t.draftAt, { time: timeOf(r.date) })}</b>
                  <div className="truncate text-[13px] text-muted">
                    {r.id} · {localText(r.summary, lang) || localText(r.rock, lang) || t.noDescription}
                  </div>
                </div>
                <Link href={`${base}/new?draft=${encodeURIComponent(r.id)}`} className="tma-btn tma-btn--soft min-h-10">
                  {t.finish}
                </Link>
              </div>
            ))}
          </section>
        )}

        <section className="tma-card tma-card--list">
          <div className="flex items-center px-3.5 pb-1 pt-3">
            <h2 className="tma-h2 flex-1">{t.recent}</h2>
            <Link href={`${base}/records`} className="text-[13px] font-semibold">
              {t.all}
            </Link>
          </div>
          {recent.length === 0 ? (
            <p className="m-0 px-3.5 pb-3.5 pt-1 text-[14px] text-muted">{t.noRecords}</p>
          ) : (
            recent.map((r) => (
              <RecordRow
                key={r.id}
                r={r}
                lang={lang}
                types={types}
                href={`${base}/records/${encodeURIComponent(r.id)}`}
                meta={<span className="truncate">{name(r.project)}</span>}
              />
            ))
          )}
        </section>
      </main>
      <TmaTabs lang={lang} t={t} />
    </>
  );
}
