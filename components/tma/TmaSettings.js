"use client";

import { useState, useSyncExternalStore } from "react";
import { fill } from "@/lib/i18n/fill";
import { localeNames, locales } from "@/lib/i18n/config";
import { ME } from "@/lib/records";
import { useRecords } from "@/lib/records-store";
import { useWorkspace } from "@/lib/workspace-store";
import { langMode, setLangMode, switchLocale, telegramLocale } from "./locale";
import { ICONS, Icon } from "./parts";
import { TmaTitle, useBackButton, useOpenLink, useTma } from "./TmaProvider";

const noop = () => () => {};

// Настройки мини-приложения (макет TgSettings). Пока: профиль, язык, тема, черновики,
// полная версия. Сообщения от бота и «Отвязать Telegram» — вместе со входом по initData.
export function TmaSettings({ lang, t }) {
  const { inside, user } = useTma();
  const { account } = useWorkspace();
  const { records } = useRecords();
  const openLink = useOpenLink();
  useBackButton();

  const stored = useSyncExternalStore(noop, langMode, () => "auto");
  const [mode, setMode] = useState(null); // выбор на этом экране (до перехода)
  const current = mode ?? stored;
  const [open, setOpen] = useState(false);

  const drafts = records.filter((r) => r.draft && r.author === ME).length;
  const name = account?.name || [user?.first_name, user?.last_name].filter(Boolean).join(" ") || t.guest;
  const initials = name
    .split(" ")
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const sub = [account?.email, user && fill(t.tgUser, { name: user.username ? `@${user.username}` : user.first_name })].filter(Boolean).join(" · ");

  function choose(value) {
    if (value === "auto") {
      setLangMode("auto");
      setMode("auto");
      setOpen(false);
      // В Telegram — его язык; в браузере язык Telegram неизвестен, остаётся текущий
      const lc = telegramLocale(user);
      if (lc) switchLocale(lc);
      return;
    }
    setLangMode("manual");
    setMode("manual");
    setOpen(false);
    switchLocale(value);
  }

  const options = [{ value: "auto", label: t.langAuto, hint: fill(t.langAutoHint, { lang: localeNames[lang] }) }, ...locales.map((l) => ({ value: l, label: localeNames[l] }))];
  const selected = current === "auto" ? "auto" : lang;

  return (
    <main className="tma-main">
      <TmaTitle title={t.settings} />

      <section className="tma-card flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#1c6fb5] text-[19px] font-bold text-white" aria-hidden="true">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <b className="block truncate">{name}</b>
          {sub && <div className="truncate text-[13px] text-muted">{sub}</div>}
        </div>
      </section>

      <h2 className="tma-h2">{t.appSection}</h2>
      <section className="tma-card tma-card--list">
        <button type="button" className="tma-li w-full cursor-pointer border-x-0 border-b-0 bg-transparent text-left font-[inherit] text-[inherit]" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="flex-1">{t.language}</span>
          <span className="text-[13px] text-muted">{current === "auto" ? t.langAuto : localeNames[lang]}</span>
          <Icon d={ICONS.chevron} className={`text-muted transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
        {open && (
          <div role="radiogroup" aria-label={t.language} className="border-t border-divider bg-bg/40">
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected === o.value}
                lang={o.value === "auto" ? undefined : o.value}
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3.5 text-left font-[inherit] text-[inherit]"
                onClick={() => choose(o.value)}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${selected === o.value ? "border-accent" : "border-border"}`}
                  aria-hidden="true"
                >
                  {selected === o.value && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                </span>
                <span className="flex-1">{o.label}</span>
                {o.hint && <span className="text-[12px] text-muted">{o.hint}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="tma-li">
          <span className="flex-1">{t.theme}</span>
          <span className="text-[13px] text-muted">{inside ? t.themeTelegram : t.themeSystem}</span>
        </div>
        <div className="tma-li">
          <span className="flex-1">{t.drafts}</span>
          <span className="text-[13px] text-muted">{drafts}</span>
        </div>
      </section>

      <section className="tma-card tma-card--list">
        <button
          type="button"
          className="tma-li w-full cursor-pointer border-0 bg-transparent text-left font-[inherit] text-[inherit]"
          onClick={() => openLink(`${window.location.origin}/${lang}`)}
        >
          <Icon d={ICONS.external} />
          <b className="flex-1">{t.openFull}</b>
          <Icon d={ICONS.chevron} className="text-muted" />
        </button>
      </section>
    </main>
  );
}
