import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevLibraryDemo } from "@/components/dev/DevLibraryView";
import { DevLibraryLive } from "@/components/dev/DevSupportLive";
import { documents } from "@/lib/demo-data";
import { devLibrarySuggestions } from "@/lib/dev-data";
import { devUserById } from "@/lib/dev-projects";
import { libraryDict } from "@/lib/library-dict";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.library.title };
}

export default async function DevLibraryPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  if (process.env.GN_API_URL) {
    return (
      <>
        <DevTopbar lang={lang} title={dict.dev.library.title} dict={dict} />
        <DevLibraryLive lang={lang} t={dict.dev.library} tLib={libraryDict(dict.library)} tl={dict.dev.live} />
      </>
    );
  }

  // «Мои файлы» пользователей — личные, в общий каталог не входят
  const docs = documents
    .filter((d) => d.section !== "mine")
    .map(({ id, title, authors, section, topic, format, lang: l, year, sizeMb, tags }) => ({ id, title, authors, section, topic, format, lang: l, year, sizeMb, tags }));
  const suggestions = devLibrarySuggestions.map((s) => ({ ...s, userName: devUserById(s.user)?.name ?? "—", createdAt: s.at, status: "review" }));

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.library.title} dict={dict} />
      <DevLibraryDemo lang={lang} t={dict.dev.library} tl={dict.library} docs={docs} suggestions={suggestions} />
    </>
  );
}
