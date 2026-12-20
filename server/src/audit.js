import { fail } from "./access.js";

// Журнал действий разработчиков. Пишется в транзакции самого действия (c — её клиент):
// нет записи в журнале — нет и действия.
export const audit = (c, actor, { action, entity, id, label, reason = "", data = {} }) =>
  c.query(
    `INSERT INTO audit_log (actor_id, actor_email, action, entity, entity_id, label, reason, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [actor.id, actor.email, action, entity, String(id), label, reason, data]
  );

// Причина из тела запроса
export function reasonOf(req, required = true) {
  const s = String(req.body?.reason ?? "").trim().slice(0, 500);
  if (required && s.length < 3) fail(400, "reason_required");
  return s;
}

// Все маршруты /admin/*: только роль developer и только свой сеанс, не «войти как»
export async function requireDeveloper(req) {
  if (req.user?.role !== "developer" || req.user.impersonated_by) fail(403, "forbidden");
}
