import { Suspense } from "react";
import { TmaNew } from "@/components/tma/TmaNew";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.newTitle };
}

// ?type=outcrop — тип новой записи, ?draft=GN-0144 — дописать черновик
export default async function TmaNewPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className="m-0 p-4 text-muted">…</p>}>
      <TmaNew lang={lang} t={dict.tma} types={dict.home.recordTypesShort} projectTpl={dict.home.projectName} />
    </Suspense>
  );
}
