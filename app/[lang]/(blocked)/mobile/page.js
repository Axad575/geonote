import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { androidApk, appLinks } from "@/lib/device";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.mobile.pageTitle, robots: { index: false } };
}

function DevicesIcon() {
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="14" height="10" rx="1.5" />
      <path d="M6 18h6M9 14v4" />
      <rect x="16" y="9" width="6" height="11" rx="1.5" />
      <path d="M18.5 17.5h1" />
    </svg>
  );
}

function StoreIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

function StoreButton({ href, caption, store, soon }) {
  const body = (
    <>
      <StoreIcon />
      <span className="flex flex-col items-start leading-tight">
        <span className="text-[11px] opacity-80">{caption}</span>
        <span className="text-base font-semibold">{store}</span>
      </span>
    </>
  );

  const base =
    "flex min-h-[52px] w-full items-center gap-3 rounded-[8px] border px-4 py-2 text-left";

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`${base} border-text bg-text text-bg hover:no-underline hover:opacity-90`}
      >
        {body}
      </a>
    );
  }

  return (
    <div className={`${base} border-border bg-surface text-muted`} aria-disabled="true">
      {body}
      <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-[11px]">
        {soon}
      </span>
    </div>
  );
}

export default async function MobilePage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.mobile;

  return (
    <main className="flex min-h-dvh flex-1 flex-col px-6 py-4">
      <div className="flex justify-end gap-2">
        <ThemeToggle labels={dict.common.theme} />
        <LanguageSwitcher current={lang} label={dict.common.language} />
      </div>

      <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center gap-6 py-8">
        <Logo size={40} textSize={22} />

        <div className="text-accent">
          <DevicesIcon />
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="m-0 text-[26px] leading-tight font-semibold">{t.title}</h1>
          <p className="m-0 text-[15px] text-muted">{t.text}</p>
        </div>

        <div className="flex flex-col gap-3">
          <StoreButton
            href={appLinks.appStore}
            caption={t.appStoreCaption}
            store="App Store"
            soon={t.soon}
          />
          <StoreButton
            href={appLinks.googlePlay}
            caption={t.googlePlayCaption}
            store="Google Play"
            soon={t.soon}
          />
        </div>

        <Link href={`/${lang}/download`} className="font-semibold">
          {androidApk.url ? t.androidApk : t.androidSoon}
        </Link>

        <p className="m-0 text-muted">{t.desktopHint}</p>
      </div>
    </main>
  );
}
