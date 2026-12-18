import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

// demo — раздел показывает демо-данные. В режиме сервера часть разделов ещё не подключена
export function DevTopbar({ lang, title, dict, demo = !process.env.GN_API_URL, children }) {
  return (
    <header className="sticky top-0 z-10 flex h-12 flex-none items-center gap-2.5 border-b border-border bg-surface px-4">
      <strong className="truncate">{title}</strong>
      {demo && <span className="gn-tag">{dict.dev.env}</span>}
      <span className="flex-1" />
      {children}
      <ThemeToggle labels={dict.common.theme} />
      <LanguageSwitcher current={lang} label={dict.common.language} />
    </header>
  );
}
