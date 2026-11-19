import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { EditRecordForm } from "@/components/records/RecordForm";
import { RecordCrumb } from "@/components/records/RecordView";
import { records } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../../dictionaries";

export async function generateStaticParams() {
  return records.map((r) => ({ id: r.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.recordForm.editTitle };
}

export default async function EditRecordPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar
        lang={lang}
        title={
          <Suspense fallback={dict.recordForm.editTitle}>
            {params.then(({ id }) => (
              <RecordCrumb id={id} root={dict.records.title} />
            ))}
          </Suspense>
        }
        dict={dict}
      />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.record.loading}</p>}>
        {params.then(({ id }) => (
          <EditRecordForm
            id={decodeURIComponent(id)}
            lang={lang}
            t={dict.record}
            f={dict.recordForm}
            tr={dict.records}
            types={dict.home.recordTypesShort}
            tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
            tm={dict.settings.team}
            tmap={dict.map}
          />
        ))}
      </Suspense>
    </>
  );
}
