import Link from "next/link";
import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevOverviewLive } from "@/components/dev/DevLive";
import { Stat } from "@/components/dev/Stat";
import { Bars, RangeBars } from "@/components/dev/Bars";
import { serviceTone, StatusTag } from "@/components/dev/Status";
import { Panel } from "@/components/ui/Panel";
import { devAlerts, devOrgs, devServices, devStats, newUsersSeries, recordsSeries } from "@/lib/dev-data";
import { format, getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.overview.title };
}

export default async function DevOverviewPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.dev.overview;
  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={t.title} dict={dict} />
        <DevOverviewLive lang={lang} t={t} tl={dict.dev.live} />
      </>
    );
  }

  const n = new Intl.NumberFormat(lang);
  const orgName = (id) => devOrgs.find((o) => o.id === id)?.name ?? id;

  return (
    <>
      <DevTopbar lang={lang} title={t.title} dict={dict} />
      <main className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-3">
          <Stat label={t.orgs} value={n.format(devStats.orgs.total)} note={format(t.new30, { n: devStats.orgs.new30 })} />
          <Stat label={t.users} value={n.format(devStats.users.total)} note={format(t.active7, { n: n.format(devStats.users.active7) })} />
          <Stat label={t.records} value={n.format(devStats.records.total)} note={format(t.last7, { n: n.format(devStats.records.last7) })} />
          <Stat
            label={t.storage}
            value={dict.dev.orgs.gb.replace("{n}", n.format(devStats.storage.usedGb))}
            note={format(t.ofTotal, { n: dict.dev.orgs.gb.replace("{n}", n.format(devStats.storage.totalGb)) })}
          />
        </div>

        <div className="flex flex-wrap items-start gap-3">
          <div className="flex min-w-[320px] flex-[2] flex-col gap-3">
            <RangeBars title={t.newUsers} series={newUsersSeries} rangeLabel={t.days} label={t.newUsers} />
            <Panel title={t.recordsPerDay}>
              <Bars values={recordsSeries} label={t.recordsPerDay} />
            </Panel>
          </div>

          <div className="flex min-w-[260px] flex-1 flex-col gap-3">
            <Panel title={t.health} action={<Link href={`/${lang}/dev/system`}>{t.more}</Link>}>
              <ul className="m-0 list-none p-0">
                {devServices.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 border-t border-divider py-[7px]">
                    <span className="flex-1">{s.name}</span>
                    <StatusTag tone={serviceTone[s.status]}>{dict.dev.serviceStatus[s.status]}</StatusTag>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title={t.attention}>
              <ul className="m-0 list-none p-0">
                {devAlerts.map((a) => (
                  <li key={a.key} className="border-t border-divider py-[7px]">
                    {format(t.alerts[a.key], { ...a, org: a.org ? orgName(a.org) : "" })}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </main>
    </>
  );
}
