import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevUsersLive } from "@/components/dev/DevLive";
import { UsersView } from "@/components/dev/UsersView";
import { devOrgs, devUsers } from "@/lib/dev-data";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.users.title };
}

export default async function DevUsersPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={dict.dev.users.title} dict={dict} />
        <DevUsersLive lang={lang} t={dict.dev.users} tl={dict.dev.live} />
      </>
    );
  }

  // «2 часа назад» и названия организаций готовим на сервере
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const users = devUsers.map((u) => ({ ...u, seenLabel: rtf.format(u.seen.value, u.seen.unit) }));
  const orgs = Object.fromEntries(
    devOrgs.filter((o) => o.status !== "deleted").map((o) => [o.id, o.name ?? dict.dev.orgs.personal])
  );

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.users.title} dict={dict} />
      <UsersView lang={lang} t={dict.dev.users} users={users} orgs={orgs} />
    </>
  );
}
