import { TmaHome } from "@/components/tma/TmaHome";
import { getDictionary, getLocale } from "../../dictionaries";

// Мини-приложение Telegram — Главная: быстрая запись, черновики, последние записи
export default async function TmaHomePage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return <TmaHome lang={lang} t={dict.tma} types={dict.home.recordTypesShort} projectTpl={dict.home.projectName} tw={dict.workspaces} />;
}
