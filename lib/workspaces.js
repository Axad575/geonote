// Рабочие пространства (личное и организации) — общие помощники, без React.
import { fill } from "./i18n/fill";
import { localText } from "./records";

export const DEMO_ORG = "org-demo";
export const ROLES = ["owner", "admin", "member", "viewer"];
export const INVITABLE_ROLES = ["admin", "member", "viewer"];

// Проекты без поля workspace (созданные до пространств) считаем проектами демо-организации
export const projectWorkspace = (p) => p.workspace ?? DEMO_ORG;

// Название пространства: у личного — из словаря, у организации — своё
export function workspaceName(ws, tw, lang) {
  if (!ws) return "—";
  if (ws.kind === "personal") return tw.personal;
  return localText(ws.name, lang) || tw.untitled;
}

export const myMember = (ws, me) => ws?.members.find((m) => m.id === me);
// Приостановленная организация (ws.suspended, режим сервера) — всем только чтение
export const myRole = (ws, me) => (ws?.suspended ? "viewer" : myMember(ws, me)?.role ?? "viewer");
export const canManage = (ws, me) => ["owner", "admin"].includes(myRole(ws, me));
export const activeMembers = (ws) => (ws?.members ?? []).filter((m) => m.status === "active");

// Имя участника: демо-участники — номера ([участник 2]), приглашённые по email — их адрес
export function memberName(id, tm) {
  if (id == null || id === "") return "—";
  return typeof id === "number" ? fill(tm.placeholderName, { n: id }) : String(id);
}
