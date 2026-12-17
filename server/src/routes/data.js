import { cleanId, fail } from "../access.js";
import { publicUser } from "../auth.js";
import { many, one, q, tx } from "../db.js";
import { deleteLayer, deleteProject, deleteRecord, saveLayer, saveProject, saveRecord } from "../entities.js";
import { invitationsOf, workspacesOf } from "./workspaces.js";

// Данные проектов, записей, слоёв и библиотеки хранятся объектом, как их держит фронтенд
// (data jsonb), а поля для прав и связей — колонками. Служебные поля из data убираем.
const strip = (obj, keys) => {
  const out = { ...(obj ?? {}) };
  for (const k of keys) delete out[k];
  return out;
};

// «Изменён 2 часа назад» для фронтенда: { value, unit } для Intl.RelativeTimeFormat
function relative(date) {
  const sec = (new Date(date).getTime() - Date.now()) / 1000;
  const steps = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2592000], ["year", 31536000]];
  let unit = "minute";
  for (const [u, s] of steps) if (Math.abs(sec) >= s) unit = u;
  const size = Object.fromEntries(steps)[unit];
  return { value: Math.round(sec / size), unit };
}

export default async function dataRoutes(app) {
  // Всё, что нужно фронтенду при запуске, одним запросом
  app.get("/bootstrap", async (req) => {
    const user = req.user;
    const workspaces = await workspacesOf(user.id);
    const wsIds = workspaces.map((w) => w.id);
    // Курсор журнала /sync/changes — читается до данных: всё, что ≤ cursor, в ответе уже есть,
    // и сайт дальше спрашивает только изменения после него (автообновление)
    const cursor = Number((await one(`SELECT coalesce(max(seq), 0) AS top FROM sync_changes`)).top);
    const [projects, records, layers, docs, suggestions, state, invitations] = await Promise.all([
      many(`SELECT id, workspace_id, data, updated_at FROM projects WHERE workspace_id = ANY($1) ORDER BY created_at DESC`, [wsIds]),
      many(`SELECT id, project_id, data, updated_at FROM records WHERE workspace_id = ANY($1) ORDER BY created_at DESC`, [wsIds]),
      many(
        `SELECT l.id, l.project_id, l.scope, l.data, u.email AS author FROM map_layers l JOIN users u ON u.id = l.owner_id
         WHERE (l.scope = 'project' AND l.workspace_id = ANY($1)) OR (l.scope = 'personal' AND l.owner_id = $2)
         ORDER BY l.created_at DESC`,
        [wsIds, user.id]
      ),
      many(`SELECT id, data FROM library_docs WHERE owner_id = $1 ORDER BY created_at DESC`, [user.id]),
      many(`SELECT id, status, data FROM library_suggestions WHERE user_id = $1 ORDER BY created_at DESC`, [user.id]),
      one(`SELECT data FROM user_state WHERE user_id = $1`, [user.id]),
      invitationsOf(user.email),
    ]);
    return {
      cursor,
      user: publicUser(user),
      workspaces,
      invitations,
      projects: projects.map((p) => ({ ...p.data, id: p.id, workspace: p.workspace_id, updated: relative(p.updated_at) })),
      records: records.map((r) => ({ ...r.data, id: r.id, project: r.project_id, updatedAt: r.updated_at })),
      layers: layers.map((l) => ({ ...l.data, id: l.id, project: l.project_id, scope: l.scope, author: l.author })),
      library: {
        mine: docs.map((d) => ({ ...d.data, id: d.id, author: user.email })),
        suggestions: suggestions.map((s) => ({ ...s.data, id: s.id, status: s.status })),
        state: state?.data ?? {},
      },
    };
  });

  // ---------- Проекты, записи, слои карты ----------
  // Логика — в entities.js (общая с /sync/push). Здесь — без проверки версии.

  app.put("/projects/:id", async (req) => tx((c) => saveProject(c, req.user, req.params.id, req.body)));

  app.delete("/projects/:id", async (req) => {
    await tx((c) => deleteProject(c, req.user, req.params.id));
    return { ok: true };
  });

  // ?create=1 — новая запись; если номер занят, сервер выдаёт следующий и возвращает его в id
  app.put("/records/:id", async (req) =>
    tx((c) => saveRecord(c, req.user, req.params.id, req.body, { create: req.query.create === "1" }))
  );

  app.delete("/records/:id", async (req) => {
    await tx((c) => deleteRecord(c, req.user, req.params.id, req.query.project));
    return { ok: true };
  });

  app.put("/layers/:id", async (req) => tx((c) => saveLayer(c, req.user, req.params.id, req.body ?? {})));

  app.delete("/layers/:id", async (req) => {
    await tx((c) => deleteLayer(c, req.user, req.params.id));
    return { ok: true };
  });

  // ---------- Библиотека ----------

  app.put("/library/:id", async (req) => {
    const id = cleanId(req.params.id);
    const existing = await one(`SELECT owner_id FROM library_docs WHERE id = $1`, [id]);
    if (existing && existing.owner_id !== req.user.id) fail(404, "doc_not_found");
    const data = strip(req.body, ["id", "author"]);
    await q(
      `INSERT INTO library_docs (id, owner_id, data) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [id, req.user.id, data]
    );
    return { id };
  });

  app.delete("/library/:id", async (req) => {
    await q(`DELETE FROM library_docs WHERE id = $1 AND owner_id = $2`, [cleanId(req.params.id), req.user.id]);
    return { ok: true };
  });

  app.put("/library/suggestions/:id", async (req) => {
    const id = cleanId(req.params.id);
    const data = strip(req.body, ["id", "status"]);
    await q(
      `INSERT INTO library_suggestions (id, user_id, data) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data WHERE library_suggestions.user_id = $2`,
      [id, req.user.id, data]
    );
    return { id };
  });

  app.delete("/library/suggestions/:id", async (req) => {
    await q(`DELETE FROM library_suggestions WHERE id = $1 AND user_id = $2`, [cleanId(req.params.id), req.user.id]);
    return { ok: true };
  });

  // Личное состояние (избранное, офлайн) — сливается с сохранённым
  app.patch("/me/state", async (req) => {
    const patch = req.body && typeof req.body === "object" ? req.body : {};
    await q(
      `INSERT INTO user_state (user_id, data) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET data = user_state.data || EXCLUDED.data, updated_at = now()`,
      [req.user.id, patch]
    );
    return { ok: true };
  });
}
