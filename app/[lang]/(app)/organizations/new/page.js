import { Topbar } from "@/components/app/Topbar";
import { NewOrganizationForm } from "@/components/workspaces/NewOrganizationForm";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.workspaces.newOrgTitle };
}

export default async function NewOrganizationPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <Topbar lang={lang} title={dict.workspaces.newOrgTitle} dict={dict} />
      <NewOrganizationForm lang={lang} tw={dict.workspaces} to={dict.settings.organization} />
    </>
  );
}
