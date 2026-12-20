import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { cleanId, fail, MANAGE_ROLES, roleIn, WRITE_ROLES } from "../access.js";
import { config } from "../config.js";
import { one, pool, q, tx } from "../db.js";
import { fileInUse, pathOf } from "../stored-files.js";

const AVATAR_MAX = 2 * 1024 * 1024;

// Тип картинки по первым байтам; null — не JPEG/PNG/WebP
function imageType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// Файлы: содержимое — на диске (GN_FILES_DIR/<id>), описание — в таблице files.
// Загрузка: PUT /files/:id, тело — сами байты (Content-Type: application/octet-stream),
// настоящий тип — в X-File-Type, имя — в X-File-Name (encodeURIComponent),
// ?workspace=<id> — файл виден участникам пространства; без него — только владельцу.

// Что браузер может показать сам. Остальное (HTML, SVG…) отдаём только как скачивание:
// открытое по ссылке, оно выполнило бы чужой скрипт на нашем адресе
const INLINE = /^(image\/(jpeg|png|webp|gif|avif|bmp)|application\/pdf|text\/plain|video\/|audio\/)/i;

// Файлы каталога видят все, тикетов — автор тикета и разработчики, предложений — разработчики
const SHARED_SQL = `SELECT
    EXISTS (SELECT 1 FROM library_catalog WHERE file_id = $1 AND (NOT hidden OR $3))
    OR EXISTS (SELECT 1 FROM ticket_files tf JOIN ticket_messages m ON m.id = tf.message_id JOIN tickets t ON t.id = m.ticket_id
               WHERE tf.file_id = $1 AND (t.user_id = $2 OR $3))
    OR ($3 AND EXISTS (SELECT 1 FROM library_suggestions WHERE file_id = $1)) AS ok`;

async function canRead(user, f) {
  if (f.owner_id === user.id) return true;
  if (f.workspace_id && (await roleIn(user.id, f.workspace_id))) return true;
  return (await one(SHARED_SQL, [f.id, user.id, user.role === "developer"])).ok;
}

export default async function fileRoutes(app) {
  await mkdir(config.filesDir, { recursive: true });

  // Тело загрузки не разбираем — отдаём обработчику потоком
  app.addContentTypeParser("application/octet-stream", (req, payload, done) => done(null, payload));

  app.put("/files/:id", { bodyLimit: config.maxFileMb * 1024 * 1024 }, async (req, reply) => {
    const id = cleanId(req.params.id);
    const existing = await one(`SELECT owner_id FROM files WHERE id = $1`, [id]);
    if (existing && existing.owner_id !== req.user.id) fail(403, "forbidden");
    if (existing && (await fileInUse(pool, id))) fail(409, "file_in_use");
    const wsId = req.query.workspace ? cleanId(req.query.workspace) : null;
    if (wsId && !WRITE_ROLES.includes(await roleIn(req.user.id, wsId))) fail(403, "forbidden");
    if (!req.body || typeof req.body.pipe !== "function") fail(400, "expected_octet_stream");

    const limit = config.maxFileMb * 1024 * 1024;
    const hash = createHash("sha256");
    let size = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        if (size > limit) return cb(Object.assign(new Error("file_too_large"), { status: 413, code: "file_too_large" }));
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    const tmp = `${pathOf(id)}.${Date.now()}.part`;
    try {
      await pipeline(req.body, meter, createWriteStream(tmp));
      await rename(tmp, pathOf(id));
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }

    let name = "";
    try {
      name = decodeURIComponent(String(req.headers["x-file-name"] ?? "")).slice(0, 255);
    } catch {}
    const mime = String(req.headers["x-file-type"] || "application/octet-stream").slice(0, 120);
    await q(
      `INSERT INTO files (id, owner_id, workspace_id, name, mime, size, sha256) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id, name = EXCLUDED.name, mime = EXCLUDED.mime,
         size = EXCLUDED.size, sha256 = EXCLUDED.sha256, created_at = now()`,
      [id, req.user.id, wsId, name, mime, size, hash.digest("hex")]
    );
    reply.code(201);
    return { id, size };
  });

  app.get("/files/:id", async (req, reply) => {
    const id = cleanId(req.params.id);
    const f = await one(`SELECT * FROM files WHERE id = $1`, [id]);
    if (!f || !(await canRead(req.user, f))) fail(404, "file_not_found");
    reply
      .header("Content-Type", f.mime)
      .header("Content-Length", f.size)
      .header("Cache-Control", "private, max-age=3600")
      .header("Content-Disposition", `${INLINE.test(f.mime) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name || id)}`)
      .header("X-Content-Type-Options", "nosniff");
    return reply.send(createReadStream(pathOf(id)));
  });

  // ---------- Фото профиля ----------
  // Браузер сам обрезает и сжимает снимок до квадрата 512 px (обычно 30–80 КБ), сервер
  // проверяет только размер и что это действительно JPEG/PNG/WebP (по первым байтам,
  // а не по заголовку). Каждая замена — новый файл с новым id: старый удаляется,
  // а картинку по ссылке /avatars/<id> браузер кэширует надолго.

  app.put("/me/avatar", { bodyLimit: AVATAR_MAX }, async (req) => {
    if (!req.body || typeof req.body.pipe !== "function") fail(400, "expected_octet_stream");
    const chunks = [];
    let size = 0;
    for await (const chunk of req.body) {
      size += chunk.length;
      if (size > AVATAR_MAX) fail(413, "file_too_large");
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    const mime = imageType(buf);
    if (!mime) fail(415, "not_an_image");

    const id = `avatar-${req.user.id.slice(0, 8)}-${Date.now().toString(36)}`;
    const tmp = `${pathOf(id)}.part`;
    await writeFile(tmp, buf);
    await rename(tmp, pathOf(id));
    const old = await tx(async (c) => {
      await c.query(`INSERT INTO files (id, owner_id, workspace_id, name, mime, size, sha256) VALUES ($1, $2, NULL, 'avatar', $3, $4, $5)`, [
        id,
        req.user.id,
        mime,
        buf.length,
        createHash("sha256").update(buf).digest("hex"),
      ]);
      const prev = (await c.query(`SELECT avatar FROM users WHERE id = $1 FOR UPDATE`, [req.user.id])).rows[0]?.avatar;
      await c.query(`UPDATE users SET avatar = $2 WHERE id = $1`, [req.user.id, id]);
      if (prev) await c.query(`DELETE FROM files WHERE id = $1`, [prev]);
      return prev;
    });
    if (old) await rm(pathOf(old), { force: true });
    return { avatar: id };
  });

  app.delete("/me/avatar", async (req) => {
    const prev = (await one(`SELECT avatar FROM users WHERE id = $1`, [req.user.id]))?.avatar;
    if (!prev) return { avatar: null };
    await q(`DELETE FROM files WHERE id = $1`, [prev]); // users.avatar → NULL (ON DELETE SET NULL)
    await rm(pathOf(prev), { force: true });
    return { avatar: null };
  });

  // Фото видят сам пользователь и те, с кем он состоит в одном пространстве
  app.get("/avatars/:id", async (req, reply) => {
    const id = cleanId(req.params.id);
    const f = await one(
      `SELECT f.mime, f.size FROM users u JOIN files f ON f.id = u.avatar
       WHERE u.avatar = $1 AND (u.id = $2 OR EXISTS (
         SELECT 1 FROM workspace_members a JOIN workspace_members b ON b.workspace_id = a.workspace_id
         WHERE a.user_id = u.id AND a.status = 'active' AND b.user_id = $2 AND b.status = 'active'))`,
      [id, req.user.id]
    );
    if (!f) fail(404, "file_not_found");
    reply
      .header("Content-Type", f.mime)
      .header("Content-Length", f.size)
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .header("X-Content-Type-Options", "nosniff");
    return reply.send(createReadStream(pathOf(id)));
  });

  app.delete("/files/:id", async (req) => {
    const id = cleanId(req.params.id);
    const f = await one(`SELECT * FROM files WHERE id = $1`, [id]);
    if (!f) return { ok: true };
    const mine = f.owner_id === req.user.id;
    if (!mine && !(f.workspace_id && MANAGE_ROLES.includes(await roleIn(req.user.id, f.workspace_id)))) fail(403, "forbidden");
    if (await fileInUse(pool, id)) fail(409, "file_in_use");
    await q(`DELETE FROM files WHERE id = $1`, [id]);
    await rm(pathOf(id), { force: true });
    return { ok: true };
  });
}
