"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { useUnreadTickets } from "@/lib/api/client";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

// t — раздел nav из словаря, tw — workspaces
export function Sidebar({ lang, t, tw }) {
  const pathname = usePathname();
  const unread = useUnreadTickets();

  const main = [
    { href: `/${lang}`, label: t.home },
    { href: `/${lang}/records`, label: t.records },
    { href: `/${lang}/projects`, label: t.projects },
    { href: `/${lang}/map`, label: t.map },
    { href: `/${lang}/library`, label: t.library },
  ];
  const bottom = [
    { href: `/${lang}/tickets`, label: t.tickets, count: unread },
    { href: `/${lang}/download`, label: t.download },
    { href: `/${lang}/settings`, label: t.settings },
  ];

  const item = ({ href, label, count }) => {
    // Раздел подсвечен и на вложенных страницах (/projects/a/edit)
    const active = pathname === href || (href !== `/${lang}` && pathname.startsWith(`${href}/`));
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center rounded-[6px] px-2 py-[7px] text-text hover:bg-bg hover:no-underline ${
          active ? "bg-accent-soft font-semibold hover:bg-accent-soft" : ""
        }`}
      >
        <span className="flex-1">{label}</span>
        {count > 0 && <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold text-white">{count}</span>}
      </Link>
    );
  };

  return (
    // z-20: sticky создаёт свой слой; без z-index выпадающий список пространств
    // оказывался под sticky-элементами страницы (например, меню настроек)
    <nav
      aria-label={t.main}
      className="hidden min-[900px]:flex w-[200px] flex-none flex-col gap-0.5 border-r border-border bg-surface p-3 sticky top-0 z-20 h-dvh"
    >
      <Link
        href={`/${lang}`}
        className="flex items-center gap-2 px-2 pt-1 pb-3 text-text hover:no-underline"
      >
        <LogoMark size={28} />
        <b className="text-[15px]">Geo-Note</b>
      </Link>

      <WorkspaceSwitcher lang={lang} tw={tw} roles={tw.roles} />

      {main.map(item)}
      <span className="flex-1" />
      {bottom.map(item)}
    </nav>
  );
}
