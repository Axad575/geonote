import { Suspense } from "react";
import { TmaRecord } from "@/components/tma/TmaRecord";
import { records } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.tabs.records };
}

// Демо-записи собираем заранее; созданные пользователем живут в браузере.
export async function generateStaticParams() {
  return records.map((r) => ({ id: r.id }));
}

// params читаем внутри Suspense — см. app/[lang]/(app)/records/[id]/page.js
export default async function TmaRecordPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className="m-0 p-4 text-muted">…</p>}>
      {params.then(({ id }) => (
        <TmaRecord
          id={decodeURIComponent(id)}
          lang={lang}
          t={dict.tma}
          types={dict.home.recordTypesShort}
          projectTpl={dict.home.projectName}
          tm={dict.settings.team}
          tmap={dict.map}
          tr={dict.records}
        />
      ))}
    </Suspense>
  );
}
