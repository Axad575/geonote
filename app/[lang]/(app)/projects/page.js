import { Topbar } from "@/components/app/Topbar";
import { ProjectsView } from "@/components/projects/ProjectsView";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.projects.title };
}

// Список проектов берётся из ProjectsProvider (см. layout группы (app))
export default async function ProjectsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.projects.title} dict={dict} />
      <ProjectsView lang={lang} t={dict.projects} projectTpl={dict.home.projectName} />
    </>
  );
}
