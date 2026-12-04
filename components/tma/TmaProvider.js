"use client";

import Link from "next/link";
import Script from "next/script";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { langMode, switchLocale, telegramLocale } from "./locale";

// Telegram Mini App: обёртка над window.Telegram.WebApp.
// Внутри Telegram шапку («Закрыть» / «Назад», меню ⋯) и нижние кнопки (MainButton,
// SecondaryButton) рисует сам Telegram — мы только задаём им текст и обработчики.
// В обычном браузере (разработка, проверка) SDK тоже загружается, но platform = "unknown":
// тогда шапку и нижние кнопки рисует страница, чтобы экран выглядел так же.
//
// Тема: фон и текст берём из themeParams Telegram и кладём в наши токены (--gn-*),
// акцент остаётся зелёным Geo-Note.

const SDK_URL = "https://telegram.org/js/telegram-web-app.js?59";

const Ctx = createContext(null);

const tg = () => (typeof window === "undefined" ? null : window.Telegram?.WebApp ?? null);
// Настоящий Telegram: есть initData (подписанные данные пользователя) и известная платформа
const insideTelegram = (w) => Boolean(w && w.initData && w.platform && w.platform !== "unknown");
const atLeast = (w, v) => Boolean(w?.isVersionAtLeast?.(v));

// Акцент Geo-Note для светлой и тёмной схем (app/globals.css)
const ACCENT = { light: "#166534", dark: "#1a7f37" };

// themeParams → токены. Пустые значения не трогаем — остаются наши.
const THEME_MAP = {
  "--gn-bg": "secondary_bg_color",
  "--gn-surface": "section_bg_color",
  "--gn-text": "text_color",
  "--gn-muted": "hint_color",
  "--gn-link": "link_color",
  "--gn-divider": "section_separator_color",
  "--gn-danger": "destructive_text_color",
};

function applyTheme(w) {
  const root = document.documentElement;
  const scheme = w.colorScheme === "dark" ? "dark" : "light";
  root.dataset.theme = scheme;
  const p = w.themeParams || {};
  for (const [token, key] of Object.entries(THEME_MAP)) {
    const v = p[key] || (key === "section_bg_color" ? p.bg_color : null);
    if (v) root.style.setProperty(token, v);
    else root.style.removeProperty(token);
  }
  try {
    if (atLeast(w, "6.1")) {
      w.setBackgroundColor(p.secondary_bg_color || (scheme === "dark" ? "#0d1117" : "#f6f8fa"));
      w.setHeaderColor(p.section_bg_color || p.bg_color || "bg_color");
    }
    if (atLeast(w, "7.10")) w.setBottomBarColor(p.section_bg_color || p.bg_color || "bottom_bar_bg_color");
  } catch {}
  return scheme;
}

function clearTheme() {
  const root = document.documentElement;
  for (const token of Object.keys(THEME_MAP)) root.style.removeProperty(token);
}

const noop = () => () => {};

export function TmaProvider({ children }) {
  const [sdk, setSdk] = useState(null); // WebApp после загрузки скрипта
  const [scheme, setScheme] = useState(null);
  // Нижние кнопки и «Назад» для отрисовки в браузере
  const [buttons, setButtons] = useState({ main: null, secondary: null });
  const [back, setBack] = useState(false);
  const hydrated = useSyncExternalStore(noop, () => true, () => false);

  const onReady = useCallback(() => {
    const w = tg();
    if (!w) return;
    setSdk(w);
    if (!insideTelegram(w)) return;
    // Язык «как в Telegram» (пока пользователь не выбрал его в Настройках)
    if (langMode() === "auto") {
      const lc = telegramLocale(w.initDataUnsafe?.user);
      if (lc && switchLocale(lc)) return;
    }
    w.ready();
    w.expand();
    // Карта и списки прокручиваются пальцем — свайп вниз не должен закрывать приложение
    if (atLeast(w, "7.7")) w.disableVerticalSwipes();
    setScheme(applyTheme(w));
  }, []);

  // Смена темы в Telegram на лету
  useEffect(() => {
    const w = sdk;
    if (!insideTelegram(w)) return;
    const onTheme = () => setScheme(applyTheme(w));
    w.onEvent("themeChanged", onTheme);
    return () => {
      w.offEvent("themeChanged", onTheme);
      clearTheme();
    };
  }, [sdk]);

  // Пункт «Настройки» в меню ⋯ Telegram
  const router = useRouter();
  useEffect(() => {
    const w = sdk;
    if (!insideTelegram(w) || !atLeast(w, "7.0")) return;
    const open = () => router.push(`/${window.location.pathname.split("/")[1]}/tg/settings`);
    w.SettingsButton.show();
    w.SettingsButton.onClick(open);
    return () => {
      w.SettingsButton.offClick(open);
      w.SettingsButton.hide();
    };
  }, [sdk, router]);

  const inside = insideTelegram(sdk);
  const value = useMemo(
    () => ({
      sdk,
      inside,
      // Пока SDK не загрузился — считаем, что мы в браузере (как на сервере), без мигания
      emulate: hydrated && !inside,
      scheme,
      platform: sdk?.platform ?? "unknown",
      user: inside ? sdk.initDataUnsafe?.user ?? null : null,
      initData: inside ? sdk.initData : "",
      setButtons,
      setBack,
    }),
    [sdk, inside, hydrated, scheme]
  );

  return (
    <Ctx value={value}>
      <Script src={SDK_URL} strategy="afterInteractive" onReady={onReady} />
      <TmaFrame buttons={buttons} back={back}>
        {children}
      </TmaFrame>
    </Ctx>
  );
}

export function useTma() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTma: нет TmaProvider выше по дереву");
  return ctx;
}

// ---------- Нижние кнопки ----------
// useMainButton({ text, onClick, disabled, progress }) — главное действие экрана.
// null / undefined — кнопки на этом экране нет.

function useBottomButton(slot, spec) {
  const { sdk, inside, emulate, setButtons } = useTma();
  const click = useRef(spec?.onClick);
  useEffect(() => {
    click.current = spec?.onClick;
  });
  const text = spec?.text ?? null;
  const disabled = Boolean(spec?.disabled);
  const progress = Boolean(spec?.progress);
  const visible = text != null;

  // Внутри Telegram — настоящая кнопка
  useEffect(() => {
    if (!inside) return;
    const btn = slot === "main" ? sdk.MainButton : atLeast(sdk, "7.10") ? sdk.SecondaryButton : null;
    if (!btn) return;
    if (!visible) {
      btn.hide();
      return;
    }
    const handler = () => click.current?.();
    const scheme = sdk.colorScheme === "dark" ? "dark" : "light";
    btn.setParams({
      text,
      is_visible: true,
      is_active: !disabled,
      ...(slot === "main" ? { color: ACCENT[scheme], text_color: "#ffffff" } : { position: "left" }),
    });
    if (progress) btn.showProgress(false);
    else btn.hideProgress();
    btn.onClick(handler);
    return () => {
      btn.offClick(handler);
      btn.hide();
    };
  }, [inside, sdk, slot, visible, text, disabled, progress]);

  // В браузере — рисуем сами
  useEffect(() => {
    if (!emulate) return;
    setButtons((b) => ({ ...b, [slot]: visible ? { text, disabled, progress, click } : null }));
    return () => setButtons((b) => ({ ...b, [slot]: null }));
  }, [emulate, setButtons, slot, visible, text, disabled, progress]);
}

export const useMainButton = (spec) => useBottomButton("main", spec);
export const useSecondaryButton = (spec) => useBottomButton("secondary", spec);

// «Назад» в шапке Telegram. onBack по умолчанию — шаг назад в истории.
export function useBackButton(onBack) {
  const { sdk, inside, emulate, setBack } = useTma();
  const router = useRouter();
  const fn = useRef(onBack);
  useEffect(() => {
    fn.current = onBack;
  });

  useEffect(() => {
    const go = () => (fn.current ? fn.current() : router.back());
    if (inside) {
      sdk.BackButton.show();
      sdk.BackButton.onClick(go);
      return () => {
        sdk.BackButton.offClick(go);
        sdk.BackButton.hide();
      };
    }
    if (emulate) {
      setBack(() => go);
      return () => setBack(false);
    }
  }, [inside, emulate, sdk, router, setBack]);
}

// ---------- Мелочи SDK ----------

export function useHaptic() {
  const { sdk, inside } = useTma();
  return useCallback(
    (kind = "success") => {
      if (!inside || !atLeast(sdk, "6.1")) return;
      if (kind === "select") sdk.HapticFeedback.selectionChanged();
      else sdk.HapticFeedback.notificationOccurred(kind);
    },
    [sdk, inside]
  );
}

// Сообщение пользователю: в Telegram — родное окно, в браузере — alert
export function useTmaAlert() {
  const { sdk, inside } = useTma();
  return useCallback(
    (text) => {
      if (inside && atLeast(sdk, "6.2")) sdk.showAlert(text);
      else window.alert(text);
    },
    [sdk, inside]
  );
}

// Открыть ссылку: t.me — внутри Telegram, остальное — во внешнем браузере
export function useOpenLink() {
  const { sdk, inside } = useTma();
  return useCallback(
    (url) => {
      if (inside && /^https:\/\/t\.me\//.test(url)) sdk.openTelegramLink(url);
      else if (inside) sdk.openLink(url);
      else window.open(url, "_blank", "noopener");
    },
    [sdk, inside]
  );
}

// Геопозиция: в Telegram 8.0+ — LocationManager (спрашивает доступ у пользователя сам),
// иначе — navigator.geolocation. Ответ: { lat, lon, acc, alt } или ошибка "denied" | "failed".
export function useLocate() {
  const { sdk, inside } = useTma();
  return useCallback(() => {
    const round = (v, d) => (v == null || Number.isNaN(v) ? null : Number(v.toFixed(d)));
    if (inside && atLeast(sdk, "8.0") && sdk.LocationManager) {
      const lm = sdk.LocationManager;
      return new Promise((resolve, reject) => {
        const get = () => {
          if (!lm.isLocationAvailable) return reject(new Error("failed"));
          lm.getLocation((loc) => {
            if (!loc) return reject(new Error(lm.isAccessGranted ? "failed" : "denied"));
            resolve({
              lat: round(loc.latitude, 6),
              lon: round(loc.longitude, 6),
              acc: loc.horizontal_accuracy != null ? Math.round(loc.horizontal_accuracy) : null,
              alt: loc.altitude != null ? Math.round(loc.altitude) : null,
            });
          });
        };
        if (lm.isInited) get();
        else lm.init(get);
      });
    }
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("failed"));
      navigator.geolocation.getCurrentPosition(
        (p) =>
          resolve({
            lat: round(p.coords.latitude, 6),
            lon: round(p.coords.longitude, 6),
            acc: p.coords.accuracy != null ? Math.round(p.coords.accuracy) : null,
            alt: p.coords.altitude != null ? Math.round(p.coords.altitude) : null,
          }),
        (e) => reject(new Error(e.code === 1 ? "denied" : "failed")),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
      );
    });
  }, [sdk, inside]);
}

// ---------- Рамка для браузера ----------
// В Telegram — только содержимое. В браузере — шапка как у Telegram и нижняя панель кнопок.

const TitleCtx = createContext({ t: null, title: null, setTitle: () => {} });

export function TmaTitle({ title }) {
  const { setTitle } = useContext(TitleCtx);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [title, setTitle]);
  return null;
}

function TmaFrame({ buttons, back, children }) {
  const { emulate } = useTma();
  const [title, setTitle] = useState(null);
  const [labels, setLabels] = useState(null);
  const titleValue = useMemo(() => ({ title, setTitle, labels, setLabels }), [title, labels]);

  return (
    <TitleCtx value={titleValue}>
      <div className="tma flex min-h-dvh flex-1 flex-col">
        {emulate && labels && <FakeHeader title={title} back={back} t={labels} />}
        {children}
        {emulate && (buttons.main || buttons.secondary) && <FakeBottomBar buttons={buttons} />}
      </div>
    </TitleCtx>
  );
}

// Подписи для шапки в браузере (из словаря страницы)
export function TmaLabels({ t }) {
  const { setLabels } = useContext(TitleCtx);
  useEffect(() => setLabels(t), [t, setLabels]);
  return null;
}

function FakeHeader({ title, back, t }) {
  const lang = usePathname().split("/")[1];
  return (
    <header className="tma-fake-head" title={t.browserNote}>
      <button type="button" className="tma-fake-head__side" onClick={back || (() => window.history.back())}>
        {back ? (
          <>
            <svg className="tma-ic tma-ic--s" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
            {t.back}
          </>
        ) : (
          t.close
        )}
      </button>
      <div className="min-w-0 flex-1 text-center leading-tight">
        <b className="block truncate text-[16px]">{title ?? t.appTitle}</b>
        {!title && <span className="text-[12px] text-muted">{t.appSubtitle}</span>}
      </div>
      {/* В Telegram здесь его меню ⋯ с пунктом «Настройки» */}
      <div className="tma-fake-head__side justify-end">
        <Link href={`/${lang}/tg/settings`} className="flex h-11 w-11 items-center justify-center text-inherit" aria-label={t.settings}>
          <svg className="tma-ic" viewBox="0 0 24 24" style={{ strokeWidth: 3 }} aria-hidden="true">
            <path d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
        </Link>
      </div>
    </header>
  );
}

function FakeBottomBar({ buttons }) {
  const btn = (b, primary) =>
    b && (
      <button
        type="button"
        className={`tma-btn flex-1 ${primary ? "tma-btn--primary" : ""}`}
        style={primary && buttons.secondary ? { flex: 1.5 } : undefined}
        disabled={b.disabled || b.progress}
        onClick={() => b.click.current?.()}
      >
        {b.progress ? "…" : b.text}
      </button>
    );
  return (
    <div className="tma-bottom">
      {btn(buttons.secondary, false)}
      {btn(buttons.main, true)}
    </div>
  );
}
