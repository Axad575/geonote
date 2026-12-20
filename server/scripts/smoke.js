// Сквозная проверка API на запущенном сервере: npm run smoke [-- http://адрес:порт]
// Создаёт двух пользователей с уникальной почтой и проходит основные сценарии.
// Консоль разработчика проверяется, если заданы SMOKE_DEV_EMAIL (почта из
// GN_DEVELOPER_EMAILS) и SMOKE_DEV_PASSWORD; такого аккаунта нет — он будет создан.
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

// ---------- Тикеты ----------
const upload = (token, id, type, name, body = bytes) =>
  call(token, "PUT", `/files/${id}`, body, { ...bin, "x-file-type": type, "x-file-name": encodeURIComponent(name) });
await upload(A, `tf-${tag}`, "text/html", "снимок.html");
r = await call(A, "POST", "/tickets", { subject: "Нет синхронизации", category: "sync", text: "Две записи не ушли", workspace: so, record: "GN-0001", files: [`tf-${tag}`] });
const tk = r.data.ticket?.id;
check("тикет создан с вложением", r.status === 200 && tk > 1000 && r.data.ticket.messages[0].files[0]?.name === "снимок.html", JSON.stringify(r.data));
r = await call(A, "POST", "/tickets", { subject: "x", category: "bug", text: " " });
check("тикет без текста → 400", r.status === 400);
r = await call(E, "POST", "/tickets", { subject: "Чужой файл", category: "bug", text: "x", files: [`tf-${tag}`] });
check("чужой файл не прикрепить → 400", r.status === 400 && (await call(E, "GET", "/tickets")).data.tickets.length === 0);
r = await call(E, "POST", `/tickets/${tk}/messages`, { text: "взлом" });
check("чужой тикет → 404", r.status === 404 && (await call(E, "GET", `/files/tf-${tag}`)).status === 404);
r = await upload(A, `tf-${tag}`, "text/plain", "x");
check("вложение не подменить и не удалить → 409", r.status === 409 && (await call(A, "DELETE", `/files/tf-${tag}`)).status === 409);
const html = await fetch(`${BASE}/v1/files/tf-${tag}`, { headers: { authorization: `Bearer ${A}` } });
check("HTML отдаётся только как скачивание", html.headers.get("content-disposition")?.startsWith("attachment"));

// ---------- Предложения в библиотеку ----------
r = await call(A, "PUT", `/library/suggestions/s0-${tag}`, { title: "X", section: "papers", url: "javascript:alert(1)" });
check("предложение: опасная ссылка → 400", r.status === 400);
await upload(A, `sg1-${tag}`, "application/pdf", "книга.pdf");
await upload(A, `sg2-${tag}`, "application/pdf", "черновик.pdf");
r = await call(A, "PUT", `/library/suggestions/s1-${tag}`, { title: "Книга", section: "literature", fileId: `sg1-${tag}` });
await call(A, "PUT", `/library/suggestions/s2-${tag}`, { title: "Черновик", section: "papers", fileId: `sg2-${tag}` });
check("предложение с файлом", r.status === 200, JSON.stringify(r.data));
r = await call(A, "PUT", `/library/suggestions/s3-${tag}`, { title: "Ссылка", section: "papers", url: "https://example.com" });
r = await call(A, "DELETE", `/library/suggestions/s3-${tag}`);
r = await call(A, "GET", "/library");
check("предложения видны автору", r.data.library.suggestions.length === 2 && r.data.library.suggestions.every((s) => s.status === "review" && s.fileName), JSON.stringify(r.data));

// ---------- Консоль разработчика (/admin) ----------
for (const p of ["overview", "users", "organizations", "projects", "system", "audit", "tickets", "library"]) {
  r = await call(A, "GET", `/admin/${p}`);
  check(`admin: ${p} закрыт для обычного пользователя → 403`, r.status === 403);
}
const devEmail = process.env.SMOKE_DEV_EMAIL;
if (!devEmail) console.log("– консоль разработчика пропущена: SMOKE_DEV_EMAIL не задан");
else {
  const cred = { email: devEmail, password: process.env.SMOKE_DEV_PASSWORD, name: "Разработчик" };
  r = await call(null, "POST", "/auth/login", cred);
  if (r.status === 401) r = await call(null, "POST", "/auth/register", cred);
  const D = r.data.token;
  check("admin: вход разработчика", r.data.user?.role === "developer", JSON.stringify(r.data));
  const reason = "проверка smoke";

  r = await call(D, "GET", "/admin/overview");
  check("admin: обзор", r.data.counts?.users >= 3 && r.data.newUsers.length === 90 && r.data.records.length === 14 && r.data.newUsers.at(-1).n >= 3, JSON.stringify(r.data).slice(0, 400));
  r = await call(D, "GET", "/admin/system");
  check("admin: система", r.data.db?.bytes > 0 && r.data.db.migration.name >= "006" && Array.isArray(r.data.errors), JSON.stringify(r.data));
  r = await call(D, "GET", "/admin/users");
  const uOf = (email) => r.data.users.find((u) => u.email === email);
  const bobId = uOf(bob.email)?.id, aliceId = uOf(alice.email)?.id, devId = uOf(devEmail)?.id;
  check("admin: пользователи с организациями, без хеша пароля", uOf(bob.email)?.orgs.some((o) => o.id === org && o.role === "viewer") && !JSON.stringify(r.data).includes("scrypt"));
  check("admin: роль из списка помечена", uOf(devEmail)?.fixedRole === true && uOf(bob.email)?.fixedRole === false);
  r = await call(D, "GET", "/admin/projects");
  check("admin: проекты", r.data.projects.some((p) => p.id === sp && p.org.id === so && p.recordCount === 1), JSON.stringify(r.data.projects[0]));
  r = await call(D, "GET", `/admin/projects/${sp}`);
  check("admin: проект с записями", r.data.records?.length === 1 && r.data.project.org.owner === alice.email);

  // Тикеты
  r = await call(D, "GET", "/admin/tickets");
  const seen = r.data.tickets?.find((x) => x.id === tk);
  check("admin: тикет с автором и организацией", seen?.userEmail === alice.email && seen.org?.kind === "org" && seen.record === "GN-0001", JSON.stringify(seen));
  check("admin: вложение тикета доступно", (await call(D, "GET", `/files/tf-${tag}`)).status === 200);
  r = await call(D, "POST", `/admin/tickets/${tk}/messages`, { text: "Проверяем" });
  check("admin: ответ → ждём пользователя", r.data.ticket?.status === "waiting" && r.data.ticket.messages[1]?.author === devEmail, JSON.stringify(r.data));
  r = await call(A, "GET", "/sync/changes?since=0");
  check("тикет: счётчик непрочитанных", r.data.unreadTickets === 1);
  r = await call(A, "GET", "/tickets");
  check("тикет: ответ виден, имя сотрудника — нет", r.data.tickets[0].unread && r.data.tickets[0].messages[1].from === "support" && !JSON.stringify(r.data).includes(devEmail));
  r = await call(A, "POST", `/tickets/${tk}/read`);
  check("тикет: прочитан", r.data.unreadTickets === 0);
  r = await call(A, "POST", `/tickets/${tk}/messages`, { text: "Спасибо" });
  check("тикет: ответ пользователя → в работе", r.data.ticket?.status === "in_progress");
  r = await call(D, "PATCH", `/admin/tickets/${tk}`, { priority: "high", status: "closed" });
  check("admin: приоритет и закрытие", r.data.ticket?.priority === "high" && r.data.ticket.status === "closed");
  r = await call(A, "POST", `/tickets/${tk}/messages`, { text: "Ещё" });
  check("тикет: в закрытый не написать → 409", r.status === 409);
  r = await call(A, "POST", `/tickets/${tk}/status`, { status: "open" });
  check("тикет: открыт снова", r.data.ticket?.status === "open");

  // Библиотека
  const meta = { title: "Книга (ред.)", section: "literature", topic: "methods", format: "pdf", lang: "ru", year: 2020, tags: ["поле"] };
  r = await call(D, "GET", "/admin/library");
  check("admin: предложения на проверке", r.data.suggestions?.filter((s) => s.userEmail === alice.email && s.status === "review").length === 2);
  r = await call(D, "POST", `/admin/library/suggestions/s1-${tag}/approve`, meta);
  const cid = r.data.id;
  check("admin: предложение опубликовано", r.status === 200 && cid, JSON.stringify(r.data));
  r = await call(D, "POST", `/admin/library/suggestions/s1-${tag}/approve`, meta);
  check("admin: второй раз → 409", r.status === 409);
  r = await call(D, "POST", `/admin/library/suggestions/s2-${tag}/reject`, {});
  check("admin: отказ без причины → 400", r.status === 400);
  r = await call(D, "POST", `/admin/library/suggestions/s2-${tag}/reject`, { reason: "Нет прав" });
  r = await call(A, "GET", "/library");
  const sugg = (id) => r.data.library.suggestions.find((s) => s.id === id);
  check("автор видит решения", sugg(`s1-${tag}`).catalogId === cid && sugg(`s2-${tag}`).status === "rejected" && sugg(`s2-${tag}`).note === "Нет прав");
  check("файл отказа удалён", (await call(A, "GET", `/files/sg2-${tag}`)).status === 404);
  r = await call(E, "GET", "/bootstrap");
  check("каталог виден всем", r.data.library.catalog?.some((d) => d.id === cid && d.fileId === `sg1-${tag}`) && (await call(E, "GET", `/files/sg1-${tag}`)).status === 200);
  check("автор не подменит опубликованный файл", (await upload(A, `sg1-${tag}`, "application/pdf", "x.pdf")).status === 403);
  r = await call(D, "POST", `/admin/library/docs/${cid}/visibility`, { hidden: true });
  r = await call(E, "GET", "/library");
  check("скрытый документ и файл не видны", !r.data.library.catalog.some((d) => d.id === cid) && (await call(E, "GET", `/files/sg1-${tag}`)).status === 404);
  r = await call(D, "POST", "/admin/library/docs", meta);
  check("admin: без файла и ссылки → 400", r.status === 400 && r.data.error === "source_required");
  await upload(D, `cf-${tag}`, "application/pdf", "новая.pdf");
  r = await call(D, "PUT", `/admin/library/docs/${cid}`, { ...meta, fileId: `cf-${tag}` });
  check("admin: замена файла удаляет старый", r.status === 200 && (await call(D, "GET", `/files/sg1-${tag}`)).status === 404);
  r = await call(D, "DELETE", `/admin/library/docs/${cid}`);
  check("admin: документ удалён вместе с файлом", r.status === 200 && (await call(D, "GET", `/files/cf-${tag}`)).status === 404);
  r = await call(D, "GET", "/admin/audit");
  check(
    "журнал: тикет и библиотека",
    r.data.entries.filter((e) => e.entityId === String(tk) || e.entityId === cid).map((e) => e.action).reverse().join() ===
      "ticket.reply,ticket.update,library.approve,library.hide,library.edit,library.remove"
  );

  // Организация: приостановка — только чтение
  const suspend = (verb, body) => call(D, "POST", `/admin/organizations/${so}/${verb}`, body);
  r = await suspend("suspend", {});
  check("admin: без причины → 400", r.status === 400 && r.data.error === "reason_required");
  r = await suspend("suspend", { reason });
  check("admin: организация приостановлена", r.status === 200, JSON.stringify(r.data));
  r = await call(A, "PUT", "/records/GN-0001", { project: sp, measurements: [] });
  check("приостановлена: запись → 403", r.status === 403 && r.data.error === "workspace_suspended");
  r = await push(A, [{ opId: `s1-${tag}`, entity: "record", op: "upsert", id: "GN-0001", data: { project: sp, measurements: [] } }]);
  check("приостановлена: sync/push → error", r.data.results[0].error === "workspace_suspended");
  r = await call(A, "PUT", `/files/sf-${tag}?workspace=${so}`, bytes, bin);
  check("приостановлена: файл → 403", r.status === 403);
  r = await call(A, "DELETE", `/workspaces/${so}`);
  check("приостановлена: владелец не удаляет и не теряет её", r.status === 403);
  r = await call(A, "GET", "/bootstrap");
  check("приостановлена: данные читаются", r.data.projects.some((p) => p.id === sp) && r.data.workspaces.find((w) => w.id === so)?.suspended === true);
  r = await suspend("resume", {});
  r = await call(A, "PUT", "/records/GN-0001", { project: sp, measurements: [] });
  check("возобновлена: запись снова работает", r.status === 200);

  // «Войти как»
  const user = (id, verb, body) => call(D, "POST", `/admin/users/${id}/${verb}`, body);
  r = await user(bobId, "impersonate", {});
  check("войти как: без причины → 400", r.status === 400);
  r = await user(devId, "impersonate", { reason });
  check("войти как: сам в себя нельзя", r.status === 409);
  r = await user(bobId, "impersonate", { reason });
  const I = r.data.token;
  check("войти как: сеанс открыт", r.status === 200 && I);
  r = await call(I, "GET", "/bootstrap");
  check("войти как: видны данные пользователя", r.data.user?.email === bob.email);
  r = await call(I, "PATCH", "/me", { name: "Взлом" });
  check("войти как: изменения запрещены", r.status === 403 && r.data.error === "impersonation_read_only");
  r = await call(I, "POST", "/sync/push", { clientId: "x", ops: [] });
  check("войти как: sync/push запрещён", r.status === 403);
  r = await call(I, "POST", "/auth/logout");
  check("войти как: выход", r.status === 200 && (await call(I, "GET", "/me")).status === 401);

  // Роль
  r = await user(bobId, "role", { role: "developer", reason });
  check("роль: выдана", r.status === 200 && (await call(B, "GET", "/admin/overview")).status === 200);
  r = await user(bobId, "block", { reason });
  check("разработчика нельзя заблокировать", r.status === 409 && r.data.error === "is_developer");
  r = await call(null, "POST", "/auth/login", bob);
  const B2 = r.data.token;
  check("роль: сохраняется после нового входа", r.data.user.role === "developer");
  r = await call(B2, "POST", `/admin/users/${devId}/role`, { role: "user", reason });
  check("роль: из GN_DEVELOPER_EMAILS не снять", r.status === 409 && r.data.error === "fixed_role");
  r = await call(B2, "POST", `/admin/users/${aliceId}/impersonate`, { reason });
  const I2 = r.data.token;
  r = await user(bobId, "role", { role: "user", reason });
  check("роль: снята, сеансы завершены", r.status === 200 && (await call(B2, "GET", "/me")).status === 401);
  check("роль: снята — его сеанс «войти как» тоже", (await call(I2, "GET", "/me")).status === 401);
  r = await call(null, "POST", "/auth/login", bob);
  const B3 = r.data.token;
  check("роль: после входа — обычный пользователь", r.data.user.role === "user");

  // Блокировка
  r = await user(devId, "block", { reason });
  check("блокировка: себя нельзя", r.status === 409);
  r = await user(bobId, "block", { reason });
  check("блокировка: сеанс завершён", r.status === 200 && (await call(B3, "GET", "/me")).status === 401);
  r = await call(null, "POST", "/auth/login", bob);
  check("блокировка: вход → 403 blocked", r.status === 403 && r.data.error === "blocked");
  r = await call(null, "POST", "/auth/login", { ...bob, password: "wrong123" });
  check("блокировка: с неверным паролем не раскрывается", r.status === 401);
  r = await user(bobId, "impersonate", { reason });
  check("блокировка: войти как нельзя", r.status === 409);
  r = await user(bobId, "unblock", {});
  r = await call(null, "POST", "/auth/login", bob);
  check("разблокировка: вход работает", r.status === 200);
  const B4 = r.data.token;
  r = await user(bobId, "end-sessions", {});
  check("завершить сеансы", r.data.sessions === 1 && (await call(B4, "GET", "/me")).status === 401, JSON.stringify(r.data));
  r = await user("нет-такого", "block", { reason });
  check("неизвестный пользователь → 404", r.status === 404);

  r = await call(D, "GET", "/admin/audit");
  const acts = r.data.entries.filter((e) => e.entityId === bobId || e.entityId === so).map((e) => e.action).reverse().join();
  check(
    "журнал: все действия по порядку, отказы не записаны",
    acts === "org.suspend,org.resume,user.impersonate,user.grant_developer,user.revoke_developer,user.block,user.unblock,user.end_sessions",
    acts
  );
  check("журнал: автор и причина", r.data.entries.some((e) => e.action === "user.block" && e.entityId === bobId && e.actor === devEmail && e.reason === reason));
}

r = await call(A, "POST", "/auth/logout");
r = await call(A, "GET", "/me");
check("после выхода токен недействителен", r.status === 401);

console.log(failed ? `\nОшибок: ${failed}` : "\nВсё работает");
process.exit(failed ? 1 : 0);
