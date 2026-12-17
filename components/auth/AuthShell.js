import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

// Раскладка входа/регистрации: слева описание, справа форма.
// На узких экранах левая колонка скрыта, логотип переезжает над формой.
export function AuthShell({ lang, common, aside, children }) {
  return (
    <div className="flex flex-1 min-h-dvh">
      <section className="hidden min-[900px]:flex flex-1 flex-col justify-between gap-10 p-14 bg-surface border-r border-border">
        <Logo />
        <div>{aside}</div>
        <nav className="text-muted">
          <a href="#" className="text-muted">
            {common.about}
          </a>
          {" · "}
          <Link href={`/${lang}/download`} className="text-muted">
            {common.downloadApp}
          </Link>
        </nav>
      </section>

      <main className="relative flex w-full min-[900px]:w-[520px] flex-none flex-col min-[900px]:items-center min-[900px]:justify-center px-6 py-4 min-[900px]:p-8">
        <div className="flex justify-end gap-2 min-[900px]:absolute min-[900px]:top-4 min-[900px]:right-4">
          <ThemeToggle labels={common.theme} />
          <LanguageSwitcher current={lang} label={common.language} />
        </div>

        <div className="mt-4 mb-4 min-[900px]:hidden">
          <Logo size={40} textSize={22} />
        </div>

        <div className="flex flex-1 min-[900px]:flex-none flex-col w-full min-[900px]:max-w-[380px] min-[900px]:bg-surface min-[900px]:border min-[900px]:border-border min-[900px]:rounded-panel min-[900px]:p-6">
          {children}
        </div>
      </main>
    </div>
  );
}
