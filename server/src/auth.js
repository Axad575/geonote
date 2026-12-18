import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { config } from "./config.js";
import { one, q } from "./db.js";

const scrypt = promisify(scryptCb);

// Пароли — scrypt из Node (без нативных модулей, собирается на любой машине).
// Формат: scrypt$N$r$p$соль$хеш
const N = 16384, R = 8, P = 1, LEN = 64;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, LEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function checkPassword(password, stored) {
  const [kind, n, r, p, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt") return false;
  const expected = Buffer.from(hash, "base64");
  const got = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(expected, got);
}

// Требования как в форме регистрации: от 8 символов, есть цифра и буква
export const passwordOk = (pw) => typeof pw === "string" && pw.length >= 8 && /\d/.test(pw) && /\p{L}/u.test(pw);
export const emailOk = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const normEmail = (e) => String(e || "").trim().toLowerCase();

export const roleForEmail = (email) => (config.developerEmails.includes(email) ? "developer" : "user");

const sha = (s) => createHash("sha256").update(s).digest("hex");

// by — разработчик, открывший сеанс «войти как»; client — клиент транзакции
export async function createSession(userId, { by = null, minutes = config.sessionDays * 1440, client } = {}) {
  const token = randomBytes(32).toString("base64url");
  const sql = `INSERT INTO sessions (token_hash, user_id, expires_at, impersonated_by) VALUES ($1, $2, now() + make_interval(mins => $3), $4)`;
  const params = [sha(token), userId, Math.round(minutes), by];
  await (client ? client.query(sql, params) : q(sql, params));
  return token;
}

export const dropSession = (token) => q(`DELETE FROM sessions WHERE token_hash = $1`, [sha(token)]);

export async function userByToken(token) {
  if (!token) return null;
  // Сеанс «войти как» живёт, только пока открывший его остаётся разработчиком
  const user = await one(
    `SELECT u.id, u.email, u.name, u.role, u.avatar, u.profile, s.impersonated_by,
       (u.last_seen_at IS NULL OR u.last_seen_at < now() - interval '10 minutes') AS stale
     FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN users d ON d.id = s.impersonated_by
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.blocked_at IS NULL
       AND (s.impersonated_by IS NULL OR (d.role = 'developer' AND d.blocked_at IS NULL))`,
    [sha(token)]
  );
  if (user?.stale && !user.impersonated_by) await q(`UPDATE users SET last_seen_at = now() WHERE id = $1`, [user.id]);
  return user;
}

// Поля профиля (users.profile): строки, длина ограничена
export const PROFILE_FIELDS = { position: 120, phone: 40, bio: 1000 };

export const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  avatar: u.avatar ?? null,
  ...Object.fromEntries(Object.keys(PROFILE_FIELDS).map((k) => [k, u.profile?.[k] ?? ""])),
});
