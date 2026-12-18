import { DevAuditLive } from "@/components/dev/DevLive";
import { DevTopbar } from "@/components/dev/DevTopbar";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.live.audit.title };
}

// Журнал действий разработчиков. Есть только в режиме сервера.
export default async function DevAuditPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const tl = dict.dev.live;

  return (
    <>
      <DevTopbar lang={lang} title={tl.audit.title} dict={dict} />
      {process.env.GN_API_URL ? <DevAuditLive lang={lang} tl={tl} /> : <p className="m-0 p-4 text-muted">{tl.audit.demo}</p>}
    </>
  );
}
