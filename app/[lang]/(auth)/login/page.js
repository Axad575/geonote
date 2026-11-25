import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { FieldMapPreview } from "@/components/auth/FieldMapPreview";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.login.pageTitle };
}

export default async function LoginPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.login;

  return (
    <AuthShell
      lang={lang}
      common={dict.common}
      aside={
        <>
          <h2 className="m-0 mb-3 max-w-[440px] text-[32px] leading-tight font-semibold">
            {t.asideTitle}
          </h2>
          <p className="m-0 max-w-[440px] text-[15px] text-muted">{t.asideText}</p>
          <FieldMapPreview t={t.preview} />
        </>
      }
    >
      <LoginForm lang={lang} t={t} />
    </AuthShell>
  );
}
