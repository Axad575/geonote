import { projects } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { WorkspaceProvider } from "@/lib/workspace-store";

const NONE = [];

// MiniMap берёт свои карты-подложки из хранилищ проектов и слоёв — им нужны провайдеры.
export function DevMapProviders({ lang, live = false, children }) {
  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={live ? NONE : withUpdatedLabels(projects, lang)}>
        {children}
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
