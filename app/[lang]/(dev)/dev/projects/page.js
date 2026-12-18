import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevProjectsLive } from "@/components/dev/DevLive";
import { DevProjectsView } from "@/components/dev/DevProjectsView";
import { devProjectOrgOptions, devProjectRows } from "@/lib/dev-projects";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.projects.title };
}

export default async function DevProjectsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={dict.dev.projects.title} dict={dict} />
        <DevProjectsLive lang={lang} t={dict.dev.projects} tp={dict.projects} tl={dict.dev.live} personal={dict.dev.orgs.personal} />
      </>
    );
  }

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.projects.title} dict={dict} />
      <DevProjectsView
        lang={lang}
        t={dict.dev.projects}
        tp={dict.projects}
        projects={devProjectRows(lang, dict)}
        orgs={devProjectOrgOptions(dict)}
      />
    </>
  );
}
