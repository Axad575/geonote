"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/controls";
import { fill } from "@/lib/i18n/fill";
import { TYPE_COLORS, mainKind, stats } from "@/lib/geo";
import { RECORD_TYPES, localText } from "@/lib/records";
import { isPersonal } from "@/lib/map-layers-store";
import { BASEMAPS } from "./LeafletMap";

const Swatch = ({ color }) => <i className="inline-block h-3 w-3 flex-none rounded-[3px]" style={{ background: color }} aria-hidden="true" />;

// Подпись слоя: «точек: 24», «линий: 214 · 12,4 км»
export function layerSummary(layer, t, lang) {
  if (layer.format === "xyz") return t.xyzSummary;
  if (layer.format === "tif") return fill(t.rasterSummary, { w: layer.px?.[0] ?? "?", h: layer.px?.[1] ?? "?" });
  const s = stats(layer.data);
  const kind = mainKind(s);
  const km = s.lengthKm ? ` · ${s.lengthKm.toFixed(1).replace(".", lang === "en" ? "." : ",")} ${t.km}` : "";
  return `${fill(t.kinds[kind], { n: s[kind] })}${kind === "lines" ? km : ""}`;
}

export function MapSidebar({ open, onClose, t, types, lang, located, own, layers: allLayers, custom, projectLabel, hidden, setHidden, updateLayer, selected, basemap, setBasemap, onImport, onSelectRecord, onSelectLayer }) {
  // Свои карты XYZ — подложки, у них свой раздел; здесь только векторные слои
  const layers = allLayers.filter((l) => l.format !== "xyz");
  const [tab, setTab] = useState("layers");
  const [q, setQ] = useState("");

  const toggleType = (type) =>
    setHidden((s) => {
      const n = new Set(s);
      if (n.has(type)) n.delete(type);
      else n.add(type);
      return n;
    });

  const query = q.trim().toLowerCase();
  const list = located.filter(
    (r) => !query || r.id.toLowerCase().includes(query) || localText(r.rock, lang).toLowerCase().includes(query) || types[r.type].toLowerCase().includes(query)
  );

  return (
    <>
      {open && <button type="button" className="absolute inset-0 z-[950] bg-black/30 lg:hidden" aria-label={t.close} onClick={onClose} />}
      <aside
        className={`${open ? "flex" : "hidden"} absolute inset-y-0 left-0 z-[960] w-[270px] flex-none flex-col gap-2 overflow-y-auto border-r border-border bg-surface p-3 shadow-lg lg:static lg:flex lg:shadow-none`}
        aria-label={t.sideLabel}
      >
        <Tabs
          label={t.sideLabel}
          value={tab}
          onChange={setTab}
          items={[
            { id: "layers", label: t.tabs.layers },
            { id: "points", label: t.tabs.points, count: located.length },
            { id: "sources", label: t.tabs.sources },
          ]}
        />

        {tab === "layers" && (
          <>
            <button type="button" className="gn-btn gn-btn-primary mt-1" onClick={onImport}>
              ⇪ {t.importFile}
            </button>

            <h3 className="m-0 mt-1 text-[13px] font-semibold">{t.projectData}</h3>
            <ul className="m-0 list-none p-0">
              {RECORD_TYPES.map((type) => {
                const n = located.filter((r) => r.type === type).length;
                const noCoords = own.filter((r) => r.type === type && !r.coords).length;
                return (
                  <li key={type} className="flex items-center gap-2 border-t border-divider py-[7px] first:border-t-0">
                    <input type="checkbox" checked={n > 0 && !hidden.has(type)} disabled={!n} onChange={() => toggleType(type)} aria-label={fill(t.showLayer, { name: types[type] })} />
                    <Swatch color={TYPE_COLORS[type]} />
                    <span className="min-w-0 flex-1">
                      <b>{types[type]}</b>
                      <br />
                      <span className="text-muted">
                        {n ? fill(t.kinds.points, { n }) : noCoords ? fill(t.noCoords, { n: noCoords }) : t.noData}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>

            <h3 className="m-0 mt-1 flex items-center gap-1.5 text-[13px] font-semibold">
              {t.myMaps} <span className="gn-tag">{custom.length}</span>
            </h3>
            {custom.length ? (
              <ul className="m-0 list-none p-0">
                {custom.map((l) => {
                  const id = `xyz:${l.id}`;
                  const name = localText(l.name, lang);
                  const on = selected?.kind === "layer" && selected.id === l.id;
                  return (
                    <li key={l.id} className={`-mx-1.5 rounded-[6px] border-t border-divider px-1.5 first:border-t-0 ${on ? "bg-accent-soft" : ""}`}>
                      <div className="flex items-center gap-2 py-[7px]">
                        <input type="radio" name="my-basemap" checked={basemap === id} onChange={() => setBasemap(id)} aria-label={fill(t.useMap, { name })} />
                        <button type="button" className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-text" onClick={() => onSelectLayer(l)}>
                          <b className="break-words">{name}</b> <span className="gn-tag">XYZ</span>
                          <br />
                          <span className="text-muted">
                            {isPersonal(l) ? t.mapPersonal : fill(t.mapProject, { name: projectLabel(l.project) })}
                            {basemap === id && ` · ${t.basemapOn}`}
                          </span>
                        </button>
                      </div>
                      {basemap === id && (
                        <label className="flex items-center gap-2 pb-1.5 pl-[26px]">
                          <span className="w-[86px] text-muted">{t.opacity}</span>
                          <input
                            type="range"
                            min="10"
                            max="100"
                            step="5"
                            value={l.opacity}
                            onChange={(e) => updateLayer(l.id, { opacity: Number(e.target.value) })}
                            className="min-w-0 flex-1 accent-[var(--gn-accent)]"
                            aria-label={fill(t.opacityOf, { name })}
                          />
                        </label>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-0 text-muted">
                {t.noMyMaps}{" "}
                <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-link hover:underline" onClick={onImport}>
                  {t.connectMap}
                </button>
              </p>
            )}

            <h3 className="m-0 mt-1 flex items-center gap-1.5 text-[13px] font-semibold">
              {t.imported} <span className="gn-tag">{layers.length}</span>
            </h3>
            {layers.length ? (
              <ul className="m-0 list-none p-0">
                {layers.map((l) => {
                  const on = selected?.kind === "layer" && selected.id === l.id;
                  const name = localText(l.name, lang);
                  return (
                    <li key={l.id} className={`-mx-1.5 rounded-[6px] border-t border-divider px-1.5 first:border-t-0 ${on ? "bg-accent-soft" : ""}`}>
                      <div className="flex items-center gap-2 py-[7px]">
                        <input type="checkbox" checked={l.visible} onChange={() => updateLayer(l.id, { visible: !l.visible })} aria-label={fill(t.showLayer, { name })} />
                        <Swatch color={l.color} />
                        <button type="button" className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-text" onClick={() => onSelectLayer(l)}>
                          <b className="break-words">{name}</b> <span className="gn-tag">{t.formats[l.format]}</span>
                          <br />
                          <span className="text-muted">{layerSummary(l, t, lang)}</span>
                        </button>
                      </div>
                      {l.visible && (
                        <label className="flex items-center gap-2 pb-1.5 pl-[26px]">
                          <span className="w-[86px] text-muted">{t.opacity}</span>
                          <input
                            type="range"
                            min="10"
                            max="100"
                            step="5"
                            value={l.opacity}
                            onChange={(e) => updateLayer(l.id, { opacity: Number(e.target.value) })}
                            className="min-w-0 flex-1 accent-[var(--gn-accent)]"
                            aria-label={fill(t.opacityOf, { name })}
                          />
                        </label>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-0 text-muted">{t.noImported}</p>
            )}

            <div className="rounded-[8px] border border-dashed border-muted p-3 text-center text-muted">
              {t.dropHint}
              <br />
              <span className="text-[11px]">GeoJSON · KML · GPX · CSV</span>
            </div>
          </>
        )}

        {tab === "points" && (
          <>
            <input type="search" className="gn-input mt-1" placeholder={t.pointsSearch} aria-label={t.pointsSearch} value={q} onChange={(e) => setQ(e.target.value)} />
            {list.length ? (
              <ul className="m-0 list-none p-0">
                {list.map((r) => {
                  const on = selected?.kind === "record" && selected.id === r.id;
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => onSelectRecord(r)}
                        aria-current={on || undefined}
                        className={`-mx-1.5 flex w-[calc(100%+12px)] cursor-pointer items-start gap-2 rounded-[6px] border-0 border-t border-divider bg-transparent px-1.5 py-[7px] text-left text-text hover:bg-bg ${on ? "bg-accent-soft hover:bg-accent-soft" : ""}`}
                      >
                        <span className="mt-1">
                          <Swatch color={TYPE_COLORS[r.type]} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex gap-2">
                            <b className="flex-1">{r.id}</b>
                            <span className="text-muted">{types[r.type]}</span>
                          </span>
                          <span className="block truncate text-muted">{localText(r.rock, lang) || "—"}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-0 text-muted">{located.length ? t.pointsNotFound : t.pointsEmpty}</p>
            )}
            {own.length > located.length && <p className="m-0 text-[12px] text-muted">{fill(t.withoutCoords, { n: own.length - located.length })}</p>}
          </>
        )}

        {tab === "sources" && (
          <>
            <h3 className="m-0 mt-1 text-[13px] font-semibold">{t.basemapLabel}</h3>
            <ul className="m-0 list-none p-0">
              {[...Object.keys(BASEMAPS), ...custom.map((l) => `xyz:${l.id}`)].map((id) => {
                const layer = custom.find((l) => `xyz:${l.id}` === id);
                return (
                  <li key={id} className="border-t border-divider py-[7px] first:border-t-0">
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="basemap" className="mt-0.5" checked={basemap === id} onChange={() => setBasemap(id)} />
                      <span className="min-w-0 flex-1">
                        <b>{layer ? `◆ ${localText(layer.name, lang)}` : t.basemaps[id]}</b>
                        <br />
                        <span className="break-all text-muted">{layer ? layer.url : t.sourceNotes[id]}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="m-0 text-[12px] text-muted">{t.sourcesNote}</p>
          </>
        )}
      </aside>
    </>
  );
}
