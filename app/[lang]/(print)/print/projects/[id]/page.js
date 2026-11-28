import { Suspense } from "react";
import { PrintStatus } from "@/components/export/PrintKit";
import { ProjectPrint } from "@/components/export/PrintDocuments";
import { projects } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../../../dictionaries";
import { printDict } from "../../dict";

export async function generateStaticParams() {
  return projects.map((p) => ({ id: p.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.export.docTypes.project, robots: { index: false } };
}

// params и параметры документа (?s=…&paper=…) читаем внутри Suspense
export default async function ProjectPrintPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const fallback = <PrintStatus>{dict.export.loading}</PrintStatus>;
  return (
    <Suspense fallback={fallback}>
      {params.then(({ id }) => (
        <Suspense fallback={fallback}>
          <ProjectPrint id={decodeURIComponent(id)} lang={lang} d={printDict(dict)} />
        </Suspense>
      ))}
    </Suspense>
  );
}
