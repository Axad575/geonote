import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

export function DevTopbar({ lang, title, dict, children }) {
  return (
    <header className="sticky top-0 z-10 flex h-12 flex-none items-center gap-2.5 border-b border-border bg-surface px-4">
      <strong className="truncate">{title}</strong>
      <span className="gn-tag">{dict.dev.env}</span>
      <span className="flex-1" />
      {children}
      <ThemeToggle labels={dict.common.theme} />
      <LanguageSwitcher current={lang} label={dict.common.language} />
    </header>
  );
}
