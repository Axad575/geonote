import { cleanId, fail, requireManage, roleIn } from "../access.js";
import { emailOk, normEmail } from "../auth.js";
import { many, one, q, tx } from "../db.js";

const INVITABLE = ["admin", "member", "viewer"];
// Текст пространства: строка или { ru, uz, en } (у демо-данных)
const text = (v) => (typeof v === "string" ? v.slice(0, 200) : v && typeof v === "object" ? v : "");

// Пространства пользователя с участниками — для /bootstrap и ответов на изменения
export async function workspacesOf(userId) {
  const rows = await many(
    `SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
     WHERE m.user_id = $1 AND m.status = 'active' ORDER BY w.kind DESC, w.created_at`,
    [userId]
  );
  if (!rows.length) return [];
  const members = await many(
    `SELECT m.workspace_id, m.email, m.role, m.status, u.name, u.avatar FROM workspace_members m
     LEFT JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ANY($1) ORDER BY m.created_at`,
    [rows.map((w) => w.id)]
  );
  return rows.map((w) => ({
    id: w.id,
    kind: w.kind,
    name: w.name,
    region: w.region,
    description: w.description,
    suspended: Boolean(w.suspended_at),
    members: members
      .filter((m) => m.workspace_id === w.id)
      .map((m) => ({ email: m.email, name: m.name ?? "", avatar: m.avatar ?? null, role: m.role, status: m.status })),
  }));
}

// Входящие приглашения: id приглашения = id пространства
export async function invitationsOf(email) {
  const rows = await many(
    `SELECT w.id, w.name, w.region, m.role, m.created_at, inv.email AS from_email, inv.name AS from_name,
       (SELECT count(*)::int FROM workspace_members x WHERE x.workspace_id = w.id AND x.status = 'active') AS members
     FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
     LEFT JOIN users inv ON inv.id = m.invited_by
     WHERE m.email = $1 AND m.status = 'invited' ORDER BY m.created_at DESC`,
    [email]
  );
  return rows.map((r) => ({
    id: r.id,
    workspace: { id: r.id, name: r.name, region: r.region },
    from: r.from_name || r.from_email || "",
    role: r.role,
    members: r.members,
    at: r.created_at,
  }));
}

export default async function workspaceRoutes(app) {
  app.post("/workspaces", async (req) => {
    const b = req.body ?? {};
    const id = b.id ? cleanId(b.id) : `org-${Date.now().toString(36)}`;
    if (await one(`SELECT 1 FROM workspaces WHERE id = $1`, [id])) fail(409, "workspace_exists");
    const invites = [...new Set((b.invites ?? []).map(normEmail).filter(emailOk))].filter((e) => e !== req.user.email);
    await tx(async (c) => {
      await c.query(`INSERT INTO workspaces (id, kind, name, region, description, owner_id) VALUES ($1, 'org', $2, $3, $4, $5)`, [
        id,
        JSON.stringify(text(b.name)),
        JSON.stringify(text(b.region)),
        String(b.description ?? "").slice(0, 2000),
        req.user.id,
      ]);
      await c.query(`INSERT INTO workspace_members (workspace_id, email, user_id, role, status) VALUES ($1, $2, $3, 'owner', 'active')`, [
        id,
        req.user.email,
        req.user.id,
      ]);
      for (const email of invites) {
        await c.query(
          `INSERT INTO workspace_members (workspace_id, email, role, status, invited_by) VALUES ($1, $2, 'member', 'invited', $3)`,
          [id, email, req.user.id]
        );
      }
    });
    return { id };
  });

  app.patch("/workspaces/:id", async (req) => {
    const id = cleanId(req.params.id);
    await requireManage(req.user.id, id);
    const b = req.body ?? {};
    const sets = [];
    const vals = [id];
    if ("name" in b) sets.push(`name = $${vals.push(JSON.stringify(text(b.name)))}`);
    if ("region" in b) sets.push(`region = $${vals.push(JSON.stringify(text(b.region)))}`);
    if ("description" in b) sets.push(`description = $${vals.push(String(b.description ?? "").slice(0, 2000))}`);
    if (sets.length) await q(`UPDATE workspaces SET ${sets.join(", ")} WHERE id = $1`, vals);
    return { ok: true };
  });

  // Владелец удаляет пространство, остальные — выходят из него. Личное не удаляется.
  app.delete("/workspaces/:id", async (req) => {
    const id = cleanId(req.params.id);
    const ws = await one(`SELECT * FROM workspaces WHERE id = $1`, [id]);
    const role = await roleIn(req.user.id, id);
    if (!ws || !role) fail(404, "workspace_not_found");
    if (ws.kind === "personal") fail(400, "personal_workspace");
    // Владелец приостановленной организации — не «вышедший участник»: удалять её нельзя
    if (ws.suspended_at && ws.owner_id === req.user.id) fail(403, "workspace_suspended");
    if (role === "owner") await q(`DELETE FROM workspaces WHERE id = $1`, [id]);
    else await q(`DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, [id, req.user.id]);
    return { ok: true, left: role !== "owner" };
  });

  app.post("/workspaces/:id/members", async (req) => {
    const id = cleanId(req.params.id);
    await requireManage(req.user.id, id);
    const ws = await one(`SELECT kind FROM workspaces WHERE id = $1`, [id]);
    if (ws.kind === "personal") fail(400, "personal_workspace");
    const email = normEmail(req.body?.email);
    const role = INVITABLE.includes(req.body?.role) ? req.body.role : "member";
    if (!emailOk(email)) fail(400, "bad_email");
    if (await one(`SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND email = $2`, [id, email])) fail(409, "already_member");
    await q(`INSERT INTO workspace_members (workspace_id, email, role, status, invited_by) VALUES ($1, $2, $3, 'invited', $4)`, [
      id,
      email,
      role,
      req.user.id,
    ]);
    return { ok: true };
  });

  app.patch("/workspaces/:id/members/:email", async (req) => {
    const id = cleanId(req.params.id);
    await requireManage(req.user.id, id);
    const email = normEmail(req.params.email);
    const role = req.body?.role;
    if (!INVITABLE.includes(role)) fail(400, "bad_role");
    const m = await one(`SELECT role FROM workspace_members WHERE workspace_id = $1 AND email = $2`, [id, email]);
    if (!m) fail(404, "member_not_found");
    if (m.role === "owner") fail(400, "owner_role");
    await q(`UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND email = $2`, [id, email, role]);
    return { ok: true };
  });

  app.delete("/workspaces/:id/members/:email", async (req) => {
    const id = cleanId(req.params.id);
    const email = normEmail(req.params.email);
    if (email !== req.user.email) await requireManage(req.user.id, id);
    const m = await one(`SELECT role FROM workspace_members WHERE workspace_id = $1 AND email = $2`, [id, email]);
    if (!m) fail(404, "member_not_found");
    if (m.role === "owner") fail(400, "owner_role");
    await q(`DELETE FROM workspace_members WHERE workspace_id = $1 AND email = $2`, [id, email]);
    return { ok: true };
  });

  app.post("/invitations/:id/accept", async (req) => {
    const id = cleanId(req.params.id);
    const r = await q(
      `UPDATE workspace_members SET status = 'active', user_id = $3 WHERE workspace_id = $1 AND email = $2 AND status = 'invited'`,
      [id, req.user.email, req.user.id]
    );
    if (!r.rowCount) fail(404, "invitation_not_found");
    return { id };
  });

  app.post("/invitations/:id/decline", async (req) => {
    const id = cleanId(req.params.id);
    await q(`DELETE FROM workspace_members WHERE workspace_id = $1 AND email = $2 AND status = 'invited'`, [id, req.user.email]);
    return { ok: true };
  });
}
