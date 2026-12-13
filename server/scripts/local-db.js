// Локальный PostgreSQL без Docker и без установки — для разработки на Windows/macOS.
// Бинарники приходят npm-пакетом embedded-postgres. Данные — вне OneDrive:
// %LOCALAPPDATA%\geonote\pgdata (или GN_DATA_DIR/pgdata). Остановка — Ctrl+C.
// Подключение: postgres://geonote:geonote@localhost:5433/geonote (как DATABASE_URL по умолчанию).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { config } from "../src/config.js";

const { default: EmbeddedPostgres } = await import("embedded-postgres").catch(() => {
  console.error("Пакет embedded-postgres не установлен (npm install). На Linux используйте Docker: docker compose up -d");
  process.exit(1);
});

const dir = join(config.dataDir, "pgdata");
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "geonote",
  password: "geonote",
  port: 5433,
  persistent: true,
  onLog: () => {},
});

const fresh = !existsSync(join(dir, "PG_VERSION"));
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("geonote");
console.log(`PostgreSQL запущен: postgres://geonote:geonote@localhost:5433/geonote (данные: ${dir})`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
