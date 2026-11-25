// Демо-данные консоли разработчика: вся система целиком (все организации и
// пользователи). Имена и адреса вымышленные. Заменить на API администратора.

export const devOrgs = [
  { id: "org_8f3a", name: "Qizilqum Geo", owner: "uid_4f21", plan: "pro", members: 12, projects: 7, records: 842, storageGb: 6.4, until: "2026-12-31", status: "active", region: "navoiy", created: "2025-09-02", limits: { members: 20, projects: 15, storageGb: 10 } },
  { id: "org_71c2", name: "Chatkal Survey", owner: "uid_9a10", plan: "trial", members: 4, projects: 2, records: 96, storageGb: 0.8, until: "2026-11-22", status: "trial", region: "tashkent", created: "2026-11-08", limits: { members: 5, projects: 3, storageGb: 2 } },
  { id: "org_55d9", name: "Nurota Minerals", owner: "uid_3c77", plan: "basic", members: 7, projects: 3, records: 410, storageGb: 2.1, until: "2026-11-30", status: "active", region: "jizzakh", created: "2026-02-14", limits: { members: 10, projects: 5, storageGb: 5 } },
  { id: "org_0b44", name: "Zarafshon Exploration", owner: "uid_b812", plan: "pro", members: 25, projects: 11, records: 2310, storageGb: 18, until: "2026-11-30", status: "suspended", region: "samarkand", created: "2024-11-20", limits: { members: 30, projects: 20, storageGb: 25 } },
  { id: "org_e5a0", name: "Ustyurt Field Lab", owner: "uid_51e3", plan: "basic", members: 5, projects: 2, records: 188, storageGb: 1.3, until: "2027-03-01", status: "active", region: "karakalpakstan", created: "2026-03-01", limits: { members: 10, projects: 5, storageGb: 5 } },
  { id: "org_c3d1", name: "Fergana Hydrogeo", owner: "uid_7d02", plan: "trial", members: 3, projects: 1, records: 21, storageGb: 0.2, until: "2026-11-27", status: "trial", region: "fergana", created: "2026-11-13", limits: { members: 5, projects: 3, storageGb: 2 } },
  { id: "org_a912", name: null, personal: true, owner: "uid_2e90", plan: "free", members: 1, projects: 1, records: 37, storageGb: 0.1, until: null, status: "active", region: "tashkent", created: "2026-06-18", limits: { members: 1, projects: 2, storageGb: 1 } },
  { id: "org_1f07", name: "Bukhara Core", owner: "uid_c440", plan: "basic", members: 2, projects: 0, records: 0, storageGb: 0, until: "2026-08-01", status: "deleted", region: "bukhara", created: "2025-12-10", limits: { members: 10, projects: 5, storageGb: 5 } },
];

// seen — когда был в последний раз (для Intl.RelativeTimeFormat)
export const devUsers = [
  { id: "uid_4f21", name: "Aziza Karimova", email: "aziza.k@example.uz", phone: "+998 ** *** ** 21", system: "user", orgs: [["org_8f3a", "owner"]], login: "email", seen: { value: -2, unit: "hour" }, active7: true, status: "active", created: "2025-09-02", records: 842, projects: 7, tickets: 2 },
  { id: "uid_6b33", name: "Timur Rakhimov", email: "t.rakhimov@example.uz", phone: "+998 ** *** ** 47", system: "user", orgs: [["org_8f3a", "member"], ["org_55d9", "member"]], login: "sms", seen: { value: -1, unit: "day" }, active7: true, status: "active", created: "2025-10-11", records: 315, projects: 4, tickets: 0 },
  { id: "uid_3c77", name: "Dilnoza Yusupova", email: "dilnoza.y@example.uz", phone: "+998 ** *** ** 05", system: "user", orgs: [["org_55d9", "owner"]], login: "email", seen: { value: -3, unit: "day" }, active7: true, status: "active", created: "2026-02-14", records: 220, projects: 3, tickets: 1 },
  { id: "uid_9a10", name: "Sardor Aliev", email: "sardor.aliev@example.uz", phone: "+998 ** *** ** 88", system: "user", orgs: [["org_71c2", "owner"]], login: "email", seen: { value: -5, unit: "hour" }, active7: true, status: "active", created: "2026-11-08", records: 64, projects: 2, tickets: 1 },
  { id: "uid_2b5f", name: "Kamola Ergasheva", email: "kamola.e@example.uz", phone: "+998 ** *** ** 13", system: "user", orgs: [["org_71c2", "member"]], login: "email", seen: { value: -37, unit: "day" }, active7: false, status: "unverified", created: "2026-10-12", records: 0, projects: 0, tickets: 0 },
  { id: "uid_b812", name: "Rustam Nazarov", email: "r.nazarov@example.uz", phone: "+998 ** *** ** 70", system: "user", orgs: [["org_0b44", "owner"]], login: "sms", seen: { value: -73, unit: "day" }, active7: false, status: "blocked", created: "2024-11-20", records: 1290, projects: 9, tickets: 4 },
  { id: "uid_51e3", name: "Gulnora Saidova", email: "gulnora.s@example.uz", phone: "+998 ** *** ** 32", system: "user", orgs: [["org_e5a0", "owner"]], login: "email", seen: { value: -6, unit: "day" }, active7: true, status: "active", created: "2026-03-01", records: 150, projects: 2, tickets: 0 },
  { id: "uid_7d02", name: "Bekzod Tursunov", email: "bekzod.t@example.uz", phone: "+998 ** *** ** 64", system: "user", orgs: [["org_c3d1", "owner"]], login: "email", seen: { value: 0, unit: "day" }, active7: true, status: "active", created: "2026-11-13", records: 21, projects: 1, tickets: 1 },
  { id: "uid_2e90", name: "Malika Rashidova", email: "malika.r@example.uz", phone: "+998 ** *** ** 19", system: "user", orgs: [["org_a912", "owner"]], login: "email", seen: { value: 0, unit: "day" }, active7: true, status: "active", created: "2026-06-18", records: 37, projects: 1, tickets: 0 },
  { id: "uid_c440", name: "Jasur Khasanov", email: "jasur.kh@example.uz", phone: "+998 ** *** ** 56", system: "user", orgs: [], login: "sms", seen: { value: -4, unit: "month" }, active7: false, status: "blocked", created: "2025-12-10", records: 0, projects: 0, tickets: 3 },
  { id: "uid_0d01", name: "Developer", email: "dev@geonote.uz", phone: "+998 ** *** ** 01", system: "developer", orgs: [], login: "email", seen: { value: 0, unit: "minute" }, active7: true, status: "active", created: "2024-09-01", records: 0, projects: 0, tickets: 0 },
  { id: "uid_0d02", name: "Nodira Islomova", email: "nodira.dev@example.uz", phone: "+998 ** *** ** 02", system: "developer", orgs: [["org_8f3a", "admin"]], login: "email", seen: { value: -1, unit: "day" }, active7: true, status: "active", created: "2024-09-01", records: 12, projects: 1, tickets: 0 },
];

// Показатели для «Обзора» (вся система, не только демо-строки выше)
export const devStats = {
  orgs: { total: 128, new30: 6 },
  users: { total: 1460, active7: 312 },
  records: { total: 48920, last7: 2140 },
  storage: { usedGb: 412, totalGb: 1024 },
};

// Новые пользователи по дням (последние 90 дней) и записи по дням (14 дней)
export const newUsersSeries = Array.from({ length: 90 }, (_, i) => Math.round(4 + 3 * Math.sin(i / 5) + (i % 7 === 0 ? 4 : 0) + i / 18));
export const recordsSeries = [270, 310, 240, 395, 430, 350, 480, 455, 385, 530, 552, 420, 505, 576];

// Состояние сервисов. metrics — ключи подписей из словаря и значения
export const devServices = [
  { id: "api", name: "API", status: "ok", metrics: [["p95", "120 ms"], ["errors5xx", "0.1%"]] },
  { id: "auth", name: "Auth", status: "ok", metrics: [["loginsPerMin", "14"], ["failedLogins", "3%"]] },
  { id: "pg", name: "Postgres primary", status: "ok", metrics: [["connections", "42 / 200"], ["disk", "38%"]] },
  { id: "replica", name: "Postgres replica", status: "lag", metrics: [["replicaLag", "2.4 s"], ["replicaState", "streaming"]] },
  { id: "redis", name: "Redis", status: "ok", metrics: [["memory", "410 MB"], ["queued", "12"]] },
  { id: "minio", name: "MinIO", status: "ok", metrics: [["used", "412 GB / 1 TB"], ["objects", "96k"]] },
];

export const devSync = { pending: 18, errors24: 2, conflicts24: 5 };
export const devBackups = { full: "2026-11-18T03:00", wal: "2026-11-19T14:30", restoreCheck: "2026-10-12" };

// Журнал ошибок: source, ключ текста, сколько раз
export const devErrors = [
  { at: "14:31", source: "API", key: "syncTimeout", count: 3 },
  { at: "14:12", source: "SMS", key: "smsRejected", count: 12 },
  { at: "13:50", source: "Worker", key: "thumbFailed", count: 1 },
];

// «Требуют внимания» на обзоре
export const devAlerts = [
  { key: "subscriptionEnds", org: "org_71c2", days: 3 },
  { key: "smsFailed", count: 12 },
  { key: "backupOld", hours: 26 },
];

// ---------- Проекты, карты, библиотека, тикеты всей системы ----------
// Демо-проекты, записи, слои и тикеты берутся из lib/demo-data.js; здесь —
// к какой организации они относятся и кто их авторы в масштабе системы.

export const devProjectOrg = { a: "org_8f3a", b: "org_8f3a", c: "org_55d9", d: "org_0b44", e: "org_e5a0", f: "org_8f3a" };

// Участник демо-команды (1…5) → пользователь системы
export const devMemberUser = { 1: "uid_4f21", 2: "uid_6b33", 3: "uid_51e3", 4: "uid_9a10", 5: "uid_2b5f" };

// Свои карты-подложки (XYZ по ссылке), подключённые пользователями
export const devCustomMaps = [
  { id: "xyz-1", name: "Геокарта 1:50 000 (скан)", host: "tiles.example.uz", scope: "project", project: "a", author: 2, createdAt: "2026-10-02T11:20", minZoom: 8, maxZoom: 16 },
  { id: "xyz-2", name: "Аэрофотосъёмка 2025", host: "maps.example.com", scope: "personal", project: null, author: 1, createdAt: "2026-09-14T09:05", minZoom: 10, maxZoom: 19 },
  { id: "xyz-3", name: "Drone orthophoto, quarry", host: "ortho.example.org", scope: "project", project: "b", author: 4, createdAt: "2026-10-19T16:40", minZoom: 12, maxZoom: 21 },
];

// Материалы, предложенные пользователями в общую библиотеку (ждут проверки)
export const devLibrarySuggestions = [
  { id: "s-31", title: "Минералогия зоны окисления золоторудных месторождений", authors: "Р. Т. Абдуллаев", section: "papers", topic: "minerals", format: "pdf", lang: "ru", year: 2022, sizeMb: 7, user: "uid_6b33", at: "2026-11-17T10:12", source: "file" },
  { id: "s-32", title: "Structural map of the Kurama Range (GeoTIFF)", authors: "K. Lee", section: "literature", topic: "cartography", format: "map", lang: "en", year: 2021, sizeMb: 64, user: "uid_51e3", at: "2026-11-16T15:30", source: "link" },
  { id: "s-33", title: "Dala kundaligi namunasi", authors: "B. Tursunov", section: "literature", topic: "methods", format: "pdf", lang: "uz", year: 2026, sizeMb: 1, user: "uid_7d02", at: "2026-11-14T08:47", source: "file" },
];

// Тикеты в поддержку: автор в системе. Кроме демо-тикетов (lib/demo-data) — ещё два.
export const devTicketUser = { 1027: "uid_4f21", 1026: "uid_6b33", 1025: "uid_3c77", 1024: "uid_4f21", 1029: "uid_9a10", 1028: "uid_51e3" };

const tx3 = (ru, uz, en) => ({ ru, uz, en });
export const devExtraTickets = [
  {
    id: 1029, category: "bug", priority: "high", status: "open",
    subject: tx3("Не приходит SMS с кодом входа", "Kirish kodi bilan SMS kelmayapti", "Sign-in SMS code doesn't arrive"),
    updated: { value: -40, unit: "minute" },
    messages: [{ from: "me", at: { value: -40, unit: "minute" }, text: tx3("Третий раз запрашиваю код — SMS не приходит. Оператор Beeline.", "Kodni uchinchi marta soʻrayapman — SMS kelmayapti. Operator Beeline.", "Third time requesting the code and no SMS arrives. Carrier: Beeline.") }],
  },
  {
    id: 1028, category: "feature", priority: "normal", status: "open",
    subject: tx3("Импорт Shapefile на карту", "Xaritaga Shapefile import qilish", "Import Shapefile to the map"),
    updated: { value: -2, unit: "day" },
    messages: [{ from: "me", at: { value: -2, unit: "day" }, text: tx3("Контуры участков у нас в .shp — сейчас приходится конвертировать в GeoJSON.", "Uchastka konturlari bizda .shp formatida — hozir GeoJSON ga oʻgirishga toʻgʻri keladi.", "Our area outlines are in .shp; right now we have to convert them to GeoJSON.") }],
  },
];
