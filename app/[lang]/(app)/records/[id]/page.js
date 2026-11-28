import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { RecordCrumb, RecordView } from "@/components/records/RecordView";
import { records } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../dictionaries";

// Демо-записи собираем заранее; созданные пользователем живут в браузере
export async function generateStaticParams() {
  return records.map((r) => ({ id: r.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.records.title };
}

// params читаем внутри Suspense — см. projects/[id]/page.js
export default async function RecordPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar
        lang={lang}
        title={
          <Suspense fallback={dict.records.title}>
            {params.then(({ id }) => (
              <RecordCrumb id={id} root={dict.records.title} />
            ))}
          </Suspense>
        }
        dict={dict}
      />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.record.loading}</p>}>
        {params.then(({ id }) => (
          <RecordView
            id={decodeURIComponent(id)}
            lang={lang}
            t={dict.record}
            tr={dict.records}
            types={dict.home.recordTypesShort}
            tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
            tm={dict.settings.team}
            tmap={dict.map}
            tlib={dict.library}
            tx={dict.export}
          />
        ))}
      </Suspense>
    </>
  );
}
