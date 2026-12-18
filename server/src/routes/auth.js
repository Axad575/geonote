import { randomBytes } from "node:crypto";
import { fail } from "../access.js";
import {
  checkPassword,
  createSession,
  dropSession,
  emailOk,
  hashPassword,
  normEmail,
  passwordOk,
  publicUser,
  PROFILE_FIELDS,
  roleForEmail,
} from "../auth.js";
import { one, q, tx } from "../db.js";

export default async function authRoutes(app) {
  // Регистрация: пользователь + личное пространство + сессия
  app.post("/auth/register", { config: { public: true } }, async (req) => {
    const email = normEmail(req.body?.email);
    const name = String(req.body?.name ?? "").trim().slice(0, 120);
    const password = req.body?.password;
    if (!emailOk(email)) fail(400, "bad_email");
    if (!passwordOk(password)) fail(400, "weak_password");
    if (await one(`SELECT 1 FROM users WHERE email = $1`, [email])) fail(409, "email_taken");

    const hash = await hashPassword(password);
    const user = await tx(async (c) => {
      const u = (
        await c.query(`INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`, [
          email,
          name,
          hash,
          roleForEmail(email),
        ])
      ).rows[0];
      const wsId = `personal-${randomBytes(5).toString("hex")}`;
      await c.query(`INSERT INTO workspaces (id, kind, owner_id) VALUES ($1, 'personal', $2)`, [wsId, u.id]);
      await c.query(`INSERT INTO workspace_members (workspace_id, email, user_id, role, status) VALUES ($1, $2, $3, 'owner', 'active')`, [
        wsId,
        email,
        u.id,
      ]);
      // Приглашения, отправленные на этот email до регистрации, уже ждут в workspace_members
      return u;
    });
    const token = await createSession(user.id);
    return { token, user: publicUser(user) };
  });

  app.post("/auth/login", { config: { public: true } }, async (req) => {
    const email = normEmail(req.body?.email);
    const user = await one(`SELECT * FROM users WHERE email = $1`, [email]);
    // Одинаковый ответ для «нет такого» и «неверный пароль»
    if (!user || !(await checkPassword(String(req.body?.password ?? ""), user.password_hash))) fail(401, "bad_credentials");
    // После проверки пароля: посторонний не узнает, что аккаунт заблокирован
    if (user.blocked_at) fail(403, "blocked");
    // Почта из GN_DEVELOPER_EMAILS — всегда разработчик; остальным роль выдают в консоли
    const role = roleForEmail(email) === "developer" ? "developer" : user.role;
    await q(`UPDATE users SET last_login_at = now(), last_seen_at = now(), role = $2 WHERE id = $1`, [user.id, role]);
    const token = await createSession(user.id);
    return { token, user: publicUser({ ...user, role }) };
  });

  app.post("/auth/logout", async (req) => {
    await dropSession(req.token);
    return { ok: true };
  });

  app.get("/me", async (req) => ({ user: publicUser(req.user) }));

  // Профиль: имя и поля из PROFILE_FIELDS; не переданные поля не меняются.
  // Email здесь не меняется — для этого нужна проверка нового адреса письмом.
  app.patch("/me", async (req) => {
    const b = req.body ?? {};
    const name = b.name === undefined ? req.user.name : String(b.name).trim().slice(0, 120);
    if (!name) fail(400, "name_required");
    const patch = {};
    for (const [k, max] of Object.entries(PROFILE_FIELDS)) if (b[k] !== undefined) patch[k] = String(b[k] ?? "").trim().slice(0, max);
    const u = await one(`UPDATE users SET name = $2, profile = profile || $3::jsonb WHERE id = $1 RETURNING *`, [
      req.user.id,
      name,
      JSON.stringify(patch),
    ]);
    return { user: publicUser(u) };
  });
}
