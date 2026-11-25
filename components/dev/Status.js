// Метка состояния сервиса или статуса записи. tone: ok | warn | bad | muted
const TONES = {
  ok: "border-accent text-accent",
  warn: "border-warn text-warn",
  bad: "border-danger text-danger",
  muted: "text-muted",
};

export function StatusTag({ tone = "muted", children }) {
  return <span className={`gn-tag whitespace-nowrap ${TONES[tone] ?? ""}`}>{children}</span>;
}

export const serviceTone = { ok: "ok", lag: "warn", down: "bad" };
