import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevLibraryView } from "@/components/dev/DevLibraryView";
import { documents } from "@/lib/demo-data";
import { devLibrarySuggestions } from "@/lib/dev-data";
import { devUserById } from "@/lib/dev-projects";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.library.title };
}

export default async function DevLibraryPage() {
  const lang = await getLocale();
  const dict = await getDictionary();

  // «Мои файлы» пользователей — личные, в общий каталог не входят
  const docs = documents
    .filter((d) => d.section !== "mine")
    .map(({ id, title, authors, section, topic, format, lang: l, year, sizeMb, tags }) => ({ id, title, authors, section, topic, format, lang: l, year, sizeMb, tags }));
  const suggestions = devLibrarySuggestions.map((s) => ({ ...s, userName: devUserById(s.user)?.name ?? "—", status: "pending" }));

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.library.title} dict={dict} demo />
      <DevLibraryView lang={lang} t={dict.dev.library} tl={dict.library} docs={docs} suggestions={suggestions} />
    </>
  );
}
