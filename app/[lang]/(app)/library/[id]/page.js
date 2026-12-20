import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { DocumentCrumb, DocumentView } from "@/components/library/DocumentView";
import { documents } from "@/lib/demo-data";
import { libraryDict } from "@/lib/library-dict";
import { getDictionary, getLocale } from "../../../dictionaries";

// Демо-документы собираем заранее; свои файлы пользователя живут только в браузере
// и рендерятся по запросу — страница сама находит их в хранилище.
export async function generateStaticParams() {
  return documents.map((d) => ({ id: String(d.id) }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.library.title };
}

// params читаем внутри Suspense (как на странице проекта)
export default async function DocumentPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar
        lang={lang}
        title={
          <Suspense fallback={dict.library.title}>
            {params.then(({ id }) => (
              <DocumentCrumb id={decodeURIComponent(id)} root={dict.library.title} />
            ))}
          </Suspense>
        }
        dict={dict}
      />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.library.loading}</p>}>
        {params.then(({ id }) => (
          <DocumentView
            id={decodeURIComponent(id)}
            lang={lang}
            t={libraryDict(dict.library)}
            types={dict.home.recordTypesShort}
            projectTpl={dict.home.projectName}
          />
        ))}
      </Suspense>
    </>
  );
}
