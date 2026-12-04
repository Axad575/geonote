import { TmaLabels, TmaProvider } from "@/components/tma/TmaProvider";
import { projects, records } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { RecordsProvider } from "@/lib/records-store";
import { WorkspaceProvider } from "@/lib/workspace-store";
import { getDictionary, getLocale } from "../dictionaries";

const NONE = [];

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: { absolute: dict.tma.appTitle, template: `%s · ${dict.tma.appTitle}` } };
}

// Telegram Mini App: те же хранилища, что в веб-версии, но экран телефона —
// без сайдбара, шапку и нижние кнопки рисует Telegram (components/tma/TmaProvider.js).
export default async function TmaLayout({ children }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const demo = !process.env.GN_API_URL;
  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={demo ? withUpdatedLabels(projects, lang) : NONE}>
        <RecordsProvider initial={demo ? records : NONE}>
          <TmaProvider>
            <TmaLabels t={dict.tma} />
            {children}
          </TmaProvider>
        </RecordsProvider>
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
