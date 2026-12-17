"use client";

import Link from "next/link";
import { useMemberName } from "@/lib/workspace-store";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useRef, useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { Panel } from "@/components/ui/Panel";
import { MiniMap, miniLabels } from "@/components/map/MiniMap";
import { distanceToAreaM, pointInArea } from "@/lib/area";
import { fill } from "@/lib/i18n/fill";
import { projectName } from "@/lib/projects";
import { useProjectAreas, useProjects } from "@/lib/projects-store";
import {
  DATUMS,
  ELEMENTS,
  GRAINS,
  ME,
  QUALITIES,
  ROCK_FIELDS,
  RECORD_TYPES,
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
import { PickPointDialog } from "./PickPointDialog";
import { TrackDialog } from "./TrackDialog";
import { isRoute, kmOf, lineLengthM, nextPointNo, nextRouteNo, parseTrack, pointLabel, pointRowFromRecord, routeLabel, routeLine, routePoints, rowCoords, rowsLine } from "@/lib/routes";
import { RoutePointsEditor } from "./RoutePointsEditor";
import { Field, RemoveButton, Select, SuggestInput } from "./FormBits";
import { AttitudeSetup, IntervalsEditor, SamplesEditor, WellSetup, samplesCaption } from "./TypeSections";
import { attitudeDefaults, badInterval, completenessKeys, intervalsSummary, layoutOf, samplesStats, saveAttitudeDefaults } from "@/lib/record-types";
import { Stereonet } from "./Stereonet";
import { distanceText, useRecordOrStatus } from "./RecordView";
import { useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";
import { fromWgs84, toWgs84 } from "@/lib/datum";
import { distanceToPicket, findProfile, nearestPicket, picketPoint, picketText, profileLayers } from "@/lib/profiles";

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
    // Маршрут
    routeNo: r.routeNo ?? "",
    endDate: r.endDate ?? "",
    crew: txt(r.crew),
    goal: txt(r.goal),
    weather: txt(r.weather),
    track: r.track ?? [],
    points: [], // строки редактора точек маршрута (RoutePointsEditor), заполняют страницы
    // Точка маршрута
    routeId: r.routeId ?? "",
    routePoint: str(r.routePoint),
    // Профиль опробования проекта и пикет на нём (lib/profiles.js)
    profileNo: str(r.profileNo),
    picket: str(r.picket),
    interval: txt(r.interval),
    layers: str(r.layers),
    // Замер
    instrument: r.instrument ?? "",
    declination: str(r.declination),
    azRef: r.azRef ?? "magnetic",
    // Скважина
    wellNo: r.wellNo ?? "",
    drillMethod: r.drillMethod ?? "",
    rig: txt(r.rig),
    diameter: str(r.diameter),
    incl: str(r.incl),
    wellAz: str(r.wellAz),
    depthPlan: str(r.depthPlan),
    depth: str(r.depth),
    waterFound: str(r.waterFound),
    waterLevel: str(r.waterLevel),
    intervals: (r.intervals ?? []).map((x) => ({ id: x.id, from: str(x.from), to: str(x.to), rock: txt(x.rock), desc: txt(x.desc), recovery: str(x.recovery) })),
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
    samples: r.samples.map((s) => ({
      ...s,
      note: txt(s.note),
      method: s.method ?? "",
      status: s.status ?? "taken",
      weight: str(s.weight),
      length: str(s.length),
      from: str(s.from),
      to: str(s.to),
      lab: txt(s.lab),
      result: txt(s.result),
    })),
    photos: r.photos.map((p) => ({ ...p, caption: txt(p.caption) })),
    sketches: (r.sketches ?? []).map((s) => ({ ...s })),
    unit: txt(r.unit),
    contacts: txt(r.contacts),
    summary: txt(r.summary),
  };
}

function fromForm(v) {
  const route = v.type === "route";
  const well = v.type === "well";
  const attitude = v.type === "attitude";
  // Интервалы разреза скважины: пустые строки не сохраняем, порядок — по глубине
  const intervals = well
    ? v.intervals
        .map((x) => ({ id: x.id, from: num(x.from), to: num(x.to), rock: x.rock.trim(), desc: x.desc.trim(), recovery: num(x.recovery) }))
        .filter((x) => x.from != null || x.to != null || x.rock)
        .sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
    : null;
  const track = route && v.track.length >= 2 ? v.track : null;
  // Линия маршрута: трек, если его задали, иначе — по точкам маршрута
  const byPoints = route ? rowsLine(v.points) : [];
  const start = track?.[0] ?? byPoints[0] ?? null;
  // У маршрута точка записи — начало линии (для карты, списков и поиска)
  const lat = route ? (start ? start[0] : null) : num(v.lat);
  const lon = route ? (start ? start[1] : null) : num(v.lon);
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
    coords: route
      ? start && { lat, lon, acc: null, alt: null }
      : lat != null && lon != null ? { ...toWgs84(lat, lon, v.datum), acc: num(v.acc), alt: num(v.alt) } : null,
    coordsSrc: !route && lat != null && lon != null && v.datum !== "wgs84" ? { lat, lon } : null,
    datum: route ? "wgs84" : v.datum,
    place: v.place.trim(),
    // Длина — по треку, без трека — введённая вручную
    // Длина считается сама: по треку, иначе по точкам; вручную — только если нет ни того, ни другого
    trackKm: route ? (track ? kmOf(track) : byPoints.length >= 2 ? kmOf(byPoints) : num(v.trackKm)) : null,
    track,
    routeNo: route ? v.routeNo.trim() || null : null,
    endDate: route || well ? v.endDate || null : null,
    crew: route ? v.crew.trim() : null,
    goal: route ? v.goal.trim() : null,
    weather: route ? v.weather.trim() : null,
    profileNo: !route && v.profileNo !== "" ? Number(v.profileNo) : null,
    picket: !route && v.profileNo !== "" && v.picket !== "" ? Number(v.picket) : null,
    routeId: !route && v.routeId ? v.routeId : null,
    routePoint: !route && v.routeId ? num(v.routePoint) : null,
    interval: !route && v.routeId ? v.interval.trim() : null,
    // У скважины число слоёв — по интервалам (у старых записей — введённое)
    layers: well ? intervals.length || num(v.layers) : null,
    instrument: attitude ? v.instrument || null : null,
    declination: attitude ? num(v.declination.replace("−", "-")) : null,
    azRef: attitude ? v.azRef : null,
    wellNo: well ? v.wellNo.trim() || null : null,
    drillMethod: well ? v.drillMethod || null : null,
    rig: well ? v.rig.trim() : null,
    diameter: well ? num(v.diameter) : null,
    incl: well ? num(v.incl) : null,
    wellAz: well && num(v.incl) !== 90 ? num(v.wellAz) : null,
    depthPlan: well ? num(v.depthPlan) : null,
    depth: well ? num(v.depth) : null,
    waterFound: well ? num(v.waterFound) : null,
    waterLevel: well ? num(v.waterLevel) : null,
    intervals,
    // У скважины породы — в интервалах разреза
    rocks: well ? [] : rocks,
    // Сводка для списков, поиска и карты: названия всех пород, описание первой
    rock: well ? intervalsSummary(intervals) : rocksSummary(rocks),
    details: well ? {} : first,
    measurements: v.measurements.map((m) => ({ ...m, az: num(m.az), dip: num(m.dip), note: m.note.trim() })),
    samples: v.samples.map((s) => ({
      ...s,
      note: s.note.trim(),
      method: s.method || null,
      weight: num(s.weight),
      length: num(s.length),
      from: well ? num(s.from) : null,
      to: well ? num(s.to) : null,
      lab: s.lab.trim(),
      result: s.result.trim(),
    })),
    photos: v.photos.map((p) => ({ ...p, caption: p.caption.trim() })),
    sketches: v.sketches,
    unit: v.unit.trim(),
    contacts: v.contacts.trim(),
    summary: v.summary.trim(),
  };
}

const emptyRock = () => ({ id: uid("rk"), name: "", share: "", color: "", grain: "", texture: "", minerals: "", weathering: "", alteration: "", fossils: "" });

// Новая точка маршрута из строки редактора: обычная запись, привязанная к маршруту.
// Без координат — черновик (дозаполнить на странице точки).
function newPointRecord(row, n, routeId, route, draft) {
  const c = rowCoords(row);
  const rock = row.rock.trim();
  return {
    ...EMPTY_RECORD,
    sketches: [],
    date: route.date,
    type: row.type,
    project: route.project,
    author: route.author,
    coords: c ? { ...c, acc: null, alt: null } : null,
    coordsSrc: null,
    datum: "wgs84",
    place: "",
    rocks: rock ? [{ ...emptyRock(), name: rock }] : [],
    rock: rock || null,
    details: {},
    unit: "",
    contacts: "",
    summary: "",
    routeId,
    routePoint: n,
    interval: row.interval.trim(),
    draft: draft || !c,
  };
}

// Изменения существующей точки: номер, интервал и координаты (если их поправили)
function pointPatch(rec, row, n) {
  const c = rowCoords(row);
  const moved = c && (!rec.coords || rec.coords.lat.toFixed(6) !== c.lat.toFixed(6) || rec.coords.lon.toFixed(6) !== c.lon.toFixed(6));
  return {
    routePoint: n,
    interval: row.interval.trim(),
    ...(moved && { coords: { ...c, acc: null, alt: rec.coords?.alt ?? null }, coordsSrc: null, datum: "wgs84" }),
  };
}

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
  const { projects } = useProjects();
  const router = useRouter();
  const params = useSearchParams();
  if (!ready) return <p className="m-0 p-4 text-muted">{props.t.loading}</p>;

  const id = nextRecordId(records);
  // ?route=GN-0139 — следующая точка маршрута: проект и номер точки подставляются
  const route = records.find((x) => x.id === params.get("route") && isRoute(x)) ?? null;
  const project = route?.project ?? params.get("project");
  const type = route ? "outcrop" : RECORD_TYPES.includes(params.get("type")) ? params.get("type") : "outcrop";
  // ?lat=&lon= — точка, поставленная на карте
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  // ?profile=3&picket=12 — запись на пикете профиля опробования: координаты пикета
  const profileNo = params.get("profile") != null ? Number(params.get("profile")) : null;
  const picket = params.get("picket") != null ? Number(params.get("picket")) : null;
  const pk = profileNo != null && picket != null ? picketPoint(projects.find((p) => p.id === project)?.profiles, profileNo, picket) : null;
  const coords = pk
    ? { lat: pk[0], lon: pk[1], acc: null, alt: null }
    : params.get("lat") && params.get("lon") && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, acc: null, alt: null } : null;
  // Новый замер: прибор и склонение — как в прошлом (в поле они почти не меняются)
  const att = type === "attitude" ? attitudeDefaults() : null;
  const initial = toForm(
    {
      ...EMPTY_RECORD,
      ...(att && { instrument: att.instrument, azRef: att.azRef, declination: att.declination }),
      type,
      date: nowIso(),
      project,
      coords,
      ...(route && { routeId: route.id, routePoint: nextPointNo(records, route.id) }),
      ...(pk && { profileNo, picket }),
    },
    props.lang
  );
  return (
    <RecordForm
      {...props}
      // Next.js сохраняет состояние страницы между переходами — после сохранения
      // номер меняется, и ключ заставляет форму начаться заново, с пустыми полями
      key={`${id}-${project ?? ""}-${coords ? `${coords.lat},${coords.lon}` : ""}-${route?.id ?? type}-${pk ? `${profileNo}:${picket}` : ""}`}
      id={id}
      initial={initial}
      remembered={Boolean(att)}
      onSubmit={(data, draft, points) => {
        const id = create({ ...data, draft });
        // Маршрут сохраняется вместе с точками: каждая — отдельная запись
        points?.forEach((row, i) => create(newPointRecord(row, i + 1, id, data, draft)));
        router.push(`/${props.lang}/records/${id}`);
      }}
    />
  );
}

export function EditRecordForm({ id, ...props }) {
  const { records, create, update, remove, ready } = useRecords();
  const router = useRouter();
  const { r, status } = useRecordOrStatus(id, props.t, props.lang);
  if (!r) return status;
  // Пока хранилище не готово, r — копия с сервера (демо-данные без правок пользователя);
  // форма берёт начальные значения один раз, поэтому ждём настоящую запись
  if (!ready) return <p className="m-0 p-4 text-muted">{props.t.loading}</p>;
  const initial = toForm(r, props.lang);
  if (isRoute(r)) initial.points = routePoints(records, r.id).map((p) => pointRowFromRecord(p, (x) => localText(x, props.lang)));

  return (
    <RecordForm
      {...props}
      key={r.id}
      id={r.id}
      editing={r}
      initial={initial}
      onSubmit={(data, draft, points) => {
        update(r.id, { ...data, draft });
        if (points) {
          const kept = new Set();
          points.forEach((row, i) => {
            const rec = row.recId && records.find((x) => x.id === row.recId);
            if (rec) {
              kept.add(rec.id);
              update(rec.id, pointPatch(rec, row, i + 1));
            } else create(newPointRecord(row, i + 1, r.id, data, draft));
          });
          // Убранные из списка точки остаются обычными записями
          for (const p of routePoints(records, r.id)) if (!kept.has(p.id)) update(p.id, { routeId: null, routePoint: null });
        }
        router.push(`/${props.lang}/records/${r.id}`);
      }}
      onDelete={() => {
        const sk = r.sketches ?? [];
        removePhotoFiles([...r.photos, ...sk, ...sk.map((x) => ({ file: x.photo }))]);
        // Точки удалённого маршрута остаются обычными записями
        if (isRoute(r)) for (const p of routePoints(records, r.id)) update(p.id, { routeId: null, routePoint: null });
        remove(r.id);
        router.push(`/${props.lang}/records`);
      }}
    />
  );
}

// ---------- Форма ----------

function RecordForm({ id, lang, t, f, tr, types, tp, tm, tmap, initial, editing, remembered, onSubmit, onDelete }) {
  const [cf] = useCoordFormat();
  const nameOf = useMemberName(tm);
  const { projects } = useProjects();
  const areas = useProjectAreas();
  const { records } = useRecords();
  const [v, setV] = useState(initial);
  const [error, setError] = useState(null);
  const [invalid, setInvalid] = useState({});
  const [gps, setGps] = useState(null); // null | "busy" | текст ошибки
  const [picking, setPicking] = useState(false); // «Указать на карте»: открыто окно выбора точки
  const closePicking = useCallback(() => setPicking(false), []);
  // Подпись точки на карте: «GN-0138 · Т-1»
  const mapLabel = useCallback((r) => (r.routeId && r.routePoint != null ? `${r.id} · ${pointLabel(r.routePoint, t)}` : r.id), [t]);
  const [uploading, setUploading] = useState(0);
  const [photoError, setPhotoError] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [viewing, setViewing] = useState(null); // индекс фото в просмотре
  const [sketching, setSketching] = useState(null); // { sketch? } — открыт редактор зарисовки
  const fileInput = useRef(null);
  const [drawingTrack, setDrawingTrack] = useState(false); // окно «Нарисовать на карте»
  const [trackMsg, setTrackMsg] = useState(null); // { ok, text } — итог загрузки файла трека
  const trackInput = useRef(null);
  // Файлы, загруженные в этой форме: при «Отмене» их нужно удалить
  const added = useRef(new Set());

  const fl = t.fields;
  const set = (k) => (val) => {
    setV((s) => ({ ...s, [k]: val }));
    if (invalid[k]) setInvalid((s) => ({ ...s, [k]: false }));
  };
  const bind = (k) => ({ value: v[k], onChange: (e) => set(k)(e.target.value) });

  // ---------- Маршрут ----------
  const rt = t.route;
  const route = v.type === "route";
  const others = records.filter((x) => x.id !== id);
  // Маршруты проекта, к которым можно привязать точку
  const projectRoutes = others.filter((x) => isRoute(x) && x.project === v.project).sort((a, b) => b.date.localeCompare(a.date));
  const parentRoute = !route && v.routeId ? others.find((x) => x.id === v.routeId) ?? null : null;
  const suggestedNo = nextRouteNo(others, v.project, rt.noTpl);
  const parentPoints = parentRoute ? routePoints(others, parentRoute.id) : [];

  function setProject(val) {
    // Маршрут другого проекта к точке не подходит
    // Маршрут и профиль другого проекта к точке не подходят
    setV((s) => ({ ...s, project: val, profileNo: "", picket: "", ...(s.routeId && others.find((x) => x.id === s.routeId)?.project !== val ? { routeId: "", routePoint: "" } : null) }));
    if (invalid.project) setInvalid((s) => ({ ...s, project: false }));
  }

  function setRoute(val) {
    setV((s) => ({ ...s, routeId: val, routePoint: val ? String(nextPointNo(others, val)) : "" }));
  }

  function setPoints(rows) {
    setV((s) => ({ ...s, points: rows }));
    if (invalid.points || invalid.trackKm) setInvalid((s) => ({ ...s, points: null, trackKm: false }));
  }

  function setTrack(line) {
    setV((s) => ({ ...s, track: line, ...(line.length >= 2 ? { trackKm: String(kmOf(line)) } : null) }));
    if (invalid.trackKm) setInvalid((s) => ({ ...s, trackKm: false }));
  }

  async function importTrack(file) {
    if (!file) return;
    let line = null;
    try {
      line = parseTrack(await file.text(), file.name);
    } catch {}
    if (!line) return setTrackMsg({ ok: false, text: fill(rt.trackFileError, { name: file.name }) });
    setTrack(line);
    setTrackMsg({ ok: true, text: fill(rt.trackFileOk, { name: file.name, n: line.length }) });
  }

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

  const newSample = () => ({ id: nextSampleId(), kind: v.type === "well" ? "ore" : "rock", method: v.type === "well" ? "core" : "", analysis: "none", status: "taken", weight: "", length: "", from: "", to: "", lab: "", result: "", note: "" });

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
    // У маршрута длина берётся из трека, точек или вводится вручную
    const hasTrack = v.track.length >= 2 || rowsLine(v.points).length >= 2;
    const skipPlace = asDraft && (route ? !hasTrack && v.trackKm === "" : v.lat === "" && v.lon === "");
    // Точка маршрута без верных координат: в черновике можно оставить поля пустыми
    const badPoint = route ? v.points.findIndex((row) => !rowCoords(row) && !(asDraft && row.lat === "" && row.lon === "")) : -1;

    if (!v.project) {
      err = f.errProject;
      bad.project = true;
    } else if (badPoint >= 0) {
      err = fill(rt.errPointCoords, { p: pointLabel(badPoint + 1, t) });
      bad.points = new Set([v.points[badPoint].id]);
    } else if (!skipPlace && (route ? !hasTrack && !(num(v.trackKm) > 0) : coordsBad)) {
      // У маршрута вместо точки — трек; у остальных типов координаты обязательны
      if (v.type === "route") {
        err = rt.errRouteLength;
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
      } else if (v.type === "attitude" && v.declination.trim() !== "" && !(Math.abs(num(v.declination.replace("−", "-"))) <= 30)) {
        err = t.attitude.errDeclination;
        bad.declination = true;
      } else if (v.type === "well") {
        const j = badInterval(v.intervals, num);
        if (j >= 0) {
          err = fill(t.well.errInterval, { n: j + 1 });
          bad.intervals = new Set([v.intervals[j].id]);
        }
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
    if (v.type === "attitude") saveAttitudeDefaults(fromForm(v));
    // Номер маршрута и точки, если их не ввели, — следующие по порядку
    onSubmit(
      fromForm({
        ...v,
        routeNo: route ? v.routeNo.trim() || suggestedNo : v.routeNo,
        routePoint: !route && v.routeId && v.routePoint === "" ? String(nextPointNo(others, v.routeId)) : v.routePoint,
      }),
      asDraft,
      route ? v.points : null
    );
  }

  const projectLabel = (p) => projectName(p, tp.projectTpl);
  const currentProject = projects.find((p) => p.id === v.project);
  const lat = num(v.lat);
  const lon = num(v.lon);
  // Точка в WGS 84 — для карты, района работ и показа в выбранном формате
  const here = !route && lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? toWgs84(lat, lon, v.datum) : null;
  // Точка вне района работ проекта — только предупреждение, сохранять не мешает
  const area = areas.get(v.project) ?? null;
  const outsideM = area && here && !pointInArea(area.geometry, here.lat, here.lon) ? distanceToAreaM(area.geometry, here.lat, here.lon) : null;
  // Профили опробования проекта: выбранный пикет, ближайший к точке, отобранные
  const profiles = currentProject?.profiles?.lines?.length ? currentProject.profiles : null;
  const pl = tmap.profileLabels;
  const selProfile = profiles && v.profileNo !== "" ? findProfile(profiles, Number(v.profileNo)) : null;
  const picketNo = selProfile && v.picket !== "" ? Number(v.picket) : null;
  const toPicketM = here && picketNo != null ? distanceToPicket(profiles, selProfile.no, picketNo, here.lat, here.lon) : null;
  const nearest = profiles && here && !selProfile ? nearestPicket(profiles, here.lat, here.lon) : null;
  // Близко — в пределах половины шага проб (не меньше 25 м)
  const near = (d) => d <= Math.max(25, (profiles?.step ?? 0) / 2);
  // Пикеты проекта, уже занятые другими записями ("no:k" → id); мемоизирует React Compiler
  const takenBy = new Map();
  for (const x of records) if (x.id !== id && x.project === v.project && x.profileNo != null && x.picket != null) takenBy.set(`${x.profileNo}:${x.picket}`, x.id);
  const profilesShown = profiles ? profileLayers(profiles, pl, "", new Set(takenBy.keys())) : undefined;
  function setPicket(no, k, moveTo = false) {
    setV((s) => ({ ...s, profileNo: no == null ? "" : String(no), picket: k == null ? "" : String(k) }));
    if (!moveTo) return;
    const pt = picketPoint(profiles, no, k);
    // Координаты пикета — в WGS 84
    if (pt) setV((s) => ({ ...s, lat: pt[0].toFixed(6), lon: pt[1].toFixed(6), datum: "wgs84" }));
  }

  // Соседние станции проекта; сама точка записи — отдельным маркером (pick)
  const neighbours = records.filter((x) => x.project === v.project && x.coords && x.id !== id);
  // Трек на карте: у маршрута — свой (или линия по точкам), у точки — трек её маршрута
  const pointsLine = route ? rowsLine(v.points) : [];
  const trackLine = route ? (v.track.length >= 2 ? v.track : pointsLine.length >= 2 ? pointsLine : null) : parentRoute ? routeLine(parentRoute, parentPoints) : null;
  // Точки маршрута из формы — на карту (новые ещё не записи)
  const formPoints = route
    ? v.points.map((row, i) => ({ row, c: rowCoords(row), n: i + 1 })).filter((x) => x.c).map((x) => ({ id: pointLabel(x.n, t), type: x.row.type, coords: x.c, measurements: [] }))
    : [];
  const tracks = trackLine ? [{ id: route ? id : parentRoute.id, line: trackLine, color: "#cf222e", dashed: route ? v.track.length < 2 : !(parentRoute.track?.length >= 2) }] : undefined;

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

  // ---------- Разделы по типу записи (lib/record-types LAYOUT) ----------
  const rockPanel = (n) => (
    <Panel title={`${n} · ${t.sections.rock}`} action={v.rocks.length > 1 && <span className="text-[12px] text-muted">{fill(f.rocksCount, { n: v.rocks.length })}</span>}>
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
                  <SuggestInput value={x.name} onChange={setRock(x.id, "name")} options={f.rockSuggestions} placeholder={f.rockPlaceholder} openLabel={f.rockList} />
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
  );

  const measurementsPanel = (n) => (
    <Panel title={`${n} · ${t.sections.measurements}`}>
      {v.type === "attitude" && <AttitudeSetup v={v} bind={bind} set={set} t={t} f={f} invalid={invalid.declination} remembered={remembered && !editing} />}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
        <div className="min-w-0 flex-1">
          {v.measurements.length > 0 && (
            <div className="overflow-x-auto">
              <table className="gn-table min-w-[660px]">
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
                          <Select className="min-w-[170px]" value={m.el} onChange={(val) => setRow("measurements", m.id, { el: val })} label={`${t.mCols.el} ${label}`}>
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
                          <Select className="min-w-[120px]" value={m.quality} onChange={(val) => setRow("measurements", m.id, { quality: val })} label={`${t.mCols.quality} ${label}`}>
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
        <figure className="m-0 flex flex-none flex-col items-center gap-1 self-center xl:w-[190px] xl:self-start">
          <Stereonet measurements={draft.measurements} label={t.stereonet} />
          <figcaption className="max-w-[220px] text-center text-[11px] text-muted">{t.stereoHint}</figcaption>
        </figure>
      </div>
    </Panel>
  );

  // Образцы — подробно у всех типов; у скважины ещё и глубина
  const samplesPanel = (n) => (
    <Panel title={`${n} · ${t.sections.samples}`} action={v.samples.length > 0 && <span className="text-[12px] text-muted">{samplesCaption(samplesStats(draft.samples), t, lang)}</span>}>
      <SamplesEditor
        rows={v.samples}
        setRow={(rid, patch) => setRow("samples", rid, patch)}
        removeRow={(rid) => removeRow("samples", rid)}
        onAdd={() => set("samples")([...v.samples, newSample()])}
        well={v.type === "well"}
        t={t}
        f={f}
      />
    </Panel>
  );

  const photosPanel = () => (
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
        <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4 xl:grid-cols-5">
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
  );

  const wellPanel = (n) => (
    <Panel title={`${n} · ${t.sections.well}`}>
      <WellSetup v={v} bind={bind} set={set} t={t} f={f} />
    </Panel>
  );

  const lithologyPanel = (n) => (
    <Panel title={`${n} · ${t.sections.lithology}`} action={v.intervals.length > 0 && <span className="text-[12px] text-muted">{fill(t.well.intervalsCount, { n: v.intervals.length })}</span>}>
      <IntervalsEditor rows={v.intervals} onChange={set("intervals")} invalid={invalid.intervals} newId={() => uid("iv")} t={t} f={f} />
    </Panel>
  );

  const panels = { rock: rockPanel, measurements: measurementsPanel, samples: samplesPanel, well: wellPanel, lithology: lithologyPanel };
  let no = 1;
  const section = (k) => <Fragment key={k}>{k === "photos" ? photosPanel() : panels[k](++no)}</Fragment>;
  const typeSections = layoutOf(v.type).map((b) =>
    Array.isArray(b) ? (
      <div key={b.join()} className="flex flex-col gap-3 md:flex-row md:items-start">
        {b.map(section)}
      </div>
    ) : (
      section(b)
    )
  );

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

          {/* 1 · Станция (у маршрута — сведения о маршруте) */}
          <Panel title={`1 · ${route ? rt.title : t.sections.station}`}>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Field label={route ? rt.start : v.type === "well" ? t.well.start : fl.date}>
                <input type="datetime-local" className="gn-input" {...bind("date")} />
              </Field>
              <Field label={fl.author}>
                <input className="gn-input" value={nameOf(v.author)} readOnly />
              </Field>
              <Field label={`${fl.project} *`}>
                <Select value={v.project} onChange={setProject} invalid={invalid.project}>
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

              {route ? (
                <>
                  <Field label={rt.endDate}>
                    <input type="datetime-local" className="gn-input" min={v.date} {...bind("endDate")} />
                  </Field>
                  <Field label={rt.no}>
                    <input className="gn-input" placeholder={suggestedNo} {...bind("routeNo")} />
                  </Field>
                  <Field label={rt.crew} className="col-span-2">
                    <input className="gn-input" placeholder={rt.crewPlaceholder} {...bind("crew")} />
                  </Field>
                  <Field label={rt.weather} className="col-span-2">
                    <input className="gn-input" placeholder={rt.weatherPlaceholder} {...bind("weather")} />
                  </Field>
                  <Field label={rt.goal} className="col-span-2">
                    <input className="gn-input" placeholder={rt.goalPlaceholder} {...bind("goal")} />
                  </Field>
                </>
              ) : (
                <>
                  <Field label={`${fl.lat} *`}>
                    <input className="gn-input tabular-nums" inputMode="decimal" placeholder="41.31234" aria-invalid={invalid.lat || undefined} {...bind("lat")} />
                  </Field>
                  <Field label={`${fl.lon} *`}>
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
                  <div className="col-span-2 flex flex-wrap items-end gap-2">
                    <button type="button" className="gn-btn" onClick={locate} disabled={gps === "busy"}>
                      {gps === "busy" ? f.gpsBusy : f.fromGps}
                    </button>
                    <button type="button" className="gn-btn" aria-haspopup="dialog" onClick={() => setPicking(true)}>
                      {f.pickOnMap}
                    </button>
                  </div>
                </>
              )}
            </div>
            {gps && gps !== "busy" && <p className="m-0 mt-2 text-danger">{gps}</p>}
            {outsideM != null && (
              <p className="m-0 mt-2 rounded-[6px] border border-danger bg-danger-soft px-2.5 py-1.5 text-[12px]" role="status">
                {fill(t.outsideArea, { d: distanceText(outsideM, t, lang) })}
              </p>
            )}
            {/* Профиль опробования: пикет, на котором отобрана проба */}
            {!route && profiles && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 border-t border-divider pt-2.5 md:grid-cols-4">
                <Field label={pl.profileField}>
                  <Select value={v.profileNo} onChange={(val) => setPicket(val === "" ? null : Number(val), null)}>
                    <option value="">{pl.none}</option>
                    {profiles.lines.map((p) => (
                      <option key={p.no} value={p.no}>
                        {pl.profile.replace("{n}", p.no)} · {p.m} {pl.m}
                      </option>
                    ))}
                  </Select>
                </Field>
                {selProfile && (
                  <Field label={pl.picketField}>
                    <Select value={v.picket} onChange={(val) => setPicket(selProfile.no, val === "" ? null : Number(val), val !== "" && !here)}>
                      <option value="">{pl.none}</option>
                      {selProfile.points.map((_, k) => {
                        const taken = takenBy.get(`${selProfile.no}:${k}`);
                        return (
                          <option key={k} value={k}>
                            {pl.picket.replace("{k}", k).replace("{m}", k * profiles.step)}
                            {taken ? ` · ${taken}` : ""}
                          </option>
                        );
                      })}
                    </Select>
                  </Field>
                )}
                {picketNo != null && (
                  <div className="col-span-2 flex flex-wrap items-end gap-2">
                    <button type="button" className="gn-btn" onClick={() => setPicket(selProfile.no, picketNo, true)}>
                      {pl.moveToPicket}
                    </button>
                  </div>
                )}
                <div className="col-span-full text-[12px]" aria-live="polite">
                  {picketNo != null && takenBy.get(`${selProfile.no}:${picketNo}`) && (
                    <p className="m-0 text-danger">{fill(pl.taken, { id: takenBy.get(`${selProfile.no}:${picketNo}`) })}</p>
                  )}
                  {toPicketM != null && !near(toPicketM) && <p className="m-0 text-danger">{fill(pl.far, { d: distanceText(toPicketM, t, lang) })}</p>}
                  {toPicketM != null && near(toPicketM) && <p className="m-0 text-muted">{fill(pl.onPicket, { d: distanceText(toPicketM, t, lang) })}</p>}
                  {nearest && near(nearest.d) && (
                    <p className="m-0 text-muted">
                      {fill(pl.nearest, { p: picketText(profiles, nearest.no, nearest.k, pl), d: distanceText(nearest.d, t, lang) })}{" "}
                      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-link underline" onClick={() => setPicket(nearest.no, nearest.k)}>
                        {pl.attach}
                      </button>
                    </p>
                  )}
                  {!selProfile && !(nearest && near(nearest.d)) && <p className="m-0 text-muted">{pl.hint}</p>}
                </div>
              </div>
            )}
            <textarea className="gn-input mt-2.5 h-14 resize-y" aria-label={fl.place} placeholder={route ? rt.placePlaceholder : f.placePlaceholder} {...bind("place")} />

            {/* Точка маршрута: привязка к маршруту проекта, номер и описание интервала */}
            {!route && (projectRoutes.length > 0 || v.routeId) && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 border-t border-divider pt-2.5 md:grid-cols-4">
                <Field label={rt.partOf} className="col-span-2">
                  <Select value={v.routeId} onChange={setRoute}>
                    <option value="">{rt.none}</option>
                    {projectRoutes.map((x) => (
                      <option key={x.id} value={x.id}>
                        {routeLabel(x)} · {x.id} · {x.date.slice(0, 10)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {v.routeId && (
                  <>
                    <Field label={rt.pointNo}>
                      <input className="gn-input tabular-nums" inputMode="numeric" placeholder={String(nextPointNo(others, v.routeId))} {...bind("routePoint")} />
                    </Field>
                    <div className="flex items-end pb-1.5 text-[12px] text-muted">
                      {num(v.routePoint) != null && `${routeLabel(parentRoute)} · ${pointLabel(num(v.routePoint), t)}`}
                    </div>
                    <Field label={num(v.routePoint) === 1 ? rt.intervalFirst : rt.interval} className="col-span-full">
                      <textarea className="gn-input h-14 resize-y" placeholder={rt.intervalPlaceholder} {...bind("interval")} />
                    </Field>
                  </>
                )}
              </div>
            )}
          </Panel>

          {/* 2 · Точки маршрута: сначала точки, расстояния и длина считаются сами */}
          {route && (
            <Panel title={`2 · ${rt.points}${v.points.length ? ` · ${v.points.length}` : ""}`}>
              <RoutePointsEditor
                rows={v.points}
                onChange={setPoints}
                invalid={invalid.points}
                neighbours={neighbours.filter((x) => !v.points.some((row) => row.recId === x.id))}
                project={v.project || null}
                area={area}
                cf={cf}
                t={t}
                f={f}
                types={types}
                lang={lang}
                labels={miniLabels(tmap, rt.mapAria)}
                mapLabel={mapLabel}
              />
            </Panel>
          )}

          {/* 3 · Трек (необязательно): точный трек GPS вместо линии по точкам */}
          {route && (
            <Panel
              title={`3 · ${rt.trackOptional}`}
              action={v.track.length >= 2 && <span className="text-[12px] tabular-nums text-muted">{fill(rt.trackLength, { d: distanceText(lineLengthM(v.track), t, lang) })} · {fill(rt.trackVertices, { n: v.track.length })}</span>}
            >
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="gn-btn" aria-haspopup="dialog" onClick={() => setDrawingTrack(true)}>
                  {v.track.length >= 2 ? rt.trackEdit : rt.trackDraw}
                </button>
                <button type="button" className="gn-btn" onClick={() => trackInput.current?.click()}>
                  {rt.trackImport}
                </button>
                <input
                  ref={trackInput}
                  type="file"
                  accept=".gpx,.kml,.geojson,.json"
                  hidden
                  onChange={(e) => {
                    importTrack(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {v.track.length > 0 && (
                  <button type="button" className="gn-btn gn-btn-ghost" onClick={() => setTrack([])}>
                    {rt.trackClear}
                  </button>
                )}
              </div>
              {trackMsg && <p className={`m-0 mt-2 text-[12px] ${trackMsg.ok ? "text-muted" : "text-danger"}`} role="status">{trackMsg.text}</p>}
              <p className="m-0 mt-2 text-[12px] text-muted">{v.track.length >= 2 ? rt.lengthByTrackNote : rt.trackOptionalHint}</p>
              {v.track.length < 2 && pointsLine.length < 2 && (
                <div className="mt-2.5 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                  <Field label={rt.trackManual}>
                    <input className="gn-input tabular-nums" inputMode="decimal" placeholder={rt.trackManualHint} aria-invalid={invalid.trackKm || undefined} {...bind("trackKm")} />
                  </Field>
                </div>
              )}
            </Panel>
          )}

          {/* Разделы по типу записи; у маршрута — только фото */}
          {typeSections}

          {/* Общее описание */}
          <Panel title={route ? `4 · ${rt.summary}` : `${no + 1} · ${t.sections.summary}`}>
            {!route && (
              <div className="mb-2.5 grid grid-cols-2 gap-2.5">
                <Field label={fl.unit}>
                  <input className="gn-input" placeholder={f.unitPlaceholder} {...bind("unit")} />
                </Field>
                <Field label={fl.contacts}>
                  <input className="gn-input" placeholder={f.contactsPlaceholder} {...bind("contacts")} />
                </Field>
              </div>
            )}
            <textarea className="gn-input h-16 resize-y" aria-label={route ? rt.summary : fl.summary} placeholder={route ? rt.summaryPlaceholder : f.summaryPlaceholder} {...bind("summary")} />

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

          {editing && <DangerZone f={f} id={id} text={route ? rt.deleteText : f.deleteText} onDelete={onDelete} />}
        </div>

        <aside className="flex w-full flex-none flex-col gap-3 lg:sticky lg:top-16 lg:w-[280px]">
          <Panel title={t.position}>
            {/* Превью: точку ставят в окне «Указать на карте» */}
            <MiniMap
              records={route ? formPoints : neighbours}
              project={v.project || null}
              area={area}
              pick={here}
              tracks={tracks}
              profiles={profilesShown}
              pointLabel={mapLabel}
              height={220}
              // Охват меняется при смене проекта и когда точка уходит далеко (> ~1 км)
              fitKey={`${v.project}|${here ? `${here.lat.toFixed(2)},${here.lon.toFixed(2)}` : ""}|${trackLine ? trackLine.length : ""}`}
              labels={miniLabels(tmap, route ? rt.mapAria : t.mapAria)}
            />
            <p className="m-0 mt-1.5 text-[12px] text-muted">
              {route
                ? trackLine
                  ? fill(v.track.length >= 2 ? rt.trackLength : rt.lengthByPoints, { d: distanceText(lineLengthM(trackLine), t, lang) })
                  : rt.lengthNeedsPoints
                : here
                  ? coordText(here.lat, here.lon, cf)
                  : f.pickEmpty}
            </p>
          </Panel>
          <Panel title={t.completeness}>
            <ul className="m-0 list-none p-0">
              {completenessKeys(v.type)
                .map((k) => [k, done[k]])
                .map(([k, val]) => (
                <li key={k} className="flex justify-between border-t border-divider py-[7px]">
                  <span>{route ? (k === "station" ? rt.title : k === "summary" ? rt.summary : t.sections[k]) : t.sections[k]}</span>
                  <span className="text-muted">{typeof val === "number" ? val : val ? t.ready : t.empty}</span>
                </li>
                ))}
            </ul>
          </Panel>
          <p className="gn-panel m-0 p-3 text-muted">{t.offlineNote}</p>
        </aside>
      </form>
      {picking && (
        <PickPointDialog
          initial={here}
          records={neighbours}
          project={v.project || null}
          area={area}
          cf={cf}
          f={f}
          labels={miniLabels(tmap, t.mapAria)}
          onApply={pickPoint}
          onClose={closePicking}
        />
      )}
      {drawingTrack && (
        <TrackDialog
          initial={v.track}
          records={route ? formPoints : neighbours}
          project={v.project || null}
          area={area}
          t={t}
          f={f}
          lang={lang}
          pointLabel={mapLabel}
          labels={miniLabels(tmap, rt.mapAria)}
          onApply={(line) => {
            setTrack(line);
            setTrackMsg(null);
            setDrawingTrack(false);
          }}
          onClose={() => setDrawingTrack(false)}
        />
      )}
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

function DangerZone({ f, id, text, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="gn-panel border-danger p-3">
      <h2 className="m-0 mb-1.5 text-[13px] font-semibold text-danger">{f.danger}</h2>
      <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-2.5">
        <div className="min-w-[200px] flex-1">
          <b>{f.delete}</b>
          <p className="m-0 text-muted">{confirming ? fill(f.confirmDelete, { id }) : text}</p>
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
