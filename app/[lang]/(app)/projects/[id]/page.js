import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { ProjectCrumb, ProjectView } from "@/components/projects/ProjectView";
import { projects } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../dictionaries";

// Демо-проекты собираем заранее; созданные пользователем живут только в браузере
// и рендерятся по запросу — страница сама находит их в хранилище.
export async function generateStaticParams() {
  return projects.map((p) => ({ id: p.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.projects.title };
}

// params читаем внутри Suspense, чтобы оболочка страницы оставалась статической
// и переход на ещё неизвестный проект был мгновенным
export default async function ProjectPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar
        lang={lang}
        title={
          <Suspense fallback={dict.projects.title}>
            {params.then(({ id }) => (
              <ProjectCrumb id={id} root={dict.projects.title} tpl={dict.home.projectName} />
            ))}
          </Suspense>
        }
        dict={dict}
      />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.project.loading}</p>}>
        {params.then(({ id }) => (
          <ProjectView
            id={id}
            lang={lang}
            t={dict.project}
            tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
            tm={dict.settings.team}
            types={dict.home.recordTypesShort}
            tmap={dict.map}
            tlib={dict.library}
            tx={dict.export}
          />
        ))}
      </Suspense>
    </>
  );
}
