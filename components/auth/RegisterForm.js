"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { registerAccount } from "@/lib/workspace-store";
import { signUp } from "@/lib/auth-actions";
import { resetBoot } from "@/lib/api/client";
import { PasswordInput } from "./PasswordInput";
import { FormError } from "./FormError";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

const fill = (s) => s.replace("{n}", String(MIN_PASSWORD));

// t — раздел register из словаря
export function RegisterForm({ lang, t }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function onSubmit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const confirm = String(data.get("confirm") || "");

    if (!name) return setError(t.errName);
    if (!EMAIL_RE.test(email)) return setError(t.errEmail);
    if (password.length < MIN_PASSWORD || !/\d/.test(password) || !/\p{L}/u.test(password)) {
      return setError(fill(t.errPassword));
    }
    if (password !== confirm) return setError(t.errMismatch);

    setError("");
    setPending(true);
    try {
      // В режиме сервера аккаунт создаёт geonote-api; в демо — аккаунт и пространство в браузере
      const res = await signUp({ name, email, password }, lang);
      if (res.error) return setError(res.error === "taken" ? t.errTaken : res.error === "server" ? t.errServer : t.errFailed);
      registerAccount({ name, email });
      resetBoot(); // данные прежнего пользователя (режим сервера) больше не нужны
      router.replace(res.home);
    } catch {
      setError(t.errFailed);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-1 flex-col gap-3" onSubmit={onSubmit} noValidate>
      <h1 className="m-0 text-[26px] min-[900px]:text-xl font-semibold">{t.title}</h1>

      <input
        className="gn-input"
        name="name"
        autoComplete="name"
        aria-label={t.name}
        placeholder={t.name}
      />
      <input
        className="gn-input"
        name="email"
        type="email"
        autoComplete="email"
        aria-label={t.email}
        placeholder={t.email}
      />
      <div className="flex flex-col gap-1.5">
        <PasswordInput
          name="password"
          autoComplete="new-password"
          aria-label={t.password}
          aria-describedby="password-hint"
          placeholder={t.password}
          showLabel={t.show}
          hideLabel={t.hide}
        />
        <span id="password-hint" className="text-[11px] text-muted">
          {fill(t.passwordHint)}
        </span>
      </div>
      <input
        className="gn-input"
        name="confirm"
        type="password"
        autoComplete="new-password"
        aria-label={t.confirm}
        placeholder={t.confirm}
      />

      <FormError>{error}</FormError>

      <button type="submit" className="gn-btn gn-btn-primary" disabled={pending}>
        {pending ? t.submitting : t.submit}
      </button>

      <p className="m-0 text-center text-muted">
        {t.haveAccount} <Link href={`/${lang}/login`}>{t.signIn}</Link>
      </p>
    </form>
  );
}
