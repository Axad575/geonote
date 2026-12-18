import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevTicketsView } from "@/components/dev/DevTicketsView";
import { tickets } from "@/lib/demo-data";
import { devExtraTickets, devTicketUser } from "@/lib/dev-data";
import { devOrgName, devUserById } from "@/lib/dev-projects";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.tickets.title };
}

export default async function DevTicketsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const all = [...devExtraTickets, ...tickets].map((x) => {
    const u = devUserById(devTicketUser[x.id]);
    return {
      id: x.id,
      category: x.category,
      priority: x.priority,
      status: x.status,
      record: x.record ?? null,
      subject: x.subject[lang],
      updatedLabel: rtf.format(x.updated.value, x.updated.unit),
      userName: u?.name ?? "—",
      userEmail: u?.email ?? "",
      orgName: u?.orgs[0] ? devOrgName(u.orgs[0][0], dict) : "—",
      messages: x.messages.map((m) => ({ from: m.from, text: m.text[lang], atLabel: rtf.format(m.at.value, m.at.unit) })),
    };
  });

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.tickets.title} dict={dict} demo />
      <DevTicketsView t={dict.dev.tickets} tt={dict.tickets} tickets={all} />
    </>
  );
}
