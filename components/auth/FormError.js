// Сообщение об ошибке — показывается только после неудачной попытки.
export function FormError({ children }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className="rounded-[6px] border border-danger bg-danger-soft px-2.5 py-1.5 text-danger"
    >
      {children}
    </div>
  );
}
