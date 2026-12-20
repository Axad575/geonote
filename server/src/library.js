import { fail } from "./access.js";
import { many, one } from "./db.js";

// Библиотека: общий каталог, свои документы пользователя и предложения в каталог.

const SECTIONS = ["literature", "papers"];
const TOPICS = ["petrology", "structural", "geophysics", "minerals", "cartography", "methods"];
const FORMATS = ["pdf", "map", "table"];
const LANGS = ["ru", "uz", "en"];

const text = (v, max) => String(v ?? "").trim().slice(0, max);
const pick = (v, list, code) => (list.includes(v) ? v : fail(400, code));
const titleOf = (v) => text(v, 300) || fail(400, "title_required");

// Ссылку откроют другие люди — только http(s), никаких javascript:
function urlOf(v) {
  const s = text(v, 2000);
  if (s && !/^https?:\/\/\S+$/i.test(s)) fail(400, "bad_url");
  return s;
}

// Описание документа каталога из тела запроса; лишние поля отбрасываем
export function catalogData(body) {
  const year = Number(body?.year);
  if (!Number.isInteger(year) || year < 1800 || year > 2100) fail(400, "bad_year");
  const pages = Math.round(Number(body.pages));
  return {
    title: titleOf(body.title),
    authors: text(body.authors, 300),
    section: pick(body.section, SECTIONS, "bad_section"),
    topic: pick(body.topic, TOPICS, "bad_topic"),
    format: pick(body.format, FORMATS, "bad_format"),
    lang: pick(body.lang, LANGS, "bad_lang"),
    year,
    pages: pages > 0 && pages < 1e6 ? pages : null,
    tags: (Array.isArray(body.tags) ? body.tags : []).map((x) => text(x, 60)).filter(Boolean).slice(0, 20),
    description: text(body.description, 5000),
    url: urlOf(body.url),
  };
}

export const suggestionData = (body) => ({
  title: titleOf(body?.title),
  authors: text(body.authors, 300),
  url: urlOf(body.url),
  section: pick(body.section, SECTIONS, "bad_section"),
  comment: text(body.comment, 2000),
  createdAt: text(body.createdAt, 40),
});

// Файл рядом с документом: { fileId, fileName, mime, sizeMb }; без файла — fileId: null
const FILE_COLS = `f.name AS file_name, f.mime AS file_mime, f.size AS file_size`;
const fileView = (r) =>
  r.file_id
    ? { fileId: r.file_id, fileName: r.file_name, mime: r.file_mime, sizeMb: Math.max(0.1, Math.round((Number(r.file_size) / 1048576) * 10) / 10) }
    : { fileId: null };

const catalogView = (r) => ({ ...r.data, ...fileView(r), id: r.id, createdAt: r.created_at });
const suggestionView = (r) => ({
  ...r.data,
  ...fileView(r),
  id: r.id,
  status: r.status,
  note: r.review_note,
  catalogId: r.catalog_id,
  createdAt: r.data.createdAt || r.created_at,
});

// То, что видит пользователь (/bootstrap и GET /library)
export async function libraryOf(user) {
  const [docs, suggestions, state, catalog] = await Promise.all([
    many(`SELECT id, data FROM library_docs WHERE owner_id = $1 ORDER BY created_at DESC`, [user.id]),
    many(
      `SELECT s.*, ${FILE_COLS} FROM library_suggestions s LEFT JOIN files f ON f.id = s.file_id
       WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
      [user.id]
    ),
    one(`SELECT data FROM user_state WHERE user_id = $1`, [user.id]),
    many(
      `SELECT c.*, ${FILE_COLS} FROM library_catalog c LEFT JOIN files f ON f.id = c.file_id
       WHERE NOT c.hidden ORDER BY c.created_at DESC`
    ),
  ]);
  return {
    catalog: catalog.map(catalogView),
    mine: docs.map((d) => ({ ...d.data, id: d.id, author: user.email })),
    suggestions: suggestions.map(suggestionView),
    state: state?.data ?? {},
  };
}

// То, что видит разработчик: каталог вместе со скрытым и предложения всех пользователей
export async function adminLibrary() {
  const [docs, suggestions] = await Promise.all([
    many(
      `SELECT c.*, ${FILE_COLS}, u.name AS by_name, u.email AS by_email
       FROM library_catalog c LEFT JOIN files f ON f.id = c.file_id LEFT JOIN users u ON u.id = c.suggested_by
       ORDER BY c.created_at DESC`
    ),
    many(
      `SELECT s.*, ${FILE_COLS}, u.name AS by_name, u.email AS by_email
       FROM library_suggestions s JOIN users u ON u.id = s.user_id LEFT JOIN files f ON f.id = s.file_id
       ORDER BY (s.status = 'review') DESC, s.created_at DESC LIMIT 500`
    ),
  ]);
  return {
    docs: docs.map((r) => ({ ...catalogView(r), hidden: r.hidden, suggestedBy: r.by_email ? r.by_name || r.by_email : null })),
    suggestions: suggestions.map((r) => ({ ...suggestionView(r), createdAt: r.created_at, userName: r.by_name || r.by_email, userEmail: r.by_email })),
  };
}
