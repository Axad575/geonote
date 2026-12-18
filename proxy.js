import { NextResponse } from "next/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { DOWNLOAD_PAGE, isMobileUserAgent, MOBILE_PAGE, TMA_PAGE } from "@/lib/device";
import { homeFor, ROLES, SESSION_COOKIE, verifySession } from "@/lib/session";

// Страницы, открытые без входа
const AUTH_PAGES = ["login", "register"];
// Мини-приложение Telegram входит само (initData), поэтому тоже открыто без cookie.
// Страница скачивания приложения нужна до входа.
const PUBLIC_PAGES = [...AUTH_PAGES, MOBILE_PAGE, TMA_PAGE, DOWNLOAD_PAGE];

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

export async function proxy(request) {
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
  //    Исключения: мини-приложение Telegram (оно и сделано для телефона)
  //    и страница скачивания (APK скачивают с телефона).
  const mobilePath = `/${segment}/${MOBILE_PAGE}`;
  const second = pathname.split("/")[2];
  const forPhone = second === TMA_PAGE || second === DOWNLOAD_PAGE;
  if (pathname !== mobilePath && !forPhone && isMobileUserAgent(request.headers.get("user-agent"))) {
    const url = request.nextUrl.clone();
    url.pathname = mobilePath;
    return NextResponse.rewrite(url);
  }

  // 3. Вход и роли. Здесь только быстрая проверка подписанной cookie —
  //    когда появится API, данные всё равно проверять на сервере.
  const page = pathname.split("/")[2] ?? "";
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);
  const redirectTo = (path) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = "";
    return NextResponse.redirect(url);
  };

  if (!session) {
    if (PUBLIC_PAGES.includes(page)) return;
    const res = redirectTo(`/${segment}/login`);
    if (request.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  // Уже вошёл — со страниц входа/регистрации ведём на свою главную
  if (AUTH_PAGES.includes(page)) return redirectTo(homeFor(session.role, segment));

  // Консоль разработчика — только для роли developer, а разработчик
  // работает только в консоли. «Войти как» — это сессия с ролью user (startImpersonation)
  const isDev = session.role === ROLES.developer;
  if (page === "dev" && !isDev) return redirectTo(`/${segment}`);
  if (page !== "dev" && page !== MOBILE_PAGE && page !== TMA_PAGE && page !== DOWNLOAD_PAGE && isDev) return redirectTo(homeFor(session.role, segment));
}

export const config = {
  // Пропускаем служебные пути Next.js и файлы с расширением (favicon.ico, картинки…)
  matcher: ["/((?!_next|api|.*\\..*).*)"],
};
