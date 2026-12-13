// Сквозная проверка API на запущенном сервере: npm run smoke [-- http://адрес:порт]
// Создаёт двух пользователей с уникальной почтой и проходит основные сценарии.
const BASE = (process.argv[2] || process.env.API_URL || "http://localhost:4000").replace(/\/$/, "");
const tag = Date.now().toString(36);
let failed = 0;

async function call(token, method, path, body, headers = {}) {
  const isBin = body instanceof Uint8Array;
  const res = await fetch(`${BASE}/v1${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body && !isBin ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? (isBin ? body : JSON.stringify(body)) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer());
  return { status: res.status, data };
}

function check(name, ok, extra = "") {
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` ${extra}`}`);
  if (!ok) failed++;
}

const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
check("health", health?.ok, JSON.stringify(health));

const alice = { email: `alice-${tag}@test.local`, password: "test1234", name: "Алиса" };
const bob = { email: `bob-${tag}@test.local`, password: "test1234", name: "Боб" };

let r = await call(null, "POST", "/auth/register", alice);
check("регистрация", r.status === 200 && r.data.token, JSON.stringify(r.data));
const A = r.data.token;
r = await call(null, "POST", "/auth/register", alice);
check("повторная регистрация → 409", r.status === 409);
r = await call(null, "POST", "/auth/register", { ...bob, password: "short" });
check("слабый пароль → 400", r.status === 400);
r = await call(null, "POST", "/auth/register", bob);
const B = r.data.token;

r = await call(null, "POST", "/auth/login", { email: alice.email, password: "wrong123" });
check("неверный пароль → 401", r.status === 401);
r = await call(null, "POST", "/auth/login", { email: alice.email, password: alice.password });
check("вход", r.status === 200 && r.data.user.email === alice.email);
r = await call(null, "GET", "/bootstrap");
check("без токена → 401", r.status === 401);

r = await call(A, "GET", "/bootstrap");
const personal = r.data.workspaces?.[0];
check("личное пространство", personal?.kind === "personal" && personal.members[0].role === "owner", JSON.stringify(r.data));

const org = `org-${tag}`;
r = await call(A, "POST", "/workspaces", { id: org, name: "Партия", region: "Ташкент", invites: [bob.email] });
check("создание организации с приглашением", r.status === 200);
r = await call(B, "GET", "/bootstrap");
check("Боб видит приглашение", r.data.invitations?.some((i) => i.id === org && i.from === alice.name), JSON.stringify(r.data.invitations));
r = await call(B, "PUT", `/projects/p-${tag}`, { workspace: org, name: "Чужой" });
check("до принятия писать нельзя", r.status === 404);
r = await call(B, "POST", `/invitations/${org}/accept`);
check("принятие приглашения", r.status === 200);

const project = `p-${tag}`;
r = await call(A, "PUT", `/projects/${project}`, { workspace: org, name: "Проект А", members: [{ id: alice.email, role: "lead" }] });
check("проект создан", r.status === 200);
r = await call(A, "PUT", `/projects/${project}`, { workspace: org, name: "Проект А (изм.)" });
check("проект изменён", r.status === 200);

r = await call(A, "PUT", `/records/GN-0001?create=1`, { project, author: alice.email, coords: { lat: 41.3, lon: 69.2 }, measurements: [] });
check("запись GN-0001", r.data.id === "GN-0001");
r = await call(B, "PUT", `/records/GN-0001?create=1`, { project, author: bob.email, measurements: [] });
check("конфликт номера → GN-0002", r.data.id === "GN-0002", JSON.stringify(r.data));
r = await call(B, "PUT", `/records/GN-0002`, { project, author: bob.email, summary: "правка", measurements: [] });
check("запись изменена", r.status === 200);

// Маршрут с треком и его точка (поля маршрута хранятся в data как есть)
const track = [[41.2921, 69.2078], [41.2953, 69.2121], [41.2969, 69.2155]];
r = await call(A, "PUT", `/records/GN-0003?create=1`, { project, type: "route", routeNo: "М-1", track, trackKm: 0.89, coords: { lat: 41.2921, lon: 69.2078 }, measurements: [] });
check("маршрут GN-0003", r.data.id === "GN-0003");
r = await call(A, "PUT", `/records/GN-0004?create=1`, { project, type: "outcrop", routeId: "GN-0003", routePoint: 1, interval: "делювий", coords: { lat: 41.2953, lon: 69.2121 }, measurements: [] });
check("точка маршрута GN-0004", r.data.id === "GN-0004");

r = await call(A, "PUT", `/layers/L-${tag}`, { project, name: "Контуры", format: "geojson", data: { type: "FeatureCollection", features: [] } });
check("слой проекта", r.status === 200);
r = await call(A, "PUT", `/layers/X-${tag}`, { scope: "personal", name: "Моя подложка", format: "xyz", url: "https://t/{z}/{x}/{y}.png" });
check("личная подложка", r.status === 200);

const bytes = new TextEncoder().encode("hello geonote");
r = await call(A, "PUT", `/files/f-${tag}?workspace=${org}`, bytes, {
  "content-type": "application/octet-stream",
  "x-file-type": "text/plain",
  "x-file-name": encodeURIComponent("заметка.txt"),
});
check("загрузка файла", r.status === 201 && r.data.size === bytes.length, JSON.stringify(r.data));
r = await call(B, "GET", `/files/f-${tag}`);
check("участник скачивает файл", r.status === 200 && new TextDecoder().decode(r.data) === "hello geonote");

r = await call(A, "PUT", `/library/u-${tag}`, { title: "Мой отчёт", fileName: "r.pdf" });
check("свой документ", r.status === 200);
r = await call(A, "PATCH", `/me/state`, { saved: ["1", `u-${tag}`] });
check("избранное", r.status === 200);

r = await call(B, "GET", "/bootstrap");
const bb = r.data;
check("Боб видит проект и 4 записи", bb.projects?.some((p) => p.id === project) && bb.records?.filter((x) => x.project === project).length === 4);
const rRoute = bb.records?.find((x) => x.id === "GN-0003");
const rPoint = bb.records?.find((x) => x.id === "GN-0004");
check("трек и номер маршрута сохранились", rRoute?.track?.length === 3 && rRoute.routeNo === "М-1");
check("точка привязана к маршруту", rPoint?.routeId === "GN-0003" && rPoint.routePoint === 1 && rPoint.interval === "делювий");
check("Боб видит слой проекта, но не чужую подложку", bb.layers?.some((l) => l.id === `L-${tag}`) && !bb.layers?.some((l) => l.id === `X-${tag}`));

r = await call(A, "POST", `/workspaces/${org}/members`, { email: `carol-${tag}@test.local`, role: "viewer" });
check("приглашение по email", r.status === 200);
r = await call(A, "PATCH", `/workspaces/${org}/members/${encodeURIComponent(bob.email)}`, { role: "viewer" });
check("смена роли", r.status === 200);
r = await call(B, "PUT", `/records/GN-0002`, { project, measurements: [] });
check("наблюдатель не может править → 403", r.status === 403);

r = await call(A, "GET", `/bootstrap`);
const a = r.data;
check("у Алисы слой, подложка, документ, избранное", a.layers.length === 2 && a.library.mine.length === 1 && a.library.state.saved?.length === 2);

// Профиль
r = await call(A, "PATCH", "/me", { name: "Алиса Каримова", position: "Геолог", phone: "+998 90 000-00-00", bio: "Чаткал" });
check("профиль: сохранение", r.status === 200 && r.data.user.name === "Алиса Каримова" && r.data.user.position === "Геолог");
r = await call(A, "PATCH", "/me", { phone: "" });
check("профиль: частичная правка не трогает остальное", r.data.user.phone === "" && r.data.user.bio === "Чаткал" && r.data.user.name === "Алиса Каримова");
r = await call(A, "PATCH", "/me", { name: "  " });
check("профиль: пустое имя → 400", r.status === 400);
r = await call(B, "GET", "/bootstrap");
check("Боб видит новое имя Алисы", r.data.workspaces.some((w) => w.members.some((m) => m.email === alice.email && m.name === "Алиса Каримова")));
await call(A, "PATCH", "/me", { name: alice.name });

// Фото профиля: минимальный PNG 1×1
const png = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
);
const bin = { "content-type": "application/octet-stream" };
r = await call(A, "PUT", "/me/avatar", new TextEncoder().encode("<svg onload=alert(1)>"), bin);
check("аватар: не картинка → 415", r.status === 415);
r = await call(A, "PUT", "/me/avatar", png, bin);
const av1 = r.data.avatar;
check("аватар: загрузка", r.status === 200 && av1?.startsWith("avatar-"), JSON.stringify(r.data));
r = await call(A, "GET", "/me");
check("аватар в профиле", r.data.user.avatar === av1);
r = await call(B, "GET", "/bootstrap");
check("Боб видит аватар Алисы в участниках", r.data.workspaces.some((w) => w.members.some((m) => m.email === alice.email && m.avatar === av1)));
r = await call(B, "GET", `/avatars/${av1}`);
check("Боб (в одном пространстве) получает картинку", r.status === 200 && r.data.length === png.length);
const eve = { email: `eve-${tag}@test.local`, password: "test1234", name: "Ева" };
const E = (await call(null, "POST", "/auth/register", eve)).data.token;
r = await call(E, "GET", `/avatars/${av1}`);
check("посторонний не видит аватар → 404", r.status === 404);
r = await call(A, "PUT", "/me/avatar", png, bin);
const av2 = r.data.avatar;
r = await call(A, "GET", `/avatars/${av1}`);
check("замена: старый файл удалён", av2 && av2 !== av1 && r.status === 404);
r = await call(A, "DELETE", "/me/avatar");
r = await call(A, "GET", "/me");
check("удаление аватара", r.data.user.avatar === null);

// ---------- Синхронизация (/sync) ----------
const so = `sync-${tag}`;
const sp = `sp-${tag}`;
await call(A, "POST", "/workspaces", { id: so, name: "Синхр", invites: [eve.email] });
await call(E, "POST", `/invitations/${so}/accept`);
const push = (token, ops, clientId = "test") => call(token, "POST", "/sync/push", { clientId, ops });
async function pullAll(token, since = 0, extra = "") {
  const all = [];
  let cur = since, res;
  do {
    res = (await call(token, "GET", `/sync/changes?since=${cur}${extra}`)).data;
    all.push(...res.changes);
    cur = res.cursor;
  } while (res.more);
  return { changes: all, cursor: cur, workspaces: res.workspaces };
}
const find = (ch, entity, id) => ch.find((c) => c.entity === entity && c.id === id);

const ops1 = [
  { opId: `o1-${tag}`, entity: "project", op: "upsert", id: sp, data: { workspace: so, name: "Офлайн-проект" } },
  { opId: `o2-${tag}`, entity: "record", op: "upsert", id: "GN-0001", create: true, data: { project: sp, coords: { lat: 41, lon: 69 }, measurements: [] } },
  { opId: `o3-${tag}`, entity: "layer", op: "upsert", id: `SL-${tag}`, data: { scope: "personal", name: "Личный" } },
];
r = await push(A, ops1);
check("sync: push создаёт проект, запись, слой", r.data.results?.every((x) => x.status === "ok") && r.data.results[1].version === 1, JSON.stringify(r.data));
r = await push(A, ops1);
check("sync: повтор opId не дублирует", r.data.results?.[1].id === "GN-0001");
let e0 = await pullAll(E, 0);
check(
  "sync: участник получает проект и запись, но не чужой личный слой",
  find(e0.changes, "project", sp)?.data?.name === "Офлайн-проект" &&
    find(e0.changes, "record", "GN-0001")?.data?.workspace === so &&
    !find(e0.changes, "layer", `SL-${tag}`) &&
    e0.changes.filter((c) => c.workspace === so && c.entity === "record").length === 1,
  JSON.stringify(e0.changes.map((c) => [c.entity, c.id, c.op]))
);
r = await pullAll(A, 0);
check("sync: владелец получает свой личный слой", find(r.changes, "layer", `SL-${tag}`)?.data?.name === "Личный");

r = await push(A, [{ opId: `o4-${tag}`, entity: "record", op: "upsert", id: "GN-0001", baseVersion: 1, data: { project: sp, summary: "Алиса", measurements: [] } }]);
check("sync: правка с верной версией → version 2", r.data.results[0].status === "ok" && r.data.results[0].version === 2, JSON.stringify(r.data));
r = await push(E, [{ opId: `o5-${tag}`, entity: "record", op: "upsert", id: "GN-0001", baseVersion: 1, data: { project: sp, summary: "Ева", measurements: [] } }]);
check("sync: устаревшая версия → conflict с копией сервера", r.data.results[0].status === "conflict" && r.data.results[0].current?.summary === "Алиса" && r.data.results[0].current?.version === 2, JSON.stringify(r.data));
r = await push(E, [{ opId: `o6-${tag}`, entity: "record", op: "upsert", id: "GN-0001", create: true, data: { project: sp, measurements: [] } }]);
check("sync: занятый номер при создании → GN-0002", r.data.results[0].id === "GN-0002", JSON.stringify(r.data));

let e1 = await pullAll(E, e0.cursor);
check("sync: изменения после курсора — по одному на объект", find(e1.changes, "record", "GN-0001")?.version === 2 && e1.changes.filter((c) => c.id === "GN-0001").length === 1, JSON.stringify(e1.changes));

await call(A, "PUT", `/records/GN-0001`, { project: sp, summary: "через сайт", measurements: [] });
r = await push(A, [{ opId: `o7-${tag}`, entity: "record", op: "delete", id: "GN-0002", data: { project: sp } }]);
check("sync: удаление", r.data.results[0].status === "ok" && r.data.results[0].deleted);
let e2 = await pullAll(E, e1.cursor);
check("sync: правка через старый PUT тоже в журнале", find(e2.changes, "record", "GN-0001")?.data?.summary === "через сайт" && find(e2.changes, "record", "GN-0001")?.version === 3);
check("sync: удаление приходит участнику", find(e2.changes, "record", "GN-0002")?.op === "delete");

await call(A, "PUT", `/layers/PL-${tag}`, { project: sp, name: "Общий" });
let e3 = await pullAll(E, e2.cursor);
check("sync: проектный слой виден участнику", find(e3.changes, "layer", `PL-${tag}`)?.op === "upsert");
await call(A, "PUT", `/layers/PL-${tag}`, { scope: "personal", name: "Стал личным" });
let e4 = await pullAll(E, e3.cursor);
check("sync: слой стал личным → у участника удаление", find(e4.changes, "layer", `PL-${tag}`)?.op === "delete", JSON.stringify(e4.changes));

r = await pullAll(E, 0, `&limit=1`);
const whole = await pullAll(E, 0);
check("sync: постранично (limit=1) — то же, что целиком", r.changes.length === whole.changes.length && r.cursor === whole.cursor);
r = await push(E, [{ opId: `o8-${tag}`, entity: "project", op: "upsert", id: `x-${tag}`, data: { workspace: org, name: "чужое" } }]);
check("sync: нет прав → error", r.data.results[0].status === "error", JSON.stringify(r.data));

await call(A, "DELETE", `/workspaces/${so}/members/${encodeURIComponent(eve.email)}`);
r = await pullAll(E, e4.cursor);
check("sync: исключённый участник не видит пространство", !r.workspaces.some((w) => w.id === so) && !r.changes.some((c) => c.workspace === so));

r = await call(A, "DELETE", `/projects/${project}`);
r = await call(A, "GET", `/bootstrap`);
check("удаление проекта убирает его записи", !r.data.records.some((x) => x.project === project));

r = await call(A, "POST", "/auth/logout");
r = await call(A, "GET", "/me");
check("после выхода токен недействителен", r.status === 401);

console.log(failed ? `\nОшибок: ${failed}` : "\nВсё работает");
process.exit(failed ? 1 : 0);
