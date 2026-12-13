// Применить миграции и выйти: npm run migrate
import { migrate, pool } from "./db.js";

await migrate();
await pool.end();
