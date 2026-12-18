import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevMapsView } from "@/components/dev/DevMapsView";
import { DevMapProviders } from "@/components/dev/DevMapProviders";
import { demoMapLayers, projects, records } from "@/lib/demo-data";
import { devCustomMaps, devProjectOrg } from "@/lib/dev-data";
import { devMemberName, devOrgName } from "@/lib/dev-projects";
import { projectName } from "@/lib/projects";
import { getDictionary, getLocale } from "../../../dictionaries";

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.maps.title };
}

export default async function DevMapsPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const pname = (id) => {
    const p = projects.find((x) => x.id === id);
    return p ? projectName(p, dict.home.projectName) : "—";
  };
  const oname = (pid) => devOrgName(devProjectOrg[pid], dict);

  const points = records
    .filter((r) => r.coords)
    .map((r) => ({ id: r.id, type: r.type, coords: r.coords, measurements: r.measurements ?? [], project: r.project, projectName: pname(r.project), orgName: oname(r.project) }));
  const layers = demoMapLayers.map((l) => ({ ...l, projectName: pname(l.project), orgName: oname(l.project), authorName: devMemberName(l.author) }));
  const maps = devCustomMaps.map((m) => ({ ...m, projectName: m.project ? pname(m.project) : null, authorName: devMemberName(m.author) }));
  const projectOptions = Object.fromEntries(projects.map((p) => [p.id, `${projectName(p, dict.home.projectName)} · ${oname(p.id)}`]));

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.maps.title} dict={dict} demo />
      <DevMapProviders lang={lang}>
        <DevMapsView lang={lang} t={dict.dev.maps} tmap={dict.map} points={points} layers={layers} maps={maps} projects={projectOptions} />
      </DevMapProviders>
    </>
  );
}
