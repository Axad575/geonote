import { Suspense } from "react";
import { AccessNoticeSlot } from "@/components/app/AccessNoticeSlot";
import { Sidebar } from "@/components/app/Sidebar";
import { projects, records } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { RecordsProvider } from "@/lib/records-store";
import { WorkspaceProvider } from "@/lib/workspace-store";
import { getDictionary, getLocale } from "../dictionaries";

// В режиме сервера (GN_API_URL) данные приходят из API, демо-данных нет
const NONE = [];

// Каркас приложения: сайдбар слева, справа страница (шапка + содержимое).
export default async function AppLayout({ children }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const demo = !process.env.GN_API_URL;

  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={demo ? withUpdatedLabels(projects, lang) : NONE}>
        <RecordsProvider initial={demo ? records : NONE}>
          <div className="flex flex-1 min-h-dvh">
            <Sidebar lang={lang} t={dict.nav} tw={dict.workspaces} />
            <div className="flex min-w-0 flex-1 flex-col">{children}</div>
          </div>
          {!demo && (
            <Suspense fallback={null}>
              <AccessNoticeSlot lang={lang} t={dict.access} />
            </Suspense>
          )}
        </RecordsProvider>
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
