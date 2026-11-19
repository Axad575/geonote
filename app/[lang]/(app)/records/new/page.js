import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { NewRecordForm } from "@/components/records/RecordForm";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.recordForm.newTitle };
}

// ?project=a — проект подставляется в форму (кнопка «+ Запись» на странице проекта)
export default async function NewRecordPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.recordForm.newTitle} dict={dict} />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.record.loading}</p>}>
        <NewRecordForm
          lang={lang}
          t={dict.record}
          f={dict.recordForm}
          tr={dict.records}
          types={dict.home.recordTypesShort}
          tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
          tm={dict.settings.team}
            tmap={dict.map}
        />
      </Suspense>
    </>
  );
}
