import { Topbar } from "@/components/app/Topbar";
import { SettingsView } from "@/components/settings/SettingsView";
import { usage } from "@/lib/demo-data";
import { getDictionary, getLocale } from "../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.settings.title };
}

export default async function SettingsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.settings.title} dict={dict} />
      <SettingsView lang={lang} t={dict.settings} tw={dict.workspaces} usage={usage} />
    </>
  );
}



