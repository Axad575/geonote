import { fail } from "../access.js";
import { many, one } from "../db.js";

// Консоль разработчика: сводка по системе. Только роль developer.
export default async function adminRoutes(app) {
  app.addHook("preHandler", async (req) => {
    if (req.user?.role !== "developer") fail(403, "forbidden");
  });

  app.get("/admin/overview", async () => {
    const counts = await one(`SELECT
      (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM workspaces WHERE kind = 'org') AS organizations,
      (SELECT count(*)::int FROM projects) AS projects,
      (SELECT count(*)::int FROM records) AS records,
      (SELECT count(*)::int FROM map_layers) AS layers,
      (SELECT count(*)::int FROM files) AS files,
      (SELECT coalesce(sum(size), 0)::bigint FROM files) AS file_bytes,
      (SELECT count(*)::int FROM library_suggestions WHERE status = 'review') AS suggestions`);
    const users = await many(
      `SELECT u.id, u.email, u.name, u.role, u.created_at, u.last_login_at,
         (SELECT count(*)::int FROM workspace_members m WHERE m.user_id = u.id AND m.status = 'active') AS workspaces
       FROM users u ORDER BY u.created_at DESC LIMIT 200`
    );
    const organizations = await many(
      `SELECT w.id, w.name, w.region, w.created_at, o.email AS owner,
         (SELECT count(*)::int FROM workspace_members m WHERE m.workspace_id = w.id AND m.status = 'active') AS members,
         (SELECT count(*)::int FROM projects p WHERE p.workspace_id = w.id) AS projects
       FROM workspaces w JOIN users o ON o.id = w.owner_id WHERE w.kind = 'org' ORDER BY w.created_at DESC LIMIT 200`
    );
    return { counts: { ...counts, file_bytes: Number(counts.file_bytes) }, users, organizations };
  });
}
