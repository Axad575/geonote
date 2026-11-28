import { Suspense } from "react";
import { PrintStatus } from "@/components/export/PrintKit";
import { RecordPrint } from "@/components/export/PrintDocuments";
import { records } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../../dictionaries";
import { printDict } from "../../dict";

export async function generateStaticParams() {
  return records.map((r) => ({ id: r.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.export.docTypes.record, robots: { index: false } };
}

// params и параметры документа (?s=…&paper=…) читаем внутри Suspense
export default async function RecordPrintPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const fallback = <PrintStatus>{dict.export.loading}</PrintStatus>;
  return (
    <Suspense fallback={fallback}>
      {params.then(({ id }) => (
        <Suspense fallback={fallback}>
          <RecordPrint id={decodeURIComponent(id)} lang={lang} d={printDict(dict)} />
        </Suspense>
      ))}
    </Suspense>
  );
}
