import { one } from "./db.js";

// Ошибка с HTTP-статусом и кодом — обработчик в app.js превращает её в ответ
export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const fail = (status, code, message) => {
  throw new HttpError(status, code, message);
};

export const WRITE_ROLES = ["owner", "admin", "member"];
export const MANAGE_ROLES = ["owner", "admin"];

// Роль активного участника в пространстве или null
export async function roleIn(userId, wsId) {
  if (!wsId) return null;
  const r = await one(`SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 AND status = 'active'`, [wsId, userId]);
  return r?.role ?? null;
}

export async function requireRole(userId, wsId, roles) {
  const role = await roleIn(userId, wsId);
  if (!role) fail(404, "workspace_not_found");
  if (!roles.includes(role)) fail(403, "forbidden");
  return role;
}

export const requireWrite = (userId, wsId) => requireRole(userId, wsId, WRITE_ROLES);
export const requireManage = (userId, wsId) => requireRole(userId, wsId, MANAGE_ROLES);

// Пространство проекта (проверяет, что проект существует)
export async function projectWorkspace(projectId) {
  const p = await one(`SELECT workspace_id FROM projects WHERE id = $1`, [String(projectId ?? "")]);
  if (!p) fail(404, "project_not_found");
  return p.workspace_id;
}

// id из адреса: короткая строка без пробелов и слэшей
export function cleanId(id) {
  const s = String(id ?? "");
  if (!/^[\w.:-]{1,100}$/.test(s)) fail(400, "bad_id");
  return s;
}
