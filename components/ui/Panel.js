// Базовые блоки интерфейса. Без хуков — работают и в серверных, и в клиентских компонентах.

export function Panel({ title, action, className = "", children }) {
  return (
    <section className={`gn-panel p-3 ${className}`}>
      {(title || action) && (
        <div className="mb-1.5 flex items-baseline gap-3">
          <h2 className="m-0 flex-1 text-[13px] font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Row({ children, aside }) {
  return (
    <li className="flex items-baseline gap-3 border-t border-divider py-[7px]">
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {aside != null && <span className="flex-none text-muted">{aside}</span>}
    </li>
  );
}

// Метка-«таблетка»
export function Tag({ children, tone }) {
  const tones = {
    accent: "border-accent text-accent",
    danger: "border-danger text-danger",
  };
  return <span className={`gn-tag ${tones[tone] ?? ""}`}>{children}</span>;
}

// Заголовок страницы: название, счётчик и кнопки действий справа
export function PageHeader({ title, meta, actions }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h1 className="m-0 mr-auto text-xl font-semibold">
        {title} {(meta || meta === 0) && <span className="text-[13px] font-normal text-muted">{meta}</span>}
      </h1>
      {actions}
    </div>
  );
}

export function ProgressBar({ value }) {
  return (
    <div
      className="my-1.5 h-1.5 rounded-full bg-divider"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${value}%` }} />
    </div>
  );
}
