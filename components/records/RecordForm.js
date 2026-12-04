"use client";

import Link from "next/link";
import { useMemberName } from "@/lib/workspace-store";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { Panel } from "@/components/ui/Panel";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { distanceToAreaM, pointInArea } from "@/lib/area";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import {
  ANALYSES,
  DATUMS,
  ELEMENTS,
  GRAINS,
  ME,
  QUALITIES,
  ROCK_FIELDS,
  RECORD_TYPES,
  SAMPLE_KINDS,
  TEXTURES,
  WEATHERING,
  completeness,
  elementKind,
  localText,
  nextRecordId,
  nowIso,
  recordRocks,
  rocksSummary,
} from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { PhotoThumb, PhotoViewer, isImage, removePhotoFiles, savePhoto, sizeText } from "./Photos";
import { SketchThumb } from "./Sketch";
import { SketchEditor } from "./SketchEditor";
import { Stereonet } from "./Stereonet";
import { distanceText, useRecordOrStatus } from "./RecordView";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";
import { fromWgs84, toWgs84 } from "@/lib/datum";

// ---------- Преобразование запись ⇄ поля формы ----------

const str = (n) => (n == null ? "" : String(n));
const num = (s) => (s === "" || s == null ? null : Number(String(s).replace(",", ".")));
let seq = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${seq++}`;

const entered = (r) => ((r.datum ?? "wgs84") !== "wgs84" && r.coordsSrc ? r.coordsSrc : r.coords);

function toForm(r, lang) {
  const txt = (v) => localText(v, lang);
  return {
    date: r.date,
    type: r.type,
    project: r.project ?? "",
    author: r.author ?? ME,
    // В форме — координаты в датуме записи (как их ввёл геолог); r.coords всегда WGS 84
    lat: str(entered(r)?.lat),
    lon: str(entered(r)?.lon),
    alt: str(r.coords?.alt),
    acc: str(r.coords?.acc),
    datum: r.datum ?? "wgs84",
    place: txt(r.place),
    trackKm: str(r.trackKm),
    layers: str(r.layers),
    rocks: (() => {
      const list = recordRocks(r).map((x) => ({
        id: x.id ?? uid("rk"),
        name: txt(x.name),
        share: str(x.share),
        color: txt(x.color),
        grain: x.grain ?? "",
        texture: x.texture ?? "",
        minerals: txt(x.minerals),
        weathering: x.weathering ?? "",
        alteration: txt(x.alteration),
        fossils: txt(x.fossils),
      }));
      return list.length ? list : [emptyRock()];
    })(),
    measurements: r.measurements.map((m) => ({ ...m, az: str(m.az), dip: str(m.dip) })),
    samples: r.samples.map((s) => ({ ...s })),
    photos: r.photos.map((p) => ({ ...p, caption: txt(p.caption) })),
    sketches: (r.sketches ?? []).map((s) => ({ ...s })),
    unit: txt(r.unit),
    contacts: txt(r.contacts),
    summary: txt(r.summary),
  };
}

function fromForm(v) {
  const lat = num(v.lat);
  const lon = num(v.lon);
  // Пустые блоки пород не сохраняем
  const rocks = v.rocks
    .map((x) => ({
      ...x,
      name: x.name.trim(),
      share: num(x.share),
      color: x.color.trim(),
      minerals: x.minerals.trim(),
      alteration: x.alteration.trim(),
      fossils: x.fossils.trim(),
    }))
    .filter((x) => x.name || x.share != null || ROCK_FIELDS.some((k) => x[k]));
  const first = rocks.length ? Object.fromEntries(ROCK_FIELDS.map((k) => [k, rocks[0][k]])) : {};
  return {
    date: v.date,
    type: v.type,
    project: v.project || null,
    author: v.author,
    // Храним WGS 84; введённые в другом датуме числа — отдельно (lib/datum.js)
    coords: lat != null && lon != null ? { ...toWgs84(lat, lon, v.datum), acc: num(v.acc), alt: num(v.alt) } : null,
    coordsSrc: lat != null && lon != null && v.datum !== "wgs84" ? { lat, lon } : null,
    datum: v.datum,
    place: v.place.trim(),
    trackKm: v.type === "route" ? num(v.trackKm) : null,
    layers: v.type === "well" ? num(v.layers) : null,
    rocks,
    // Сводка для списков, поиска и карты: названия всех пород, описание первой
    rock: rocksSummary(rocks),
    details: first,
    measurements: v.measurements.map((m) => ({ ...m, az: num(m.az), dip: num(m.dip), note: m.note.trim() })),
    samples: v.samples.map((s) => ({ ...s, note: s.note.trim() })),
    photos: v.photos.map((p) => ({ ...p, caption: p.caption.trim() })),
    sketches: v.sketches,
    unit: v.unit.trim(),
    contacts: v.contacts.trim(),
    summary: v.summary.trim(),
  };
}

const emptyRock = () => ({ id: uid("rk"), name: "", share: "", color: "", grain: "", texture: "", minerals: "", weathering: "", alteration: "", fossils: "" });

const EMPTY_RECORD = {
  type: "outcrop",
  project: null,
  measurements: [],
  samples: [],
  photos: [],
};

// ---------- Страницы ----------

export function NewRecordForm(props) {
  const { records, ready, create } = useRecords();
  const router = useRouter();
  const params = useSearchParams();
  if (!ready) return <p className="m-0 p-4 text-muted">{props.t.loading}</p>;

  const id = nextRecordId(records);
  const project = params.get("project");
  // ?lat=&lon= — точка, поставленная на карте
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  const coords = params.get("lat") && params.get("lon") && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, acc: null, alt: null } : null;
  const initial = toForm({ ...EMPTY_RECORD, date: nowIso(), project, coords }, props.lang);
  return (
    <RecordForm
      {...props}
      // Next.js сохраняет состояние страницы между переходами — после сохранения
      // номер меняется, и ключ заставляет форму начаться заново, с пустыми полями
      key={`${id}-${project ?? ""}-${coords ? `${lat},${lon}` : ""}`}
      id={id}
      initial={initial}
      onSubmit={(data, draft) => {
        const id = create({ ...data, draft });
        router.push(`/${props.lang}/records/${id}`);
      }}
    />
  );
}

export function EditRecordForm({ id, ...props }) {
  const { update, remove, ready } = useRecords();
  const router = useRouter();
  const { r, status } = useRecordOrStatus(id, props.t, props.lang);
  if (!r) return status;
  // Пока хранилище не готово, r — копия с сервера (демо-данные без правок пользователя);
  // форма берёт начальные значения один раз, поэтому ждём настоящую запись
  if (!ready) return <p className="m-0 p-4 text-muted">{props.t.loading}</p>;

  return (
    <RecordForm
      {...props}
      key={r.id}
      id={r.id}
      editing={r}
      initial={toForm(r, props.lang)}
      onSubmit={(data, draft) => {
        update(r.id, { ...data, draft });
        router.push(`/${props.lang}/records/${r.id}`);
      }}
      onDelete={() => {
        const sk = r.sketches ?? [];
        removePhotoFiles([...r.photos, ...sk, ...sk.map((x) => ({ file: x.photo }))]);
        remove(r.id);
        router.push(`/${props.lang}/records`);
      }}
    />
  );
}

// ---------- Форма ----------

function RecordForm({ id, lang, t, f, tr, types, tp, tm, tmap, initial, editing, onSubmit, onDelete }) {
  const [cf] = useCoordFormat();
  const nameOf = useMemberName(tm);
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const { records } = useRecords();
  const [v, setV] = useState(initial);
  const [error, setError] = useState(null);
  const [invalid, setInvalid] = useState({});
  const [gps, setGps] = useState(null); // null | "busy" | текст ошибки
  const [picking, setPicking] = useState(false); // «Указать на карте»: следующий щелчок по карте ставит точку
  const mapBox = useRef(null);
  const [uploading, setUploading] = useState(0);
  const [photoError, setPhotoError] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [viewing, setViewing] = useState(null); // индекс фото в просмотре
  const [sketching, setSketching] = useState(null); // { sketch? } — открыт редактор зарисовки
  const fileInput = useRef(null);
  // Файлы, загруженные в этой форме: при «Отмене» их нужно удалить
  const added = useRef(new Set());

  const fl = t.fields;
  const set = (k) => (val) => {
    setV((s) => ({ ...s, [k]: val }));
    if (invalid[k]) setInvalid((s) => ({ ...s, [k]: false }));
  };
  const bind = (k) => ({ value: v[k], onChange: (e) => set(k)(e.target.value) });

  // Строки таблиц (замеры, образцы, фото)
  const setRow = (list, rowId, patch) => set(list)(v[list].map((x) => (x.id === rowId ? { ...x, ...patch } : x)));
  const removeRow = (list, rowId) => set(list)(v[list].filter((x) => x.id !== rowId));

  // Фото: файл сразу кладём в IndexedDB, в форму — его описание
  async function addFiles(fileList) {
    const files = [...fileList];
    const images = files.filter(isImage);
    const rejected = files.filter((x) => !isImage(x));
    setPhotoError(rejected.length ? fill(f.photoNotImage, { name: rejected.map((x) => x.name).join(", ") }) : null);
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const meta = await savePhoto(file);
        added.current.add(meta.file);
        setV((s) => ({ ...s, photos: [...s.photos, { id: uid("ph"), caption: "", ...meta }] }));
      } catch {
        setPhotoError(fill(f.photoFailed, { name: file.name }));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  function removePhoto(ph) {
    removeRow("photos", ph.id);
    // Только что загруженный файл больше нигде не нужен; файлы сохранённой записи
    // удаляем при сохранении — до этого «Отмена» должна их вернуть
    if (ph.file && added.current.has(ph.file) && !v.sketches.some((s) => s.photo === ph.file)) {
      added.current.delete(ph.file);
      removePhotoFiles([ph]);
    }
  }

  // Зарисовка: каждое сохранение редактора — новый файл; прежний, если он из этой
  // же правки формы, больше не нужен
  function saveSketch(meta) {
    added.current.add(meta.file);
    const old = v.sketches.find((s) => s.id === meta.id);
    if (old && added.current.has(old.file)) {
      added.current.delete(old.file);
      removePhotoFiles([old]);
    }
    set("sketches")(old ? v.sketches.map((s) => (s.id === meta.id ? meta : s)) : [...v.sketches, meta]);
    setSketching(null);
  }

  function removeSketch(sk) {
    removeRow("sketches", sk.id);
    if (added.current.has(sk.file)) {
      added.current.delete(sk.file);
      removePhotoFiles([sk]);
    }
  }

  function movePhoto(i, d) {
    const list = [...v.photos];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    set("photos")(list);
  }

  // Породы
  const setRock = (rockId, k) => (val) => set("rocks")(v.rocks.map((x) => (x.id === rockId ? { ...x, [k]: val } : x)));
  const bindRock = (x, k) => ({ value: x[k], onChange: (e) => setRock(x.id, k)(e.target.value) });
  const recNo = id.replace(/^GN-/, "");
  const nextSampleId = () => {
    const used = new Set(v.samples.map((s) => s.id));
    for (let i = 0; i < 26; i++) {
      const sid = `S-${recNo}-${String.fromCharCode(65 + i)}`;
      if (!used.has(sid)) return sid;
    }
    return `S-${recNo}-${v.samples.length + 1}`;
  };

  const activeProjects = projects.filter((p) => p.status !== "archived" || p.id === v.project);
  const draft = fromForm(v);
  const done = completeness(draft);

  // Карта и GPS дают WGS 84 — в поля пишем в датуме, выбранном в форме
  const inDatum = (lat, lon, datum) => {
    const p = fromWgs84(lat, lon, datum);
    return { lat: p.lat.toFixed(5), lon: p.lon.toFixed(5) };
  };

  // Точка с карты: точность GPS к ней не относится — сбрасываем
  function pickPoint({ lat, lon }) {
    setV((s) => ({ ...s, ...inDatum(lat, lon, s.datum), acc: "" }));
    setInvalid((s) => ({ ...s, lat: false, lon: false }));
    setPicking(false);
  }

  function locate() {
    if (!("geolocation" in navigator)) return setGps(f.gpsUnsupported);
    setGps("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = pos.coords;
        setV((s) => ({
          ...s,
          ...inDatum(c.latitude, c.longitude, s.datum),
          acc: String(Math.round(c.accuracy)),
          alt: c.altitude != null ? String(Math.round(c.altitude)) : s.alt,
        }));
        setInvalid((s) => ({ ...s, lat: false, lon: false }));
        setGps(null);
      },
      (err) => setGps(fill(f.gpsError, { msg: err.message })),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  function submit(asDraft) {
    const bad = {};
    let err = null;
    const lat = num(v.lat);
    const lon = num(v.lon);
    const coordsBad = lat == null || lon == null || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180);
    // Черновик можно сохранить без координат (дозаполнить позже), но введённое должно быть верным
    const skipPlace = asDraft && (v.type === "route" ? v.trackKm === "" : v.lat === "" && v.lon === "");

    if (!v.project) {
      err = f.errProject;
      bad.project = true;
    } else if (!skipPlace && (v.type === "route" ? !(num(v.trackKm) > 0) : coordsBad)) {
      // У маршрута вместо точки — трек; у остальных типов координаты обязательны
      if (v.type === "route") {
        err = f.errTrack;
        bad.trackKm = true;
      } else {
        err = f.errCoords;
        bad.lat = lat == null || !(Math.abs(lat) <= 90);
        bad.lon = lon == null || !(Math.abs(lon) <= 180);
      }
    } else {
      const i = v.measurements.findIndex((m) => {
        if (asDraft && m.az === "" && m.dip === "") return false;
        const az = num(m.az);
        const dip = num(m.dip);
        return !(az >= 0 && az <= 360) || !(dip >= 0 && dip <= 90);
      });
      if (i >= 0) {
        err = fill(f.errMeasure, { n: i + 1 });
        bad[`m-${v.measurements[i].id}`] = true;
      }
    }
    if (!err && uploading) err = f.photoWait;
    setError(err);
    setInvalid(bad);
    if (err) return;
    // Фото и зарисовки, убранные из сохранённой записи, удаляем вместе с файлами;
    // фото, на котором нарисована зарисовка, остаётся её фоном
    const kept = new Set([...v.photos.map((p) => p.file), ...v.sketches.flatMap((s) => [s.file, s.photo])]);
    const before = [...initial.photos, ...initial.sketches, ...initial.sketches.map((x) => ({ file: x.photo }))];
    removePhotoFiles(before.filter((p) => p.file && !kept.has(p.file)));
    added.current.clear();
    onSubmit(fromForm(v), asDraft);
  }

  const projectLabel = (p) => projectName(p, tp.projectTpl);
  const currentProject = projects.find((p) => p.id === v.project);
  const lat = num(v.lat);
  const lon = num(v.lon);
  // Точка в WGS 84 — для карты, района работ и показа в выбранном формате
  const here = lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? toWgs84(lat, lon, v.datum) : null;
  // Точка вне района работ проекта — только предупреждение, сохранять не мешает
  const area = areas.get(v.project) ?? null;
  const outsideM = area && here && !pointInArea(area.geometry, here.lat, here.lon) ? distanceToAreaM(area.geometry, here.lat, here.lon) : null;
  // Соседние станции проекта; сама точка записи — отдельным маркером (pick)
  const neighbours = records.filter((x) => x.project === v.project && x.coords && x.id !== id);

  const opt = (list, labels) => [
    <option key="" value="">
      {f.choose}
    </option>,
    ...list.map((x) => (
      <option key={x} value={x}>
        {labels[x]}
      </option>
    )),
  ];

  return (
    <div className="flex flex-1 flex-col">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
        className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row"
      >
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto">
              <span className="text-muted">
                <Link href={`/${lang}/records`} className="text-muted">
                  {tr.title}
                </Link>{" "}
                / {currentProject ? projectLabel(currentProject) : "…"} /
              </span>{" "}
              <h1 className="m-0 inline text-lg font-semibold">{id}</h1>
            </div>
            {editing?.draft && <span className="gn-tag border-accent text-accent">{t.draftTag}</span>}
            <span className="gn-tag">{editing ? f.editTitle : f.newTitle}</span>
          </div>

          {/* 1 · Станция */}
          <Panel title={`1 · ${t.sections.station}`}>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Field label={fl.date}>
                <input type="datetime-local" className="gn-input" {...bind("date")} />
              </Field>
              <Field label={fl.author}>
                <input className="gn-input" value={nameOf(v.author)} readOnly />
              </Field>
              <Field label={`${fl.project} *`}>
                <Select value={v.project} onChange={set("project")} invalid={invalid.project}>
                  <option value="">{f.chooseProject}</option>
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {projectLabel(p)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={fl.type}>
                <Select value={v.type} onChange={set("type")}>
                  {RECORD_TYPES.map((x) => (
                    <option key={x} value={x}>
                      {types[x]}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={`${fl.lat}${v.type === "route" ? "" : " *"}`}>
                <input className="gn-input tabular-nums" inputMode="decimal" placeholder="41.31234" aria-invalid={invalid.lat || undefined} {...bind("lat")} />
              </Field>
              <Field label={`${fl.lon}${v.type === "route" ? "" : " *"}`}>
                <input className="gn-input tabular-nums" inputMode="decimal" placeholder="69.24012" aria-invalid={invalid.lon || undefined} {...bind("lon")} />
              </Field>
              {(cf !== "dd" || v.datum !== "wgs84") && (
                <Field label={cf === "utm" ? "UTM" : cf === "dms" ? "DMS" : "WGS 84"}>
                  <output className="gn-input flex items-center tabular-nums text-muted" aria-live="polite">
                    {here ? coordText(here.lat, here.lon, cf) : "—"}
                  </output>
                </Field>
              )}
              <Field label={fl.datum}>
                <Select value={v.datum} onChange={set("datum")}>
                  {DATUMS.map((x) => (
                    <option key={x} value={x}>
                      {t.datums[x]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={fl.acc}>
                <input className="gn-input tabular-nums" inputMode="numeric" placeholder="±5" {...bind("acc")} />
              </Field>

              <Field label={fl.alt}>
                <input className="gn-input tabular-nums" inputMode="numeric" {...bind("alt")} />
              </Field>
              {v.type === "route" && (
                <Field label={`${fl.trackKm} *`}>
                  <input className="gn-input tabular-nums" inputMode="decimal" aria-invalid={invalid.trackKm || undefined} {...bind("trackKm")} />
                </Field>
              )}
              {v.type === "well" && (
                <Field label={fl.layers}>
                  <input className="gn-input tabular-nums" inputMode="numeric" {...bind("layers")} />
                </Field>
              )}
              <div className="col-span-2 flex flex-wrap items-end gap-2">
                <button type="button" className="gn-btn" onClick={locate} disabled={gps === "busy"}>
                  {gps === "busy" ? f.gpsBusy : f.fromGps}
                </button>
                <button
                  type="button"
                  className={`gn-btn ${picking ? "border-accent bg-accent-soft text-text" : ""}`}
                  aria-pressed={picking}
                  onClick={() => {
                    setPicking((x) => !x);
                    mapBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                  }}
                >
                  {f.pickOnMap}
                </button>
              </div>
            </div>
            {gps && gps !== "busy" && <p className="m-0 mt-2 text-danger">{gps}</p>}
            {outsideM != null && (
              <p className="m-0 mt-2 rounded-[6px] border border-danger bg-danger-soft px-2.5 py-1.5 text-[12px]" role="status">
                {fill(t.outsideArea, { d: distanceText(outsideM, t, lang) })}
              </p>
            )}
            <textarea className="gn-input mt-2.5 h-14 resize-y" aria-label={fl.place} placeholder={f.placePlaceholder} {...bind("place")} />
          </Panel>

          {/* 2 · Описание пород: в точке их может быть несколько */}
          <Panel title={`2 · ${t.sections.rock}`} action={v.rocks.length > 1 && <span className="text-[12px] text-muted">{fill(f.rocksCount, { n: v.rocks.length })}</span>}>
            <datalist id="gn-rocks">
              {f.rockSuggestions.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
              {v.rocks.map((x, i) => {
                const label = fill(f.rockN, { n: i + 1 });
                return (
                  <li key={x.id} className={v.rocks.length > 1 ? "rounded-[var(--radius-control)] border border-divider p-2.5" : ""}>
                    {v.rocks.length > 1 && (
                      <div className="mb-2 flex items-center gap-2">
                        <b className="text-[12px]">{label}</b>
                        {x.name && <span className="min-w-0 truncate text-muted">· {x.name}</span>}
                        <span className="flex-1" />
                        <RemoveButton label={fill(f.removeRow, { what: label })} onClick={() => removeRow("rocks", x.id)} />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                      <Field label={fl.rock} className="col-span-2">
                        <input className="gn-input" list="gn-rocks" placeholder={f.rockPlaceholder} {...bindRock(x, "name")} />
                      </Field>
                      <Field label={f.rockShare}>
                        <input className="gn-input tabular-nums" inputMode="numeric" placeholder={f.rockSharePlaceholder} {...bindRock(x, "share")} />
                      </Field>
                      <Field label={fl.color}>
                        <input className="gn-input" placeholder={f.colorPlaceholder} {...bindRock(x, "color")} />
                      </Field>
                      <Field label={fl.grain}>
                        <Select value={x.grain} onChange={setRock(x.id, "grain")}>
                          {opt(GRAINS, t.grains)}
                        </Select>
                      </Field>
                      <Field label={fl.texture}>
                        <Select value={x.texture} onChange={setRock(x.id, "texture")}>
                          {opt(TEXTURES, t.textures)}
                        </Select>
                      </Field>
                      <Field label={fl.weathering} className="col-span-2">
                        <Select value={x.weathering} onChange={setRock(x.id, "weathering")}>
                          {opt(WEATHERING, t.weathering)}
                        </Select>
                      </Field>
                      <Field label={fl.minerals} className="col-span-2">
                        <input className="gn-input" placeholder={f.mineralsPlaceholder} {...bindRock(x, "minerals")} />
                      </Field>
                      <Field label={fl.alteration} className="col-span-2">
                        <input className="gn-input" placeholder={f.alterationPlaceholder} {...bindRock(x, "alteration")} />
                      </Field>
                      <Field label={fl.fossils} className="col-span-full">
                        <input className="gn-input" placeholder={f.fossilsPlaceholder} {...bindRock(x, "fossils")} />
                      </Field>
                    </div>
                  </li>
                );
              })}
            </ol>
            <button type="button" className="gn-btn mt-2" onClick={() => set("rocks")([...v.rocks, emptyRock()])}>
              {f.addRock}
            </button>
          </Panel>

          {/* 3 · Замеры */}
          <Panel title={`3 · ${t.sections.measurements}`}>
            <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
              <div className="min-w-0 flex-1">
                {v.measurements.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="gn-table min-w-[560px]">
                      <thead>
                        <tr>
                          {["n", "el", "az", "dip", "quality", "note"].map((c) => (
                            <th key={c} scope="col" className="px-1.5">
                              {t.mCols[c]}
                            </th>
                          ))}
                          <th scope="col" className="px-1.5">
                            <span className="sr-only">×</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {v.measurements.map((m, i) => {
                          const bad = invalid[`m-${m.id}`];
                          const label = `${t.mCols.n}${i + 1}`;
                          return (
                            <tr key={m.id} className="cursor-default hover:bg-transparent">
                              <td className="px-1.5 pt-3 text-muted">{i + 1}</td>
                              <td className="px-1.5">
                                <Select value={m.el} onChange={(val) => setRow("measurements", m.id, { el: val })} label={`${t.mCols.el} ${label}`}>
                                  {ELEMENTS.map((x) => (
                                    <option key={x} value={x}>
                                      {x} · {t.elements[elementKind(x)]}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-1.5">
                                <input
                                  className="gn-input w-[70px] tabular-nums"
                                  inputMode="numeric"
                                  aria-label={`${t.mCols.az} ${label}`}
                                  aria-invalid={bad || undefined}
                                  value={m.az}
                                  onChange={(e) => setRow("measurements", m.id, { az: e.target.value })}
                                />
                              </td>
                              <td className="px-1.5">
                                <input
                                  className="gn-input w-[60px] tabular-nums"
                                  inputMode="numeric"
                                  aria-label={`${t.mCols.dip} ${label}`}
                                  aria-invalid={bad || undefined}
                                  value={m.dip}
                                  onChange={(e) => setRow("measurements", m.id, { dip: e.target.value })}
                                />
                              </td>
                              <td className="px-1.5">
                                <Select value={m.quality} onChange={(val) => setRow("measurements", m.id, { quality: val })} label={`${t.mCols.quality} ${label}`}>
                                  {QUALITIES.map((x) => (
                                    <option key={x} value={x}>
                                      {t.qualities[x]}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-1.5">
                                <input
                                  className="gn-input min-w-[100px]"
                                  aria-label={`${t.mCols.note} ${label}`}
                                  value={m.note}
                                  onChange={(e) => setRow("measurements", m.id, { note: e.target.value })}
                                />
                              </td>
                              <td className="px-1.5">
                                <RemoveButton label={fill(f.removeRow, { what: label })} onClick={() => removeRow("measurements", m.id)} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <button
                  type="button"
                  className="gn-btn mt-2"
                  onClick={() => set("measurements")([...v.measurements, { id: uid("m"), el: "S0", az: "", dip: "", quality: "good", note: "" }])}
                >
                  {f.addMeasurement}
                </button>
              </div>
              <Stereonet measurements={draft.measurements} label={t.stereonet} />
            </div>
          </Panel>

          {/* 4 · Образцы и фото */}
          <div className="flex flex-col gap-3 md:flex-row md:items-start">
            <Panel title={`4 · ${t.sections.samples}`} className="min-w-0 flex-1">
              <ul className="m-0 list-none p-0">
                {v.samples.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 border-t border-divider py-2">
                    <b className="w-[92px]">{s.id}</b>
                    <Select value={s.kind} onChange={(val) => setRow("samples", s.id, { kind: val })} label={`${t.sampleCols.kind} ${s.id}`}>
                      {SAMPLE_KINDS.map((x) => (
                        <option key={x} value={x}>
                          {t.sampleKinds[x]}
                        </option>
                      ))}
                    </Select>
                    <Select value={s.analysis} onChange={(val) => setRow("samples", s.id, { analysis: val })} label={`${t.sampleCols.analysis} ${s.id}`}>
                      {ANALYSES.map((x) => (
                        <option key={x} value={x}>
                          {t.analyses[x]}
                        </option>
                      ))}
                    </Select>
                    <input
                      className="gn-input min-w-[100px] flex-1"
                      aria-label={`${t.sampleCols.note} ${s.id}`}
                      placeholder={t.sampleCols.note}
                      value={s.note}
                      onChange={(e) => setRow("samples", s.id, { note: e.target.value })}
                    />
                    <RemoveButton label={fill(f.removeRow, { what: s.id })} onClick={() => removeRow("samples", s.id)} />
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="gn-btn mt-2"
                onClick={() => set("samples")([...v.samples, { id: nextSampleId(), kind: "rock", analysis: "none", note: "" }])}
              >
                {f.addSample}
              </button>
            </Panel>

            <Panel
              title={t.sections.photos}
              className="min-w-0 flex-1"
              action={v.photos.length > 0 && <span className="text-[12px] text-muted">{v.photos.length}</span>}
            >
              <div
                className={`-m-1 rounded-[var(--radius-control)] p-1 ${dragOver ? "bg-accent-soft outline-2 outline-dashed outline-accent" : ""}`}
                onDragOver={(e) => {
                  if (![...e.dataTransfer.types].includes("Files")) return;
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  addFiles(e.dataTransfer.files);
                }}
              >
                <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
                  {v.photos.map((ph, i) => {
                    const label = `${t.sections.photos} ${i + 1}`;
                    return (
                      <li key={ph.id} className="group relative flex min-w-0 flex-col gap-1">
                        <button type="button" className="block cursor-zoom-in border-0 bg-transparent p-0" onClick={() => setViewing(i)} aria-label={fill(f.photoOpen, { n: i + 1 })}>
                          <PhotoThumb photo={ph} alt={ph.caption || label} fallback={i + 1} className="aspect-[4/3]" />
                        </button>
                        <input
                          className="gn-input min-h-7 px-1.5 py-0.5 text-[12px]"
                          aria-label={`${f.photoCaption} ${i + 1}`}
                          placeholder={f.photoCaption}
                          value={ph.caption}
                          onChange={(e) => setRow("photos", ph.id, { caption: e.target.value })}
                        />
                        {ph.name && (
                          <span className="truncate text-[11px] text-muted" title={ph.name}>
                            {ph.name} · {sizeText(ph.size)}
                          </span>
                        )}
                        <span className="absolute top-1 right-1 flex gap-1">
                          {i > 0 && (
                            <IconButton label={fill(f.photoLeft, { n: i + 1 })} onClick={() => movePhoto(i, -1)}>
                              ←
                            </IconButton>
                          )}
                          {i < v.photos.length - 1 && (
                            <IconButton label={fill(f.photoRight, { n: i + 1 })} onClick={() => movePhoto(i, 1)}>
                              →
                            </IconButton>
                          )}
                          <RemoveButton label={fill(f.removeRow, { what: label })} onClick={() => removePhoto(ph)} small />
                        </span>
                      </li>
                    );
                  })}
                  {Array.from({ length: uploading }, (_, i) => (
                    <li key={`up${i}`} className="gn-placeholder aspect-[4/3] text-[11px]">
                      {f.photoUploading}
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      className="gn-placeholder aspect-[4/3] w-full cursor-pointer flex-col gap-0.5 border-0 px-2 text-center font-[inherit] hover:text-text"
                      onClick={() => fileInput.current?.click()}
                    >
                      <span>{f.addPhoto}</span>
                      <span className="text-[11px]">{f.photoDrop}</span>
                    </button>
                    <input
                      ref={fileInput}
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(e) => {
                        addFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </li>
                </ul>
              </div>
              {photoError && <p className="m-0 mt-2 text-[12px] text-danger">{photoError}</p>}
              <p className="m-0 mt-2 text-[12px] text-muted">{f.photosHint}</p>
            </Panel>
          </div>

          {/* 5 · Общее описание */}
          <Panel title={`5 · ${t.sections.summary}`}>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label={fl.unit}>
                <input className="gn-input" placeholder={f.unitPlaceholder} {...bind("unit")} />
              </Field>
              <Field label={fl.contacts}>
                <input className="gn-input" placeholder={f.contactsPlaceholder} {...bind("contacts")} />
              </Field>
            </div>
            <textarea className="gn-input mt-2.5 h-16 resize-y" aria-label={fl.summary} placeholder={f.summaryPlaceholder} {...bind("summary")} />

            <h3 className="m-0 mt-3 mb-1.5 text-[12px] font-normal text-muted">{t.sketch.title}</h3>
            <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
              {v.sketches.map((sk, i) => {
                const name = sk.title || t.sketch.kinds[sk.kind];
                return (
                  <li key={sk.id} className="group relative flex min-w-0 flex-col gap-1">
                    <button type="button" className="block cursor-pointer border-0 bg-transparent p-0" onClick={() => setSketching({ sketch: sk })} aria-label={fill(t.sketch.editN, { name })}>
                      <SketchThumb sketch={sk} label={name} measurements={v.measurements} className="aspect-[4/3]" />
                    </button>
                    <span className="truncate text-[12px]">
                      {name}
                      {sk.title && <span className="text-muted"> · {t.sketch.kinds[sk.kind]}</span>}
                    </span>
                    <span className="absolute top-1 right-1">
                      <RemoveButton label={fill(f.removeRow, { what: `${t.sketch.title} ${i + 1}` })} onClick={() => removeSketch(sk)} small />
                    </span>
                  </li>
                );
              })}
              <li>
                <button type="button" className="gn-placeholder aspect-[4/3] w-full cursor-pointer flex-col gap-0.5 border-0 px-2 text-center font-[inherit] hover:text-text" onClick={() => setSketching({})}>
                  <span>{t.sketch.add}</span>
                  <span className="text-[11px]">{t.sketch.addHint}</span>
                </button>
              </li>
            </ul>
          </Panel>

          <FormError>{error}</FormError>

          <div className="gn-panel flex flex-wrap items-center gap-2 p-3">
            <Link
              href={editing ? `/${lang}/records/${id}` : `/${lang}/records`}
              className="gn-btn hover:no-underline"
              onClick={() => {
                // Новые файлы этой правки; фон зарисовки из прежних фото не трогаем
                removePhotoFiles([...added.current].map((file) => ({ file })));
                added.current.clear();
              }}
            >
              {f.cancel}
            </Link>
            <span className="flex-1" />
            <button type="button" className="gn-btn" onClick={() => submit(true)} disabled={uploading > 0}>
              {f.saveDraft}
            </button>
            <button type="submit" disabled={uploading > 0} className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
              {f.save}
            </button>
          </div>

          {editing && <DangerZone f={f} id={id} onDelete={onDelete} />}
        </div>

        <aside className="flex w-full flex-none flex-col gap-3 lg:sticky lg:top-16 lg:w-[280px]">
          <Panel title={t.position}>
            <div ref={mapBox}>
              <MiniMap
                records={neighbours}
                project={v.project || null}
                area={area}
                pick={here}
                onPick={picking ? pickPoint : undefined}
                height={220}
                // Охват меняется при смене проекта и когда точка уходит далеко (> ~1 км)
                fitKey={`${v.project}|${here ? `${here.lat.toFixed(2)},${here.lon.toFixed(2)}` : ""}`}
                labels={miniLabels(tmap, t.mapAria)}
              />
            </div>
            <p className={`m-0 mt-1.5 text-[12px] ${picking ? "font-semibold text-accent" : "text-muted"}`}>{picking ? f.pickHint : here ? coordText(here.lat, here.lon, cf) : f.pickEmpty}</p>
          </Panel>
          <Panel title={t.completeness}>
            <ul className="m-0 list-none p-0">
              {Object.entries(done).map(([k, val]) => (
                <li key={k} className="flex justify-between border-t border-divider py-[7px]">
                  <span>{t.sections[k]}</span>
                  <span className="text-muted">{typeof val === "number" ? val : val ? t.ready : t.empty}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <p className="gn-panel m-0 p-3 text-muted">{t.offlineNote}</p>
        </aside>
      </form>
      {sketching && <SketchEditor sketch={sketching.sketch} photos={v.photos} samples={v.samples} measurements={v.measurements} t={t} onSave={saveSketch} onClose={() => setSketching(null)} />}
      {viewing != null && v.photos.length > 0 && (
        <PhotoViewer
          photos={v.photos}
          index={Math.min(viewing, v.photos.length - 1)}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          captionOf={(p) => p.caption}
          t={t}
        />
      )}
    </div>
  );
}

function Field({ label, className = "", children }) {
  return (
    <label className={`gn-label min-w-0 ${className}`}>
      <span className="text-[12px] font-normal text-muted">{label}</span>
      {children}
    </label>
  );
}

function Select({ value, onChange, children, invalid, label }) {
  return (
    <span className="gn-select w-full">
      <select
        className={`gn-btn w-full justify-start text-left ${invalid ? "border-danger" : ""}`}
        value={value}
        aria-label={label}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </span>
  );
}

function RemoveButton({ label, onClick, small }) {
  return (
    <button
      type="button"
      className={`gn-btn gn-btn-ghost px-0 ${small ? "size-6 min-h-6 bg-surface/80 min-[900px]:min-h-6" : "w-8 min-[900px]:min-h-7"}`}
      aria-label={label}
      onClick={onClick}
    >
      ×
    </button>
  );
}

function IconButton({ label, onClick, children }) {
  return (
    <button
      type="button"
      className="gn-btn gn-btn-ghost size-6 min-h-6 bg-surface/80 px-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 min-[900px]:min-h-6"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function DangerZone({ f, id, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="gn-panel border-danger p-3">
      <h2 className="m-0 mb-1.5 text-[13px] font-semibold text-danger">{f.danger}</h2>
      <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-2.5">
        <div className="min-w-[200px] flex-1">
          <b>{f.delete}</b>
          <p className="m-0 text-muted">{confirming ? fill(f.confirmDelete, { id }) : f.deleteText}</p>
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
