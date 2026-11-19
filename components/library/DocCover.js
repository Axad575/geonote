// Обложка документа вместо заглушки: цвет темы, формат и название.
// Без хуков — работает и в серверных, и в клиентских компонентах.

export const TOPIC_COLORS = {
  petrology: "#8250df",
  structural: "#2f6fdb",
  geophysics: "#b35900",
  minerals: "#cf222e",
  cartography: "#1e7f45",
  methods: "#57606a",
};

export function DocCover({ doc, formatLabel, className = "", compact = false }) {
  const color = TOPIC_COLORS[doc.topic] ?? "#57606a";
  return (
    <span
      aria-hidden="true"
      className={`relative flex flex-col justify-between overflow-hidden rounded-[6px] p-2.5 text-white ${className}`}
      style={{ background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 55%, #0d1117))` }}
    >
      <span className="self-start rounded-[4px] bg-white/20 px-1.5 text-[11px] font-semibold tracking-wide">{formatLabel}</span>
      {!compact && <span className="line-clamp-3 text-[13px] leading-snug font-semibold">{doc.title}</span>}
    </span>
  );
}
