import { rm } from "node:fs/promises";
import { join } from "node:path";
import { cleanId, fail } from "./access.js";
import { config } from "./config.js";

// Файлы на диске и их связь с тикетами и библиотекой (загрузка и скачивание — routes/files.js).

export const pathOf = (id) => join(config.filesDir, id);

// Файл, на который ссылается тикет, предложение или каталог: его нельзя заменить или удалить
export const fileInUse = async (c, id) =>
  (
    await c.query(
      `SELECT EXISTS (SELECT 1 FROM ticket_files WHERE file_id = $1)
         OR EXISTS (SELECT 1 FROM library_catalog WHERE file_id = $1)
         OR EXISTS (SELECT 1 FROM library_suggestions WHERE file_id = $1) AS used`,
      [id]
    )
  ).rows[0].used;

// id файла из тела запроса: прикрепить можно только свой личный файл, который ещё никуда не прикреплён
export async function ownFile(c, user, rawId) {
  if (!rawId) return null;
  const id = cleanId(rawId);
  const f = (await c.query(`SELECT owner_id, workspace_id FROM files WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!f || f.owner_id !== user.id) fail(400, "file_not_found");
  if (f.workspace_id || (await fileInUse(c, id))) fail(409, "file_in_use");
  return id;
}

// Удалить описание файла, если на него больше никто не ссылается. Возвращает id — байты
// с диска стирают после коммита (eraseFile), иначе откат оставил бы описание без файла.
export async function releaseFile(c, id) {
  if (!id || (await fileInUse(c, id))) return null;
  await c.query(`DELETE FROM files WHERE id = $1`, [id]);
  return id;
}

export async function eraseFile(id) {
  if (id) await rm(pathOf(id), { force: true });
}
