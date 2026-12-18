"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { loginAccount } from "@/lib/workspace-store";
import { signIn } from "@/lib/auth-actions";
import { resetBoot } from "@/lib/api/client";
import { PasswordInput } from "./PasswordInput";
import { FormError } from "./FormError";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s()-]{7,}$/;

// t — раздел login из словаря
export function LoginForm({ lang, t }) {
  const [method, setMethod] = useState("email");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function onSubmit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const login = String(data.get("login") || "").trim();
    const password = String(data.get("password") || "");

    if (method === "email" && !EMAIL_RE.test(login)) return setError(t.errEmail);
    if (method === "phone" && !PHONE_RE.test(login)) return setError(t.errPhone);
    if (!password) return setError(t.errPassword);

    setError("");
    setPending(true);
    try {
      // В режиме сервера пароль проверяет geonote-api; в демо — вход с любым паролем,
      // роль (пользователь или разработчик) — по списку разработчиков
      const res = await signIn(login, password, lang);
      if (res.error) return setError(res.error === "credentials" ? t.errCredentials : res.error === "blocked" ? t.errBlocked : res.error === "server" ? t.errServer : t.errFailed);
      loginAccount(login);
      resetBoot(); // данные прежнего пользователя (режим сервера) больше не нужны
      router.replace(res.home);
    } catch {
      setError(t.errFailed);
    } finally {
      setPending(false);
    }
  }

  function switchMethod(next) {
    setMethod(next);
    setError("");
  }

  const loginLabel = method === "email" ? t.email : t.phone;

  return (
    <form className="flex flex-1 flex-col gap-3" onSubmit={onSubmit} noValidate>
      <h1 className="m-0 text-[26px] min-[900px]:text-xl font-semibold">{t.title}</h1>

      <div className="gn-tabs" role="tablist" aria-label={t.methodLabel}>
        <button
          type="button"
          role="tab"
          className="gn-tab"
          aria-selected={method === "email"}
          onClick={() => switchMethod("email")}
        >
          {t.email}
        </button>
        <button
          type="button"
          role="tab"
          className="gn-tab"
          aria-selected={method === "phone"}
          onClick={() => switchMethod("phone")}
        >
          {t.phone}
        </button>
      </div>

      <input
        key={method}
        className="gn-input"
        name="login"
        type={method === "email" ? "email" : "tel"}
        autoComplete={method === "email" ? "email" : "tel"}
        aria-label={loginLabel}
        placeholder={loginLabel}
        aria-invalid={Boolean(error) || undefined}
      />
      <PasswordInput
        name="password"
        autoComplete="current-password"
        aria-label={t.password}
        placeholder={t.password}
        showLabel={t.show}
        hideLabel={t.hide}
        aria-invalid={Boolean(error) || undefined}
      />

      <FormError>{error}</FormError>

      <a href="#" className="self-start py-2 min-[900px]:py-0">
        {t.forgot}
      </a>

      <button type="submit" className="gn-btn gn-btn-primary" disabled={pending}>
        {pending ? t.submitting : t.submit}
      </button>

      <p className="m-0 text-center text-muted">
        {t.noAccount} <Link href={`/${lang}/register`}>{t.create}</Link>
      </p>

      <span className="flex-1 min-[900px]:hidden" />
      <p className="m-0 text-center text-[11px] text-muted">{t.terms}</p>
    </form>
  );
}
