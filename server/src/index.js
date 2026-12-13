import { buildApp } from "./app.js";
import { config } from "./config.js";
import { migrate, pool } from "./db.js";

const app = buildApp();

// При запуске база приводится к последней схеме
await migrate(app.log);
await app.listen({ port: config.port, host: config.host });
app.log.info(`файлы: ${config.filesDir}`);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
