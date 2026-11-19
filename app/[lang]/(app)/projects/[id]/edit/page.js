import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { EditProjectForm } from "@/components/projects/ProjectForm";
import { ProjectCrumb } from "@/components/projects/ProjectView";
import { projects } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../../dictionaries";

export async function generateStaticParams() {
  return projects.map((p) => ({ id: p.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.projectForm.editTitle };
}

// params читаем внутри Suspense — см. комментарий в ../page.js
export default async function EditProjectPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar
        lang={lang}
        title={
          <Suspense fallback={dict.projectForm.editTitle}>
            {params.then(({ id }) => (
              <ProjectCrumb id={id} root={dict.projects.title} tpl={dict.home.projectName} />
            ))}
          </Suspense>
        }
        dict={dict}
      />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.project.loading}</p>}>
        {params.then(({ id }) => (
          <EditProjectForm
            id={id}
            lang={lang}
            t={dict.project}
            f={dict.projectForm}
            tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
            tm={dict.settings.team}
            tmap={dict.map}
          />
        ))}
      </Suspense>
    </>
  );
}
