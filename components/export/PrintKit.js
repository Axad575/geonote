"use client";

import { useEffect, useId, useMemo } from "react";
import { LogoMark } from "@/components/Logo";
import { AREA_COLOR, areaLatLngs } from "@/lib/area";
import { basemapStack, useBasemap } from "@/lib/basemap-store";
import { MARGINS, PAPERS, ddText, extentOf } from "@/lib/export";

// Общие части печатного документа: лист, титульный блок (ISO 7200), разделы,
// таблица «поле — значение», схема расположения точек и блок подписей.
// Цвета документа всегда светлые (класс gn-print в globals.css), независимо от темы.

const cssString = (s) => JSON.stringify(String(s));

// Лист с полями ISO 5457 и колонтитулом на каждой странице:
// слева — обозначение документа, справа — «Лист n из N» (CSS @page, Chrome/Edge 131+)
export function PrintShell({ opts, footer, docTitle, tx, children }) {
  const [w, h] = PAPERS[opts.paper];
  const [W, H] = opts.orient === "landscape" ? [h, w] : [w, h];
  const m = MARGINS;
  const box = "font:7.5pt system-ui,-apple-system,'Segoe UI',sans-serif;color:#57606a";
  const css = `@page{size:${W}mm ${H}mm;margin:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;@bottom-left{content:${cssString(footer)};${box}}@bottom-right{content:${cssString(`${tx.sheet} `)} counter(page) ${cssString(` ${tx.sheetOf} `)} counter(pages);${box}}}
.gn-sheet{width:${W}mm;min-height:${H}mm;padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm}`;

  // Имя файла по умолчанию в «Сохранить как PDF» берётся из заголовка вкладки
  useEffect(() => {
    if (!docTitle) return;
    const prev = document.title;
    document.title = docTitle;
    return () => {
      document.title = prev;
    };
  }, [docTitle]);

  const close = () => (window.opener ? window.close() : history.back());

  return (
    <div className="gn-print flex min-h-dvh flex-1 flex-col">
      <style>{css}</style>
      <div className="gn-print-toolbar sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
        <LogoMark size={28} />
        <b className="text-[15px]">Geo-Note</b>
        <span className="min-w-0 flex-1 text-[12px] text-muted">{tx.printHint}</span>
        <button type="button" className="gn-btn" onClick={close}>
          {tx.back}
        </button>
        <button type="button" className="gn-btn gn-btn-primary" onClick={() => {
            // Next может вернуть заголовок страницы после перехода — ставим ещё раз перед печатью
            if (docTitle) document.title = docTitle;
            window.print();
          }}>
          {tx.print}
        </button>
      </div>
      <div className="flex-1 overflow-x-auto py-4">
        <article className="gn-sheet">{children}</article>
      </div>
    </div>
  );
}

export function PrintStatus({ children }) {
  return (
    <div className="gn-print flex min-h-dvh flex-1 items-center justify-center p-6 text-muted">
      <p className="m-0">{children}</p>
    </div>
  );
}

function Cell({ label, children, className = "", ...rest }) {
  return (
    <td className={className} {...rest}>
      <span className="gn-tb-label">{label}</span>
      <span className="gn-tb-value">{children || " "}</span>
    </td>
  );
}

// Титульный блок по ISO 7200: владелец, наименование, тип документа, обозначение,
// изменение, дата выпуска, язык, составил / проверил / утвердил, статус.
// Номер листа — в колонтитуле каждой страницы.
export function TitleBlock({ tx, owner, title, subtitle, docType, number, rev, date, lang, by, chk, appr, status }) {
  return (
    <table className="gn-tb">
      <colgroup>
        <col style={{ width: "26%" }} />
        <col style={{ width: "26%" }} />
        <col style={{ width: "12%" }} />
        <col style={{ width: "18%" }} />
        <col style={{ width: "18%" }} />
      </colgroup>
      <tbody>
        <tr>
          <td rowSpan={2} className="gn-tb-brand">
            <span className="flex items-center gap-2">
              <LogoMark size={34} />
              <span className="flex flex-col leading-tight">
                <b className="text-[13pt]">Geo-Note</b>
                <span className="text-[7pt] text-muted">field geology notes</span>
              </span>
            </span>
            <span className="gn-tb-label mt-2">{tx.owner}</span>
            <span className="gn-tb-value">{owner}</span>
          </td>
          <td colSpan={4}>
            <span className="gn-tb-label">{docType}</span>
            <span className="block text-[13pt] font-semibold leading-snug">{title}</span>
            {subtitle && <span className="block text-[8.5pt] text-muted">{subtitle}</span>}
          </td>
        </tr>
        <tr>
          <Cell label={tx.docNumber} className="font-mono">
            {number}
          </Cell>
          <Cell label={tx.revision}>{rev}</Cell>
          <Cell label={tx.issued}>{date}</Cell>
          <Cell label={tx.language}>{lang}</Cell>
        </tr>
        <tr>
          <Cell label={tx.preparedBy}>{by}</Cell>
          <Cell label={tx.checkedBy}>{chk}</Cell>
          <Cell label={tx.approvedBy} colSpan={2}>
            {appr}
          </Cell>
          <Cell label={tx.status}>{tx.statuses[status]}</Cell>
        </tr>
      </tbody>
    </table>
  );
}

export function Section({ n, title, children, breakBefore = false }) {
  return (
    <section className={`gn-psec ${breakBefore ? "gn-page-break" : ""}`}>
      <h2>
        {n != null && <span className="text-muted">{n}. </span>}
        {title}
      </h2>
      {children}
    </section>
  );
}

export const Empty = ({ tx }) => <p className="m-0 text-muted">{tx.empty}</p>;

// Таблица «поле — значение»: rows = [[label, value], …], пустые значения — прочерк
export function KeyValues({ rows, className = "" }) {
  return (
    <table className={`gn-kv ${className}`}>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td className={v == null || v === "" ? "text-muted" : ""}>{v == null || v === "" ? "—" : v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Подписи: Составил / Проверил / Утвердил — имя и место для подписи от руки
export function Signatures({ tx, by, chk, appr }) {
  return (
    <table className="gn-sign">
      <thead>
        <tr>
          <th />
          <th>{tx.signName}</th>
          <th>{tx.signature}</th>
          <th>{tx.signDate}</th>
        </tr>
      </thead>
      <tbody>
        {[
          [tx.preparedBy, by],
          [tx.checkedBy, chk],
          [tx.approvedBy, appr],
        ].map(([role, name]) => (
          <tr key={role}>
            <th scope="row">{role}</th>
            <td>{name}</td>
            <td />
            <td />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------- Схема расположения точек ----------

const polygonsOf = (g) => (g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []);

// 1, 2, 5 × 10ⁿ — не больше m
function niceLength(m) {
  const p = 10 ** Math.floor(Math.log10(m));
  return [5, 2, 1].map((k) => k * p).find((x) => x <= m) ?? p;
}

// Схема в проекции Web Mercator (как у тайлов карт): подложка по выбору (base из
// usePrintBase, null — без подложки), контур района, точки с подписями, стрелка на север,
// линейка масштаба, координаты углов.
// points = [{ id, lat, lon }]
// k — увеличение подписей и значков для маленькой схемы
const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const unMercY = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
const MAX_TILES = 48;

// Тайлы, покрывающие окно [x0, x1] × [y0, y1] (доли мира) с запасом по детальности для печати
function tilesFor(layer, x0, y0, x1, y1, unitsPerWorld) {
  let z = Math.ceil(Math.log2((unitsPerWorld * 2) / 256));
  z = Math.max(0, Math.min(z, layer.maxZoom ?? 19));
  for (; z > 0; z--) {
    const n = 2 ** z;
    const cnt = (Math.floor(x1 * n) - Math.floor(x0 * n) + 1) * (Math.floor(y1 * n) - Math.floor(y0 * n) + 1);
    if (cnt <= MAX_TILES) break;
  }
  const n = 2 ** z;
  const out = [];
  for (let ty = Math.max(0, Math.floor(y0 * n)); ty <= Math.min(n - 1, Math.floor(y1 * n)); ty++) {
    for (let tx = Math.floor(x0 * n); tx <= Math.floor(x1 * n); tx++) {
      const wx = ((tx % n) + n) % n;
      const url = layer.url
        .replace("{z}", z)
        .replace("{x}", wx)
        .replace("{y}", ty)
        .replace("{s}", "abc"[(wx + ty) % 3]);
      out.push({ key: `${z}/${tx}/${ty}`, url, x: tx / n, y: ty / n, size: 1 / n });
    }
  }
  return out;
}

// Подложка схемы по параметру документа map ("none" | стандартная | "xyz:<id>");
// project — чьи свои карты доступны (null — все проекты пространства)
export function usePrintBase(map, project = null) {
  const { custom } = useBasemap(project);
  return useMemo(() => (map && map !== "none" ? basemapStack(map, custom) : null), [map, custom]);
}

export function PrintScheme({ points, area, highlight, tx, unit, base = null, aspect = 0.56, labels = true, k = 1 }) {
  const clipId = useId();
  const ring = area ? areaLatLngs(area.geometry) : [];
  const ext = extentOf([...points.map((p) => [p.lat, p.lon]), ...ring]);
  if (!ext) return null;

  const W = 1000;
  const H = Math.round(W * aspect);
  const midLat = (ext.s + ext.n) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  // Охват в долях мира (Mercator); минимум ~400 м, чтобы одна точка не растягивалась на весь лист
  const minSpan = 400 / (40075016.686 * kx);
  const spanX = Math.max(mercX(ext.e) - mercX(ext.w), minSpan);
  const spanY = Math.max(mercY(ext.s) - mercY(ext.n), minSpan);
  const sc = Math.min((W * 0.84) / spanX, (H * 0.8) / spanY); // единиц схемы на ширину мира
  const cx = (mercX(ext.w) + mercX(ext.e)) / 2;
  const cy = (mercY(ext.s) + mercY(ext.n)) / 2;
  const xy = (lat, lon) => [W / 2 + (mercX(lon) - cx) * sc, H / 2 + (mercY(lat) - cy) * sc];
  const back = (x, y) => ({ lat: unMercY(cy + (y - H / 2) / sc), lon: (cx + (x - W / 2) / sc) * 360 - 180 });

  const mPerUnit = (40075016.686 * kx) / sc;
  const len = niceLength(W * 0.22 * mPerUnit);
  const lenU = len / mPerUnit;

  const path = polygonsOf(area?.geometry)
    .flatMap((rings) => rings.map((r) => `M${r.map(([lon, lat]) => xy(lat, lon).map((n) => n.toFixed(1)).join(" ")).join("L")}Z`))
    .join("");

  const x0 = cx - W / 2 / sc;
  const y0 = cy - H / 2 / sc;
  const tiles = base ? base.layers.map((l) => ({ opacity: l.opacity, list: tilesFor(l, x0, y0, x0 + W / sc, y0 + H / sc, sc) })) : [];
  const halo = base ? 6 : 5;
  // На подложке подписи и знаки — на белой подложке, чтобы читались
  const plate = base ? { fill: "#fff", fillOpacity: 0.85 } : { fill: "none" };
  const haloText = { stroke: "#fff", strokeWidth: base ? 5 : 0, paintOrder: "stroke" };

  const tl = back(0, 0);
  const br = back(W, H);
  const showLabels = labels && points.length <= 60;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={tx.scheme} style={{ fontFamily: "system-ui, sans-serif" }}>
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={W} height={H} />
        </clipPath>
      </defs>
      <rect x="1" y="1" width={W - 2} height={H - 2} fill="#fff" />
      <g clipPath={`url(#${clipId})`}>
        {tiles.map((t, i) => (
          <g key={i} opacity={t.opacity}>
            {t.list.map((tile) => (
              // +0.5 — без щелей между тайлами при печати
              <image
                key={tile.key}
                href={tile.url}
                x={(tile.x - x0) * sc}
                y={(tile.y - y0) * sc}
                width={tile.size * sc + 0.5}
                height={tile.size * sc + 0.5}
                preserveAspectRatio="none"
              />
            ))}
          </g>
        ))}
      </g>
      <rect x="1" y="1" width={W - 2} height={H - 2} fill="none" stroke="#57606a" strokeWidth="2" />
      {path && <path d={path} fill={AREA_COLOR} fillOpacity={base ? 0.04 : 0.08} stroke={AREA_COLOR} strokeWidth="3" strokeDasharray="14 8" fillRule="evenodd" />}
      {points.map((p) => {
        const [x, y] = xy(p.lat, p.lon);
        const on = p.id === highlight;
        return (
          <g key={p.id}>
            <circle cx={x} cy={y} r={(on ? 10 : 6) * k} fill={on ? "#166534" : "#fff"} stroke={on ? "#fff" : "#1f2328"} strokeWidth={(on ? 3 : 2.5) * k} />
            {(showLabels || on) && (
              <text x={x + 12 * k} y={y - 8 * k} fontSize={(on ? 24 : 19) * k} fontWeight={on ? 700 : 400} fill="#1f2328" stroke="#fff" strokeWidth={halo * k} paintOrder="stroke">
                {p.id}
              </text>
            )}
          </g>
        );
      })}
      {/* Север */}
      <g transform={`translate(${W - 48} 34)`}>
        <rect x="-24" y="-10" width="48" height="84" rx="4" {...plate} />
        <path d="M0 0 L14 40 L0 30 L-14 40 Z" fill="#1f2328" />
        <text x="0" y="64" fontSize="22" textAnchor="middle" fontWeight="700" fill="#1f2328">
          {tx.north}
        </text>
      </g>
      {/* Масштаб */}
      <g transform={`translate(28 ${H - 34})`}>
        <rect x="-12" y="-32" width={lenU + 48} height="54" rx="4" {...plate} />
        <rect x="0" y="0" width={lenU / 2} height="10" fill="#1f2328" />
        <rect x={lenU / 2} y="0" width={lenU / 2} height="10" fill="#fff" stroke="#1f2328" strokeWidth="2" />
        <text x="0" y="-8" fontSize="18" fill="#1f2328">0</text>
        <text x={lenU} y="-8" fontSize="18" textAnchor="middle" fill="#1f2328">
          {unit(len)}
        </text>
      </g>
      {/* Координаты углов (ISO 6709) */}
      <text x="12" y="26" fontSize="16" fill="#57606a" {...haloText}>
        {ddText(tl.lat, tl.lon, 4)}
      </text>
      <text x={W - 12} y={H - 12} fontSize="16" textAnchor="end" fill="#57606a" {...haloText}>
        {ddText(br.lat, br.lon, 4)}
      </text>
      {/* Источник подложки (требование лицензий OSM и др.) */}
      {base?.attribution && (
        <text x={W - 12} y={H - 36} fontSize="14" textAnchor="end" fill="#57606a" {...haloText}>
          {base.attribution}
        </text>
      )}
    </svg>
  );
}
