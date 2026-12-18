import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DevTopbar } from "@/components/dev/DevTopbar";
import { DevProjectView } from "@/components/dev/DevProjectView";
import { DevProjectLive } from "@/components/dev/DevLive";
import { DevMapProviders } from "@/components/dev/DevMapProviders";
import { demoMapLayers, projects, records } from "@/lib/demo-data";
import { devMemberUser, devProjectOrg } from "@/lib/dev-data";
import { devMemberName, devOrgName, devUserById } from "@/lib/dev-projects";
import { DEMO_TODAY, progressOf, projectDescription, projectName, updatedLabel } from "@/lib/projects";
import { localText, rockText, shortDate } from "@/lib/records";
import { getDictionary, getLocale } from "../../../../dictionaries";

export async function generateStaticParams() {
  return projects.map((p) => ({ id: p.id }));
}

export async function generateMetadata() {
  const dict = await getDictionary();
  return { title: dict.dev.projects.title };
}

const sizeLabel = (kb, units, lang) => {
  const n = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  return kb >= 1024 ? `${n.format(kb / 1024)} ${units.mb}` : `${n.format(kb)} ${units.kb}`;
};

// Данные проекта на нужном языке — всё готовится здесь, клиенту уходит только нужное
async function DevProjectBody({ id, lang, dict }) {
  if (process.env.GN_API_URL) {
    const { dev, projects: tp, project, records: tr, map, home } = dict;
    return (
      <DevMapProviders lang={lang} live>
        <DevProjectLive
          id={id}
          lang={lang}
          dict={{
            dev: { projects: dev.projects, live: dev.live, orgs: { personal: dev.orgs.personal } },
            projects: tp,
            project,
            records: tr,
            map,
            home: { recordTypesShort: home.recordTypesShort },
          }}
        />
      </DevMapProviders>
    );
  }
  const p = projects.find((x) => x.id === id);
  if (!p) notFound();
  const tpr = dict.project;
  const own = records.filter((r) => r.project === id);

  const data = {
    id: p.id,
    name: projectName(p, dict.home.projectName),
    description: projectDescription(p, dict.projects.description),
    org: devProjectOrg[p.id],
    orgName: devOrgName(devProjectOrg[p.id], dict),
    status: p.status,
    priority: p.priority,
    category: p.category,
    start: p.start,
    end: p.end,
    budget: p.budget,
    area: p.area ?? null,
    updatedLabel: updatedLabel(p, lang),
    tasks: { done: p.tasks.done, total: p.tasks.total },
    progress: progressOf(p),
    stats: {
      stations: p.stations,
      measures: p.measures,
      samples: own.reduce((s, r) => s + (r.samples?.length ?? 0), 0),
    },
    members: p.members.map((m) => {
      const u = devUserById(devMemberUser[m.id]);
      return { id: m.id, role: m.role, name: u?.name ?? "—", email: u?.email ?? "" };
    }),
    taskList: p.taskList.map((x) => ({
      id: x.id,
      title: localText(x.title, lang),
      assignee: x.assignee == null ? "—" : devMemberName(x.assignee),
      due: x.due,
      status: x.status,
      overdue: x.status !== "done" && x.due < DEMO_TODAY,
    })),
    files: p.files.map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      sizeLabel: sizeLabel(f.sizeKb, tpr.units, lang),
      author: f.author == null ? "—" : devMemberName(f.author),
      at: f.at,
    })),
    records: own.map((r) => ({
      id: r.id,
      type: r.type,
      coords: r.coords ?? null,
      measurements: r.measurements ?? [],
      samples: r.samples?.length ?? 0,
      photos: r.photos?.length ?? 0,
      draft: Boolean(r.draft),
      dateLabel: shortDate(r.date),
      rock: rockText(r, dict.records, lang),
      place: localText(r.place, lang),
      author: devMemberName(r.author),
    })),
    layers: demoMapLayers.filter((l) => l.project === id),
  };

  return (
    <DevMapProviders lang={lang}>
      <DevProjectView
        lang={lang}
        p={data}
        t={dict.dev.projects}
        tp={dict.projects}
        tpr={tpr}
        td={dict.dev.projects}
        types={dict.home.recordTypesShort}
        tmap={dict.map}
      />
    </DevMapProviders>
  );
}

export default async function DevProjectPage({ params }) {
  const lang = await getLocale();
  const dict = await getDictionary();

  return (
    <>
      <DevTopbar lang={lang} title={dict.dev.projects.title} dict={dict} />
      <Suspense fallback={<p className="m-0 p-4 text-muted">{dict.project.loading}</p>}>
        {params.then(({ id }) => (
          <DevProjectBody id={id} lang={lang} dict={dict} />
        ))}
      </Suspense>
    </>
  );
}
