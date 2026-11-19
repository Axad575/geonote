import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { SearchView } from "@/components/search/SearchView";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.search.title };
}

// Запрос берётся из ?q= — SearchView читает его в браузере, внутри Suspense
export default async function SearchPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.search.title} dict={dict} />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.record.loading}</p>}>
        <SearchView
          lang={lang}
          d={{ t: dict.search, types: dict.home.recordTypesShort, tp: { ...dict.projects, projectTpl: dict.home.projectName }, tl: dict.library, fields: dict.record.fields }}
          tr={dict.record}
        />
      </Suspense>
    </>
  );
}
