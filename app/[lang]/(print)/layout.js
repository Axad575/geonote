import { projects, records } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { RecordsProvider } from "@/lib/records-store";
import { WorkspaceProvider } from "@/lib/workspace-store";
import { getLocale } from "../dictionaries";

const NONE = [];

// Печатные документы: те же хранилища, что в приложении, но без сайдбара и шапки
export default async function PrintLayout({ children }) {
  const lang = await getLocale();
  const demo = !process.env.GN_API_URL;
  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={demo ? withUpdatedLabels(projects, lang) : NONE}>
        <RecordsProvider initial={demo ? records : NONE}>{children}</RecordsProvider>
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
