import { Sidebar } from "@/components/app/Sidebar";
import { projects, records } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { RecordsProvider } from "@/lib/records-store";
import { WorkspaceProvider } from "@/lib/workspace-store";
import { getDictionary, getLocale } from "../dictionaries";

// Каркас приложения: сайдбар слева, справа страница (шапка + содержимое).
export default async function AppLayout({ children }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={withUpdatedLabels(projects, lang)}>
        <RecordsProvider initial={records}>
          <div className="flex flex-1 min-h-dvh">
            <Sidebar lang={lang} t={dict.nav} tw={dict.workspaces} />
            <div className="flex min-w-0 flex-1 flex-col">{children}</div>
          </div>
        </RecordsProvider>
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
