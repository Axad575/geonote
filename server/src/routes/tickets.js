import { cleanId, fail, roleIn } from "../access.js";
import { one, q, tx } from "../db.js";
import { addMessage, CATEGORIES, lockTicket, messageText, oneOf, PRIORITIES, ticketId, ticketsWhere } from "../tickets.js";

// Обращения в поддержку со стороны пользователя. Видны только автору и разработчикам.

const PER_DAY = 20;

export const unreadTickets = async (userId) =>
  (await one(`SELECT count(*)::int AS n FROM tickets WHERE user_id = $1 AND user_unread`, [userId])).n;

const view = async (id) => (await ticketsWhere(`t.id = $1`, [id]))[0];

export default async function ticketRoutes(app) {
  app.get("/tickets", async (req) => ({ tickets: await ticketsWhere(`t.user_id = $1`, [req.user.id]) }));

  app.post("/tickets", async (req) => {
    const b = req.body ?? {};
    const subject = String(b.subject ?? "").trim().slice(0, 200) || fail(400, "subject_required");
    const category = oneOf(b.category, CATEGORIES, "bad_category");
    const priority = oneOf(b.priority ?? "normal", PRIORITIES, "bad_priority");
    messageText(b);
    const ws = b.workspace ? cleanId(b.workspace) : null;
    const wsId = ws && (await roleIn(req.user.id, ws)) ? ws : null;
    const record = wsId && b.record ? cleanId(b.record) : null;
    const id = await tx(async (c) => {
      // По очереди на пользователя — иначе параллельные запросы обойдут лимит
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tickets:${req.user.id}`]);
      const { n } = (
        await c.query(`SELECT count(*)::int AS n FROM tickets WHERE user_id = $1 AND created_at > now() - interval '24 hours'`, [req.user.id])
      ).rows[0];
      if (n >= PER_DAY) fail(429, "too_many_tickets");
      const t = (
        await c.query(
          `INSERT INTO tickets (user_id, workspace_id, record_id, subject, category, priority) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [req.user.id, wsId, record, subject, category, priority]
        )
      ).rows[0];
      await addMessage(c, t.id, req.user, b, false);
      return t.id;
    });
    return { ticket: await view(id) };
  });

  app.post("/tickets/:id/messages", async (req) => {
    const id = ticketId(req);
    await tx(async (c) => {
      const t = await lockTicket(c, id, req.user.id);
      if (t.status === "closed") fail(409, "ticket_closed");
      await addMessage(c, id, req.user, req.body, false);
      // Ответили на вопрос поддержки — тикет снова в работе
      await c.query(`UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1`, [id, t.status === "waiting" ? "in_progress" : t.status]);
    });
    return { ticket: await view(id) };
  });

  // Пользователь может только закрыть свой тикет или открыть его снова
  app.post("/tickets/:id/status", async (req) => {
    const id = ticketId(req);
    const status = oneOf(req.body?.status, ["open", "closed"], "bad_status");
    await tx(async (c) => {
      const t = await lockTicket(c, id, req.user.id);
      if ((t.status === "closed") === (status === "closed")) return;
      await c.query(`UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
    });
    return { ticket: await view(id) };
  });

  app.post("/tickets/:id/read", async (req) => {
    await q(`UPDATE tickets SET user_unread = false WHERE id = $1 AND user_id = $2`, [ticketId(req), req.user.id]);
    return { unreadTickets: await unreadTickets(req.user.id) };
  });
}
