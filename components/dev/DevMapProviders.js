import { projects } from "@/lib/demo-data";
import { withUpdatedLabels } from "@/lib/projects";
import { ProjectsProvider } from "@/lib/projects-store";
import { WorkspaceProvider } from "@/lib/workspace-store";

// MiniMap берёт свои карты-подложки из хранилищ проектов и слоёв — им нужны провайдеры.
export function DevMapProviders({ lang, children }) {
  return (
    <WorkspaceProvider>
      <ProjectsProvider lang={lang} initial={withUpdatedLabels(projects, lang)}>
        {children}
      </ProjectsProvider>
    </WorkspaceProvider>
  );
}
