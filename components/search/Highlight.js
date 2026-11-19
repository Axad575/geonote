import { highlight } from "@/lib/search";

// Текст с подсвеченными словами запроса
export function Highlight({ text, query }) {
  return highlight(text, query).map((part, i) =>
    part.hit ? (
      <mark key={i} className="rounded-[2px] bg-accent-soft px-px font-semibold text-text">
        {part.text}
      </mark>
    ) : (
      <span key={i}>{part.text}</span>
    )
  );
}
