// Проекты всей системы для консоли разработчика — подготовка на сервере.
import { projects, records } from "./demo-data";
import { devMemberUser, devOrgs, devProjectOrg, devUsers } from "./dev-data";
import { progressOf, projectName, updatedLabel } from "./projects";

export const devUserById = (id) => devUsers.find((u) => u.id === id);
export const devOrgName = (id, dict) => {
  const o = devOrgs.find((x) => x.id === id);
  return o ? o.name ?? dict.dev.orgs.personal : "—";
};
// Участник демо-команды (число) → имя пользователя системы
export const devMemberName = (memberId) => devUserById(devMemberUser[memberId])?.name ?? "—";

export function devProjectRows(lang, dict) {
  return projects.map((p) => {
    const lead = p.members.find((m) => m.role === "lead");
    return {
      id: p.id,
      name: projectName(p, dict.home.projectName),
      category: p.category,
      status: p.status,
      org: devProjectOrg[p.id],
      orgName: devOrgName(devProjectOrg[p.id], dict),
      lead: lead ? devMemberName(lead.id) : "—",
      records: records.filter((r) => r.project === p.id).length,
      members: p.members.length,
      tasks: { done: p.tasks.done, total: p.tasks.total },
      progress: progressOf(p),
      updatedLabel: updatedLabel(p, lang),
    };
  });
}

// Организации, у которых есть проекты — для фильтра
export function devProjectOrgOptions(dict) {
  return Object.fromEntries([...new Set(Object.values(devProjectOrg))].map((id) => [id, devOrgName(id, dict)]));
}
