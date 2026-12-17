import "../globals.css";
import { locales } from "@/lib/i18n/config";
import { InlineScript } from "@/components/InlineScript";
import { DOWNLOAD_PAGE, MOBILE_PAGE, TMA_PAGE } from "@/lib/device";
import { getDictionary, getLocale } from "./dictionaries";

export async function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return {
    title: { default: "Geo-Note", template: "%s · Geo-Note" },
    description: dict.meta.description,
  };
}

export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1117" },
  ],
};

// Применяем сохранённую тему до первой отрисовки, чтобы не было вспышки.
const themeScript = `try{var t=localStorage.getItem("gn-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

// iPad с iPadOS 13+ представляется как Mac, и proxy его не распознаёт.
// Отличаем по сенсорному экрану и отправляем на страницу для мобильных
// (кроме мини-приложения Telegram и страницы скачивания — они для телефона).
const ipadScript = (lang) =>
  `try{var p=location.pathname;if(navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent)&&p!=="/${lang}/${MOBILE_PAGE}"&&p.indexOf("/${lang}/${TMA_PAGE}")!==0&&p!=="/${lang}/${DOWNLOAD_PAGE}")location.replace("/${lang}/${MOBILE_PAGE}")}catch(e){}`;

export default async function RootLayout({ children }) {
  const lang = await getLocale();
  return (
    <html lang={lang} className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <InlineScript html={themeScript + ipadScript(lang)} />
        {children}
      </body>
    </html>
  );
}
