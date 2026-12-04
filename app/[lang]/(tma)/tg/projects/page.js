import { TmaProjects } from "@/components/tma/TmaProjects";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.tabs.projects };
}

export default async function TmaProjectsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return <TmaProjects lang={lang} t={dict.tma} projectTpl={dict.home.projectName} statuses={dict.projects.statuses} />;
}
