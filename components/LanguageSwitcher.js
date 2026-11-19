"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePopover } from "@/components/ui/usePopover";
import { LOCALE_COOKIE, localeNames, localeShort, locales } from "@/lib/i18n/config";

// Тот же путь, но с другим языковым префиксом: /ru/login → /uz/login
export function swapLocale(pathname, next) {
  const parts = pathname.split("/");
  parts[1] = next;
  return parts.join("/") || `/${next}`;
}

export function remember(locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
}

export function LanguageSwitcher({ current, label }) {
  const pathname = usePathname();
  const { open, setOpen, ref } = usePopover();

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="gn-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`${label}: ${localeNames[current]}`}
        onClick={() => setOpen((o) => !o)}
      >
        {localeShort[current]} <span aria-hidden="true">▾</span>
      </button>

      {open && (
        <ul className="gn-panel gn-popover m-0 min-w-[160px] list-none p-1">
          {locales.map((l) => (
            <li key={l}>
              <Link
                href={swapLocale(pathname, l)}
                lang={l}
                hrefLang={l}
                aria-current={l === current ? "true" : undefined}
                onClick={() => {
                  remember(l);
                  setOpen(false);
                }}
                className={`gn-menu-item ${l === current ? "font-semibold" : ""}`}
              >
                {localeNames[l]}
                <span className="ml-auto text-[11px] text-muted">{localeShort[l]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
