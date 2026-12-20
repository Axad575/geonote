import { fail } from "./access.js";
import { many } from "./db.js";
import { ownFile } from "./stored-files.js";

// Тикеты поддержки: общее для пользователя (routes/tickets.js) и консоли (routes/admin-support.js).

export const CATEGORIES = ["bug", "question", "feature", "sync"];
export const PRIORITIES = ["low", "normal", "high"];
export const STATUSES = ["open", "in_progress", "waiting", "closed"];
const MAX_FILES = 5;
const MAX_TEXT = 10000;

export const oneOf = (v, list, code) => (list.includes(v) ? v : fail(400, code));

export function ticketId(req) {
  const s = String(req.params.id);
  return /^\d{1,15}$/.test(s) ? s : fail(404, "ticket_not_found");
}

// Строка тикета под блокировкой. userId — только свой тикет
export async function lockTicket(c, id, userId = null) {
  const t = (await c.query(`SELECT * FROM tickets WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) FOR UPDATE`, [id, userId])).rows[0];
  return t ?? fail(404, "ticket_not_found");
}

export function messageText(body) {
  const s = String(body?.text ?? "").trim();
  if (!s) fail(400, "text_required");
  if (s.length > MAX_TEXT) fail(400, "text_too_long");
  return s;
}

// files — id файлов, уже загруженных через PUT /files/:id
export async function addMessage(c, ticket, user, body, fromSupport) {
  const text = messageText(body);
  const files = Array.isArray(body.files) ? [...new Set(body.files)] : [];
  if (files.length > MAX_FILES) fail(400, "too_many_files");
  const m = (
    await c.query(`INSERT INTO ticket_messages (ticket_id, author_id, from_support, text) VALUES ($1, $2, $3, $4) RETURNING id`, [
      ticket,
      user.id,
      fromSupport,
      text,
    ])
  ).rows[0];
  for (const raw of files) {
    const id = await ownFile(c, user, raw);
    if (id) await c.query(`INSERT INTO ticket_files (message_id, file_id) VALUES ($1, $2)`, [m.id, id]);
  }
}

// Тикеты с перепиской. where — условие по t (tickets). admin добавляет автора и пространство
export async function ticketsWhere(where, params, { admin = false, limit = 500 } = {}) {
  const rows = await many(
    `SELECT t.*, u.name AS user_name, u.email AS user_email, w.name AS ws_name, w.kind AS ws_kind,
       (SELECT jsonb_agg(jsonb_build_object(
            'id', m.id, 'from', CASE WHEN m.from_support THEN 'support' ELSE 'me' END, 'text', m.text, 'at', m.created_at,
            'author', a.email,
            'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size) ORDER BY f.created_at, f.id), '[]')
                      FROM ticket_files tf JOIN files f ON f.id = tf.file_id WHERE tf.message_id = m.id)
          ) ORDER BY m.id)
        FROM ticket_messages m LEFT JOIN users a ON a.id = m.author_id WHERE m.ticket_id = t.id) AS messages
     FROM tickets t JOIN users u ON u.id = t.user_id LEFT JOIN workspaces w ON w.id = t.workspace_id
     WHERE ${where} ORDER BY t.updated_at DESC LIMIT ${limit}`,
    params
  );
  return rows.map((t) => ({
    id: Number(t.id),
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    record: t.record_id,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    // Кто именно из поддержки ответил, видит только разработчик
    messages: (t.messages ?? []).map(({ author, ...m }) => (admin ? { ...m, author } : m)),
    ...(admin
      ? { userName: t.user_name || t.user_email, userEmail: t.user_email, org: t.ws_kind ? { kind: t.ws_kind, name: t.ws_name } : null }
      : { unread: t.user_unread }),
  }));
}
