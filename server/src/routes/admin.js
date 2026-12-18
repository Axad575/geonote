import { statfs } from "node:fs/promises";
import { totalmem, freemem, uptime as osUptime } from "node:os";
import { cleanId, fail } from "../access.js";
import { createSession, roleForEmail } from "../auth.js";
import { config } from "../config.js";
import { many, one, tx } from "../db.js";
import { layerView, projectView, recordView } from "../entities.js";
import { recentErrors } from "../errors-log.js";

// Консоль разработчика. Только роль developer. Каждое действие пишется в audit_log
// в той же транзакции: нет записи в журнале — нет и действия.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMIT = 1000;
const IMPERSONATE_MINUTES = 60;
// Границы суток на графиках
const TZ = "Asia/Tashkent";

const userId = (req) => (UUID.test(req.params.id) ? req.params.id : fail(404, "user_not_found"));

function reasonOf(req, required = true) {
  const s = String(req.body?.reason ?? "").trim().slice(0, 500);
  if (required && s.length < 3) fail(400, "reason_required");
  return s;
}

const audit = (c, actor, { action, entity, id, label, reason = "", data = {} }) =>
  c.query(
    `INSERT INTO audit_log (actor_id, actor_email, action, entity, entity_id, label, reason, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [actor.id, actor.email, action, entity, id, label, reason, data]
  );

async function lockUser(c, id) {
  const u = (await c.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!u) fail(404, "user_not_found");
  return u;
}

// Сеансы пользователя и сеансы «войти как», которые он открыл
const dropSessions = (c, id) => c.query(`DELETE FROM sessions WHERE user_id = $1 OR impersonated_by = $1`, [id]);

const orgLabel = (name) => (typeof name === "string" ? name : name?.ru ?? name?.en ?? name?.uz ?? "");

const daily = (table, days) =>
  many(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day, count(t.created_at)::int AS n
     FROM generate_series((now() AT TIME ZONE '${TZ}')::date - ($1::int - 1), (now() AT TIME ZONE '${TZ}')::date, interval '1 day') d
     LEFT JOIN ${table} t ON t.created_at >= (d AT TIME ZONE '${TZ}') AND t.created_at < ((d + interval '1 day') AT TIME ZONE '${TZ}')
     GROUP BY d ORDER BY d`,
    [days]
  );

async function diskOf() {
  try {
    const s = await statfs(config.filesDir);
    return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {
    return null;
  }
}

export default async function adminRoutes(app) {
  app.addHook("preHandler", async (req) => {
    if (req.user?.role !== "developer" || req.user.impersonated_by) fail(403, "forbidden");
  });

  // ---------- Просмотр ----------

  app.get("/admin/overview", async () => {
    const [counts, newUsers, records, disk] = await Promise.all([
      one(`SELECT
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM users WHERE last_seen_at > now() - interval '7 days') AS "usersActive7",
        (SELECT count(*)::int FROM users WHERE blocked_at IS NOT NULL) AS "usersBlocked",
        (SELECT count(*)::int FROM workspaces WHERE kind = 'org') AS organizations,
        (SELECT count(*)::int FROM workspaces WHERE kind = 'org' AND created_at > now() - interval '30 days') AS "orgsNew30",
        (SELECT count(*)::int FROM workspaces WHERE suspended_at IS NOT NULL) AS "orgsSuspended",
        (SELECT count(*)::int FROM projects) AS projects,
        (SELECT count(*)::int FROM records) AS records,
        (SELECT count(*)::int FROM records WHERE created_at > now() - interval '7 days') AS "recordsLast7",
        (SELECT count(*)::int FROM map_layers) AS layers,
        (SELECT count(*)::int FROM files) AS files,
        (SELECT coalesce(sum(size), 0)::float8 FROM files) AS "fileBytes",
        (SELECT count(*)::int FROM library_suggestions WHERE status = 'review') AS suggestions`),
      daily("users", 90),
      daily("records", 14),
      diskOf(),
    ]);
    return { counts, newUsers, records, disk };
  });

  app.get("/admin/users", async (req) => {
    const users = await many(
      `SELECT u.id, u.email, u.name, u.role, u.profile->>'phone' AS phone, u.created_at AS "createdAt",
         coalesce(u.last_seen_at, u.last_login_at) AS "seenAt", u.blocked_at AS "blockedAt", u.blocked_reason AS "blockedReason",
         (SELECT count(*)::int FROM records r WHERE r.created_by = u.id) AS records,
         (SELECT count(*)::int FROM projects p WHERE p.created_by = u.id) AS projects,
         (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.impersonated_by IS NULL AND s.expires_at > now()) AS sessions,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'role', m.role) ORDER BY m.created_at), '[]')
            FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
            WHERE m.user_id = u.id AND m.status = 'active' AND w.kind = 'org') AS orgs
       FROM users u ORDER BY u.created_at DESC LIMIT ${LIMIT}`
    );
    // fixedRole — роль задана в GN_DEVELOPER_EMAILS, из консоли её не снять
    return { me: req.user.email, users: users.map((u) => ({ ...u, fixedRole: roleForEmail(u.email) === "developer" })) };
  });

  app.get("/admin/organizations", async () => ({
    organizations: await many(
      `SELECT w.id, w.name, w.region, w.created_at AS "createdAt", w.suspended_at AS "suspendedAt", w.suspended_reason AS "suspendedReason",
         o.name AS "ownerName", o.email AS "ownerEmail",
         (SELECT count(*)::int FROM workspace_members m WHERE m.workspace_id = w.id AND m.status = 'active') AS members,
         (SELECT count(*)::int FROM projects p WHERE p.workspace_id = w.id) AS projects,
         (SELECT count(*)::int FROM records r WHERE r.workspace_id = w.id) AS records,
         (SELECT coalesce(sum(size), 0)::float8 FROM files f WHERE f.workspace_id = w.id) AS bytes
       FROM workspaces w JOIN users o ON o.id = w.owner_id WHERE w.kind = 'org' ORDER BY w.created_at DESC LIMIT ${LIMIT}`
    ),
  }));

  const PROJECT_SQL = `SELECT p.*, w.name AS ws_name, w.kind AS ws_kind, o.email AS owner_email,
      (SELECT count(*)::int FROM records r WHERE r.workspace_id = p.workspace_id AND r.project_id = p.id) AS record_count
    FROM projects p JOIN workspaces w ON w.id = p.workspace_id JOIN users o ON o.id = w.owner_id`;
  const projectRow = (p) => ({
    ...projectView(p),
    org: { id: p.workspace_id, kind: p.ws_kind, name: p.ws_name, owner: p.owner_email },
    recordCount: p.record_count,
  });
  // Участники в данных проекта записаны по email — имена отдельно
  const people = async () => Object.fromEntries((await many(`SELECT email, name FROM users`)).map((u) => [u.email, u.name]));

  app.get("/admin/projects", async () => {
    const [rows, names] = await Promise.all([many(`${PROJECT_SQL} ORDER BY p.updated_at DESC LIMIT ${LIMIT}`), people()]);
    return { projects: rows.map(projectRow), people: names };
  });

  app.get("/admin/projects/:id", async (req) => {
    const id = cleanId(req.params.id);
    const p = await one(`${PROJECT_SQL} WHERE p.id = $1`, [id]);
    if (!p) fail(404, "project_not_found");
    const [records, layers, names] = await Promise.all([
      many(`SELECT * FROM records WHERE workspace_id = $1 AND project_id = $2 ORDER BY created_at DESC`, [p.workspace_id, id]),
      many(
        `SELECT l.*, u.email AS author FROM map_layers l JOIN users u ON u.id = l.owner_id
         WHERE l.project_id = $1 AND l.scope = 'project' ORDER BY l.created_at DESC`,
        [id]
      ),
      people(),
    ]);
    return { project: projectRow(p), records: records.map(recordView), layers: layers.map(layerView), people: names };
  });

  app.get("/admin/system", async () => {
    const t0 = performance.now();
    await one(`SELECT 1`);
    const pingMs = performance.now() - t0;
    const [db, sync, sessions, migration, disk] = await Promise.all([
      one(`SELECT pg_database_size(current_database())::float8 AS bytes, current_setting('server_version') AS version,
             current_setting('max_connections')::int AS "maxConnections",
             (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections`),
      one(`SELECT count(*)::int AS "changes24", count(DISTINCT client_id)::int AS "clients24", max(changed_at) AS "lastAt"
           FROM sync_changes WHERE changed_at > now() - interval '24 hours'`),
      one(`SELECT count(*)::int AS n FROM sessions WHERE expires_at > now()`),
      one(`SELECT name, applied_at AS at FROM schema_migrations ORDER BY name DESC LIMIT 1`),
      diskOf(),
    ]);
    return {
      now: new Date().toISOString(),
      api: { uptimeSec: Math.round(process.uptime()), memory: process.memoryUsage().rss, node: process.version },
      host: { uptimeSec: Math.round(osUptime()), memoryTotal: totalmem(), memoryFree: freemem(), disk },
      db: { ...db, pingMs, migration },
      sync,
      sessions: sessions.n,
      errors: recentErrors(),
    };
  });

  app.get("/admin/audit", async () => ({
    entries: (
      await many(
        `SELECT id, at, actor_email AS actor, action, entity, entity_id AS "entityId", label, reason, data
         FROM audit_log ORDER BY id DESC LIMIT ${LIMIT}`
      )
    ).map((e) => ({ ...e, id: Number(e.id) })),
  }));

  // ---------- Пользователи ----------

  app.post("/admin/users/:id/block", async (req) => {
    const id = userId(req);
    const reason = reasonOf(req);
    if (id === req.user.id) fail(409, "self");
    await tx(async (c) => {
      const u = await lockUser(c, id);
      // Сначала снять роль: иначе один разработчик тихо отключит другого
      if (u.role === "developer") fail(409, "is_developer");
      if (u.blocked_at) fail(409, "already_blocked");
      await c.query(`UPDATE users SET blocked_at = now(), blocked_reason = $2 WHERE id = $1`, [id, reason]);
      await dropSessions(c, id);
      await audit(c, req.user, { action: "user.block", entity: "user", id, label: u.email, reason });
    });
    return { ok: true };
  });

  app.post("/admin/users/:id/unblock", async (req) => {
    const id = userId(req);
    const reason = reasonOf(req, false);
    await tx(async (c) => {
      const u = await lockUser(c, id);
      if (!u.blocked_at) fail(409, "not_blocked");
      await c.query(`UPDATE users SET blocked_at = NULL, blocked_reason = NULL WHERE id = $1`, [id]);
      await audit(c, req.user, { action: "user.unblock", entity: "user", id, label: u.email, reason });
    });
    return { ok: true };
  });

  app.post("/admin/users/:id/end-sessions", async (req) => {
    const id = userId(req);
    if (id === req.user.id) fail(409, "self");
    return tx(async (c) => {
      const u = await lockUser(c, id);
      const { rowCount } = await dropSessions(c, id);
      await audit(c, req.user, { action: "user.end_sessions", entity: "user", id, label: u.email, data: { sessions: rowCount } });
      return { ok: true, sessions: rowCount };
    });
  });

  app.post("/admin/users/:id/role", async (req) => {
    const id = userId(req);
    const reason = reasonOf(req);
    const role = req.body?.role;
    if (role !== "user" && role !== "developer") fail(400, "bad_role");
    if (id === req.user.id) fail(409, "self");
    await tx(async (c) => {
      const u = await lockUser(c, id);
      if (u.role === role) fail(409, "same_role");
      if (u.blocked_at) fail(409, "blocked");
      if (role === "user" && roleForEmail(u.email) === "developer") fail(409, "fixed_role");
      await c.query(`UPDATE users SET role = $2 WHERE id = $1`, [id, role]);
      // Роль снята — сеансы завершаем: в cookie сайта ещё лежит прежняя роль
      if (role === "user") await dropSessions(c, id);
      await audit(c, req.user, { action: role === "developer" ? "user.grant_developer" : "user.revoke_developer", entity: "user", id, label: u.email, reason });
    });
    return { ok: true };
  });

  // «Войти как»: короткий сеанс пользователя только для чтения. Токен берёт сервер сайта
  // (lib/auth-actions.js) и кладёт в httpOnly-cookie; через прокси /api/v1 маршрут закрыт.
  app.post("/admin/users/:id/impersonate", async (req) => {
    const id = userId(req);
    const reason = reasonOf(req);
    if (id === req.user.id) fail(409, "self");
    return tx(async (c) => {
      const u = await lockUser(c, id);
      if (u.role === "developer") fail(409, "is_developer");
      if (u.blocked_at) fail(409, "blocked");
      const token = await createSession(id, { by: req.user.id, minutes: IMPERSONATE_MINUTES, client: c });
      await audit(c, req.user, { action: "user.impersonate", entity: "user", id, label: u.email, reason, data: { minutes: IMPERSONATE_MINUTES } });
      return { token, minutes: IMPERSONATE_MINUTES, user: { email: u.email, name: u.name } };
    });
  });

  // ---------- Организации ----------

  const setSuspended = async (req, suspend) => {
    const id = cleanId(req.params.id);
    const reason = reasonOf(req, suspend);
    await tx(async (c) => {
      const w = (await c.query(`SELECT * FROM workspaces WHERE id = $1 AND kind = 'org' FOR UPDATE`, [id])).rows[0];
      if (!w) fail(404, "organization_not_found");
      if (Boolean(w.suspended_at) === suspend) fail(409, suspend ? "already_suspended" : "not_suspended");
      await c.query(
        suspend
          ? `UPDATE workspaces SET suspended_at = now(), suspended_reason = $2 WHERE id = $1`
          : `UPDATE workspaces SET suspended_at = NULL, suspended_reason = NULL WHERE id = $1 AND $2::text IS NOT NULL`,
        [id, reason]
      );
      await audit(c, req.user, { action: suspend ? "org.suspend" : "org.resume", entity: "organization", id, label: orgLabel(w.name), reason });
    });
    return { ok: true };
  };
  app.post("/admin/organizations/:id/suspend", (req) => setSuspended(req, true));
  app.post("/admin/organizations/:id/resume", (req) => setSuspended(req, false));
}
