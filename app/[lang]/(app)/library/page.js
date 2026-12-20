import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { LibraryView } from "@/components/library/LibraryView";
import { libraryDict } from "@/lib/library-dict";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.library.title };
}

export default async function LibraryPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.library.title} dict={dict} />
      {/* LibraryView читает ?doc= из адреса — это делается в браузере, внутри Suspense */}
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.record.loading}</p>}>
        <LibraryView t={libraryDict(dict.library)} lang={lang} types={dict.home.recordTypesShort} projectTpl={dict.home.projectName} />
      </Suspense>
    </>
  );
}


