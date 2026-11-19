import { NextResponse } from "next/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { isMobileUserAgent, MOBILE_PAGE } from "@/lib/device";

// Выбор языка: сохранённый в cookie → Accept-Language браузера → язык по умолчанию.
function pickLocale(request) {
  const saved = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) return saved;

  const header = request.headers.get("accept-language") || "";
  const preferred = header
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { lang: tag.toLowerCase().split("-")[0], q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);

  for (const { lang } of preferred) {
    if (isLocale(lang)) return lang;
  }
  return defaultLocale;
}

export function proxy(request) {
  const { pathname } = request.nextUrl;
  const segment = pathname.split("/")[1];

  // 1. Нет языка в адресе → перенаправляем на /{язык}/…
  if (!isLocale(segment)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${pickLocale(request)}${pathname === "/" ? "" : pathname}`;
    return NextResponse.redirect(url);
  }

  // 2. Телефон или планшет → вместо любой страницы показываем заглушку
  //    с ссылками на мобильное приложение. Адрес в браузере не меняется.
  const mobilePath = `/${segment}/${MOBILE_PAGE}`;
  if (pathname !== mobilePath && isMobileUserAgent(request.headers.get("user-agent"))) {
    const url = request.nextUrl.clone();
    url.pathname = mobilePath;
    return NextResponse.rewrite(url);
  }
}

export const config = {
  // Пропускаем служебные пути Next.js и файлы с расширением (favicon.ico, картинки…)
  matcher: ["/((?!_next|api|.*\\..*).*)"],
};
