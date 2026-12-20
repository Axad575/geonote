import { cleanId, fail, HttpError } from "../access.js";
import { many, one, q, tx } from "../db.js";
import {
  ConflictError,
  deleteLayer,
  deleteProject,
  deleteRecord,
  layerView,
  projectView,
  recordView,
  saveLayer,
  saveProject,
  saveRecord,
} from "../entities.js";
import { unreadTickets } from "./tickets.js";
import { workspacesOf } from "./workspaces.js";

// Синхронизация офлайн-клиентов.
//
// GET /v1/sync/changes?since=<seq>[&limit=200][&workspace=<id>]
//   Что изменилось после seq: по каждому объекту — только последнее состояние.
//   { cursor, more, workspaces, changes: [{ seq, entity, op, id, workspace, version, data? }] }
//   Клиент сохраняет cursor и в следующий раз спрашивает since=cursor; пока more — сразу ещё раз.
//   workspaces — пространства пользователя целиком: данные пространств, которых в списке
//   больше нет, клиент удаляет у себя; для нового пространства — since=0&workspace=<id>.
//
// POST /v1/sync/push  { clientId, ops: [{ opId, entity, op, id, data?, baseVersion?, create? }] }
//   entity: project | record | layer; op: upsert | delete. Для удаления записи — data.project.
//   Каждая операция — отдельно, по порядку: { results: [{ opId, status, ... }] }
//     ok       — { id, version } (id записи может смениться, если номер был занят)
//     conflict — { current } — объект изменён на сервере после baseVersion; клиент решает сам
//     error    — { error } — нет прав, нет проекта и т. п.; повторять бесполезно
//   Повтор того же opId (ответ потерялся) возвращает прежний результат и ничего не делает.

const MAX_OPS = 100;
const ENTITIES = ["project", "record", "layer"];

export default async function syncRoutes(app) {
  app.get("/sync/changes", async (req) => {
    const user = req.user;
    const since = Math.max(0, Number.parseInt(req.query.since ?? "0", 10) || 0);
    const limit = Math.min(1000, Math.max(1, Number.parseInt(req.query.limit ?? "200", 10) || 200));
    const workspaces = await workspacesOf(user.id);
    let wsIds = workspaces.map((w) => w.id);
    const only = req.query.workspace ? cleanId(req.query.workspace) : null;
    if (only) {
      if (!wsIds.includes(only)) fail(404, "workspace_not_found");
      wsIds = [only];
    }

    // Граница читается первой: всё, что ≤ top, уже закоммичено (триггер журнала пишет
    // под общей блокировкой, поэтому порядок seq совпадает с порядком коммитов)
    const top = Number((await one(`SELECT coalesce(max(seq), 0) AS top FROM sync_changes`)).top);

    const rows = await many(
      `WITH vis AS (
         SELECT * FROM sync_changes
         WHERE seq > $1 AND seq <= $2
           AND (workspace_id = ANY($3) OR ($5::boolean AND workspace_id IS NULL AND owner_id = $4))
       ), latest AS (
         SELECT DISTINCT ON (entity, CASE WHEN entity = 'record' THEN workspace_id END, entity_id) *
         FROM vis ORDER BY entity, CASE WHEN entity = 'record' THEN workspace_id END, entity_id, seq DESC
       )
       SELECT c.seq, c.entity, c.entity_id, c.workspace_id AS change_ws, c.op, c.version AS change_version,
              to_jsonb(p) AS p, to_jsonb(r) AS r, to_jsonb(l) || jsonb_build_object('author', u.email) AS l
       FROM latest c
       LEFT JOIN projects p ON c.entity = 'project' AND c.op = 'upsert' AND p.id = c.entity_id
       LEFT JOIN records r ON c.entity = 'record' AND c.op = 'upsert' AND r.workspace_id = c.workspace_id AND r.id = c.entity_id
       LEFT JOIN map_layers l ON c.entity = 'layer' AND c.op = 'upsert' AND l.id = c.entity_id
       LEFT JOIN users u ON u.id = l.owner_id
       ORDER BY c.seq
       LIMIT $6`,
      [since, top, wsIds, user.id, !only, limit + 1]
    );

    const more = rows.length > limit;
    const page = more ? rows.slice(0, limit) : rows;
    const changes = page.map((c) => {
      const row = c.p ?? c.r ?? c.l;
      const base = { seq: Number(c.seq), entity: c.entity, id: c.entity_id, workspace: c.change_ws };
      // Объекта уже нет (удалён позже, чем записано в журнале) — тоже удаление
      if (c.op === "delete" || !row) return { ...base, op: "delete", version: c.change_version };
      const data = c.entity === "project" ? projectView(row) : c.entity === "record" ? recordView(row) : layerView(row);
      return { ...base, op: "upsert", version: row.version, data };
    });
    const cursor = more ? changes[changes.length - 1].seq : Math.max(top, since);
    // unreadTickets — непрочитанные ответы поддержки (счётчик в меню сайта)
    return { cursor, more, workspaces, changes, unreadTickets: await unreadTickets(user.id) };
  });

  app.post("/sync/push", async (req) => {
    const user = req.user;
    const clientId = String(req.body?.clientId ?? "").slice(0, 100);
    const ops = req.body?.ops;
    if (!Array.isArray(ops)) fail(400, "bad_request", "ops: ожидается массив");
    if (ops.length > MAX_OPS) fail(400, "too_many_ops", `не больше ${MAX_OPS} операций за раз`);

    const results = [];
    for (const op of ops) results.push(await applyOp(req, user, clientId, op));

    // Старые ответы на повторы больше не нужны
    if (Math.random() < 0.02) await q(`DELETE FROM sync_ops WHERE created_at < now() - interval '30 days'`).catch(() => {});
    return { results };
  });
}

async function applyOp(req, user, clientId, op) {
  const opId = String(op?.opId ?? "").slice(0, 100);
  if (!opId) return { opId, status: "error", error: "no_op_id" };

  const done = await one(`SELECT result FROM sync_ops WHERE user_id = $1 AND op_id = $2`, [user.id, opId]);
  if (done) return done.result;

  try {
    if (!ENTITIES.includes(op.entity)) fail(400, "bad_entity");
    if (op.op !== "upsert" && op.op !== "delete") fail(400, "bad_op");
    const data = op.data && typeof op.data === "object" ? op.data : {};
    const opts = { baseVersion: op.baseVersion ?? null, create: Boolean(op.create) };

    return await tx(async (c) => {
      await c.query(`SELECT set_config('geonote.user', $1, true), set_config('geonote.client', $2, true)`, [user.id, clientId]);
      let res;
      if (op.entity === "project") {
        res = op.op === "delete" ? await deleteProject(c, user, op.id, opts) : await saveProject(c, user, op.id, data, opts);
      } else if (op.entity === "record") {
        res = op.op === "delete" ? await deleteRecord(c, user, op.id, data.project, opts) : await saveRecord(c, user, op.id, data, opts);
      } else {
        res = op.op === "delete" ? await deleteLayer(c, user, op.id, opts) : await saveLayer(c, user, op.id, data, opts);
      }
      const result = { opId, status: "ok", ...res };
      await c.query(`INSERT INTO sync_ops (user_id, op_id, result) VALUES ($1, $2, $3)`, [user.id, opId, result]);
      return result;
    });
  } catch (e) {
    if (e instanceof ConflictError) return { opId, status: "conflict", current: e.current };
    if (e instanceof HttpError) return { opId, status: "error", error: e.code };
    req.log.error(e);
    return { opId, status: "error", error: "internal" };
  }
}
