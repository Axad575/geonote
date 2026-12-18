// Сессия входа: подписанная cookie «gn-session» с { email, role, token?, exp }.
// Подпись HMAC-SHA256 (Web Crypto) — работает и в proxy.js, и в серверных действиях.
// В режиме сервера (GN_API_URL) пароль проверяет geonote-api, он же выдаёт роль и токен.
// В демо-режиме пароль не проверяется, роль — по списку разработчиков.

export const SESSION_COOKIE = "gn-session";
export const SESSION_DAYS = 30;

export const ROLES = { user: "user", developer: "developer" };

// Почта разработчиков — через запятую в GN_DEVELOPER_EMAILS (.env.local).
// По умолчанию — демо-аккаунт dev@geonote.uz.
export function developerEmails() {
  const raw = process.env.GN_DEVELOPER_EMAILS || "dev@geonote.uz";
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function roleFor(login) {
  return developerEmails().includes(String(login).trim().toLowerCase()) ? ROLES.developer : ROLES.user;
}

// Куда попадает пользователь после входа
export function homeFor(role, lang) {
  return role === ROLES.developer ? `/${lang}/dev` : `/${lang}`;
}

// Ключ подписи. Обязателен в продакшене с сервером: там в cookie лежит токен API.
// В демо-режиме (без GN_API_URL) пароль не проверяется и войти можно под любым
// адресом, поэтому подпись ничего не защищает — хватает запасного ключа
// (иначе демо на Vercel без GN_SESSION_SECRET не пускает никого).
function secret() {
  const s = process.env.GN_SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production" && process.env.GN_API_URL) {
    throw new Error("GN_SESSION_SECRET не задан");
  }
  return "geonote-dev-only-secret";
}

const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str) {
  const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

let keyPromise;
function hmacKey() {
  keyPromise ??= crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
  return keyPromise;
}

// token — токен geonote-api (в режиме сервера); прокси /api/v1 подставляет его в запросы.
// impersonator — «войти как»: { email, role, token } разработчика, к чьей сессии вернуться
export async function signSession({ email, role, token, impersonator }) {
  const payload = { email, role, ...(token ? { token } : {}), ...(impersonator ? { impersonator } : {}), exp: Date.now() + SESSION_DAYS * 864e5 };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

// null — нет сессии, подпись не сошлась или срок истёк
export async function verifySession(token) {
  if (!token || typeof token !== "string") return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (!data?.email || !Object.values(ROLES).includes(data.role) || !(data.exp > Date.now())) return null;
    // В режиме сервера сессия без токена API (осталась от демо-режима) недействительна
    if (process.env.GN_API_URL && !data.token) return null;
    return data;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_DAYS * 86400,
};
