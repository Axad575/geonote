"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PhotoThumb, isImage, removePhotoFiles, savePhoto } from "@/components/records/Photos";
import { recordOutsideArea } from "@/lib/area";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import { ELEMENTS, localText, nowIso } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { TMA_TYPES, azDipText, defaultProject, parseAzDip, tmaRecord } from "./data";
import { ICONS, Icon } from "./parts";
import { TmaTitle, useBackButton, useHaptic, useLocate, useMainButton, useSecondaryButton, useTma, useTmaAlert } from "./TmaProvider";

let seq = 0;
const uid = () => `ph${Date.now().toString(36)}${(seq++).toString(36)}`;

// ?type=outcrop — новая запись этого типа; ?draft=GN-0144 — дописать черновик
export function TmaNew(props) {
  const params = useSearchParams();
  const draftId = params.get("draft");
  const { records, ready } = useRecords();
  // Черновик берём из хранилища браузера — ждём, пока оно прочитано
  if (draftId && !ready) return <p className="m-0 p-4 text-muted">…</p>;
  const draft = draftId ? records.find((r) => r.id === draftId) : null;
  return <NewForm key={draftId ?? "new"} {...props} draft={draft} type={params.get("type")} />;
}

function initialMeasurement(draft) {
  const m = draft?.measurements?.[0];
  return { el: m?.el ?? "S0", text: azDipText(m) };
}

function NewForm({ lang, t, types, projectTpl, draft, type: typeParam }) {
  const router = useRouter();
  const { records, create, update } = useRecords();
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const { inside } = useTma();
  const [fmt] = useCoordFormat();
  const locate = useLocate();
  const haptic = useHaptic();
  const alert = useTmaAlert();

  const [type, setType] = useState(draft?.type ?? (TMA_TYPES.includes(typeParam) ? typeParam : "outcrop"));
  const [project, setProject] = useState(() => draft?.project ?? defaultProject(records, projects));
  const [coords, setCoords] = useState(draft?.coords ?? null);
  const [fixTime, setFixTime] = useState(draft?.coords ? draft.date : null);
  const [loc, setLoc] = useState("idle"); // idle | locating | denied | failed
  const [rock, setRock] = useState(localText(draft?.rock, lang));
  const [meas, setMeas] = useState(() => initialMeasurement(draft));
  const [summary, setSummary] = useState(localText(draft?.summary, lang));
  const [photos, setPhotos] = useState(draft?.photos ?? []);
  const [uploading, setUploading] = useState(0);
  const [saving, setSaving] = useState(false);
  const added = useRef(new Set()); // фото, добавленные сейчас (удалить файлы, если убрали)
  const fileRef = useRef(null);

  const refresh = useCallback(async () => {
    setLoc("locating");
    try {
      const c = await locate();
      setCoords(c);
      setFixTime(nowIso());
      setLoc("idle");
    } catch (e) {
      setLoc(e.message === "denied" ? "denied" : "failed");
    }
  }, [locate]);

  // Новая запись — сразу определяем координаты
  const autoLocated = useRef(false);
  useEffect(() => {
    if (draft?.coords || autoLocated.current) return;
    autoLocated.current = true;
    refresh();
  }, [draft, refresh]);

  const area = areas.get(project);
  const outside = coords && area ? recordOutsideArea({ coords }, area) : false;

  async function addFiles(list) {
    const images = [...list].filter(isImage);
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const meta = await savePhoto(file);
        added.current.add(meta.file);
        setPhotos((p) => [...p, { id: uid(), caption: "", ...meta }]);
      } catch {
        alert(t.photoFailed);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  function removePhoto(ph) {
    setPhotos((p) => p.filter((x) => x.id !== ph.id));
    if (ph.file && added.current.has(ph.file)) removePhotoFiles([ph]);
  }

  function save(asDraft) {
    if (!project) return alert(t.needProject);
    const parsed = parseAzDip(meas.text);
    if (parsed === false) return alert(t.badMeasurement);
    if (!asDraft && !coords) return alert(t.needCoords);
    setSaving(true);
    const data = tmaRecord({
      type,
      project,
      coords,
      rock,
      measurement: parsed ? { el: meas.el, ...parsed } : null,
      summary,
      photos,
      draft: asDraft,
    });
    let id = draft?.id;
    if (draft) {
      // Черновик дописан: время и автор остаются прежними
      const { date: _date, author: _author, ...patch } = data;
      // Остальные замеры черновика (если был из полной версии) не теряем
      const rest = (draft.measurements ?? []).slice(1);
      update(draft.id, { ...patch, measurements: [...patch.measurements, ...rest] });
    } else {
      id = create(data);
    }
    added.current.clear();
    haptic("success");
    if (asDraft) router.replace(`/${lang}/tg`);
    else router.replace(`/${lang}/tg/records/${encodeURIComponent(id)}`);
  }

  const busy = saving || uploading > 0;
  useBackButton();
  useMainButton({ text: t.save, onClick: () => save(false), disabled: busy, progress: saving });
  useSecondaryButton({ text: t.saveDraft, onClick: () => save(true), disabled: busy });

  const locLine = [coords?.alt != null && fill(t.altitude, { m: coords.alt }), fixTime?.slice(11, 16), coords && area && (outside ? t.outArea : t.inArea)]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className="tma-main">
      <TmaTitle title={draft ? fill(t.draftTitle, { id: draft.id }) : t.newTitle} />

      <section className="tma-card flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="tma-h2 flex-1">{inside ? t.locationTg : t.location}</h2>
          {coords?.acc != null && <span className={`tma-pill ${coords.acc <= 10 ? "tma-pill--ok" : "tma-pill--warn"}`}>±{coords.acc} м</span>}
        </div>
        {coords ? (
          <div className="font-mono text-[19px] font-bold">{coordText(coords.lat, coords.lon, fmt)}</div>
        ) : (
          <p className="m-0 text-[14px] text-muted" role="status">
            {loc === "locating" ? t.locating : loc === "denied" ? t.locationDenied : loc === "failed" ? t.locationFailed : t.noLocation}
          </p>
        )}
        <div className="flex items-center gap-2">
          <span className={`min-w-0 flex-1 truncate text-[13px] ${outside ? "text-danger" : "text-muted"}`}>{locLine}</span>
          <button type="button" className="tma-btn min-h-10" onClick={refresh} disabled={loc === "locating"}>
            <Icon d={ICONS.target} />
            {loc === "locating" ? "…" : t.refresh}
          </button>
        </div>
      </section>

      <div className="tma-seg" role="group" aria-label={t.newTitle}>
        {TMA_TYPES.map((x) => (
          <button key={x} type="button" aria-pressed={type === x} onClick={() => setType(x)}>
            {types[x]}
          </button>
        ))}
      </div>

      <section className="tma-card tma-card--list">
        <label className="tma-li">
          <span className="text-muted">{t.project}</span>
          <select className="tma-inline cursor-pointer appearance-none" value={project ?? ""} onChange={(e) => setProject(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectName(p, projectTpl)}
              </option>
            ))}
          </select>
          <Icon d={ICONS.chevron} className="text-muted" />
        </label>
        <label className="tma-li">
          <span className="shrink-0 text-muted">{t.rock}</span>
          <input className="tma-inline" value={rock} onChange={(e) => setRock(e.target.value)} placeholder={t.rockPlaceholder} enterKeyHint="next" />
        </label>
        <div className="tma-li">
          <label htmlFor="tma-az" className="shrink-0 text-muted">
            {t.measurement}
          </label>
          <select
            aria-label={t.measurement}
            className="tma-chip min-h-9 font-mono font-semibold"
            value={meas.el}
            onChange={(e) => setMeas((m) => ({ ...m, el: e.target.value }))}
          >
            {ELEMENTS.map((el) => (
              <option key={el}>{el}</option>
            ))}
          </select>
          <input
            id="tma-az"
            className="tma-inline font-mono font-bold"
            inputMode="decimal"
            value={meas.text}
            onChange={(e) => setMeas((m) => ({ ...m, text: e.target.value }))}
            placeholder={t.measurementPlaceholder}
            aria-invalid={parseAzDip(meas.text) === false || undefined}
          />
        </div>
      </section>

      <div>
        <label htmlFor="tma-desc" className="mb-1.5 block text-[13px] font-semibold text-muted">
          {t.description}
        </label>
        <textarea id="tma-desc" className="tma-input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={t.descriptionPlaceholder} />
      </div>

      <div className="flex flex-wrap gap-2">
        {photos.map((ph) => (
          <div key={ph.id} className="relative h-[76px] w-[76px]">
            <PhotoThumb photo={ph} alt="" fallback={t.photo} className="h-[76px] w-[76px] rounded-[10px]" />
            <button
              type="button"
              className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface text-text"
              aria-label={t.removePhoto}
              onClick={() => removePhoto(ph)}
            >
              <Icon d={ICONS.x} className="!h-4 !w-4" />
            </button>
          </div>
        ))}
        {uploading > 0 && <div className="gn-placeholder h-[76px] w-[76px] rounded-[10px]">…</div>}
        <button type="button" className="tma-btn h-[76px] w-[76px] flex-col gap-0.5 px-0 text-[12px]" onClick={() => fileRef.current?.click()}>
          <Icon d={ICONS.camera} small={false} />
          {t.photo}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files ?? []);
            e.target.value = "";
          }}
        />
      </div>

      <p className="m-0 text-[12px] text-muted">{t.fullOnly}</p>
    </main>
  );
}
