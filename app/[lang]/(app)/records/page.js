import { Topbar } from "@/components/app/Topbar";
import { RecordsView } from "@/components/records/RecordsView";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.records.title };
}

export default async function RecordsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.records.title} dict={dict} />
      <RecordsView
        lang={lang}
        t={dict.records}
        tr={dict.record}
        types={dict.home.recordTypesShort}
        tp={{ ...dict.projects, projectTpl: dict.home.projectName }}
        tm={dict.settings.team}
        tmap={dict.map}
        tx={dict.export}
      />
    </>
  );
}

