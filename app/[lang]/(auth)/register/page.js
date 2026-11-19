import { AuthShell } from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.register.pageTitle };
}

export default async function RegisterPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.register;

  return (
    <AuthShell
      lang={lang}
      common={dict.common}
      aside={
        <>
          <h2 className="m-0 mb-4 max-w-[440px] text-[32px] leading-tight font-semibold">
            {t.asideTitle}
          </h2>
          <ol className="m-0 flex max-w-[440px] list-none flex-col gap-2 p-0">
            {t.steps.map((s) => (
              <li key={s.title} className="gn-panel p-3">
                <b>{s.title}</b>
                <br />
                <span className="text-muted">{s.text}</span>
              </li>
            ))}
          </ol>
        </>
      }
    >
      <RegisterForm lang={lang} t={t} />
    </AuthShell>
  );
}
