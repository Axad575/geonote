import { TYPE_COLORS } from "@/lib/geo";

// Иллюстрация на странице входа: полевая геологическая карта участка с точками
// наблюдений и карточкой записи. Чистый SVG, цвета линий и текста — из темы.
// t — dict.login.preview

// Пласты пород: светлые полупрозрачные заливки читаются и на светлой, и на тёмной теме
const UNITS = [
  { id: "c1", fill: "#6c9bd2", d: "M0 0H210C190 40 168 78 150 120C132 162 104 205 70 260H0Z" },
  { id: "c2", fill: "#d8b04a", d: "M210 0H330C300 52 270 98 246 142C222 186 196 226 176 260H70C104 205 132 162 150 120C168 78 190 40 210 0Z" },
  { id: "c3", fill: "#86a97f", d: "M330 0H520V260H176C196 226 222 186 246 142C270 98 300 52 330 0Z" },
];

// Горизонтали рельефа (каждая пятая — утолщённая)
const CONTOURS = [
  "M-10 214C60 196 112 204 168 186S280 150 340 160 460 196 530 170",
  "M-10 178C52 162 104 170 158 150S262 112 330 124 450 160 530 134",
  "M-10 140C44 128 96 134 150 114S246 76 322 88 440 124 530 98",
  "M-10 104C40 94 90 98 142 80S232 44 312 54 430 88 530 64",
  "M-10 68C36 60 84 62 134 46S220 14 300 22 420 52 530 30",
];

// Точки наблюдений: тип, координаты, азимут падения для знака залегания
const POINTS = [
  { x: 112, y: 96, type: "outcrop", az: 45, dip: 32 },
  { x: 168, y: 150, type: "attitude", az: 52, dip: 28 },
  { x: 248, y: 70, type: "sample" },
  { x: 288, y: 176, type: "outcrop", az: 60, dip: 35 },
  { x: 372, y: 112, type: "well" },
  { x: 336, y: 62, type: "attitude", az: 48, dip: 30 },
];
const SELECTED = 0;

// Знак залегания: линия простирания и бергштрих в сторону падения
function Attitude({ x, y, az, dip }) {
  const r = (az * Math.PI) / 180;
  const sx = Math.cos(r) * 11;
  const sy = Math.sin(r) * 11;
  const dx = Math.sin(r) * 6;
  const dy = -Math.cos(r) * 6;
  return (
    <g stroke="var(--gn-text)" strokeWidth="1.6" strokeLinecap="round">
      <line x1={x - sx} y1={y - sy} x2={x + sx} y2={y + sy} />
      <line x1={x} y1={y} x2={x + dx} y2={y + dy} />
      <text x={x + dx + 3} y={y + dy - 2} fontSize="9" fill="var(--gn-muted)" stroke="none">
        {dip}
      </text>
    </g>
  );
}

export function FieldMapPreview({ t }) {
  const sel = POINTS[SELECTED];
  return (
    <figure className="relative m-0 mt-6 max-w-[520px] overflow-hidden rounded-[10px] border border-border bg-bg" aria-label={t.aria}>
      <svg viewBox="0 0 520 260" className="block h-auto w-full" role="img" aria-hidden="true">
        <defs>
          <clipPath id="fm-clip">
            <rect width="520" height="260" />
          </clipPath>
          <pattern id="fm-granite" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M2 3l3 0M6 7l3 0M3 8l0-2" stroke="#c46a6a" strokeWidth="1" opacity="0.7" />
          </pattern>
        </defs>

        <g clipPath="url(#fm-clip)">
          {UNITS.map((u) => (
            <path key={u.id} d={u.d} fill={u.fill} opacity="0.22" />
          ))}

          {/* Интрузия гранитов */}
          <path d="M420 30C462 22 500 44 504 78S478 128 444 124 396 96 398 66 400 34 420 30Z" fill="#e08a8a" opacity="0.28" />
          <path d="M420 30C462 22 500 44 504 78S478 128 444 124 396 96 398 66 400 34 420 30Z" fill="url(#fm-granite)" stroke="#c46a6a" strokeWidth="1" />

          {/* Горизонтали */}
          <g fill="none" stroke="var(--gn-muted)" strokeLinecap="round">
            {CONTOURS.map((d, i) => (
              <path key={i} d={d} strokeWidth={i === 2 ? 1.4 : 0.7} opacity={i === 2 ? 0.55 : 0.35} />
            ))}
          </g>

          {/* Границы пластов */}
          <g fill="none" stroke="var(--gn-text)" strokeWidth="1" opacity="0.45">
            <path d="M210 0C190 40 168 78 150 120C132 162 104 205 70 260" />
            <path d="M330 0C300 52 270 98 246 142C222 186 196 226 176 260" />
          </g>

          {/* Река */}
          <path d="M-10 236C40 226 70 238 110 222S170 186 214 196 280 236 330 230 420 210 530 232" fill="none" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" opacity="0.65" />

          {/* Разлом */}
          <path d="M200 -10L262 92L300 150L352 270" fill="none" stroke="var(--gn-danger)" strokeWidth="2" strokeDasharray="7 4" />
          <g fill="var(--gn-danger)">
            <path d="M262 92l9 -3l-3 8z" />
            <path d="M300 150l9 -3l-3 8z" />
          </g>

          {/* Маршрут */}
          <path
            d={`M40 200C70 170 92 120 ${POINTS[0].x} ${POINTS[0].y}S150 140 ${POINTS[1].x} ${POINTS[1].y}S226 92 ${POINTS[2].x} ${POINTS[2].y}`}
            fill="none"
            stroke="var(--gn-accent)"
            strokeWidth="2"
            strokeDasharray="1 5"
            strokeLinecap="round"
          />

          {POINTS.filter((p) => p.az != null).map((p, i) => (
            <Attitude key={i} x={p.x + 14} y={p.y + 12} az={p.az} dip={p.dip} />
          ))}

          {/* Выбранная точка — с кольцом */}
          <circle cx={sel.x} cy={sel.y} r="12" fill="none" stroke="var(--gn-accent)" strokeWidth="2" opacity="0.6" />
          {POINTS.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="5.5" fill={TYPE_COLORS[p.type]} stroke="var(--gn-surface)" strokeWidth="2" />
          ))}
        </g>

        {/* Север и масштаб */}
        <g transform="translate(22 30)" fill="var(--gn-text)">
          <path d="M0 -14L6 6L0 2L-6 6Z" />
          <text x="0" y="18" fontSize="10" textAnchor="middle" fontWeight="600">
            N
          </text>
        </g>
        <g transform="translate(16 246)" fill="var(--gn-text)" fontSize="9">
          <rect width="40" height="4" />
          <rect x="40" width="40" height="4" fill="var(--gn-surface)" stroke="var(--gn-text)" strokeWidth="0.8" />
          <text x="0" y="-4">0</text>
          <text x="80" y="-4" textAnchor="end">
            {t.scale}
          </text>
        </g>
      </svg>

      {/* Карточка записи выбранной точки */}
      <figcaption className="absolute right-3 bottom-3 w-[188px] rounded-[8px] border border-border bg-surface p-2.5 text-[12px] shadow-[0_6px_20px_rgba(0,0,0,0.15)]">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 flex-none rounded-full" style={{ background: TYPE_COLORS.outcrop }} aria-hidden="true" />
          <b className="text-[13px]">GN-0143</b>
          <span className="text-muted">· {t.type}</span>
        </span>
        <span className="mt-1 block">{t.rock}</span>
        <span className="block text-muted">S0 045/32 · J1 130/78</span>
        <span className="mt-1.5 flex gap-1.5">
          <span className="gn-tag">{t.samples}</span>
          <span className="gn-tag">{t.photos}</span>
        </span>
      </figcaption>
    </figure>
  );
}
