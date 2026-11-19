import { Topbar } from "@/components/app/Topbar";
import { NewProjectForm } from "@/components/projects/ProjectForm";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.projectForm.newTitle };
}

export default async function NewProjectPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.projectForm.newTitle} dict={dict} />
      <NewProjectForm
        lang={lang}
        t={dict.project}
        f={dict.projectForm}
        tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
        tm={dict.settings.team}
        tmap={dict.map}
      />
    </>
  );
}
