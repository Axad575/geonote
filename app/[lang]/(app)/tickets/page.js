import { Topbar } from "@/components/app/Topbar";
import { TicketsView } from "@/components/tickets/TicketsView";
import { records, tickets } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tickets.title };
}

export default async function TicketsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  // Тексты на нужном языке и «3 часа назад» готовим на сервере
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const localized = tickets.map((x) => ({
    ...x,
    subject: x.subject[lang],
    updatedLabel: rtf.format(x.updated.value, x.updated.unit),
    messages: x.messages.map((m) => ({
      from: m.from,
      text: m.text[lang],
      atLabel: rtf.format(m.at.value, m.at.unit),
    })),
  }));

  return (
    <>
      <Topbar lang={lang} title={dict.tickets.title} dict={dict} />
      <TicketsView t={dict.tickets} tickets={localized} records={records.map((r) => r.id)} />
    </>
  );
}

