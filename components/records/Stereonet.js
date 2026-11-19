import { elementKind } from "@/lib/records";

// Стереосетка: равноплощадная проекция (сетка Шмидта), нижняя полусфера.
// Плоскости — дуги больших кругов, линейности — точки (треугольники).
// measurements: [{ id, el, az, dip }]; az — азимут падения (для L — азимут погружения).

const R = 90;
const C = 100;
const rad = Math.PI / 180;

// Направление (азимут, угол погружения) → точка на сетке
function project(trend, plunge) {
  const r = R * Math.SQRT2 * Math.sin(((90 - plunge) * rad) / 2);
  return [C + r * Math.sin(trend * rad), C - r * Math.cos(trend * rad)];
}

// Большой круг плоскости с азимутом падения dd и углом d
function greatCircle(dd, d) {
  const s = [Math.cos((dd - 90) * rad), Math.sin((dd - 90) * rad), 0];
  const v = [Math.cos(d * rad) * Math.cos(dd * rad), Math.cos(d * rad) * Math.sin(dd * rad), Math.sin(d * rad)];
  const pts = [];
  for (let f = 0; f <= 180; f += 5) {
    const c = Math.cos(f * rad);
    const n = Math.sin(f * rad);
    const x = c * s[0] + n * v[0];
    const y = c * s[1] + n * v[1];
    const z = Math.max(0, c * s[2] + n * v[2]);
    const plunge = Math.asin(Math.min(1, z)) / rad;
    const trend = Math.atan2(y, x) / rad;
    pts.push(project(trend, plunge));
  }
  return `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(" ")).join(" L")}`;
}

// Полные имена классов — чтобы Tailwind их нашёл
const STROKE = { bedding: "stroke-accent", foliation: "stroke-accent", joint: "stroke-link", fault: "stroke-danger", vein: "stroke-muted", lineation: "stroke-text" };
const FILL = { bedding: "fill-accent", foliation: "fill-accent", joint: "fill-link", fault: "fill-danger", vein: "fill-muted", lineation: "fill-text" };

export function Stereonet({ measurements, size = 170, label, highlight }) {
  const valid = measurements.filter((m) => Number.isFinite(m.az) && Number.isFinite(m.dip) && m.dip >= 0 && m.dip <= 90);
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={label} className="flex-none">
      <circle cx={C} cy={C} r={R} className="fill-surface stroke-border" strokeWidth="1.5" />
      <line x1={C - R} y1={C} x2={C + R} y2={C} className="stroke-divider" />
      <line x1={C} y1={C - R} x2={C} y2={C + R} className="stroke-divider" />
      {[30, 60].map((p) => (
        <circle key={p} cx={C} cy={C} r={R * Math.SQRT2 * Math.sin(((90 - p) * rad) / 2)} className="fill-none stroke-divider" />
      ))}
      <text x={C} y={C - R - 3} textAnchor="middle" fontSize="11" className="fill-muted">
        N
      </text>
      {valid.map((m) => {
        const kind = elementKind(m.el);
        const on = highlight === m.id;
        if (kind === "lineation") {
          const [x, y] = project(m.az, m.dip);
          return <path key={m.id} d={`M${x} ${y - 5} L${x + 4.5} ${y + 3} L${x - 4.5} ${y + 3} Z`} className={FILL[kind]} />;
        }
        const [x, y] = project(m.az + 180, 90 - m.dip);
        return (
          <g key={m.id}>
            <path d={greatCircle(m.az, m.dip)} className={`fill-none ${STROKE[kind]}`} strokeWidth={on ? 2.5 : 1.3} />
            <circle cx={x} cy={y} r={on ? 4 : 2.6} className={FILL[kind]} />
          </g>
        );
      })}
    </svg>
  );
}
