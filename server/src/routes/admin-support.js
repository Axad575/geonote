import { randomBytes } from "node:crypto";
import { cleanId, fail } from "../access.js";
import { audit, reasonOf, requireDeveloper } from "../audit.js";
import { tx } from "../db.js";
import { adminLibrary, catalogData } from "../library.js";
import { eraseFile, ownFile, releaseFile } from "../stored-files.js";
import { addMessage, lockTicket, oneOf, PRIORITIES, STATUSES, ticketId, ticketsWhere } from "../tickets.js";

// Консоль разработчика: ответы на тикеты, общий каталог библиотеки и предложения в него.

export default async function adminSupportRoutes(app) {
  app.addHook("preHandler", requireDeveloper);

  // ---------- Тикеты ----------

  const ticketView = async (id) => (await ticketsWhere(`t.id = $1`, [id], { admin: true }))[0];
  const ticketLabel = (t) => `#${t.id} ${t.subject}`;

  app.get("/admin/tickets", async () => ({ tickets: await ticketsWhere(`true`, [], { admin: true, limit: 1000 }) }));

  app.post("/admin/tickets/:id/messages", async (req) => {
    const id = ticketId(req);
    await tx(async (c) => {
      const t = await lockTicket(c, id);
      await addMessage(c, id, req.user, req.body, true);
      // Ответили — ждём пользователя
      await c.query(`UPDATE tickets SET status = $2, user_unread = true, updated_at = now() WHERE id = $1`, [
        id,
        t.status === "closed" ? "closed" : "waiting",
      ]);
      await audit(c, req.user, { action: "ticket.reply", entity: "ticket", id, label: ticketLabel(t) });
    });
    return { ticket: await ticketView(id) };
  });

  app.patch("/admin/tickets/:id", async (req) => {
    const id = ticketId(req);
    const { status, priority } = req.body ?? {};
    if (status !== undefined) oneOf(status, STATUSES, "bad_status");
    if (priority !== undefined) oneOf(priority, PRIORITIES, "bad_priority");
    await tx(async (c) => {
      const t = await lockTicket(c, id);
      const next = { status: status ?? t.status, priority: priority ?? t.priority };
      const data = {};
      for (const k of ["status", "priority"]) if (next[k] !== t[k]) data[k] = [t[k], next[k]];
      if (!Object.keys(data).length) return;
      await c.query(`UPDATE tickets SET status = $2, priority = $3, updated_at = now() WHERE id = $1`, [id, next.status, next.priority]);
      await audit(c, req.user, { action: "ticket.update", entity: "ticket", id, label: ticketLabel(t), data });
    });
    return { ticket: await ticketView(id) };
  });

  // ---------- Библиотека ----------

  app.get("/admin/library", adminLibrary);

  const lockDoc = async (c, id) =>
    (await c.query(`SELECT * FROM library_catalog WHERE id = $1 FOR UPDATE`, [id])).rows[0] ?? fail(404, "doc_not_found");
  const lockSuggestion = async (c, id) => {
    const s = (await c.query(`SELECT * FROM library_suggestions WHERE id = $1 FOR UPDATE`, [id])).rows[0] ?? fail(404, "suggestion_not_found");
    if (s.status !== "review") fail(409, "already_reviewed");
    return s;
  };

  // Документ без файла и без ссылки открыть нельзя — в каталог не пускаем
  const requireSource = (data, fileId) => data.url || fileId || fail(400, "source_required");

  // Новый файл из тела запроса; не передан или прежний — null
  const freshFile = (c, req, current) => (req.body.fileId && req.body.fileId !== current ? ownFile(c, req.user, req.body.fileId) : null);

  const insertDoc = async (c, user, data, fileId, suggestedBy = null) => {
    const id = `c-${randomBytes(6).toString("hex")}`;
    await c.query(`INSERT INTO library_catalog (id, data, file_id, suggested_by, created_by) VALUES ($1, $2, $3, $4, $5)`, [
      id,
      data,
      fileId,
      suggestedBy,
      user.id,
    ]);
    return id;
  };

  // body: поля документа + fileId — уже загруженный через PUT /files/:id файл
  app.post("/admin/library/docs", async (req) => {
    const data = catalogData(req.body);
    return tx(async (c) => {
      const fileId = await freshFile(c, req, null);
      requireSource(data, fileId);
      const id = await insertDoc(c, req.user, data, fileId);
      await audit(c, req.user, { action: "library.add", entity: "library", id, label: data.title });
      return { id };
    });
  });

  app.put("/admin/library/docs/:id", async (req) => {
    const id = cleanId(req.params.id);
    const data = catalogData(req.body);
    const old = await tx(async (c) => {
      const d = await lockDoc(c, id);
      const fresh = await freshFile(c, req, d.file_id);
      const fileId = fresh ?? d.file_id;
      requireSource(data, fileId);
      await c.query(`UPDATE library_catalog SET data = $2, file_id = $3, updated_at = now() WHERE id = $1`, [id, data, fileId]);
      await audit(c, req.user, { action: "library.edit", entity: "library", id, label: data.title });
      return fresh ? releaseFile(c, d.file_id) : null;
    });
    await eraseFile(old);
    return { id };
  });

  app.post("/admin/library/docs/:id/visibility", async (req) => {
    const id = cleanId(req.params.id);
    const hidden = Boolean(req.body?.hidden);
    await tx(async (c) => {
      const d = await lockDoc(c, id);
      if (d.hidden === hidden) return;
      await c.query(`UPDATE library_catalog SET hidden = $2, updated_at = now() WHERE id = $1`, [id, hidden]);
      await audit(c, req.user, { action: hidden ? "library.hide" : "library.show", entity: "library", id, label: d.data.title });
    });
    return { ok: true };
  });

  app.delete("/admin/library/docs/:id", async (req) => {
    const id = cleanId(req.params.id);
    const old = await tx(async (c) => {
      const d = await lockDoc(c, id);
      await c.query(`DELETE FROM library_catalog WHERE id = $1`, [id]);
      await audit(c, req.user, { action: "library.remove", entity: "library", id, label: d.data.title });
      return releaseFile(c, d.file_id);
    });
    await eraseFile(old);
    return { ok: true };
  });

  // Одобрить: разработчик уточняет описание, файл предложения переходит каталогу —
  // меняем владельца, чтобы автор не мог подменить или удалить его после проверки
  app.post("/admin/library/suggestions/:id/approve", async (req) => {
    const sid = cleanId(req.params.id);
    const data = catalogData(req.body);
    const { id, old } = await tx(async (c) => {
      const s = await lockSuggestion(c, sid);
      const fresh = await freshFile(c, req, s.file_id);
      const fileId = fresh ?? s.file_id;
      requireSource(data, fileId);
      const id = await insertDoc(c, req.user, data, fileId, s.user_id);
      if (fileId && !fresh) await c.query(`UPDATE files SET owner_id = $2 WHERE id = $1`, [fileId, req.user.id]);
      await c.query(`UPDATE library_suggestions SET status = 'published', file_id = NULL, catalog_id = $2, reviewed_at = now() WHERE id = $1`, [sid, id]);
      await audit(c, req.user, { action: "library.approve", entity: "library", id, label: data.title, data: { suggestion: sid } });
      return { id, old: fresh ? await releaseFile(c, s.file_id) : null };
    });
    await eraseFile(old);
    return { id };
  });

  // Отклонить: причину увидит автор предложения, приложенный файл удаляется
  app.post("/admin/library/suggestions/:id/reject", async (req) => {
    const sid = cleanId(req.params.id);
    const reason = reasonOf(req);
    const old = await tx(async (c) => {
      const s = await lockSuggestion(c, sid);
      await c.query(`UPDATE library_suggestions SET status = 'rejected', file_id = NULL, review_note = $2, reviewed_at = now() WHERE id = $1`, [sid, reason]);
      await audit(c, req.user, { action: "library.reject", entity: "library", id: sid, label: s.data.title ?? "", reason });
      return releaseFile(c, s.file_id);
    });
    await eraseFile(old);
    return { ok: true };
  });
}
