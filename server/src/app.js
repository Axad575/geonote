import Fastify from "fastify";
import { HttpError } from "./access.js";
import { userByToken } from "./auth.js";
import { config } from "./config.js";
import { one } from "./db.js";
import { rememberError } from "./errors-log.js";
import adminRoutes from "./routes/admin.js";
import adminSupportRoutes from "./routes/admin-support.js";
import authRoutes from "./routes/auth.js";
import dataRoutes from "./routes/data.js";
import fileRoutes from "./routes/files.js";
import syncRoutes from "./routes/sync.js";
import ticketRoutes from "./routes/tickets.js";
import workspaceRoutes from "./routes/workspaces.js";

export function buildApp(opts = {}) {
  const app = Fastify({
    logger: opts.logger ?? { level: process.env.LOG_LEVEL || "info" },
    bodyLimit: config.maxJsonMb * 1024 * 1024,
    trustProxy: true,
  });

  // Ошибки — одним видом: { error: "код", message }
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError || err.code === "file_too_large") {
      return reply.code(err.status).send({ error: err.code, message: err.message });
    }
    if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: "bad_request", message: err.message });
    if (err.statusCode === 413 || err.code === "FST_ERR_CTP_BODY_TOO_LARGE") return reply.code(413).send({ error: "too_large" });
    req.log.error(err);
    rememberError(req, err);
    return reply.code(500).send({ error: "internal" });
  });

  app.get("/health", async () => {
    await one("SELECT 1");
    return { ok: true, time: new Date().toISOString() };
  });

  app.register(
    async (v1) => {
      // Авторизация: Authorization: Bearer <токен>. Открытые маршруты помечены config.public
      v1.addHook("onRequest", async (req) => {
        if (req.routeOptions.config?.public) return;
        const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
        const user = m ? await userByToken(m[1]) : null;
        if (!user) throw new HttpError(401, "unauthorized");
        // «Войти как» — только просмотр: от чужого имени ничего не меняется
        if (user.impersonated_by && !["GET", "HEAD"].includes(req.method) && req.routeOptions.url !== "/v1/auth/logout") {
          throw new HttpError(403, "impersonation_read_only");
        }
        req.user = user;
        req.token = m[1];
      });
      await v1.register(authRoutes);
      await v1.register(workspaceRoutes);
      await v1.register(dataRoutes);
      await v1.register(fileRoutes);
      await v1.register(syncRoutes);
      await v1.register(ticketRoutes);
      await v1.register(adminRoutes);
      await v1.register(adminSupportRoutes);
    },
    { prefix: "/v1" }
  );

  return app;
}
