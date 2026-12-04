import { TmaRecords } from "@/components/tma/TmaRecords";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.tabs.records };
}

export default async function TmaRecordsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <TmaRecords
      lang={lang}
      t={dict.tma}
      types={dict.home.recordTypesShort}
      projectTpl={dict.home.projectName}
      tm={dict.settings.team}
    />
  );
}
