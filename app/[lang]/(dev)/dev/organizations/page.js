import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevOrgsLive } from "@/components/dev/DevLive";
import { OrgsView } from "@/components/dev/OrgsView";
import { devOrgs, devUsers } from "@/lib/dev-data";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.orgs.title };
}

export default async function DevOrgsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={dict.dev.orgs.title} dict={dict} />
        <DevOrgsLive lang={lang} t={dict.dev.orgs} tl={dict.dev.live} />
      </>
    );
  }

  const owners = Object.fromEntries(devUsers.map((u) => [u.id, { name: u.name, email: u.email }]));

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.orgs.title} dict={dict} />
      <OrgsView lang={lang} t={dict.dev.orgs} orgs={devOrgs} owners={owners} />
    </>
  );
}
