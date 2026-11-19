import Link from "next/link";
import { LogoMark } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ProfileMenu } from "@/components/app/ProfileMenu";
import { GlobalSearch } from "@/components/search/GlobalSearch";

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function Topbar({ lang, title, dict }) {
  const t = dict.home;
  return (
    <header className="sticky top-0 z-10 flex h-12 flex-none items-center gap-2.5 border-b border-border bg-surface px-4">
      <Link href={`/${lang}`} className="min-[900px]:hidden" aria-label="Geo-Note">
        <LogoMark size={28} />
      </Link>
      <strong className="truncate">{title}</strong>
      <span className="flex-1" />

      <GlobalSearch
        lang={lang}
        d={{ t: dict.search, types: dict.home.recordTypesShort, tp: { ...dict.projects, projectTpl: t.projectName }, tl: dict.library, fields: dict.record.fields }}
        tr={dict.record}
      />
      {/* На узких экранах поле не помещается — ведём на страницу поиска */}
      <Link href={`/${lang}/search`} className="gn-btn w-9 px-0 hover:no-underline lg:hidden" aria-label={dict.search.title}>
        <SearchIcon />
      </Link>

      <Link
        href={`/${lang}/records/new`}
        className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-2.5"
        aria-label={t.newRecord}
      >
        <PlusIcon />
        <span className="hidden sm:inline">{t.newRecord}</span>
      </Link>
      <ThemeToggle labels={dict.common.theme} />
      <LanguageSwitcher current={lang} label={dict.common.language} />
      <ProfileMenu lang={lang} t={dict.profileMenu} tw={dict.workspaces} roles={dict.settings.team.roles} />
    </header>
  );
}
