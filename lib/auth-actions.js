"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale } from "@/lib/i18n/config";
import { homeFor, ROLES, roleFor, SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "@/lib/session";

// Серверные действия входа.
// Режим сервера (задан GN_API_URL): пароль проверяет geonote-api, он возвращает пользователя,
// роль и токен; токен сохраняется в подписанной httpOnly-cookie.
// Демо-режим: вход с любым паролем, роль — по списку GN_DEVELOPER_EMAILS.
// Ошибки: { error: "credentials" | "taken" | "server" | true }.

const safeLang = (lang) => (isLocale(lang) ? lang : "ru");
const API = () => process.env.GN_API_URL?.replace(/\/$/, "");

async function startSession(email, role, token) {
  const value = await signSession({ email, role, token });
  (await cookies()).set(SESSION_COOKIE, value, sessionCookieOptions);
}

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
// выдаётся только списком GN_DEVELOPER_EMAILS (позже — в консоли).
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
    if (session?.token) {
      await fetch(`${API()}/v1/auth/logout`, { method: "POST", headers: { authorization: `Bearer ${session.token}` } }).catch(() => {});
    }
  }
  store.delete(SESSION_COOKIE);
  redirect(`/${safeLang(lang)}/login`);
}
