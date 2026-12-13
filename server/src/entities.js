import { cleanId, fail, HttpError, projectWorkspace, requireWrite, roleIn } from "./access.js";

// Сохранение и удаление проектов, записей и слоёв карты — общее для старых маршрутов
// (PUT/DELETE /projects, /records, /layers) и для /sync/push. Работает на клиенте
// транзакции c: строку блокируем FOR UPDATE, чтобы проверка версии и запись были атомарны.
// Версию поднимает и журнал синхронизации пишет триггер (migrations/004_sync.sql).
//
// baseVersion — версия, которую клиент видел перед правкой. Если на сервере она уже другая
// (кто-то успел изменить), бросаем conflict с текущей копией сервера. Без baseVersion
// (сайт, старые маршруты) — последняя запись побеждает, как раньше.

export class ConflictError extends HttpError {
  constructor(current) {
    super(409, "conflict", "Объект уже изменён на сервере");
    this.current = current;
  }
}

const strip = (obj, keys) => {
  const out = { ...(obj ?? {}) };
  for (const k of keys) delete out[k];
  return out;
};

function coordsOf(r) {
  const lat = Number(r?.coords?.lat);
  const lon = Number(r?.coords?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : [null, null];
}

const recordNumber = (id) => Number(/GN-(\d+)/.exec(id)?.[1] ?? 0);

function checkVersion(row, baseVersion, view) {
  if (baseVersion == null || !row) return;
  if (Number(baseVersion) !== row.version) throw new ConflictError(view(row));
}

// Объекты в том виде, как их держит клиент (как в /bootstrap)
export const projectView = (p) => ({ ...p.data, id: p.id, workspace: p.workspace_id, version: p.version, updatedAt: p.updated_at });
export const recordView = (r) => ({ ...r.data, id: r.id, project: r.project_id, workspace: r.workspace_id, version: r.version, updatedAt: r.updated_at });
export const layerView = (l) => ({
  ...l.data,
  id: l.id,
  project: l.project_id,
  scope: l.scope,
  author: l.author,
  version: l.version,
  updatedAt: l.updated_at,
});

// ---------- Проекты ----------

export async function saveProject(c, user, rawId, body, { baseVersion } = {}) {
  const id = cleanId(rawId);
  const existing = (await c.query(`SELECT * FROM projects WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  // Проект не переносится между пространствами — пространство берём из базы
  const wsId = existing?.workspace_id ?? cleanId(body?.workspace);
  await requireWrite(user.id, wsId);
  checkVersion(existing, baseVersion, projectView);
  const data = strip(body, ["id", "workspace", "updatedLabel", "version", "updatedAt", "updated"]);
  const row = existing
    ? (await c.query(`UPDATE projects SET data = $2 WHERE id = $1 RETURNING *`, [id, data])).rows[0]
    : (await c.query(`INSERT INTO projects (id, workspace_id, data, created_by) VALUES ($1, $2, $3, $4) RETURNING *`, [id, wsId, data, user.id]))
        .rows[0];
  return { id, version: row.version };
}

export async function deleteProject(c, user, rawId, { baseVersion } = {}) {
  const id = cleanId(rawId);
  const p = (await c.query(`SELECT * FROM projects WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!p) return { id, deleted: true };
  await requireWrite(user.id, p.workspace_id);
  checkVersion(p, baseVersion, projectView);
  await c.query(`DELETE FROM projects WHERE id = $1`, [id]); // записи и слои проекта — каскадом
  return { id, deleted: true };
}

// ---------- Записи ----------
// create — новая запись. Если номер в пространстве уже занят (другой участник успел
// раньше), выдаём следующий свободный и возвращаем его в id — клиент переименует у себя.

export async function saveRecord(c, user, rawId, body, { create = false, baseVersion } = {}) {
  let id = cleanId(rawId);
  const projectId = cleanId(body?.project);
  const wsId = await projectWorkspace(projectId);
  await requireWrite(user.id, wsId);
  const data = strip(body, ["id", "project", "workspace", "version", "updatedAt"]);
  const [lat, lon] = coordsOf(data);
  // Новые номера выдаём по очереди: блокировка на пространство, чтобы двое не взяли один номер
  if (create) await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`records:${wsId}`]);
  const existing = (await c.query(`SELECT * FROM records WHERE workspace_id = $1 AND id = $2 FOR UPDATE`, [wsId, id])).rows[0];

  if (existing && !create) {
    checkVersion(existing, baseVersion, recordView);
    const row = (
      await c.query(`UPDATE records SET project_id = $3, lat = $4, lon = $5, data = $6 WHERE workspace_id = $1 AND id = $2 RETURNING version`, [
        wsId,
        id,
        projectId,
        lat,
        lon,
        data,
      ])
    ).rows[0];
    return { id, version: row.version };
  }
  if (existing) {
    const ids = (await c.query(`SELECT id FROM records WHERE workspace_id = $1`, [wsId])).rows;
    const max = ids.reduce((m, r) => Math.max(m, recordNumber(r.id)), 0);
    id = `GN-${String(max + 1).padStart(4, "0")}`;
  }
  const row = (
    await c.query(
      `INSERT INTO records (workspace_id, id, project_id, lat, lon, data, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING version`,
      [wsId, id, projectId, lat, lon, data, user.id]
    )
  ).rows[0];
  return { id, version: row.version };
}

export async function deleteRecord(c, user, rawId, rawProject, { baseVersion } = {}) {
  const id = cleanId(rawId);
  const wsId = await projectWorkspace(cleanId(rawProject));
  await requireWrite(user.id, wsId);
  const r = (await c.query(`SELECT * FROM records WHERE workspace_id = $1 AND id = $2 FOR UPDATE`, [wsId, id])).rows[0];
  checkVersion(r, baseVersion, recordView);
  await c.query(`DELETE FROM records WHERE workspace_id = $1 AND id = $2`, [wsId, id]);
  return { id, deleted: true };
}

// ---------- Слои карты ----------

async function layerTarget(user, existing, body) {
  if (existing) {
    if (existing.scope === "personal") {
      if (existing.owner_id !== user.id) fail(404, "layer_not_found");
    } else await requireWrite(user.id, existing.workspace_id);
  }
  if (body.scope === "personal") return { scope: "personal", wsId: null, projectId: null };
  const projectId = cleanId(body.project);
  const wsId = await projectWorkspace(projectId);
  await requireWrite(user.id, wsId);
  return { scope: "project", wsId, projectId };
}

export async function saveLayer(c, user, rawId, body, { baseVersion } = {}) {
  const id = cleanId(rawId);
  const existing = (await c.query(`SELECT * FROM map_layers WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  const { scope, wsId, projectId } = await layerTarget(user, existing, body ?? {});
  checkVersion(existing, baseVersion, layerView);
  const data = strip(body, ["id", "project", "scope", "author", "version", "updatedAt"]);
  const row = existing
    ? (
        await c.query(`UPDATE map_layers SET scope = $2, workspace_id = $3, project_id = $4, data = $5 WHERE id = $1 RETURNING version`, [
          id,
          scope,
          wsId,
          projectId,
          data,
        ])
      ).rows[0]
    : (
        await c.query(
          `INSERT INTO map_layers (id, scope, workspace_id, project_id, owner_id, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING version`,
          [id, scope, wsId, projectId, user.id, data]
        )
      ).rows[0];
  return { id, version: row.version };
}

export async function deleteLayer(c, user, rawId, { baseVersion } = {}) {
  const id = cleanId(rawId);
  const l = (await c.query(`SELECT * FROM map_layers WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!l) return { id, deleted: true };
  if (l.scope === "personal" ? l.owner_id !== user.id : !(await roleIn(user.id, l.workspace_id))) fail(404, "layer_not_found");
  if (l.scope !== "personal") await requireWrite(user.id, l.workspace_id);
  checkVersion(l, baseVersion, layerView);
  await c.query(`DELETE FROM map_layers WHERE id = $1`, [id]);
  return { id, deleted: true };
}
