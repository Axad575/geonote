import { TmaSettings } from "@/components/tma/TmaSettings";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.tma.settings };
}

// Открывается из меню ⋯ Telegram (SettingsButton)
export default async function TmaSettingsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return <TmaSettings lang={lang} t={dict.tma} />;
}
