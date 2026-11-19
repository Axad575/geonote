import Link from "next/link";
import { Topbar } from "@/components/app/Topbar";
import { Greeting } from "@/components/app/Greeting";
import { DraftRecords, MyPoints, QuickRecord, RecentProjects, RecentRecords } from "@/components/home/HomeWidgets";
import { Panel } from "@/components/ui/Panel";
import { IncomingInvitations, WorkspaceCard, WorkspaceIntro } from "@/components/workspaces/Invitations";
import { demoNews } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.home.pageTitle };
}

export default async function HomePage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const t = dict.home;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const tp = { ...dict.projects, projectTpl: t.projectName };

  return (
    <>
      <Topbar lang={lang} title={t.title} dict={dict} />

      <main className="grid flex-1 grid-cols-1 items-start gap-3 p-4 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_300px]">
        {/* Левая колонка */}
        <div className="order-2 flex flex-col gap-3 lg:order-none">
          <RecentProjects lang={lang} t={t} tp={tp} />

          <WorkspaceCard lang={lang} tw={dict.workspaces} tm={dict.settings.team} />
        </div>

        {/* Центральная колонка */}
        <div className="order-1 flex min-w-0 flex-col gap-3 lg:order-none">
          <WorkspaceIntro lang={lang} tw={dict.workspaces} />

          {/* Приглашения на главной показываем, только если они есть */}
          <IncomingInvitations lang={lang} tw={dict.workspaces} tm={dict.settings.team} title={t.invitations} hideEmpty />

          <QuickRecord lang={lang} t={t} tp={tp} greeting={<Greeting t={t.greeting} />} />

          <DraftRecords lang={lang} t={t} tp={tp} />

          <RecentRecords lang={lang} t={t} tp={tp} />

          <Panel title={t.myTasks}>
            <p className="m-0 text-muted">{t.noTasks}</p>
          </Panel>
        </div>

        {/* Правая колонка: на средних экранах уходит вниз на всю ширину */}
        <div className="order-3 flex flex-col gap-3 lg:col-span-2 lg:grid lg:grid-cols-3 xl:col-span-1 xl:flex">
          <Panel title={t.myPoints}>
            <MyPoints lang={lang} t={t} tmap={dict.map} />
            <Link href={`/${lang}/map`} className="gn-btn mt-2 w-full hover:no-underline">
              {t.openMap}
            </Link>
          </Panel>

          <Panel title={t.orgNews}>
            <ul className="m-0 list-none p-0">
              {demoNews.map((n) => (
                <li key={n.id} className="border-t border-divider py-[7px]">
                  <span className="text-muted">{rtf.format(n.ago.value, n.ago.unit)}</span>
                  <br />
                  <a href="#" className="text-text">
                    {t.newsTitle}
                  </a>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title={t.library}>
            <p className="m-0 text-muted">{t.libraryText}</p>
          </Panel>
        </div>
      </main>
    </>
  );
}
