// Литологическая колонка скважины отдельным SVG-файлом — для отчётов и печати.
// Повторяет колонку на странице скважины (components/records/TypeSections.js → WellLog),
// но с цветами прямо в разметке: файл открывается где угодно, светлый фон.
// w — словарь record.well; labels: false — без подписей пород (в печати рядом таблица).
// Работает и на сервере, и в браузере.
import { fill } from "./i18n/fill";
import { localText } from "./records";
import { dec, rockColor, sortedIntervals, wellDepth } from "./record-types";

const esc = (s) => String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]);

function niceStep(depth) {
  const raw = depth / 8;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? 10 * p;
}

export function wellLogSvg(r, { lang, w, labels = true }) {
  const list = sortedIntervals(r);
  if (!list.length) return null;
  const txt = (x) => localText(x, lang);
  const depth = Math.max(wellDepth(r) ?? 0, ...list.map((x) => x.to));
  const H = 520;
  const top = 40;
  const k = H / depth;
  const y = (d) => (top + d * k).toFixed(1);
  const step = niceStep(depth);
  const ticks = Array.from({ length: Math.floor(depth / step) + 1 }, (_, i) => i * step);
  const X = { axis: 40, col: 46, colW: 56, rec: 106, smp: 116, text: 128 };
  const W = labels ? 400 : X.smp + 14;
  const samples = (r.samples ?? []).filter((s) => s.from != null && s.to != null);
  const font = 'font-family="Inter, Arial, sans-serif"';
  const title = [r.wellNo || r.id, r.wellNo ? r.id : null].filter(Boolean).join(" · ");
  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + top + 36}" viewBox="0 0 ${W} ${H + top + 36}" ${font}>`,
    `<title>${esc(fill(w.logAria, { id: r.wellNo || r.id }))}</title>`,
    `<rect width="100%" height="100%" fill="#fff"/>`,
    `<text x="${X.col}" y="16" font-size="13" font-weight="600" fill="#1f2328">${esc(labels ? title : r.wellNo || r.id)}</text>`,
    `<text x="${X.axis}" y="${top - 6}" text-anchor="end" font-size="10" fill="#57606a">${esc(w.mShort)}</text>`,
    `<text x="${X.rec + 3}" y="${top - 6}" text-anchor="middle" font-size="9" fill="#57606a">%</text>`,
  ];
  for (const d of ticks) {
    parts.push(`<line x1="${X.axis}" x2="${X.col}" y1="${y(d)}" y2="${y(d)}" stroke="#8c959f"/>`);
    parts.push(`<text x="${X.axis - 3}" y="${(Number(y(d)) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#57606a">${esc(dec(Math.round(d * 100) / 100, lang))}</text>`);
  }
  parts.push(`<line x1="${X.axis}" x2="${X.axis}" y1="${top}" y2="${y(depth)}" stroke="#8c959f"/>`);
  for (const x of list) {
    const h = Math.max(1, (x.to - x.from) * k);
    const name = txt(x.rock) || "—";
    parts.push(`<rect x="${X.col}" y="${y(x.from)}" width="${X.colW}" height="${h.toFixed(1)}" fill="${rockColor(name)}" stroke="#57606a" stroke-width="0.8"><title>${esc(`${dec(x.from, lang)}–${dec(x.to, lang)} ${w.mShort} · ${name}`)}</title></rect>`);
    if (x.recovery != null) parts.push(`<rect x="${X.rec}" y="${y(x.from)}" width="6" height="${(h * Math.min(1, x.recovery / 100)).toFixed(1)}" fill="#1a7f37" opacity="0.75"/>`);
    if (labels && h >= 11) {
      const desc = txt(x.desc);
      parts.push(`<text x="${X.text}" y="${(Number(y(x.from)) + h / 2 + (desc && h >= 24 ? -2 : 3.5)).toFixed(1)}" font-size="11" fill="#1f2328">${esc(name)}</text>`);
      if (desc && h >= 24) parts.push(`<text x="${X.text}" y="${(Number(y(x.from)) + h / 2 + 11).toFixed(1)}" font-size="9.5" fill="#57606a">${esc(desc.length > 48 ? `${desc.slice(0, 47)}…` : desc)}</text>`);
    }
  }
  parts.push(`<rect x="${X.rec}" y="${top}" width="6" height="${(depth * k).toFixed(1)}" fill="none" stroke="#d0d7de"/>`);
  for (const s of samples) {
    parts.push(`<rect x="${X.smp}" y="${y(s.from)}" width="5" height="${Math.max(2, (s.to - s.from) * k).toFixed(1)}" fill="#1f2328"><title>${esc(`${s.id}: ${dec(s.from, lang)}–${dec(s.to, lang)} ${w.mShort}`)}</title></rect>`);
  }
  if (r.waterLevel != null && r.waterLevel <= depth) {
    const wy = Number(y(r.waterLevel));
    parts.push(`<line x1="${X.col - 4}" x2="${X.col + X.colW + 4}" y1="${wy}" y2="${wy}" stroke="#0969da" stroke-width="1.5" stroke-dasharray="4 2"/>`);
    parts.push(`<path d="M${X.col - 13} ${wy - 7} h8 l-4 7 z" fill="#0969da"><title>${esc(`${w.waterLevel}: ${dec(r.waterLevel, lang)}`)}</title></path>`);
  }
  parts.push(`<text x="${X.col}" y="${(Number(y(depth)) + 16).toFixed(1)}" font-size="10" fill="#57606a">${esc(fill(w.bottom, { n: dec(Math.round(depth * 100) / 100, lang) }))}</text>`);
  parts.push(`</svg>`);
  return parts.join("\n");
}
