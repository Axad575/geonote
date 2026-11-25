import { DevTopbar } from "@/components/dev/DevTopbar";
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
