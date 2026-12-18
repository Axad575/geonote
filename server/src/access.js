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

// Членство активного участника: { role, suspended } или null
async function memberOf(userId, wsId) {
  if (!wsId) return null;
  return one(
    `SELECT m.role, w.suspended_at IS NOT NULL AS suspended FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.status = 'active'`,
    [wsId, userId]
  );
}

// Действующая роль или null. В приостановленной организации все — только читатели
export async function roleIn(userId, wsId) {
  const m = await memberOf(userId, wsId);
  return m ? (m.suspended ? "viewer" : m.role) : null;
}

export async function requireRole(userId, wsId, roles) {
  const m = await memberOf(userId, wsId);
  if (!m) fail(404, "workspace_not_found");
  if (!roles.includes(m.role)) fail(403, "forbidden");
  if (m.suspended) fail(403, "workspace_suspended");
  return m.role;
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
