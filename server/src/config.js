import { homedir } from "node:os";
import { join } from "node:path";

// Все настройки — из переменных окружения (см. .env.example).
const env = process.env;

// Где лежат данные по умолчанию. Не внутри OneDrive/Dropbox: живую базу и файлы
// синхронизаторы портят. В Docker путь задаётся явно (GN_FILES_DIR=/data/files).
const defaultDataDir = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "geonote") : join(homedir(), ".geonote");

export const config = {
  port: Number(env.PORT || 4000),
  host: env.HOST || "0.0.0.0",
  databaseUrl: env.DATABASE_URL || "postgres://geonote:geonote@localhost:5433/geonote",
  dataDir: env.GN_DATA_DIR || defaultDataDir,
  filesDir: env.GN_FILES_DIR || join(env.GN_DATA_DIR || defaultDataDir, "files"),
  // Почта разработчиков (роль developer) — через запятую
  developerEmails: (env.GN_DEVELOPER_EMAILS || "dev@geonote.uz")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  sessionDays: Number(env.GN_SESSION_DAYS || 30),
  maxFileMb: Number(env.GN_MAX_FILE_MB || 50),
  // Максимальный размер JSON (слой карты с геометрией бывает большим)
  maxJsonMb: Number(env.GN_MAX_JSON_MB || 20),
};
