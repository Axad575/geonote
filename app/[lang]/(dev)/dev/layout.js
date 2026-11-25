import { Suspense } from "react";
import { DevSidebar } from "@/components/dev/DevSidebar";
import { DevAccount } from "@/components/dev/DevAccount";
import { getDictionary, getLocale } from "../../dictionaries";

// Консоль разработчика. Доступ проверяет proxy.js: сюда попадает только роль developer.
export default async function DevLayout({ children }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <div className="flex flex-1 min-h-dvh">
      <DevSidebar
        lang={lang}
        t={dict.dev}
        account={
          <Suspense fallback={null}>
            <DevAccount label={dict.dev.signedInAs} />
          </Suspense>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
