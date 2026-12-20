import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { FieldMapPreview } from "@/components/auth/FieldMapPreview";
import { androidApk } from "@/lib/device";
import { format, getDictionary, getLocale } from "../../dictionaries";

// Страница скачивания мобильного приложения (Android, установка из APK).
// Открыта без входа и на телефоне. Данные сборки — androidApk в lib/device.js:
// пока файла нет, показываем «Приложение пока недоступно», кнопка неактивна,
// раздел «Установка» скрыт, вместо версии и размера — «уточняется».

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.download.pageTitle, description: dict.download.description };
}

function DownloadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
    </svg>
  );
}

// Ссылка-кнопка; без адреса — неактивная плашка с пометкой «Скоро»
function Action({ href, primary, soon, children }) {
  const size = "min-h-[44px] px-[18px] text-[15px]";
  if (!href) {
    return (
      <span className={`gn-btn ${size} cursor-default opacity-70`} aria-disabled="true">
        {children}
        <span className="gn-tag">{soon}</span>
      </span>
    );
  }
  return (
    <a href={href} className={`gn-btn ${primary ? "gn-btn-primary" : "text-text"} ${size}`}>
      {children}
    </a>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex flex-wrap justify-between gap-4 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <span className="text-muted">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default async function DownloadPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.download;
  const apk = androidApk;
  const unknown = t.req.unknown;

  const sections = "scroll-mt-4";
  const wrap = "mx-auto w-full max-w-[1120px] px-6";
  const card = "gn-panel flex flex-col items-start gap-3 bg-bg p-5";

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-bg text-[15px] text-text">
      <header className="border-b border-border bg-surface">
        <div className={`${wrap} flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 py-2`}>
          <Link href={`/${lang}`} className="mr-auto text-text hover:no-underline">
            <Logo size={32} textSize={18} />
          </Link>
          <nav aria-label={t.nav.label} className="flex flex-wrap gap-4">
            {apk.url && <a href="#install" className="text-text">{t.nav.install}</a>}
            <a href="#req" className="text-text">{t.nav.req}</a>
            <a href="#other" className="text-text">{t.nav.other}</a>
          </nav>
          <div className="flex gap-2">
            <ThemeToggle labels={dict.common.theme} />
            <LanguageSwitcher current={lang} label={dict.common.language} />
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="py-12 min-[900px]:pt-16">
          <div className={`${wrap} flex flex-wrap items-center gap-10`}>
            <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-4">
              <span className="gn-tag self-start px-2.5 text-[12px]">{t.badge}</span>
              <h1 className="m-0 text-[34px] leading-[1.1] font-semibold min-[900px]:text-[44px]">{t.title}</h1>
              <p className="m-0 max-w-[520px] text-[17px] text-muted">{t.lead}</p>
              {!apk.url && (
                <div className="max-w-[520px] rounded-[8px] border border-accent bg-accent-soft px-4 py-3">
                  <strong className="block text-[17px]">{t.notReadyTitle}</strong>
                  <span>{t.notReady}</span>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <Action href={apk.url} primary soon={t.soon}>
                  <DownloadIcon />
                  {t.downloadApk}
                </Action>
                {apk.url && (
                  <a href="#install" className="gn-btn min-h-[44px] px-[18px] text-[15px] text-text">
                    {t.howTo}
                  </a>
                )}
              </div>
              {apk.url && (
                <span className="text-[13px] text-muted">
                  {format(t.meta, {
                    version: apk.version ?? unknown,
                    size: apk.sizeMb ?? unknown,
                    min: apk.minAndroid ?? unknown,
                  })}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-[1_1_440px] [&>figure]:mt-0 [&>figure]:max-w-none">
              <FieldMapPreview t={dict.login.preview} />
            </div>
          </div>
        </section>

        {apk.url && (
          <section id="install" className={`${sections} border-y border-border bg-surface py-12`}>
            <div className={wrap}>
              <h2 className="m-0 mb-2 text-[28px] font-semibold">{t.installTitle}</h2>
              <p className="m-0 mb-6 text-muted">{t.installText}</p>
              <ol className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4 p-0">
                {t.steps.map((s, i) => (
                  <li key={i} className={card}>
                    <span
                      aria-hidden="true"
                      className="flex size-8 flex-none items-center justify-center rounded-full border border-accent bg-accent-soft font-semibold text-accent"
                    >
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="m-0 mb-1.5 text-[17px] font-semibold">{s.title}</h3>
                      <p className="m-0 text-muted">{s.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}

        <section id="req" className={`${sections} py-14`}>
          <div className={wrap}>
            <div className="gn-panel max-w-[640px] p-6">
              <h2 className="m-0 mb-4 text-[22px] font-semibold">{t.reqTitle}</h2>
              <Row
                label={t.req.android}
                value={apk.minAndroid ? format(t.req.androidValue, { min: apk.minAndroid }) : unknown}
              />
              <Row
                label={t.req.space}
                value={apk.sizeMb ? format(t.req.spaceValue, { size: apk.sizeMb }) : unknown}
              />
              <Row label={t.req.permissions} value={t.req.permissionsValue} />
              <Row label={t.req.internet} value={t.req.internetValue} />
            </div>
          </div>
        </section>

        <section id="other" className={`${sections} border-y border-border bg-surface py-12`}>
          <div className={wrap}>
            <h2 className="m-0 mb-2 text-[28px] font-semibold">{t.otherTitle}</h2>
            <p className="m-0 mb-6 text-muted">{t.otherText}</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
              {[
                { ...t.web, href: `/${lang}` },
                { ...t.telegram, href: null },
                { ...t.windows, href: null },
              ].map((v) => (
                <div key={v.title} className={card}>
                  <div>
                    <h3 className="m-0 mb-1.5 text-[17px] font-semibold">{v.title}</h3>
                    <p className="m-0 text-muted">{v.text}</p>
                  </div>
                  <Action href={v.href} soon={t.soon}>
                    {v.action}
                  </Action>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-surface">
        <div className={`${wrap} flex min-h-16 flex-wrap items-center gap-4 text-[13px] text-muted`}>
          <span className="mr-auto">Geo-Note · geonote.uz</span>
          <Link href={`/${lang}`}>{t.home}</Link>
        </div>
      </footer>
    </div>
  );
}
