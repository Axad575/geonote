"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale } from "@/lib/i18n/config";
import { homeFor, ROLES, roleFor, SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "@/lib/session";

// Серверные действия входа.
// Режим сервера (задан GN_API_URL): пароль проверяет geonote-api, он возвращает пользователя,
// роль и токен; токен сохраняется в подписанной httpOnly-cookie.
// Демо-режим: вход с любым паролем, роль — по списку GN_DEVELOPER_EMAILS.
// Ошибки: { error: "credentials" | "blocked" | "taken" | "server" | true }.

const safeLang = (lang) => (isLocale(lang) ? lang : "ru");
const API = () => process.env.GN_API_URL?.replace(/\/$/, "");

async function startSession(email, role, token, impersonator) {
  const value = await signSession({ email, role, token, impersonator });
  (await cookies()).set(SESSION_COOKIE, value, sessionCookieOptions);
}

const currentSession = async () => verifySession((await cookies()).get(SESSION_COOKIE)?.value);

const dropToken = (token) =>
  fetch(`${API()}/v1/auth/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});

async function callApi(path, body) {
  let res;
  try {
    res = await fetch(`${API()}/v1${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return { error: "server" };
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401) return { error: "credentials" };
  if (res.status === 403 && data.error === "blocked") return { error: "blocked" };
  if (res.status === 409) return { error: "taken" };
  if (res.status === 400) return { error: true };
  return { error: "server" };
}

// Возвращает адрес, куда перейти: консоль разработчика или приложение
export async function signIn(login, password, lang) {
  const email = String(login || "").trim().toLowerCase();
  if (!email) return { error: true };
  if (API()) {
    const res = await callApi("/auth/login", { email, password: String(password || "") });
    if (res.error) return res;
    await startSession(res.user.email, res.user.role, res.token);
    return { home: homeFor(res.user.role, safeLang(lang)), user: res.user };
  }
  const role = roleFor(email);
  await startSession(email, role);
  return { home: homeFor(role, safeLang(lang)) };
}

// Регистрация всегда создаёт обычного пользователя: роль разработчика
// выдаётся списком GN_DEVELOPER_EMAILS или другим разработчиком в консоли.
export async function signUp({ name, email, password }, lang) {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return { error: true };
  if (API()) {
    const res = await callApi("/auth/register", { email: e, name: String(name || ""), password: String(password || "") });
    if (res.error) return res;
    await startSession(res.user.email, res.user.role, res.token);
    return { home: homeFor(res.user.role, safeLang(lang)), user: res.user };
  }
  await startSession(e, ROLES.user);
  return { home: homeFor(ROLES.user, safeLang(lang)) };
}

export async function signOut(lang) {
  const store = await cookies();
  if (API()) {
    const session = await verifySession(store.get(SESSION_COOKIE)?.value);
    if (session?.token) await dropToken(session.token);
    // Выход из сеанса «войти как» завершает и сессию самого разработчика
    if (session?.impersonator) await dropToken(session.impersonator.token);
  }
  store.delete(SESSION_COOKIE);
  redirect(`/${safeLang(lang)}/login`);
}

// ---------- «Войти как» (консоль разработчика) ----------
// Права, причину и журнал проверяет и пишет geonote-api. Токен сеанса пользователя остаётся
// в httpOnly-cookie вместе с сессией разработчика — к ней возвращает stopImpersonation.
// После обоих действий страницу нужно открыть заново (location.assign): в памяти вкладки
// лежат данные прежнего пользователя.

export async function startImpersonation(userId, reason, lang) {
  const dev = await currentSession();
  if (!API() || !dev?.token || dev.impersonator || dev.role !== ROLES.developer) return { error: "forbidden" };
  let res;
  try {
    res = await fetch(`${API()}/v1/admin/users/${encodeURIComponent(String(userId))}/impersonate`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${dev.token}` },
      body: JSON.stringify({ reason: String(reason ?? "") }),
      cache: "no-store",
    });
  } catch {
    return { error: "server" };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: data.error || "server" };
  await startSession(data.user.email, ROLES.user, data.token, { email: dev.email, role: dev.role, token: dev.token });
  return { home: homeFor(ROLES.user, safeLang(lang)) };
}

export async function stopImpersonation(lang) {
  const session = await currentSession();
  if (!session?.impersonator) return { home: `/${safeLang(lang)}` };
  await dropToken(session.token);
  const { email, role, token } = session.impersonator;
  await startSession(email, role, token);
  return { home: `/${safeLang(lang)}/dev/users` };
}
