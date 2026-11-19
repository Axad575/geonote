// Знак Geo-Note: три изолинии на градиенте. Градиент нейтрален к теме.
export function LogoMark({ size = 36 }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block flex-none leading-none"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        background: "var(--gn-logo-gradient)",
      }}
    >
      <svg viewBox="0 0 260 260" width={size} height={size} aria-hidden="true">
        <g
          fill="none"
          stroke="white"
          strokeWidth="13"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M40 92 L48 95 L55 98 L62 101 L70 102 L78 103 L85 102 L92 101 L100 98 L108 95 L115 92 L122 89 L130 86 L138 83 L145 82 L152 81 L160 82 L168 83 L175 86 L182 89 L190 92 L198 95 L205 98 L212 101 L220 102" />
          <path d="M40 138 L48 140 L55 141 L62 141 L70 140 L78 138 L85 135 L92 132 L100 128 L108 125 L115 122 L122 120 L130 119 L138 119 L145 120 L152 122 L160 125 L168 128 L175 132 L182 135 L190 138 L198 140 L205 141 L212 141 L220 140" />
          <path d="M40 179 L48 178 L55 177 L62 174 L70 171 L78 168 L85 164 L92 161 L100 159 L108 157 L115 157 L122 158 L130 159 L138 162 L145 165 L152 168 L160 172 L168 175 L175 177 L182 179 L190 179 L198 178 L205 177 L212 174 L220 171" />
        </g>
      </svg>
    </span>
  );
}

export function Logo({ size = 36, textSize = 20 }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={size} />
      <strong style={{ fontSize: textSize }}>Geo-Note</strong>
    </span>
  );
}
