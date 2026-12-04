import { Suspense } from "react";
import { TmaMap } from "@/components/tma/TmaMap";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.tabs.map };
}

// ?record=GN-0142 — выделить точку
export default async function TmaMapPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className="m-0 p-4 text-muted">…</p>}>
      <TmaMap lang={lang} t={dict.tma} tmap={dict.map} projectTpl={dict.home.projectName} />
    </Suspense>
  );
}
