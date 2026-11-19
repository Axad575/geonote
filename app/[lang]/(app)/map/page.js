import { Suspense } from "react";
import { Topbar } from "@/components/app/Topbar";
import { MapView } from "@/components/map/MapView";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.map.title };
}

// ?project=a — только данные проекта, ?record=GN-0143 — сразу к точке записи
export default async function MapPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.map.title} dict={dict} />
      <Suspense fallback={<div className="gn-placeholder h-[calc(100dvh-48px)] rounded-none">{dict.record.loading}</div>}>
        <MapView
          lang={lang}
          t={dict.map}
          tr={dict.record}
          types={dict.home.recordTypesShort}
          tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
          tm={dict.settings.team}
        />
      </Suspense>
    </>
  );
}
