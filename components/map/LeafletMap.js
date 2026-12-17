"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { AREA_COLOR } from "@/lib/area";
import { PROFILE_COLOR } from "@/lib/profiles";
import { BASEMAPS } from "@/lib/basemap-store";
import { distanceM } from "@/lib/geo";
import { getFile } from "@/lib/file-store";

export { BASEMAPS };

// Карта на Leaflet. Leaflet обращается к window при импорте, поэтому
// загружается динамически после монтирования. Управление извне — через apiRef:
// zoomIn, zoomOut, fit(points), flyTo(lat, lon), fitLayer(id), locate().
//
// points: [{ id, type, lat, lon, color, az? }] — точки записей (az — азимут падения
//   для значка элементов залегания); layers — импортированные слои (lib/map-layers-store).
// selected: { kind: "record", id } | { kind: "layer", id, feature? } | null
// tool: "cursor" | "measure" | "point" | "draw" | "rect"
// areas: [{ id, geometry, label }] — районы работ проектов (пунктирный контур под слоями)
// edit: { ring: [[lat, lon]…], closed } — контур в редакторе района; onEdit({ ring, closed })
//   вызывается при каждом изменении (вершина, перетаскивание, замыкание, удаление).
//   «draw» — щелчки ставят вершины, двойной щелчок или щелчок по первой вершине замыкает;
//   «rect» — два щелчка по противоположным углам. У замкнутого контура вершины
//   перетаскиваются, щелчок по середине стороны добавляет вершину, правый щелчок — удаляет.
//   edit.line — открытая линия (трек маршрута): не замыкается, середины — между соседними вершинами.
// profiles: [{ id, line, points, label, pointLabel(i) }] — профили опробования (lib/profiles.js
//   profileLayers): линия и точки отбора, щелчки проходят на карту.
// tracks: [{ id, line: [[lat, lon]…], color, label }] — треки маршрутов; щелчок выбирает
//   запись маршрута ({ kind: "record", id }).


const SEL_COLOR = "#f5b301";
// Прозрачная картинка 1×1, пока растр читается из хранилища
const EMPTY_IMG = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const NONE = [];

// Значок точки: кружок цвета слоя; у замеров — знак залегания (простирание + бергштрих)
function pinHtml(p, on) {
  const r = on ? 8 : 6;
  const strike =
    p.az != null
      ? `<g transform="rotate(${p.az} 16 16)"><path d="M5 16H27M16 16V9" stroke="${p.color}" stroke-width="2.5" stroke-linecap="round"/></g>`
      : "";
  const ring = on ? `<circle cx="16" cy="16" r="${r + 4}" fill="none" stroke="${SEL_COLOR}" stroke-width="3"/>` : "";
  return `<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">${ring}${strike}<circle cx="16" cy="16" r="${r}" fill="${p.color}" stroke="#fff" stroke-width="2"/></svg>`;
}

// embed — карта внутри страницы: колесо мыши не масштабирует (чтобы не мешать прокрутке),
//   пока по карте не щёлкнули
export function LeafletMap({ basemap = "scheme", customBase = null, points, layers = NONE, areas = NONE, tracks = NONE, profiles = NONE, edit = null, selected = null, tool = "cursor", pick = null, live = null, follow = false, fitKey = "", fitPoints = NONE, embed = false, onSelect, onPick, onEdit, onMove, onView, onMeasure, onLocateError, apiRef, labels }) {
  const el = useRef(null);
  const st = useRef({}); // L, map, base[], markers, vector layers, measure
  const [ready, setReady] = useState(false);
  // Обработчики меняются при каждом рендере — карта читает свежие через ref
  const cb = useRef({});
  cb.current = { onSelect, onPick, onEdit, onMove, onView, onMeasure, onLocateError, tool, edit };

  // ---------- Создание ----------
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((mod) => {
      if (cancelled || !el.current) return;
      const L = mod.default ?? mod;
      const map = L.map(el.current, { zoomControl: false, attributionControl: true, center: [41.305, 69.23], zoom: 14, scrollWheelZoom: !embed });
      if (embed) {
        map.on("click focus", () => map.scrollWheelZoom.enable());
        map.on("mouseout blur", () => map.scrollWheelZoom.disable());
      }
      map.attributionControl.setPrefix(false);
      const s = st.current;
      s.L = L;
      s.map = map;
      s.markers = L.layerGroup().addTo(map);
      s.vectors = new Map();
      s.measure = { pts: [], group: L.layerGroup().addTo(map) };
      // Районы работ — под импортированными слоями (overlayPane = 400)
      map.createPane("gnArea").style.zIndex = 350;
      // Растры GeoTIFF — над подложкой, под районами и векторами
      map.createPane("gnRaster").style.zIndex = 300;
      s.rasterUrls = new Map(); // id файла → Promise<blob: ссылка | null> (живёт, пока открыта карта)

      const view = () => {
        const c = map.getCenter();
        cb.current.onView?.({ lat: c.lat, zoom: map.getZoom() });
      };
      map.on("zoomend moveend", view);
      map.on("mousemove", (e) => {
        cb.current.onMove?.({ lat: e.latlng.lat, lon: e.latlng.lng });
        drawRubber(e.latlng);
      });
      map.on("mouseout", () => {
        cb.current.onMove?.(null);
        drawRubber(null);
      });
      map.on("click", (e) => {
        if (cb.current.tool === "cursor") cb.current.onSelect?.(null);
        else toolClick(e.latlng);
      });
      // Двойной щелчок замыкает рисуемый контур
      map.on("dblclick", () => {
        const { tool, edit } = cb.current;
        if (tool === "draw" && edit && !edit.closed && !edit.line && edit.ring.length >= 3) cb.current.onEdit?.({ ring: edit.ring, closed: true });
      });
      // Панели по бокам открываются и закрываются, страница перестраивается после загрузки
      // данных — карта пересчитывает размер, сохраняя центр (иначе точки уезжают к краю)
      s.resize = new ResizeObserver(() => map.invalidateSize({ animate: false }));
      s.resize.observe(el.current);
      view();
      setReady(true);
    });
    return () => {
      cancelled = true;
      st.current.resize?.disconnect();
      st.current.rasterUrls?.forEach((p) => p.then((url) => url && URL.revokeObjectURL(url)));
      st.current.map?.remove();
      st.current = {};
      // При горячей перезагрузке состояние ready сохраняется, а карта создаётся заново —
      // сбрасываем, чтобы эффекты слоёв перезапустились, когда новая карта будет готова
      setReady(false);
    };
  }, []);

  // ---------- Замер расстояния ----------
  function drawMeasure() {
    const { L, measure } = st.current;
    measure.group.clearLayers();
    const pts = measure.pts;
    if (pts.length > 1) L.polyline(pts, { color: SEL_COLOR, weight: 3, dashArray: "6 6", interactive: false }).addTo(measure.group);
    pts.forEach((p) => L.circleMarker(p, { radius: 4, color: "#1f2328", weight: 2, fillColor: SEL_COLOR, fillOpacity: 1, interactive: false }).addTo(measure.group));
    const m = pts.slice(1).reduce((s, p, i) => s + distanceM([pts[i].lng, pts[i].lat], [p.lng, p.lat]), 0);
    cb.current.onMeasure?.(pts.length ? { meters: m, count: pts.length } : null);
  }
  function addMeasurePoint(latlng) {
    st.current.measure.pts.push(latlng);
    drawMeasure();
  }

  // Щелчок по карте, точке или объекту слоя при включённом инструменте
  function toolClick(latlng) {
    const { tool } = cb.current;
    if (tool === "point") cb.current.onPick?.({ lat: latlng.lat, lon: latlng.lng });
    else if (tool === "measure") addMeasurePoint(latlng);
    else if (tool === "draw") drawClick(latlng);
    else if (tool === "rect") rectClick(latlng);
  }

  // ---------- Рисование района ----------
  // Щелчки в одну точку (двойной щелчок даёт два click) не ставят лишних вершин
  const near = (a, b) => {
    const { map } = st.current;
    return map.latLngToContainerPoint(a).distanceTo(map.latLngToContainerPoint(b)) < 6;
  };
  function drawClick(latlng) {
    const { edit } = cb.current;
    if (edit?.closed) return; // у замкнутого контура правка — через вершины
    const ring = edit?.ring ?? [];
    if (ring.length && near(ring.at(-1), latlng)) return;
    cb.current.onEdit?.({ ...edit, ring: [...ring, [latlng.lat, latlng.lng]], closed: false });
  }
  function rectClick(latlng) {
    const s = st.current;
    if (!s.rectStart) {
      s.rectStart = latlng;
      drawRubber(latlng);
      return;
    }
    const a = s.rectStart;
    if (near(a, latlng)) return;
    s.rectStart = null;
    drawRubber(null);
    cb.current.onEdit?.({ ring: [[a.lat, a.lng], [a.lat, latlng.lng], [latlng.lat, latlng.lng], [latlng.lat, a.lng]], closed: true });
  }
  // Резиновая линия от последней вершины к курсору / рамка прямоугольника
  function drawRubber(latlng) {
    const s = st.current;
    if (!s.map) return;
    s.rubber?.remove();
    s.rubber = null;
    const { tool, edit } = cb.current;
    if (!latlng) return;
    const style = { color: SEL_COLOR, weight: 2, dashArray: "4 6", interactive: false };
    if (tool === "rect" && s.rectStart) s.rubber = s.L.rectangle([s.rectStart, latlng], { ...style, fillOpacity: 0.1 }).addTo(s.map);
    else if (tool === "draw" && edit && !edit.closed && edit.ring.length) {
      const pts = [edit.ring.at(-1), latlng];
      if (edit.ring.length >= 2 && !edit.line) pts.push(edit.ring[0]);
      s.rubber = s.L.polyline(pts, style).addTo(s.map);
    }
  }

  // ---------- API для кнопок поверх карты ----------
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      zoomIn: () => st.current.map?.zoomIn(),
      zoomOut: () => st.current.map?.zoomOut(),
      flyTo: (lat, lon, zoom) => st.current.map?.flyTo([lat, lon], Math.max(zoom ?? 16, st.current.map.getZoom()), { duration: 0.6 }),
      fit: (latlngs) => {
        const { L, map } = st.current;
        if (!map || !latlngs.length) return;
        if (latlngs.length === 1) map.setView(latlngs[0], 16);
        // справа шире — там кнопки масштаба
        else map.fitBounds(L.latLngBounds(latlngs), { paddingTopLeft: [32, 32], paddingBottomRight: [56, 32], maxZoom: 17 });
      },
      fitLayer: (id) => {
        const v = st.current.vectors?.get(id);
        if (v?.getBounds?.().isValid()) st.current.map.fitBounds(v.getBounds(), { padding: [32, 32], maxZoom: 17 });
      },
      clearMeasure: () => {
        if (!st.current.measure) return;
        st.current.measure.pts = [];
        drawMeasure();
      },
      locate: () => {
        const { L, map } = st.current;
        if (!navigator.geolocation) return cb.current.onLocateError?.("unsupported");
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const ll = [pos.coords.latitude, pos.coords.longitude];
            st.current.me?.remove();
            st.current.me = L.layerGroup([
              L.circle(ll, { radius: pos.coords.accuracy, color: "#2f6fdb", weight: 1, fillOpacity: 0.12, interactive: false }),
              L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: "#2f6fdb", fillOpacity: 1, interactive: false }),
            ]).addTo(map);
            map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: 0.6 });
          },
          (err) => cb.current.onLocateError?.(err.code === 1 ? "denied" : "failed"),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      },
    };
  });

  // ---------- Охват: при открытии и смене fitKey (проекта) ----------
  const fitted = useRef(null);
  const hasFit = fitPoints.length > 0;
  useEffect(() => {
    if (!ready || !st.current.map || !hasFit || fitted.current === fitKey) return;
    fitted.current = fitKey;
    apiRef.current?.fit(fitPoints);
    // fitPoints — свежие на момент смены ключа, дальше охват не трогаем
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey, hasFit]);

  // ---------- Подложка ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.base?.forEach((l) => l.remove());
    // Своя карта (XYZ по ссылке) — поверх схемы: вне её охвата видна обычная карта
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const def = customBase
      ? { url: customBase.url, attribution: esc(customBase.name), maxZoom: 19, over: "scheme", opacity: customBase.opacity / 100 }
      : BASEMAPS[basemap] ?? BASEMAPS.scheme;
    const make = (d, extra = {}) => L.tileLayer(d.url, { attribution: d.attribution, maxZoom: d.maxZoom, className: d.className, ...extra });
    const list = def.over ? [make(BASEMAPS[def.over]), make(def, { opacity: def.opacity, maxNativeZoom: def.nativeZoom })] : [make(def)];
    list.forEach((l, i) => l.addTo(map).setZIndex(i));
    map.setMaxZoom(def.maxZoom);
    st.current.base = list;
  }, [ready, basemap, customBase?.url, customBase?.opacity, customBase?.name]);

  // ---------- Инструмент ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { map } = st.current;
    map.getContainer().style.cursor = tool === "cursor" ? "" : "crosshair";
    if (tool === "measure" || tool === "draw") map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    st.current.rectStart = null;
    drawRubber(null);
    if (tool !== "measure" && st.current.measure.pts.length) {
      st.current.measure.pts = [];
      drawMeasure();
    }
  }, [ready, tool]);

  // ---------- Районы работ ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.areas?.remove();
    st.current.areas = null;
    if (!areas.length) return;
    const g = L.featureGroup();
    for (const a of areas) {
      if (!a.geometry) continue;
      // Щелчок проходит дальше на карту (bubblingMouseEvents) — инструменты работают поверх района
      const l = L.geoJSON(a.geometry, {
        pane: "gnArea",
        style: { color: AREA_COLOR, weight: 2, dashArray: "8 6", fillColor: AREA_COLOR, fillOpacity: 0.06 },
      });
      if (a.label) l.bindTooltip(a.label, { sticky: true, className: "gn-map-tip" });
      l.addTo(g);
    }
    st.current.areas = g.addTo(map);
  }, [ready, areas]);

  // ---------- Редактор контура ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.edit?.remove();
    st.current.edit = null;
    drawRubber(null);
    if (!edit?.ring?.length) return;
    const g = L.layerGroup().addTo(map);
    st.current.edit = g;
    const lls = edit.ring.map((p) => L.latLng(p[0], p[1]));
    const shapeStyle = { color: SEL_COLOR, weight: 3, interactive: false };
    const shape = (edit.closed ? L.polygon(lls, { ...shapeStyle, fillOpacity: 0.15 }) : L.polyline(lls, shapeStyle)).addTo(g);
    const emit = (ring, closed = edit.closed) => cb.current.onEdit?.({ ...edit, ring, closed });
    const icon = (kind) =>
      L.divIcon({
        className: `gn-vertex gn-vertex-${kind}`,
        html: "",
        iconSize: kind === "mid" ? [10, 10] : [14, 14],
        iconAnchor: kind === "mid" ? [5, 5] : [7, 7],
      });

    edit.ring.forEach((p, i) => {
      const first = i === 0 && !edit.closed && !edit.line && edit.ring.length >= 3;
      const m = L.marker(p, { icon: icon(first ? "first" : "vertex"), draggable: true, keyboard: false, zIndexOffset: 2000 });
      m.on("drag", (e) => {
        lls[i] = e.target.getLatLng();
        shape.setLatLngs(lls);
      });
      m.on("dragend", (e) => {
        const ll = e.target.getLatLng();
        emit(edit.ring.map((q, j) => (j === i ? [ll.lat, ll.lng] : q)));
      });
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (first) emit(edit.ring, true);
      });
      m.on("contextmenu", (e) => {
        L.DomEvent.preventDefault(e.originalEvent);
        L.DomEvent.stopPropagation(e);
        if (edit.ring.length > (edit.closed ? 3 : 1)) emit(edit.ring.filter((_, j) => j !== i));
      });
      m.addTo(g);
    });

    // Середины сторон замкнутого контура (у линии — отрезков): щелчок или перетаскивание добавляет вершину
    if (edit.closed || edit.line) {
      (edit.line ? edit.ring.slice(0, -1) : edit.ring).forEach((p, i) => {
        const q = edit.ring[(i + 1) % edit.ring.length];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const insert = (ll) => {
          const ring = [...edit.ring];
          ring.splice(i + 1, 0, ll);
          return ring;
        };
        const m = L.marker(mid, { icon: icon("mid"), draggable: true, keyboard: false, zIndexOffset: 1900 });
        m.on("drag", (e) => shape.setLatLngs(insert(e.target.getLatLng())));
        m.on("dragend", (e) => {
          const ll = e.target.getLatLng();
          emit(insert([ll.lat, ll.lng]));
        });
        m.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          emit(insert(mid));
        });
        m.addTo(g);
      });
    }
  }, [ready, edit]);

  // ---------- Профили опробования ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.profiles?.remove();
    st.current.profiles = null;
    if (!profiles.length) return;
    const g = L.featureGroup();
    // Точек бывает тысячи — рисуем на canvas
    const canvas = L.canvas({ padding: 0.5, pane: "gnArea" });
    for (const p of profiles) {
      if (!p.line || p.line.length < 2) continue;
      const l = L.polyline(p.line, { pane: "gnArea", color: PROFILE_COLOR, weight: 2, opacity: 0.9 });
      if (p.label) l.bindTooltip(p.label, { sticky: true, className: "gn-map-tip" });
      l.addTo(g);
      p.points?.forEach((pt, i) => {
        // Отобранный пикет — зелёный и крупнее
        const ok = p.done?.[i];
        const m = L.circleMarker(pt, { renderer: canvas, pane: "gnArea", radius: ok ? 4 : 3, color: "#fff", weight: 1, fillColor: ok ? "#1e9650" : PROFILE_COLOR, fillOpacity: 1 });
        if (p.pointLabel) m.bindTooltip(p.pointLabel(i), { className: "gn-map-tip" });
        m.addTo(g);
      });
    }
    st.current.profiles = g.addTo(map);
  }, [ready, profiles]);

  // ---------- Треки маршрутов ----------
  const selRecord = selected?.kind === "record" ? selected.id : null;
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.tracks?.remove();
    st.current.tracks = null;
    if (!tracks.length) return;
    const g = L.featureGroup();
    for (const tr of tracks) {
      if (!tr.line || tr.line.length < 2) continue;
      const on = tr.id === selRecord;
      // Подложка-«ореол» делает линию заметной на спутнике и схеме
      L.polyline(tr.line, { color: "#fff", weight: on ? 8 : 6, opacity: 0.8, interactive: false }).addTo(g);
      const l = L.polyline(tr.line, { color: on ? SEL_COLOR : tr.color, weight: on ? 5 : 3.5, dashArray: tr.dashed ? "6 6" : null });
      if (tr.label) l.bindTooltip(tr.label, { sticky: true, className: "gn-map-tip" });
      l.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (cb.current.tool === "cursor") cb.current.onSelect?.({ kind: "record", id: tr.id });
        else toolClick(e.latlng);
      });
      l.addTo(g);
      // Конец трека — квадратик, начало видно по точке записи маршрута
      const end = tr.line.at(-1);
      L.circleMarker(end, { radius: 4, color: "#fff", weight: 2, fillColor: on ? SEL_COLOR : tr.color, fillOpacity: 1, interactive: false }).addTo(g);
    }
    st.current.tracks = g.addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, tracks, selRecord]);

  // ---------- Live: текущее положение идущего маршрута ----------
  // live = { lat, lon, acc, state: "live" | "paused" | "stale", label }; follow — держать в центре
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.live?.remove();
    st.current.live = null;
    if (!live) return;
    const ll = [live.lat, live.lon];
    const parts = [];
    if (live.acc) parts.push(L.circle(ll, { radius: live.acc, color: "#cf222e", weight: 1, fillOpacity: 0.08, interactive: false }));
    const m = L.marker(ll, {
      icon: L.divIcon({ className: "", html: `<span class="gn-live-dot${live.state === "live" ? "" : " is-idle"}"></span>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
      keyboard: false,
      zIndexOffset: 1000,
    });
    if (live.label) m.bindTooltip(live.label, { direction: "top", offset: [0, -10], className: "gn-map-tip" });
    parts.push(m);
    st.current.live = L.layerGroup(parts).addTo(map);
    if (follow) map.panTo(ll, { animate: true, duration: 0.5 });
    // live — новый объект при каждом рендере; перерисовка — только когда меняются его поля
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, live?.lat, live?.lon, live?.acc, live?.state, live?.label, follow]);

  // ---------- Точки записей ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, markers } = st.current;
    markers.clearLayers();
    for (const p of points) {
      const on = p.id === selRecord;
      const m = L.marker([p.lat, p.lon], {
        icon: L.divIcon({ className: "gn-pin", html: pinHtml(p, on), iconSize: [32, 32], iconAnchor: [16, 16] }),
        keyboard: true,
        title: p.id,
        alt: p.id,
        zIndexOffset: on ? 1000 : 0,
        riseOnHover: true,
      });
      m.bindTooltip(p.label ?? p.id, { direction: "top", offset: [0, -12], className: "gn-map-tip" });
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (cb.current.tool === "cursor") cb.current.onSelect?.({ kind: "record", id: p.id });
        else toolClick(e.latlng);
      });
      m.addTo(markers);
    }
    // toolClick читает только refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, points, selRecord]);

  // ---------- Новая точка (инструмент «Новая точка») ----------
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map } = st.current;
    st.current.pick?.remove();
    st.current.pick = pick
      ? L.marker([pick.lat, pick.lon], {
          icon: L.divIcon({ className: "gn-pin", html: pinHtml({ color: "#cf222e" }, true), iconSize: [32, 32], iconAnchor: [16, 16] }),
          interactive: false,
        }).addTo(map)
      : null;
  }, [ready, pick]);

  // ---------- Импортированные слои ----------
  const selLayer = selected?.kind === "layer" ? selected : null;
  useEffect(() => {
    if (!ready || !st.current.map) return;
    const { L, map, vectors } = st.current;
    vectors.forEach((v) => v.remove());
    vectors.clear();
    // Порядок списка — сверху вниз, на карте первый слой должен быть верхним
    [...layers].reverse().forEach((layer) => {
      if (!layer.visible) return;
      // Свои карты XYZ — это подложки, рисуются в эффекте «Подложка»
      if (layer.format === "xyz") return;
      const op = layer.opacity / 100;
      // GeoTIFF: картинка уже в Web Mercator, ложится по границам; файл читаем из хранилища
      if (layer.format === "tif") {
        if (!layer.bounds || !layer.image) return;
        const urls = st.current.rasterUrls;
        if (!urls.has(layer.image)) {
          urls.set(
            layer.image,
            getFile(layer.image)
              .then((blob) => (blob ? URL.createObjectURL(blob) : null))
              .catch(() => null)
          );
        }
        const o = L.imageOverlay(EMPTY_IMG, layer.bounds, { opacity: op, pane: "gnRaster", interactive: false, className: "gn-raster" }).addTo(map);
        urls.get(layer.image).then((url) => {
          if (url) o.setUrl(url);
          else urls.delete(layer.image); // нет файла — попробуем при следующей отрисовке
        });
        vectors.set(layer.id, o);
        return;
      }
      // Копия с номером объекта — исходные данные хранилища не трогаем
      const data = { type: "FeatureCollection", features: layer.data.features.map((f, i) => ({ ...f, __i: i })).filter((f) => f.geometry) };
      const g = L.geoJSON(data, {
        style: (f) => {
          const on = selLayer?.id === layer.id && selLayer.feature === f.__i;
          return { color: on ? SEL_COLOR : layer.color, weight: on ? layer.weight + 3 : layer.weight, opacity: op, fillOpacity: op * 0.25 };
        },
        pointToLayer: (f, ll) => {
          const on = selLayer?.id === layer.id && selLayer.feature === f.__i;
          return L.circleMarker(ll, { radius: on ? 8 : 5, color: on ? SEL_COLOR : "#fff", weight: 2, fillColor: layer.color, fillOpacity: op, opacity: op });
        },
        onEachFeature: (f, l) => {
          const label = layer.labelField && f.properties?.[layer.labelField];
          if (label) l.bindTooltip(String(label), { sticky: true, className: "gn-map-tip" });
          l.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            if (cb.current.tool === "cursor") cb.current.onSelect?.({ kind: "layer", id: layer.id, feature: f.__i });
            else toolClick(e.latlng);
          });
        },
      }).addTo(map);
      vectors.set(layer.id, g);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, layers, selLayer?.id, selLayer?.feature]);

  return <div ref={el} className="gn-map absolute inset-0" role="application" aria-label={labels.aria} />;
}
