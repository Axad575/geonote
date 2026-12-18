"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { API_MODE } from "@/lib/api/client";
import { signOut } from "@/lib/auth-actions";

// Разделы консоли. ready: false — раздел появится вместе с бэкендом
const SECTIONS = [
  { id: "overview", path: "" },
  { id: "organizations", path: "/organizations" },
  { id: "users", path: "/users" },
  { id: "projects", path: "/projects" },
  { id: "maps", path: "/maps" },
  { id: "library", path: "/library" },
  { id: "tickets", path: "/tickets" },
  { id: "billing", path: "/billing", ready: false },
  { id: "system", path: "/system" },
  { id: "audit", path: "/audit", ready: API_MODE },
  { id: "news", path: "/news", ready: false },
];

// t — раздел dev из словаря; account — серверный блок с почтой (в Suspense)
export function DevSidebar({ lang, t, account }) {
  const pathname = usePathname();
  const base = `/${lang}/dev`;

  const item = ({ id, path, ready = true }) => {
    const href = base + path;
    if (!ready) {
      return (
        <span key={id} className="flex items-center gap-2 rounded-[6px] px-2 py-[7px] text-muted" aria-disabled="true">
          <span className="flex-1">{t.nav[id]}</span>
          <span className="text-[11px]">{t.nav.soon}</span>
        </span>
      );
    }
    const active = path === "" ? pathname === base : pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={id}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`rounded-[6px] px-2 py-[7px] text-text hover:bg-bg hover:no-underline ${
          active ? "bg-accent-soft font-semibold hover:bg-accent-soft" : ""
        }`}
      >
        {t.nav[id]}
      </Link>
    );
  };

  return (
    <nav
      aria-label={t.nav.label}
      className="flex w-[200px] flex-none flex-col gap-0.5 border-r border-border bg-surface p-3 sticky top-0 z-20 h-dvh"
    >
      <Link href={base} className="flex items-center gap-2 px-2 pt-1 text-text hover:no-underline">
        <LogoMark size={28} />
        <b className="text-[15px]">Geo-Note</b>
      </Link>
      <span className="gn-tag mx-2 mt-0.5 mb-2.5 self-start">{t.badge}</span>

      {SECTIONS.map(item)}
      <span className="flex-1" />

      {account}
      <button
        type="button"
        className="rounded-[6px] px-2 py-[7px] text-left text-danger hover:bg-bg cursor-pointer border-0 bg-transparent font-[inherit]"
        onClick={() => signOut(lang)}
      >
        {t.nav.logout}
      </button>
    </nav>
  );
}
