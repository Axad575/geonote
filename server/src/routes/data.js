import { cleanId, fail, projectWorkspace, requireWrite, roleIn } from "../access.js";
import { publicUser } from "../auth.js";
import { many, one, q } from "../db.js";
import { invitationsOf, workspacesOf } from "./workspaces.js";

// Данные проектов, записей, слоёв и библиотеки хранятся объектом, как их держит фронтенд
// (data jsonb), а поля для прав и связей — колонками. Служебные поля из data убираем.
const strip = (obj, keys) => {
  const out = { ...(obj ?? {}) };
  for (const k of keys) delete out[k];
  return out;
};

function coordsOf(r) {
  const lat = Number(r?.coords?.lat);
  const lon = Number(r?.coords?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : [null, null];
}

// «Изменён 2 часа назад» для фронтенда: { value, unit } для Intl.RelativeTimeFormat
function relative(date) {
  const sec = (new Date(date).getTime() - Date.now()) / 1000;
  const steps = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2592000], ["year", 31536000]];
  let unit = "minute";
  for (const [u, s] of steps) if (Math.abs(sec) >= s) unit = u;
  const size = Object.fromEntries(steps)[unit];
  return { value: Math.round(sec / size), unit };
}

const recordNumber = (id) => Number(/GN-(\d+)/.exec(id)?.[1] ?? 0);

export default async function dataRoutes(app) {
  // Всё, что нужно фронтенду при запуске, одним запросом
  app.get("/bootstrap", async (req) => {
    const user = req.user;
    const workspaces = await workspacesOf(user.id);
    const wsIds = workspaces.map((w) => w.id);
    const [projects, records, layers, docs, suggestions, state, invitations] = await Promise.all([
      many(`SELECT id, workspace_id, data, updated_at FROM projects WHERE workspace_id = ANY($1) ORDER BY created_at DESC`, [wsIds]),
      many(`SELECT id, project_id, data FROM records WHERE workspace_id = ANY($1) ORDER BY created_at DESC`, [wsIds]),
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
      user: publicUser(user),
      workspaces,
      invitations,
      projects: projects.map((p) => ({ ...p.data, id: p.id, workspace: p.workspace_id, updated: relative(p.updated_at) })),
      records: records.map((r) => ({ ...r.data, id: r.id, project: r.project_id })),
      layers: layers.map((l) => ({ ...l.data, id: l.id, project: l.project_id, scope: l.scope, author: l.author })),
      library: {
        mine: docs.map((d) => ({ ...d.data, id: d.id, author: user.email })),
        suggestions: suggestions.map((s) => ({ ...s.data, id: s.id, status: s.status })),
        state: state?.data ?? {},
      },
    };
  });

  // ---------- Проекты ----------

  app.put("/projects/:id", async (req) => {
    const id = cleanId(req.params.id);
    const existing = await one(`SELECT workspace_id FROM projects WHERE id = $1`, [id]);
    // Проект не переносится между пространствами — пространство берём из базы
    const wsId = existing?.workspace_id ?? cleanId(req.body?.workspace);
    await requireWrite(req.user.id, wsId);
    const data = strip(req.body, ["id", "workspace", "updatedLabel"]);
    if (existing) {
      await q(`UPDATE projects SET data = $2, updated_at = now(), version = version + 1 WHERE id = $1`, [id, data]);
    } else {
      await q(`INSERT INTO projects (id, workspace_id, data, created_by) VALUES ($1, $2, $3, $4)`, [id, wsId, data, req.user.id]);
    }
    return { id };
  });

  app.delete("/projects/:id", async (req) => {
    const id = cleanId(req.params.id);
    const p = await one(`SELECT workspace_id FROM projects WHERE id = $1`, [id]);
    if (!p) return { ok: true };
    await requireWrite(req.user.id, p.workspace_id);
    await q(`DELETE FROM projects WHERE id = $1`, [id]); // записи и слои проекта — каскадом
    return { ok: true };
  });

  // ---------- Записи ----------
  // ?create=1 — новая запись. Если номер в пространстве уже занят (другой участник успел
  // раньше), сервер выдаёт следующий свободный и возвращает его в id.

  app.put("/records/:id", async (req) => {
    let id = cleanId(req.params.id);
    const create = req.query.create === "1";
    const projectId = cleanId(req.body?.project);
    const wsId = await projectWorkspace(projectId);
    await requireWrite(req.user.id, wsId);
    const data = strip(req.body, ["id", "project"]);
    const [lat, lon] = coordsOf(data);
    const exists = await one(`SELECT 1 FROM records WHERE workspace_id = $1 AND id = $2`, [wsId, id]);

    if (exists && !create) {
      await q(
        `UPDATE records SET project_id = $3, lat = $4, lon = $5, data = $6, updated_at = now(), version = version + 1
         WHERE workspace_id = $1 AND id = $2`,
        [wsId, id, projectId, lat, lon, data]
      );
      return { id };
    }
    if (exists) {
      const ids = await many(`SELECT id FROM records WHERE workspace_id = $1`, [wsId]);
      const max = ids.reduce((m, r) => Math.max(m, recordNumber(r.id)), 0);
      id = `GN-${String(max + 1).padStart(4, "0")}`;
    }
    await q(
      `INSERT INTO records (workspace_id, id, project_id, lat, lon, data, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [wsId, id, projectId, lat, lon, data, req.user.id]
    );
    return { id };
  });

  app.delete("/records/:id", async (req) => {
    const id = cleanId(req.params.id);
    const wsId = await projectWorkspace(cleanId(req.query.project));
    await requireWrite(req.user.id, wsId);
    await q(`DELETE FROM records WHERE workspace_id = $1 AND id = $2`, [wsId, id]);
    return { ok: true };
  });

  // ---------- Слои карты ----------

  async function checkLayer(user, existing, body) {
    if (existing) {
      if (existing.scope === "personal") {
        if (existing.owner_id !== user.id) fail(404, "layer_not_found");
      } else await requireWrite(user.id, existing.workspace_id);
    }
    if (body.scope === "personal") return { scope: "personal", wsId: null, projectId: null };
    const projectId = cleanId(body.project);
    const wsId = await projectWorkspace(projectId);
    await requireWrite(user.id, wsId);
    return { scope: "project", wsId, projectId };
  }

  app.put("/layers/:id", async (req) => {
    const id = cleanId(req.params.id);
    const existing = await one(`SELECT * FROM map_layers WHERE id = $1`, [id]);
    const { scope, wsId, projectId } = await checkLayer(req.user, existing, req.body ?? {});
    const data = strip(req.body, ["id", "project", "scope", "author"]);
    if (existing) {
      await q(`UPDATE map_layers SET scope = $2, workspace_id = $3, project_id = $4, data = $5, updated_at = now() WHERE id = $1`, [
        id,
        scope,
        wsId,
        projectId,
        data,
      ]);
    } else {
      await q(`INSERT INTO map_layers (id, scope, workspace_id, project_id, owner_id, data) VALUES ($1, $2, $3, $4, $5, $6)`, [
        id,
        scope,
        wsId,
        projectId,
        req.user.id,
        data,
      ]);
    }
    return { id };
  });

  app.delete("/layers/:id", async (req) => {
    const id = cleanId(req.params.id);
    const l = await one(`SELECT * FROM map_layers WHERE id = $1`, [id]);
    if (!l) return { ok: true };
    if (l.scope === "personal" ? l.owner_id !== req.user.id : !(await roleIn(req.user.id, l.workspace_id))) fail(404, "layer_not_found");
    if (l.scope !== "personal") await requireWrite(req.user.id, l.workspace_id);
    await q(`DELETE FROM map_layers WHERE id = $1`, [id]);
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
