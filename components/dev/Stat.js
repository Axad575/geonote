// Показатель на обзоре консоли: подпись, число, пояснение
export function Stat({ label, value, note }) {
  return (
    <section className="gn-panel flex-1 p-3">
      <span className="text-muted">{label}</span>
      <div className="text-2xl font-semibold">{value}</div>
      <span className="text-muted">{note}</span>
    </section>
  );
}
