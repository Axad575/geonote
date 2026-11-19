import { AREA_COLOR } from "@/lib/area";

// Силуэт района работ для карточек проекта: контур без подложки, вписанный в квадрат.
// Проекция — равнопромежуточная с поправкой на широту, для небольших районов этого хватает.
export function AreaShape({ geometry, size = 40, title }) {
  const polys = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  const outer = polys.flatMap((p) => p[0] ?? []);
  if (!outer.length) return null;

  const lat0 = (outer.reduce((s, c) => s + c[1], 0) / outer.length) * (Math.PI / 180);
  const k = Math.cos(lat0);
  const xs = outer.map((c) => c[0] * k);
  const ys = outer.map((c) => -c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 3;
  const s = (size - pad * 2) / Math.max(x1 - x0, y1 - y0, 1e-9);
  // Центрируем по меньшей стороне
  const ox = pad + (size - pad * 2 - (x1 - x0) * s) / 2;
  const oy = pad + (size - pad * 2 - (y1 - y0) * s) / 2;
  const pt = (c) => `${(ox + (c[0] * k - x0) * s).toFixed(1)},${(oy + (-c[1] - y0) * s).toFixed(1)}`;
  const d = polys.flatMap((p) => p.map((ring) => `M${ring.map(pt).join("L")}Z`)).join("");

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={title} className="flex-none rounded-[6px] border border-border bg-bg">
      <title>{title}</title>
      <path d={d} fill={AREA_COLOR} fillOpacity={0.15} fillRule="evenodd" stroke={AREA_COLOR} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
